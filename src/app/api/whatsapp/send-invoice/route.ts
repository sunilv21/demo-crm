import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import { requireRole } from '@/lib/api-auth';
import { sendViaTwilio, sendViaMeta } from '@/lib/whatsapp-send';
import { bridgeSendMediaMessage } from '@/lib/whatsapp-bridge-client';
import { publicBaseUrlOrNull } from '@/lib/whatsapp-webhook-auth';
import { createInvoiceLink } from '@/lib/invoice-link';
import { generateInvoicePdf } from '@/app/actions/invoice-pdf';
import type { Invoice, WhatsAppAccount } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = await requireRole(req, ['admin', 'manager', 'agent', 'finance']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const body = (await req.json().catch(() => ({}))) as { accountId?: string; to?: string; invoiceId?: string; caption?: string };
  const { accountId, to, invoiceId, caption } = body;
  if (!accountId || !to || !invoiceId) {
    return NextResponse.json({ error: 'accountId, to, and invoiceId are required.' }, { status: 400 });
  }

  const db = adminDb();
  const [accountSnap, invoiceSnap] = await Promise.all([
    db.doc(`whatsapp_accounts/${accountId}`).get(),
    db.doc(`invoices/${invoiceId}`).get(),
  ]);

  if (!accountSnap.exists || accountSnap.data()?.status !== 'connected') {
    return NextResponse.json({ error: 'This WhatsApp account is not connected.' }, { status: 409 });
  }
  if (!invoiceSnap.exists) {
    return NextResponse.json({ error: 'Invoice not found.' }, { status: 404 });
  }

  const account = { id: accountSnap.id, ...accountSnap.data() } as WhatsAppAccount;
  const invoice = { id: invoiceSnap.id, ...invoiceSnap.data() } as Invoice;

  const base = publicBaseUrlOrNull(req);
  const filename = `Invoice-${invoice.invoiceNumber}.pdf`;
  const text = caption?.trim() || `Hi ${invoice.billingName || ''}, please find your invoice *${invoice.invoiceNumber}* attached.`.trim();

  try {
    if (account.provider === 'twilio' || account.provider === 'meta_cloud') {
      if (!base) {
        return NextResponse.json(
          { error: 'No public URL configured. Set WHATSAPP_PUBLIC_BASE_URL.' },
          { status: 500 }
        );
      }
      const { token, expiresAt } = createInvoiceLink(invoiceId);
      const mediaUrl = `${base}/api/invoices/${invoiceId}/file?token=${token}&exp=${expiresAt}`;
      const media = { url: mediaUrl, filename };
      if (account.provider === 'twilio') {
        const statusCallbackUrl = `${base}/api/webhooks/whatsapp/twilio/status`;
        await sendViaTwilio(account, to, text, statusCallbackUrl, media);
      } else {
        await sendViaMeta(account, to, text, media);
      }
    } else {
      const { base64 } = await generateInvoicePdf(invoice);
      // Always build the signed URL — bridge uses it to fetch the file
      // directly (avoids large base64 through puppeteer IPC). Fall back to
      // an internal localhost URL when no public base is configured.
      const effectiveBase = base || process.env.NEXT_PUBLIC_APP_URL || 'https://unfoldmaps-crm.vercel.app';
      const { token, expiresAt } = createInvoiceLink(invoiceId);
      const mediaUrl = `${effectiveBase}/api/invoices/${invoiceId}/file?token=${token}&exp=${expiresAt}`;
      await bridgeSendMediaMessage(account.id, to, {
        base64,
        mimetype: 'application/pdf',
        filename,
        caption: text,
        mediaUrl,
      });
    }
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to send the invoice.' }, { status: 502 });
  }

  return NextResponse.json({ success: true });
}
