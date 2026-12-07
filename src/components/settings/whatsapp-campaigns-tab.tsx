'use client';

import { useEffect, useState } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Megaphone, PlusCircle, Pause, Play, XCircle, CheckCheck, Eye, Loader2 } from 'lucide-react';
import type { WhatsAppCampaign } from '@/lib/types';
import { useCollection, useFirestore, useMemoFirebase, useUser } from '@/firebase';
import { collection, query, orderBy, doc, updateDoc, writeBatch, getDocs, where, serverTimestamp } from 'firebase/firestore';
import { NewWhatsAppCampaignDialog } from '@/components/whatsapp-campaigns/new-whatsapp-campaign-dialog';
import { WhatsAppCampaignDetailDialog } from '@/components/whatsapp-campaigns/whatsapp-campaign-detail-dialog';
import { processWhatsAppCampaignNow } from '@/lib/whatsapp-campaign-client';
import { useToast } from '@/hooks/use-toast';

const STATUS_VARIANT: Record<WhatsAppCampaign['status'], string> = {
  paused: '',
  running: 'bg-blue-100 text-blue-800 border-blue-200',
  completed: 'bg-green-100 text-green-800 border-green-200',
  cancelled: 'bg-red-100 text-red-800 border-red-200',
};

const AUTO_POLL_INTERVAL_MS = 20_000;

interface WhatsAppCampaignsTabProps {
  onViewAnalytics?: () => void;
}

export function WhatsAppCampaignsTab({ onViewAnalytics }: WhatsAppCampaignsTabProps = {}) {
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const [isNewOpen, setIsNewOpen] = useState(false);
  const [selectedCampaign, setSelectedCampaign] = useState<WhatsAppCampaign | null>(null);
  const [actioningId, setActioningId] = useState<string | null>(null);

  const campaignsQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'whatsapp_campaigns'), orderBy('createdAt', 'desc'));
  }, [firestore]);
  const { data: campaigns, isLoading } = useCollection<WhatsAppCampaign>(campaignsQuery);

  const list = campaigns || [];
  const runningIds = list.filter((c) => c.status === 'running').map((c) => c.id);
  const runningKey = runningIds.join(',');

  useEffect(() => {
    if (!user || runningIds.length === 0) return;
    function processAll() {
      for (const id of runningIds) {
        processWhatsAppCampaignNow(user!, id).catch(() => {});
      }
    }
    processAll();
    const interval = setInterval(processAll, AUTO_POLL_INTERVAL_MS);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, runningKey]);

  async function handlePause(e: React.MouseEvent, c: WhatsAppCampaign) {
    e.stopPropagation();
    if (!firestore) return;
    setActioningId(c.id);
    try {
      await updateDoc(doc(firestore, 'whatsapp_campaigns', c.id), {
        status: 'paused',
        updatedAt: serverTimestamp(),
      });
      toast({ title: 'Campaign paused' });
    } catch (err: any) {
      toast({ title: 'Failed to pause', description: err?.message, variant: 'destructive' });
    } finally {
      setActioningId(null);
    }
  }

  async function handleResume(e: React.MouseEvent, c: WhatsAppCampaign) {
    e.stopPropagation();
    if (!firestore) return;
    setActioningId(c.id);
    try {
      await updateDoc(doc(firestore, 'whatsapp_campaigns', c.id), {
        status: 'running',
        updatedAt: serverTimestamp(),
      });
      toast({ title: 'Campaign resumed' });
    } catch (err: any) {
      toast({ title: 'Failed to resume', description: err?.message, variant: 'destructive' });
    } finally {
      setActioningId(null);
    }
  }

  async function handleCancel(e: React.MouseEvent, c: WhatsAppCampaign) {
    e.stopPropagation();
    if (!firestore) return;
    if (!confirm(`Cancel campaign "${c.name}"? Unsent messages will be cancelled.`)) return;
    setActioningId(c.id);
    try {
      // Atomically cancel the campaign + all pending/retrying recipients
      // so the processor can never pick them up again
      const recipientsSnap = await getDocs(
        query(
          collection(firestore, 'whatsapp_campaign_recipients'),
          where('campaignId', '==', c.id),
          where('status', 'in', ['pending', 'retrying'])
        )
      );
      const batch = writeBatch(firestore);
      batch.update(doc(firestore, 'whatsapp_campaigns', c.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      recipientsSnap.docs.forEach((d) =>
        batch.update(d.ref, { status: 'cancelled', updatedAt: serverTimestamp() })
      );
      await batch.commit();
      toast({ title: 'Campaign cancelled' });
    } catch (err: any) {
      toast({ title: 'Failed to cancel', description: err?.message, variant: 'destructive' });
    } finally {
      setActioningId(null);
    }
  }

  return (
    <div>
      <div className="flex items-center justify-end mb-4">
        <Button onClick={() => setIsNewOpen(true)}>
          <PlusCircle className="mr-2 h-4 w-4" />
          New Campaign
        </Button>
      </div>

      <NewWhatsAppCampaignDialog open={isNewOpen} onOpenChange={setIsNewOpen} onViewAnalytics={onViewAnalytics} />
      {selectedCampaign && (
        <WhatsAppCampaignDetailDialog
          campaign={selectedCampaign}
          open={!!selectedCampaign}
          onOpenChange={(open) => !open && setSelectedCampaign(null)}
        />
      )}

      <Card className="border rounded-lg">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Campaign</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Progress</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading &&
              Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-16" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                </TableRow>
              ))}
            {!isLoading &&
              list.map((c) => (
                <TableRow key={c.id} className="cursor-pointer" onClick={() => setSelectedCampaign(c)}>
                  <TableCell className="font-medium">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-md border bg-muted">
                        <Megaphone className="h-4 w-4 text-muted-foreground" />
                      </div>
                      {c.name}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary" className={STATUS_VARIANT[c.status]}>{c.status}</Badge>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>{c.sentCount} sent</span>
                      <span>{c.failedCount} failed</span>
                      {(c.deliveredCount ?? 0) > 0 && (
                        <span className="flex items-center gap-1">
                          <CheckCheck className="h-3.5 w-3.5 text-blue-500" />
                          {c.deliveredCount} delivered
                        </span>
                      )}
                      {(c.readCount ?? 0) > 0 && (
                        <span className="flex items-center gap-1">
                          <Eye className="h-3.5 w-3.5 text-green-500" />
                          {c.readCount} read
                        </span>
                      )}
                      <span className="text-muted-foreground/60">/ {c.totalRecipients} total</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {c.createdAt?.toDate ? c.createdAt.toDate().toLocaleDateString() : ''}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                      {actioningId === c.id ? (
                        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground mx-2" />
                      ) : (
                        <>
                          {c.status === 'running' && (
                            <Button size="sm" variant="ghost" onClick={(e) => handlePause(e, c)} title="Pause">
                              <Pause className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          {c.status === 'paused' && (
                            <Button size="sm" variant="ghost" onClick={(e) => handleResume(e, c)} title="Resume">
                              <Play className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          {(c.status === 'running' || c.status === 'paused') && (
                            <Button size="sm" variant="ghost" onClick={(e) => handleCancel(e, c)} title="Cancel"
                              className="text-destructive hover:text-destructive">
                              <XCircle className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
        {!isLoading && list.length === 0 && (
          <div className="text-center p-8 text-muted-foreground">
            <p>No campaigns yet. Create one to send a bulk WhatsApp message to clients or leads.</p>
          </div>
        )}
      </Card>
    </div>
  );
}
