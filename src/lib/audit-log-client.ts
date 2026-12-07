// Client-side audit_logs writer for actions that already happen as plain
// Firestore writes (campaigns, templates — see src/lib/audit-log.ts for the
// server-side equivalent used by the mailbox API routes). Fire-and-forget,
// matching this app's non-blocking write convention — an audit log failure
// shouldn't block the action it's describing.

import { addDoc, collection, serverTimestamp, type Firestore } from 'firebase/firestore';
import type { AuditAction } from '@/lib/types';

export function logAuditClient(
  firestore: Firestore,
  entry: {
    action: AuditAction;
    targetType: 'mailbox' | 'campaign' | 'template' | 'whatsapp_account' | 'whatsapp_campaign' | 'whatsapp_template' | 'client' | 'booking';
    targetId: string;
    targetLabel: string;
    actorId: string;
    actorName: string;
    clientId?: string;
    metadata?: Record<string, any> | null;
  }
) {
  addDoc(collection(firestore, 'audit_logs'), {
    ...entry,
    metadata: entry.metadata ?? null,
    createdAt: serverTimestamp(),
  }).catch((err) => console.error('[audit_logs] write failed:', err));
}

/** Returns only the fields that changed, with their before/after values. */
export function computeDiff(
  oldObj: Record<string, any>,
  newObj: Record<string, any>,
  fields: string[]
): Record<string, { from: any; to: any }> {
  const diff: Record<string, { from: any; to: any }> = {};
  for (const field of fields) {
    const from = oldObj[field];
    const to = newObj[field];
    const fromStr = JSON.stringify(from ?? null);
    const toStr = JSON.stringify(to ?? null);
    if (fromStr !== toStr) diff[field] = { from: from ?? null, to: to ?? null };
  }
  return diff;
}
