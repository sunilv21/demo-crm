'use client';

import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Images, ImagePlus, Loader2, X, Check, ChevronRight, ChevronLeft, Users, MessageSquare, Clock, Rocket } from 'lucide-react';
import { WhatsAppCampaignRecipientPicker, type PickedWhatsAppRecipient } from '@/components/whatsapp-campaigns/whatsapp-campaign-recipient-picker';
import { MediaLibraryPicker } from '@/components/media/media-library-picker';
import type { WhatsAppAccount, WhatsAppTemplate } from '@/lib/types';
import { useCollection, useFirestore, useMemoFirebase, useUser } from '@/firebase';
import { collection, query, where, orderBy, addDoc, writeBatch, doc, serverTimestamp, Timestamp } from 'firebase/firestore';
import { useToast } from '@/hooks/use-toast';
import { logAuditClient } from '@/lib/audit-log-client';
import { renderWhatsAppTemplate } from '@/lib/whatsapp-template';
import { processWhatsAppCampaignNow } from '@/lib/whatsapp-campaign-client';
import { uploadToMediaLibrary } from '@/lib/cloudinary-upload';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

interface NewWhatsAppCampaignDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onViewAnalytics?: () => void;
}

const RECIPIENT_CHUNK_SIZE = 450;

const STEPS = [
  { id: 1, label: 'Basics',     icon: Rocket },
  { id: 2, label: 'Recipients', icon: Users },
  { id: 3, label: 'Message',    icon: MessageSquare },
  { id: 4, label: 'Preview',    icon: Check },
  { id: 5, label: 'Schedule',   icon: Clock },
];

export function NewWhatsAppCampaignDialog({ open, onOpenChange, onViewAnalytics }: NewWhatsAppCampaignDialogProps) {
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();

  const [step, setStep] = useState(1);

  // Step 1
  const [name, setName] = useState('');
  const [accountId, setAccountId] = useState('');

  // Step 2
  const [recipients, setRecipients] = useState<PickedWhatsAppRecipient[]>([]);

  // Step 3
  const [templateId, setTemplateId] = useState('none');
  const [body, setBody] = useState('');
  const [mediaTab, setMediaTab] = useState<'upload' | 'url' | 'library'>('upload');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const [mediaUrl, setMediaUrl] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);

  // Step 4
  const [sendMode, setSendMode] = useState<'now' | 'later'>('later');
  const [scheduledDateTime, setScheduledDateTime] = useState(() => {
    // Default to tomorrow at 09:00 (local time) so Schedule mode works out of the box
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    return d.toISOString().slice(0, 16); // "YYYY-MM-DDTHH:MM"
  });
  const [minDelaySeconds, setMinDelaySeconds] = useState(10);
  const [maxDelaySeconds, setMaxDelaySeconds] = useState(60);

  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [launched, setLaunched] = useState(false);
  const [launchedName, setLaunchedName] = useState('');
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const accountsQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'whatsapp_accounts'), where('status', '==', 'connected'));
  }, [firestore]);
  const { data: accounts } = useCollection<WhatsAppAccount>(accountsQuery);

  const templatesQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'whatsapp_templates'), orderBy('name', 'asc'));
  }, [firestore]);
  const { data: templates } = useCollection<WhatsAppTemplate>(templatesQuery);

  useEffect(() => {
    if (!accountId && accounts && accounts.length > 0) {
      const def = accounts.find((a) => a.isDefault) ?? accounts[0];
      setAccountId(def.id);
    }
  }, [accounts, accountId]);

  const selectedAccount = (accounts || []).find((a) => a.id === accountId);

  function handleTemplateChange(id: string) {
    setTemplateId(id);
    if (id === 'none') return;
    const t = (templates || []).find((tpl) => tpl.id === id);
    if (t) setBody(t.body);
  }

  function clearMedia() {
    setMediaFile(null);
    if (mediaPreview) URL.revokeObjectURL(mediaPreview);
    setMediaPreview(null);
    setMediaUrl('');
    if (imageInputRef.current) imageInputRef.current.value = '';
  }

  function defaultScheduledDateTime() {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    return d.toISOString().slice(0, 16);
  }

  function resetForm() {
    setStep(1);
    setName('');
    setAccountId('');
    setRecipients([]);
    setTemplateId('none');
    setBody('');
    clearMedia();
    setMediaTab('upload');
    setSendMode('later');
    setScheduledDateTime(defaultScheduledDateTime());
    setMinDelaySeconds(10);
    setMaxDelaySeconds(60);
    setLaunched(false);
    setLaunchedName('');
  }

  // Per-step validation
  function canProceed(): boolean {
    if (step === 1) return name.trim().length > 0 && accountId.length > 0;
    if (step === 2) return recipients.length > 0;
    if (step === 3) return body.trim().length > 0;
    return true;
  }

  function stepError(): string | null {
    if (step === 1) {
      if (!name.trim()) return 'Enter a campaign name to continue.';
      if (!accountId) return 'Select a WhatsApp number to send from.';
    }
    if (step === 2 && recipients.length === 0) return 'Add at least one recipient.';
    if (step === 3 && !body.trim()) return 'Write your message to continue.';
    return null;
  }

  async function handleSave(status: 'paused' | 'running') {
    if (!user || !firestore || isSaving) return;
    if (sendMode === 'later' && !scheduledDateTime) {
      toast({ variant: 'destructive', title: 'Missing schedule time', description: 'Pick a date/time or switch to Send Now.' });
      return;
    }
    if (maxDelaySeconds < minDelaySeconds) {
      toast({ variant: 'destructive', title: 'Invalid delay range', description: 'Max delay must be ≥ min delay.' });
      return;
    }

    setIsSaving(true);
    try {
      let resolvedMediaUrl: string | null = null;
      if (mediaTab === 'url' || mediaTab === 'library') {
        resolvedMediaUrl = mediaUrl.trim() || null;
      } else if (mediaFile) {
        setIsUploading(true);
        try {
          const result = await uploadToMediaLibrary(
            mediaFile, firestore, user.uid,
            user.displayName || user.email || user.uid, 'campaigns'
          );
          resolvedMediaUrl = result.url;
        } finally {
          setIsUploading(false);
        }
      }

      const startMs = sendMode === 'now' ? Date.now() : new Date(scheduledDateTime).getTime();
      let cursor = startMs;
      const scheduled = recipients.map((r, i) => {
        if (i > 0) cursor += (minDelaySeconds + Math.random() * (maxDelaySeconds - minDelaySeconds)) * 1000;
        return { ...r, scheduledSendAt: Timestamp.fromMillis(cursor) };
      });

      const campaignRef = await addDoc(collection(firestore, 'whatsapp_campaigns'), {
        name: name.trim(), body,
        ...(resolvedMediaUrl ? { mediaUrl: resolvedMediaUrl } : {}),
        accountId, minDelaySeconds, maxDelaySeconds,
        scheduledStartAt: Timestamp.fromMillis(startMs),
        status, totalRecipients: scheduled.length,
        sentCount: 0, failedCount: 0,
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        createdBy: user.uid, updatedBy: user.uid,
      });

      for (let i = 0; i < scheduled.length; i += RECIPIENT_CHUNK_SIZE) {
        const batch = writeBatch(firestore);
        for (const r of scheduled.slice(i, i + RECIPIENT_CHUNK_SIZE)) {
          batch.set(doc(collection(firestore, 'whatsapp_campaign_recipients')), {
            campaignId: campaignRef.id, recipientType: r.type, recipientId: r.id,
            phone: r.phone, name: r.name, status: 'pending', attempts: 0,
            scheduledSendAt: r.scheduledSendAt, lastError: null, sentBody: null, sentAt: null,
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }

      if (status === 'running') {
        logAuditClient(firestore, {
          action: 'whatsapp_campaign.started', targetType: 'whatsapp_campaign',
          targetId: campaignRef.id, targetLabel: name.trim(),
          actorId: user.uid, actorName: user.displayName || user.email || user.uid,
          metadata: { totalRecipients: scheduled.length },
        });
        if (sendMode === 'now') processWhatsAppCampaignNow(user, campaignRef.id).catch(() => {});
      }

      if (status === 'running') {
        setLaunchedName(name.trim());
        setLaunched(true);
        closeTimerRef.current = setTimeout(() => {
          setLaunched(false);
          resetForm();
          onOpenChange(false);
        }, 2800);
      } else {
        toast({ title: 'Campaign saved', description: `${scheduled.length} recipient(s) queued.` });
        resetForm();
        onOpenChange(false);
      }
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Could not create campaign', description: err?.message || 'Please try again.' });
    } finally {
      setIsSaving(false);
      setIsUploading(false);
    }
  }

  const resolvedMediaPreview = mediaTab === 'upload' ? mediaPreview : (mediaTab !== 'upload' && mediaUrl ? mediaUrl : null);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!isSaving) { if (!o) resetForm(); onOpenChange(o); } }}>
      <DialogContent className="md:max-w-2xl w-[95vw] h-[680px] flex flex-col p-0 gap-0 overflow-hidden" aria-describedby={undefined}>

        {/* Launch success overlay */}
        {launched && (
          <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-background rounded-lg overflow-hidden">
            {/* Confetti particles */}
            <div className="absolute inset-0 pointer-events-none" aria-hidden>
              {[...Array(24)].map((_, i) => (
                <span
                  key={i}
                  className="absolute block rounded-sm animate-confetti"
                  style={{
                    left: `${Math.random() * 100}%`,
                    top: `-10px`,
                    width: `${6 + Math.random() * 6}px`,
                    height: `${10 + Math.random() * 8}px`,
                    background: ['#22c55e','#3b82f6','#f59e0b','#ec4899','#8b5cf6','#06b6d4'][i % 6],
                    animationDelay: `${Math.random() * 0.6}s`,
                    animationDuration: `${1.2 + Math.random() * 1}s`,
                    transform: `rotate(${Math.random() * 360}deg)`,
                  }}
                />
              ))}
            </div>
            {/* Checkmark circle */}
            <div className="relative flex h-24 w-24 items-center justify-center rounded-full bg-green-100 dark:bg-green-900/30 animate-pop">
              <svg className="h-12 w-12 text-green-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path className="animate-draw-check" d="M4 12l5 5L20 7" strokeDasharray="28" strokeDashoffset="28" style={{ animation: 'drawCheck 0.5s 0.3s ease forwards' }} />
              </svg>
            </div>
            <h3 className="mt-6 text-2xl font-bold text-foreground animate-fade-up">Campaign Launched!</h3>
            <p className="mt-2 text-muted-foreground animate-fade-up" style={{ animationDelay: '0.15s' }}>
              <span className="font-medium text-foreground">{launchedName}</span> is now running
            </p>
            {onViewAnalytics && (
              <Button
                className="mt-6 animate-fade-up"
                style={{ animationDelay: '0.3s' }}
                onClick={() => {
                  if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
                  setLaunched(false);
                  resetForm();
                  onOpenChange(false);
                  onViewAnalytics();
                }}
              >
                View Analytics
              </Button>
            )}
          </div>
        )}

        {/* Step indicator */}
        <div className="px-6 pt-6 pb-4 border-b">
          <h2 className="text-lg font-semibold mb-4">New WhatsApp Campaign</h2>
          <div className="flex items-center">
            {STEPS.map((s, idx) => {
              const done = step > s.id;
              const active = step === s.id;
              return (
                <div key={s.id} className="flex items-center flex-1 last:flex-none">
                  <button
                    type="button"
                    disabled={!done}
                    onClick={() => done && setStep(s.id)}
                    className="flex flex-col items-center gap-1 group disabled:cursor-default"
                  >
                    <div className={cn(
                      'flex h-8 w-8 items-center justify-center rounded-full border-2 text-sm font-semibold transition-colors',
                      done  ? 'border-primary bg-primary text-primary-foreground' :
                      active ? 'border-primary bg-background text-primary' :
                               'border-muted bg-background text-muted-foreground'
                    )}>
                      {done ? <Check className="h-4 w-4" /> : s.id}
                    </div>
                    <span className={cn(
                      'text-[11px] font-medium hidden sm:block',
                      active ? 'text-primary' : done ? 'text-foreground' : 'text-muted-foreground'
                    )}>{s.label}</span>
                  </button>
                  {idx < STEPS.length - 1 && (
                    <div className={cn(
                      'flex-1 h-0.5 mx-2',
                      step > s.id ? 'bg-primary' : 'bg-border'
                    )} />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Step content */}
        <div className="flex-1 overflow-hidden flex flex-col px-6 py-6">

          {/* Step 1 — Basics */}
          {step === 1 && (
            <div className="space-y-5 flex-1 overflow-y-auto">
              <div>
                <p className="text-sm text-muted-foreground mb-5">Give your campaign a name and pick the WhatsApp number to send from.</p>
              </div>
              <div className="space-y-1.5">
                <Label>Campaign Name *</Label>
                <Input
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Summer Dubai Offer"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Send From *</Label>
                <Select value={accountId} onValueChange={setAccountId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select a connected WhatsApp number" />
                  </SelectTrigger>
                  <SelectContent>
                    {(accounts || []).map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.label} — {a.phoneNumber}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selectedAccount?.provider === 'whatsapp_web' && (
                  <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-md px-3 py-2 mt-2">
                    Unofficial protocol — sending bulk messages risks account ban. Keep counts modest and use generous delays.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Step 2 — Recipients */}
          {step === 2 && (
            <div className="space-y-4 flex-1 overflow-y-auto">
              <p className="text-sm text-muted-foreground">Choose the clients or groups who will receive this campaign.</p>
              <WhatsAppCampaignRecipientPicker onSelectionChange={setRecipients} />
              {recipients.length > 0 && (
                <p className="text-sm text-green-600 font-medium">{recipients.length} recipient{recipients.length !== 1 ? 's' : ''} selected</p>
              )}
            </div>
          )}

          {/* Step 3 — Message */}
          {step === 3 && (
            <div className="flex flex-col flex-1 min-h-0 gap-5">
              <p className="text-sm text-muted-foreground">Attach an image and compose your message.</p>

              {/* Single row: 3 equal columns — Template | Tabs | Image preview */}
              <div className="grid grid-cols-3 gap-4 items-start">

                {/* Template picker */}
                <div className="space-y-1.5">
                  <Label>Start from Template</Label>
                  <Select value={templateId} onValueChange={handleTemplateChange}>
                    <SelectTrigger><SelectValue placeholder="None — write from scratch" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      {(templates || []).map((t) => (
                        <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Vertical source tabs */}
                <div className="space-y-1.5">
                  <Label>Image Source</Label>
                  <div className="flex flex-col rounded-md border overflow-hidden text-sm w-full">
                    {(['upload', 'library', 'url'] as const).map((tab, i) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => { setMediaTab(tab); clearMedia(); }}
                        className={cn(
                          'py-2 px-3 transition-colors text-left',
                          i > 0 && 'border-t',
                          mediaTab === tab ? 'bg-primary text-primary-foreground font-medium' : 'bg-background text-muted-foreground hover:bg-muted'
                        )}
                      >
                        {tab === 'library' ? 'Library' : tab === 'upload' ? 'Upload' : 'URL'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Image preview / input */}
                <div className="space-y-1.5">
                  <Label>Preview</Label>
                  <input ref={imageInputRef} type="file" accept="image/*" className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) { setMediaFile(f); setMediaPreview(URL.createObjectURL(f)); } }} />

                  {mediaTab === 'upload' && (
                    <div>
                      {mediaPreview ? (
                        <div className="relative inline-block">
                          <img src={mediaPreview} alt="Preview" className="h-[88px] w-full object-cover rounded-lg border" />
                          <button type="button" onClick={clearMedia}
                            className="absolute -right-2 -top-2 rounded-full bg-destructive p-0.5 text-destructive-foreground shadow">
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <button type="button" onClick={() => imageInputRef.current?.click()}
                          className="h-[88px] w-full rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-1 text-muted-foreground hover:bg-muted transition-colors">
                          <ImagePlus className="h-5 w-5" />
                          <span className="text-xs">Choose image</span>
                        </button>
                      )}
                    </div>
                  )}

                  {mediaTab === 'library' && (
                    <div>
                      {mediaUrl ? (
                        <div className="relative inline-block w-full">
                          <img src={mediaUrl} alt="Selected" className="h-[88px] w-full object-cover rounded-lg border" />
                          <button type="button" onClick={clearMedia}
                            className="absolute -right-2 -top-2 rounded-full bg-destructive p-0.5 text-destructive-foreground shadow">
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <button type="button" onClick={() => setLibraryOpen(true)}
                          className="h-[88px] w-full rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-1 text-muted-foreground hover:bg-muted transition-colors">
                          <Images className="h-5 w-5" />
                          <span className="text-xs">Browse library</span>
                        </button>
                      )}
                      <MediaLibraryPicker open={libraryOpen} onOpenChange={setLibraryOpen}
                        onSelect={(url) => setMediaUrl(url)} />
                    </div>
                  )}

                  {mediaTab === 'url' && (
                    <div className="space-y-1.5">
                      <Input value={mediaUrl} onChange={(e) => setMediaUrl(e.target.value)}
                        placeholder="Paste image URL" className="text-xs" />
                      {mediaUrl.trim() ? (
                        <img src={mediaUrl.trim()} alt="Preview" className="h-[60px] w-full object-cover rounded-lg border"
                          onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                          onLoad={(e) => { (e.target as HTMLImageElement).style.display = ''; }} />
                      ) : (
                        <div className="h-[60px] w-full rounded-lg border-2 border-dashed flex items-center justify-center text-xs text-muted-foreground">
                          No preview
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Message body — grows to fill remaining space */}
              <div className="flex flex-col flex-1 min-h-0 space-y-1.5">
                <Label>Message *</Label>
                <Textarea
                  className="flex-1 min-h-[80px] resize-y"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Hi {{customer_name}}, ..."
                />
                <p className="text-xs text-muted-foreground">Use {'{{customer_name}}'} to personalise each message.</p>
              </div>
            </div>
          )}

          {/* Step 4 — Preview */}
          {step === 4 && (
            <div className="space-y-4 flex-1 overflow-y-auto">
              <p className="text-sm text-muted-foreground">This is exactly what your recipients will receive.</p>

              <div className="grid grid-cols-2 gap-6 items-start">
                {/* WhatsApp bubble mock */}
                <div className="flex justify-start">
                  <div className="max-w-xs w-full rounded-2xl rounded-tl-sm bg-white dark:bg-zinc-800 border shadow-sm px-4 py-3 space-y-2">
                    {resolvedMediaPreview && (
                      <img src={resolvedMediaPreview} alt="attachment" className="w-full rounded-xl object-cover max-h-48" />
                    )}
                    <p className="text-sm whitespace-pre-wrap leading-relaxed">
                      {renderWhatsAppTemplate(body, recipients[0]?.name || 'Priya Sharma')}
                    </p>
                    <p className="text-[10px] text-muted-foreground text-right">
                      {recipients[0] ? `Sent to ${recipients[0].name}` : 'Sample preview'}
                    </p>
                  </div>
                </div>

                {/* Summary table */}
                <div className="rounded-xl border bg-muted/20 divide-y text-sm">
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-muted-foreground">Campaign</span>
                    <span className="font-medium truncate ml-2 text-right">{name}</span>
                  </div>
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-muted-foreground shrink-0">From</span>
                    <span className="font-medium truncate ml-2 text-right">{selectedAccount ? `${selectedAccount.label} — ${selectedAccount.phoneNumber}` : '—'}</span>
                  </div>
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-muted-foreground">Recipients</span>
                    <span className="font-medium">{recipients.length}</span>
                  </div>
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-muted-foreground">Image</span>
                    <span className="font-medium">{resolvedMediaPreview ? 'Attached' : 'None'}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Step 5 — Schedule */}
          {step === 5 && (
            <div className="space-y-6 flex-1 overflow-y-auto">
              <p className="text-sm text-muted-foreground">Choose when to send and how fast to pace the messages.</p>

              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label>Send</Label>
                    <div className="flex items-center gap-3 h-10">
                      <span className={cn('text-sm transition-colors', sendMode === 'now' ? 'text-foreground font-medium' : 'text-muted-foreground')}>
                        Send Now
                      </span>
                      <Switch
                        checked={sendMode === 'later'}
                        onCheckedChange={(checked) => setSendMode(checked ? 'later' : 'now')}
                      />
                      <span className={cn('text-sm transition-colors', sendMode === 'later' ? 'text-foreground font-medium' : 'text-muted-foreground')}>
                        Schedule
                      </span>
                    </div>
                  </div>
                  {sendMode === 'later' && (
                    <div className="space-y-1.5">
                      <Label>Start Date/Time</Label>
                      <Input type="datetime-local" value={scheduledDateTime}
                        onChange={(e) => setScheduledDateTime(e.target.value)} />
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label>Min delay between sends (s)</Label>
                    <Input type="number" min={0} value={minDelaySeconds}
                      onChange={(e) => setMinDelaySeconds(Number(e.target.value))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Max delay between sends (s)</Label>
                    <Input type="number" min={0} value={maxDelaySeconds}
                      onChange={(e) => setMaxDelaySeconds(Number(e.target.value))} />
                  </div>
                </div>
              </div>

              <p className="text-xs text-muted-foreground">
                Messages go out while the Campaigns tab is open in a browser — there is no background server for this yet.
              </p>
            </div>
          )}
        </div>

        {/* Footer nav */}
        <div className="border-t px-6 py-4 flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="ghost"
            onClick={() => step === 1 ? onOpenChange(false) : setStep(step - 1)}
            disabled={isSaving}
          >
            {step === 1 ? 'Cancel' : <><ChevronLeft className="mr-1 h-4 w-4" />Back</>}
          </Button>

          <div className="flex items-center gap-2">
            {step < 5 ? (
              <Button
                type="button"
                onClick={() => {
                  const err = stepError();
                  if (err) { toast({ variant: 'destructive', title: err }); return; }
                  setStep(step + 1);
                }}
              >
                Next <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            ) : (
              <>
                <Button type="button" variant="secondary" onClick={() => handleSave('paused')} disabled={isSaving}>
                  {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Save Draft
                </Button>
                <Button type="button" onClick={() => handleSave('running')} disabled={isSaving}>
                  {isSaving
                    ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    : <Rocket className="mr-2 h-4 w-4" />}
                  {isUploading ? 'Uploading…' : 'Launch Campaign'}
                </Button>
              </>
            )}
          </div>
        </div>

      </DialogContent>
    </Dialog>
  );
}
