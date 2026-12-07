import crypto from 'crypto';

const DEFAULT_TTL_MS = 30 * 60 * 1000;

function sign(invoiceId: string, expiresAt: number): string {
  const key = process.env.MAILBOX_ENCRYPTION_KEY;
  if (!key) throw new Error('MAILBOX_ENCRYPTION_KEY is not set.');
  return crypto.createHmac('sha256', key).update(`invoice.${invoiceId}.${expiresAt}`).digest('hex');
}

export function createInvoiceLink(invoiceId: string, ttlMs = DEFAULT_TTL_MS) {
  const expiresAt = Date.now() + ttlMs;
  return { token: sign(invoiceId, expiresAt), expiresAt };
}

export function verifyInvoiceLink(invoiceId: string, token: string | null, expiresAtParam: string | null): boolean {
  if (!token || !expiresAtParam) return false;
  const expiresAt = Number(expiresAtParam);
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return false;
  const expected = sign(invoiceId, expiresAt);
  if (expected.length !== token.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(token));
}
