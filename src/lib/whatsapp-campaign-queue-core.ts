// Server-only. Processes one batch of due WhatsApp campaign recipients —
// mirrors src/lib/campaign-queue-core.ts (email). Random delay + retry are
// achieved entirely through data (scheduledSendAt per recipient), not by
// sleeping in-process, so this works identically whether triggered by the
// on-demand "Process Now" route or the client-side auto-poll (see
// src/components/settings/whatsapp-campaigns-tab.tsx — there's no scheduled
// Cloud Function for this one, since whatsapp_web sends go through the local
// bridge process that only this machine can reach).

import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { sendViaTwilio, sendViaMeta, type OutboundMedia } from '@/lib/whatsapp-send';
import { bridgeSendMessage, bridgeSendMediaMessage } from '@/lib/whatsapp-bridge-client';
import { renderWhatsAppTemplate } from '@/lib/whatsapp-template';
import type { WhatsAppAccount, WhatsAppCampaign, WhatsAppCampaignRecipient } from '@/lib/types';

const RETRY_BACKOFF_MINUTES = [2, 5, 10]; // indexed by (attempts - 1)

// Errors that mean the WhatsApp bridge/session itself is broken, not the
// individual send. These should NOT burn an attempt — the recipient is not at
// fault. We just back off and wait for the session to recover.
const SESSION_ERROR_PATTERNS = [
  'detached frame',
  'frame was detached',
  'protocol error',
  'target closed',
  'session closed',
  'execution context was destroyed',
  'browser has been closed',
  'connection refused',
  'econnrefused',
];
function isSessionError(message: string): boolean {
  const lower = message.toLowerCase();
  return SESSION_ERROR_PATTERNS.some((p) => lower.includes(p));
}

function mediaFilenameFromUrl(url: string): string {
  try {
    const pathname = new URL(url).pathname;
    const decoded = decodeURIComponent(pathname.split('/').pop() || 'image.jpg');
    // Strip Firebase Storage path prefix (e.g. "whatsapp-campaign-images%2F...")
    return decoded.split('/').pop() || 'image.jpg';
  } catch {
    return 'image.jpg';
  }
}
const MAX_ATTEMPTS = 3;

export interface ProcessBatchResult {
  processed: number;
  sent: number;
  failed: number;
}

export async function processWhatsAppCampaignBatch(campaignId: string, batchSize = 20): Promise<ProcessBatchResult> {
  const db = adminDb();
  const campaignRef = db.doc(`whatsapp_campaigns/${campaignId}`);
  const campaignSnap = await campaignRef.get();
  if (!campaignSnap.exists) return { processed: 0, sent: 0, failed: 0 };
  const campaign = campaignSnap.data() as WhatsAppCampaign;
  if (campaign.status !== 'running') return { processed: 0, sent: 0, failed: 0 };

  const accountSnap = await db.doc(`whatsapp_accounts/${campaign.accountId}`).get();
  if (!accountSnap.exists) return { processed: 0, sent: 0, failed: 0 };
  const account = { id: accountSnap.id, ...accountSnap.data() } as WhatsAppAccount;
  if (account.status !== 'connected') return { processed: 0, sent: 0, failed: 0 };

  // Recover recipients stuck in `processing` from a prior crashed run.
  // Any doc that has been processing for >2 min was abandoned mid-send and
  // must be retried, otherwise it stays stuck forever (the batch query below
  // only picks up pending|retrying).
  const staleMs = Date.now() - 2 * 60 * 1000;
  const staleSnap = await db
    .collection('whatsapp_campaign_recipients')
    .where('campaignId', '==', campaignId)
    .where('status', '==', 'processing')
    .where('updatedAt', '<=', Timestamp.fromMillis(staleMs))
    .get();
  if (!staleSnap.empty) {
    const staleBatch = db.batch();
    staleSnap.docs.forEach((d) =>
      staleBatch.update(d.ref, { status: 'retrying', updatedAt: FieldValue.serverTimestamp() })
    );
    await staleBatch.commit();
  }

  const dueSnap = await db
    .collection('whatsapp_campaign_recipients')
    .where('campaignId', '==', campaignId)
    .where('scheduledSendAt', '<=', Timestamp.now())
    .orderBy('scheduledSendAt', 'asc')
    .limit(batchSize * 2)
    .get();

  const due = dueSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }) as WhatsAppCampaignRecipient)
    .filter((r) => r.status === 'pending' || r.status === 'retrying')
    .slice(0, batchSize);

  if (due.length === 0) return { processed: 0, sent: 0, failed: 0 };

  let sentDelta = 0;
  let failedDelta = 0;

  for (const recipient of due) {
    const recipientRef = db.doc(`whatsapp_campaign_recipients/${recipient.id}`);
    await recipientRef.update({ status: 'processing', updatedAt: FieldValue.serverTimestamp() });

    const body = renderWhatsAppTemplate(campaign.body, recipient.name);
    const campaignMeta = { campaignId, campaignRecipientId: recipient.id };
    const mediaUrl = campaign.mediaUrl || null;

    try {
      if (account.provider === 'twilio') {
        const media: OutboundMedia | undefined = mediaUrl
          ? { url: mediaUrl, filename: mediaFilenameFromUrl(mediaUrl) }
          : undefined;
        await sendViaTwilio(account, recipient.phone, body, undefined, media, campaignMeta);
      } else if (account.provider === 'meta_cloud') {
        const media: OutboundMedia | undefined = mediaUrl
          ? { url: mediaUrl, filename: mediaFilenameFromUrl(mediaUrl) }
          : undefined;
        await sendViaMeta(account, recipient.phone, body, media, campaignMeta);
      } else if (mediaUrl) {
        // whatsapp_web bridge — fetch image bytes and send inline as base64
        const ctrl = new AbortController();
        const fetchTimer = setTimeout(() => ctrl.abort(), 15_000);
        let imgRes: Response;
        try {
          imgRes = await fetch(mediaUrl, { signal: ctrl.signal });
        } finally {
          clearTimeout(fetchTimer);
        }
        if (!imgRes.ok) throw new Error(`Failed to fetch campaign image (${imgRes.status}).`);
        const contentLength = imgRes.headers.get('content-length');
        if (contentLength && parseInt(contentLength, 10) > 5 * 1024 * 1024) {
          throw new Error('Campaign image is too large to send via bridge (max 5 MB).');
        }
        const imgBuf = await imgRes.arrayBuffer();
        if (imgBuf.byteLength > 5 * 1024 * 1024) {
          throw new Error('Campaign image is too large to send via bridge (max 5 MB).');
        }
        const mimetype = imgRes.headers.get('content-type') || 'image/jpeg';
        const base64 = Buffer.from(imgBuf).toString('base64');
        await bridgeSendMediaMessage(account.id, recipient.phone, {
          base64,
          mimetype,
          filename: mediaFilenameFromUrl(mediaUrl),
          caption: body,
          mediaUrl,
        }, campaignMeta);
      } else {
        await bridgeSendMessage(account.id, recipient.phone, body, campaignMeta);
      }
      await recipientRef.update({
        status: 'sent',
        sentAt: FieldValue.serverTimestamp(),
        sentBody: body,
        updatedAt: FieldValue.serverTimestamp(),
      });
      sentDelta += 1;
    } catch (err: any) {
      const message = err?.message || 'Send failed.';

      if (isSessionError(message)) {
        // Session-level failure — bridge is disconnected, not the recipient's fault.
        // Don't increment attempts; back off 15 min and wait for reconnect.
        await recipientRef.update({
          status: 'retrying',
          lastError: `Session disconnected — will retry when bridge reconnects. (${message.slice(0, 120)})`,
          scheduledSendAt: Timestamp.fromMillis(Date.now() + 15 * 60_000),
          updatedAt: FieldValue.serverTimestamp(),
        });
        // No point continuing the batch — the session is gone for everyone.
        break;
      }

      const attempts = (recipient.attempts ?? 0) + 1;
      if (attempts < MAX_ATTEMPTS) {
        const backoffMin = RETRY_BACKOFF_MINUTES[attempts - 1] ?? 10;
        await recipientRef.update({
          status: 'retrying',
          attempts,
          lastError: message,
          scheduledSendAt: Timestamp.fromMillis(Date.now() + backoffMin * 60_000),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        await recipientRef.update({ status: 'failed', attempts, lastError: message, updatedAt: FieldValue.serverTimestamp() });
        failedDelta += 1;
      }
    }
  }

  const newSent = campaign.sentCount + sentDelta;
  const newFailed = campaign.failedCount + failedDelta;
  const isDone = newSent + newFailed >= campaign.totalRecipients;
  await campaignRef.update({
    sentCount: newSent,
    failedCount: newFailed,
    ...(isDone ? { status: 'completed' } : {}),
  });

  return { processed: due.length, sent: sentDelta, failed: failedDelta };
}
