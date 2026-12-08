'use client';

import { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { Loader2, ChevronDown, ChevronUp } from 'lucide-react';
import type { EmailTemplate, Mailbox } from '@/lib/types';
import { useCollection, useFirestore, useMemoFirebase, useUser } from '@/firebase';
import { collection, query, where, orderBy } from 'firebase/firestore';
import { useToast } from '@/hooks/use-toast';
import { sendEmail } from '@/lib/mailbox-client';
import { renderTemplate } from '@/lib/email-template';
import { MessageSnippetsBar } from '@/components/inbox/message-snippets-bar';

export interface ComposeEmailInitial {
  to?: string;
  subject?: string;
  body?: string;
  /** Pre-fill the quoted reply block */
  quotedHtml?: string;
}

interface ComposeEmailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: ComposeEmailInitial;
  relatedClientId?: string;
  relatedBookingId?: string;
}

export function ComposeEmailDialog({
  open,
  onOpenChange,
  initial,
  relatedClientId,
  relatedBookingId,
}: ComposeEmailDialogProps) {
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();

  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [mailboxId, setMailboxId] = useState('');
  const [templateId, setTemplateId] = useState('none');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [isSending, setIsSending] = useState(false);

  const mailboxesQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'mailboxes'), where('isEnabled', '==', true));
  }, [firestore]);
  const { data: mailboxes } = useCollection<Mailbox>(mailboxesQuery);

  const templatesQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'email_templates'), orderBy('name', 'asc'));
  }, [firestore]);
  const { data: templates } = useCollection<EmailTemplate>(templatesQuery);

  // Auto-select default mailbox.
  useEffect(() => {
    if (!mailboxId && mailboxes && mailboxes.length > 0) {
      const def = mailboxes.find((m) => m.isDefault) ?? mailboxes[0];
      setMailboxId(def.id);
    }
  }, [mailboxes, mailboxId]);

  // Seed form from initial props each time dialog opens.
  useEffect(() => {
    if (!open) return;
    setTo(initial?.to || '');
    setSubject(initial?.subject || '');
    setBody(initial?.body || '');
    setCc('');
    setBcc('');
    setShowCcBcc(false);
    setTemplateId('none');
  }, [open, initial]);

  function handleTemplateChange(id: string) {
    setTemplateId(id);
    if (id === 'none') return;
    const t = (templates || []).find((tpl) => tpl.id === id);
    if (!t) return;
    setSubject(renderTemplate(t.subject, {}));
    setBody(renderTemplate(t.bodyHtml, {}));
  }

  function parseAddresses(raw: string): string[] {
    return raw
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  async function handleSend() {
    const toList = parseAddresses(to);
    if (!user || !toList.length || !mailboxId || !subject.trim() || isSending) return;

    const fullBody = initial?.quotedHtml
      ? `${body}<br/><br/><blockquote style="border-left:3px solid #ccc;padding-left:1em;color:#666">${initial.quotedHtml}</blockquote>`
      : body;

    setIsSending(true);
    try {
      await sendEmail(user, {
        mailboxId,
        to: toList,
        cc: cc ? parseAddresses(cc) : undefined,
        bcc: bcc ? parseAddresses(bcc) : undefined,
        subject: subject.trim(),
        html: fullBody || undefined,
        text: !fullBody ? ' ' : undefined,
        relatedClientId,
        relatedBookingId,
      });
      toast({ title: 'Email sent', description: `Sent to ${toList.join(', ')}.` });
      onOpenChange(false);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Send failed', description: err?.message || 'Please try again.' });
    } finally {
      setIsSending(false);
    }
  }

  const isReply = !!initial?.quotedHtml;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!isSending) onOpenChange(o); }}>
      <DialogContent className="md:max-w-2xl w-[95vw] max-h-[90vh] overflow-y-auto p-6">
        <DialogHeader>
          <DialogTitle>{isReply ? 'Reply' : 'New Email'}</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          {/* From */}
          <div className="grid grid-cols-[64px_1fr] items-center gap-2">
            <Label className="text-right text-muted-foreground">From</Label>
            <Select value={mailboxId} onValueChange={setMailboxId}>
              <SelectTrigger><SelectValue placeholder="Select mailbox" /></SelectTrigger>
              <SelectContent>
                {(mailboxes || []).map((m) => (
                  <SelectItem key={m.id} value={m.id}>{m.email}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* To */}
          <div className="grid grid-cols-[64px_1fr] items-center gap-2">
            <Label className="text-right text-muted-foreground">To</Label>
            <div className="flex items-center gap-2">
              <Input
                type="text"
                className="flex-1"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="recipient@example.com, another@example.com"
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shrink-0 text-xs text-muted-foreground px-2"
                onClick={() => setShowCcBcc((v) => !v)}
              >
                {showCcBcc ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                CC/BCC
              </Button>
            </div>
          </div>

          {/* CC / BCC */}
          {showCcBcc && (
            <>
              <div className="grid grid-cols-[64px_1fr] items-center gap-2">
                <Label className="text-right text-muted-foreground">CC</Label>
                <Input
                  type="text"
                  value={cc}
                  onChange={(e) => setCc(e.target.value)}
                  placeholder="cc@example.com"
                />
              </div>
              <div className="grid grid-cols-[64px_1fr] items-center gap-2">
                <Label className="text-right text-muted-foreground">BCC</Label>
                <Input
                  type="text"
                  value={bcc}
                  onChange={(e) => setBcc(e.target.value)}
                  placeholder="bcc@example.com"
                />
              </div>
            </>
          )}

          {/* Template picker (only on new compose, not reply) */}
          {!isReply && (
            <div className="grid grid-cols-[64px_1fr] items-center gap-2">
              <Label className="text-right text-muted-foreground">Template</Label>
              <Select value={templateId} onValueChange={handleTemplateChange}>
                <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {(templates || []).map((t) => (
                    <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Subject */}
          <div className="grid grid-cols-[64px_1fr] items-center gap-2">
            <Label className="text-right text-muted-foreground">Subject</Label>
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" />
          </div>

          {/* Quick snippets */}
          <MessageSnippetsBar value={body} onChange={setBody} className="pt-1" />

          {/* Body */}
          <Textarea
            rows={isReply ? 5 : 10}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={isReply ? 'Write your reply here…' : 'Compose your message…'}
            className="font-mono text-sm"
          />

          {/* Quoted message preview in reply */}
          {initial?.quotedHtml && (
            <div className="text-xs text-muted-foreground border-l-2 border-muted pl-3 italic line-clamp-2">
              Quoted original message will be appended below your reply.
            </div>
          )}
        </div>

        <DialogFooter className="mt-4">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSending}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSend}
            disabled={isSending || !to.trim() || !subject.trim() || !mailboxId}
          >
            {isSending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Send
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
