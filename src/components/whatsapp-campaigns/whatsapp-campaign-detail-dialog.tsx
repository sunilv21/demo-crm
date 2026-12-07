'use client';

import { useMemo, useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import {
  Pause, Play, XCircle, RefreshCw, Trash2, Loader2,
  Check, CheckCheck, Eye, Send, Users, AlertCircle, Clock,
} from 'lucide-react';
import type { WhatsAppCampaign, WhatsAppCampaignRecipient, WhatsAppMessage } from '@/lib/types';
import { useCollection, useFirestore, useMemoFirebase, useUser } from '@/firebase';
import {
  collection, query, where, orderBy, limit,
  doc, serverTimestamp, writeBatch, deleteDoc, getDocs,
} from 'firebase/firestore';
import { setDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import { useToast } from '@/hooks/use-toast';
import { processWhatsAppCampaignNow } from '@/lib/whatsapp-campaign-client';
import { logAuditClient } from '@/lib/audit-log-client';
import { ConfirmDeleteDialog } from '@/components/common/confirm-delete-dialog';
import { cn } from '@/lib/utils';

interface WhatsAppCampaignDetailDialogProps {
  campaign: WhatsAppCampaign;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const CAMPAIGN_STATUS_STYLE: Record<WhatsAppCampaign['status'], string> = {
  paused:    '',
  running:   'bg-blue-100 text-blue-800 border-blue-200',
  completed: 'bg-green-100 text-green-800 border-green-200',
  cancelled: 'bg-red-100 text-red-800 border-red-200',
};

const RECIPIENT_STATUS_STYLE: Record<WhatsAppCampaignRecipient['status'], string> = {
  pending:    'bg-muted text-muted-foreground',
  processing: 'bg-blue-100 text-blue-800 border-blue-200',
  sent:       'bg-slate-100 text-slate-700',
  failed:     'bg-red-100 text-red-800 border-red-200',
  retrying:   'bg-amber-100 text-amber-800 border-amber-200',
  cancelled:  'bg-muted text-muted-foreground',
};

export function WhatsAppCampaignDetailDialog({ campaign, open, onOpenChange }: WhatsAppCampaignDetailDialogProps) {
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const recipientsQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(
      collection(firestore, 'whatsapp_campaign_recipients'),
      where('campaignId', '==', campaign.id),
      orderBy('scheduledSendAt', 'asc'),
      limit(200)
    );
  }, [firestore, campaign.id]);
  const { data: recipients, isLoading } = useCollection<WhatsAppCampaignRecipient>(recipientsQuery);

  const messagesQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'whatsapp_messages'), where('campaignId', '==', campaign.id));
  }, [firestore, campaign.id]);
  const { data: messages } = useCollection<WhatsAppMessage>(messagesQuery);

  const deliveryStatusByRecipientId = useMemo(() => {
    const map = new Map<string, WhatsAppMessage['status']>();
    for (const m of messages || []) {
      if (m.campaignRecipientId) map.set(m.campaignRecipientId, m.status);
    }
    return map;
  }, [messages]);

  const stats = useMemo(() => {
    let delivered = 0, read = 0, sentOnly = 0;
    for (const s of deliveryStatusByRecipientId.values()) {
      if (s === 'read') read++;
      else if (s === 'delivered') delivered++;
      else sentOnly++;
    }
    const pending = Math.max(0, campaign.totalRecipients - campaign.sentCount - campaign.failedCount);
    return { sentOnly, delivered, read, failed: campaign.failedCount, pending, total: campaign.totalRecipients };
  }, [deliveryStatusByRecipientId, campaign]);

  function setStatus(status: WhatsAppCampaign['status']) {
    if (!firestore) return;
    setDocumentNonBlocking(doc(firestore, 'whatsapp_campaigns', campaign.id), { status, updatedAt: serverTimestamp() }, { merge: true });
  }

  function logAudit(action: 'whatsapp_campaign.paused' | 'whatsapp_campaign.cancelled' | 'whatsapp_campaign.deleted') {
    if (!firestore || !user) return;
    logAuditClient(firestore, {
      action, targetType: 'whatsapp_campaign', targetId: campaign.id, targetLabel: campaign.name,
      actorId: user.uid, actorName: user.displayName || user.email || user.uid,
      metadata: { sentCount: campaign.sentCount, failedCount: campaign.failedCount },
    });
  }

  function handlePause() { setStatus('paused'); logAudit('whatsapp_campaign.paused'); }

  async function handleCancel() {
    if (!firestore) return;
    setStatus('cancelled');
    logAudit('whatsapp_campaign.cancelled');
    const snap = await getDocs(query(
      collection(firestore, 'whatsapp_campaign_recipients'),
      where('campaignId', '==', campaign.id),
      where('status', 'in', ['pending', 'retrying'])
    ));
    for (let i = 0; i < snap.docs.length; i += 450) {
      const batch = writeBatch(firestore);
      snap.docs.slice(i, i + 450).forEach((d) =>
        batch.update(d.ref, { status: 'cancelled', updatedAt: serverTimestamp() })
      );
      await batch.commit();
    }
  }

  async function handleProcessNow() {
    if (!user || isProcessing) return;
    setIsProcessing(true);
    try {
      const r = await processWhatsAppCampaignNow(user, campaign.id);
      toast({ title: 'Batch processed', description: `Sent ${r.sent}, failed ${r.failed} of ${r.processed} due.` });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Processing failed', description: err?.message });
    } finally {
      setIsProcessing(false);
    }
  }

  async function handleDelete() {
    if (!firestore || isDeleting) return;
    setIsDeleting(true);
    try {
      const snap = await getDocs(query(collection(firestore, 'whatsapp_campaign_recipients'), where('campaignId', '==', campaign.id)));
      for (let i = 0; i < snap.docs.length; i += 450) {
        const batch = writeBatch(firestore);
        snap.docs.slice(i, i + 450).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
      await deleteDoc(doc(firestore, 'whatsapp_campaigns', campaign.id));
      logAudit('whatsapp_campaign.deleted');
      toast({ variant: 'destructive', title: 'Campaign deleted' });
      onOpenChange(false);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Delete failed', description: err?.message });
    } finally {
      setIsDeleting(false);
      setConfirmDelete(false);
    }
  }

  const sentPct = stats.total > 0 ? Math.round((campaign.sentCount / stats.total) * 100) : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="md:max-w-2xl w-[95vw] h-[640px] flex flex-col p-0 gap-0 overflow-hidden" aria-describedby={undefined}>

        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-semibold truncate">{campaign.name}</h2>
              <Badge variant="secondary" className={cn('shrink-0', CAMPAIGN_STATUS_STYLE[campaign.status])}>
                {campaign.status}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {campaign.totalRecipients} recipient{campaign.totalRecipients !== 1 ? 's' : ''} ·{' '}
              {campaign.createdAt?.toDate ? campaign.createdAt.toDate().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}
            </p>
          </div>
          {/* Action buttons */}
          <div className="flex items-center gap-1.5 shrink-0">
            {campaign.status === 'running' && (
              <Button variant="outline" size="sm" onClick={handlePause}>
                <Pause className="h-3.5 w-3.5 mr-1.5" />Pause
              </Button>
            )}
            {campaign.status === 'paused' && (
              <Button variant="outline" size="sm" onClick={() => setStatus('running')}>
                <Play className="h-3.5 w-3.5 mr-1.5" />Resume
              </Button>
            )}
            {(campaign.status === 'running' || campaign.status === 'paused') && (
              <>
                <Button variant="outline" size="sm" onClick={handleCancel}>
                  <XCircle className="h-3.5 w-3.5 mr-1.5" />Cancel
                </Button>
                {campaign.status === 'running' && (
                  <Button variant="outline" size="sm" onClick={handleProcessNow} disabled={isProcessing}>
                    {isProcessing ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1.5" />}
                    Process
                  </Button>
                )}
              </>
            )}
            <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {/* Stat tiles */}
        <div className="grid grid-cols-4 gap-3 px-6 py-4 border-b">
          <StatTile icon={Send} label="Sent" value={campaign.sentCount} color="text-slate-600" />
          <StatTile icon={CheckCheck} label="Delivered" value={stats.delivered} color="text-blue-500" />
          <StatTile icon={Eye} label="Seen" value={stats.read} color="text-green-500" />
          <StatTile icon={AlertCircle} label="Failed" value={stats.failed} color="text-red-500" />
        </div>

        {/* Progress bar */}
        <div className="px-6 py-3 border-b">
          <div className="flex items-center justify-between text-xs text-muted-foreground mb-1.5">
            <span>{sentPct}% sent</span>
            <span>{campaign.sentCount} / {stats.total}</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
            <div
              className="h-full rounded-full bg-primary transition-all duration-500"
              style={{ width: `${sentPct}%` }}
            />
          </div>
        </div>

        {/* Recipients table — scrollable */}
        <div className="flex-1 overflow-y-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40">
                <TableHead className="pl-6">Recipient</TableHead>
                <TableHead>Delivery</TableHead>
                <TableHead className="text-center">Attempts</TableHead>
                <TableHead className="pr-6 text-right">Scheduled</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell colSpan={4} className="text-center py-10 text-muted-foreground">
                    <Loader2 className="h-5 w-5 animate-spin mx-auto" />
                  </TableCell>
                </TableRow>
              )}
              {!isLoading && (recipients || []).length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="text-center py-10 text-muted-foreground text-sm">
                    No recipients found.
                  </TableCell>
                </TableRow>
              )}
              {!isLoading && (recipients || []).map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="pl-6">
                    <div className="font-medium text-sm">{r.name}</div>
                    <div className="text-xs text-muted-foreground">{r.phone}</div>
                  </TableCell>
                  <TableCell>
                    {r.status === 'sent'
                      ? <DeliveryBadge status={deliveryStatusByRecipientId.get(r.id)} />
                      : (
                        <Badge variant="secondary" className={cn('text-xs', RECIPIENT_STATUS_STYLE[r.status])}>
                          {r.status}
                        </Badge>
                      )
                    }
                    {r.lastError && <div className="text-xs text-destructive mt-0.5 max-w-[180px] truncate">{r.lastError}</div>}
                  </TableCell>
                  <TableCell className="text-center text-sm text-muted-foreground">{r.attempts}</TableCell>
                  <TableCell className="pr-6 text-right text-xs text-muted-foreground">
                    {r.scheduledSendAt?.toDate
                      ? r.scheduledSendAt.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                      : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {(recipients || []).length === 200 && (
            <p className="text-xs text-muted-foreground px-6 py-3">Showing first 200 recipients.</p>
          )}
        </div>

        <ConfirmDeleteDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          onConfirm={handleDelete}
          confirmText={campaign.name}
          description={
            <>This will permanently delete <span className="font-semibold text-foreground">{campaign.name}</span> and all recipient records.</>
          }
        />
      </DialogContent>
    </Dialog>
  );
}

function StatTile({ icon: Icon, label, value, color }: { icon: any; label: string; value: number; color: string }) {
  return (
    <div className="rounded-xl border bg-muted/20 px-4 py-3 space-y-1">
      <div className="flex items-center gap-1.5">
        <Icon className={cn('h-3.5 w-3.5', color)} />
        <span className="text-xs text-muted-foreground">{label}</span>
      </div>
      <p className="text-2xl font-bold leading-none">{value}</p>
    </div>
  );
}

function DeliveryBadge({ status }: { status?: WhatsAppMessage['status'] }) {
  if (status === 'read') return (
    <Badge variant="secondary" className="bg-green-100 text-green-800 border-green-200 gap-1 text-xs">
      <Eye className="h-3 w-3" />Seen
    </Badge>
  );
  if (status === 'delivered') return (
    <Badge variant="secondary" className="bg-blue-100 text-blue-800 border-blue-200 gap-1 text-xs">
      <CheckCheck className="h-3 w-3" />Delivered
    </Badge>
  );
  if (status === 'failed') return (
    <Badge variant="secondary" className="bg-red-100 text-red-800 border-red-200 text-xs">Failed</Badge>
  );
  return (
    <Badge variant="secondary" className="gap-1 text-xs">
      <Check className="h-3 w-3" />Sent
    </Badge>
  );
}
