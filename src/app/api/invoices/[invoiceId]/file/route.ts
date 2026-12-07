import { NextRequest, NextResponse } from 'next/server';
import { verifyInvoiceLink } from '@/lib/invoice-link';
import { generateInvoicePdf } from '@/app/actions/invoice-pdf';
import { adminDb } from '@/lib/firebase-admin';
import type { Invoice } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: Promise<{ invoiceId: string }> }) {
  const { invoiceId } = await params;
  const { searchParams } = req.nextUrl;

  if (!verifyInvoiceLink(invoiceId, searchParams.get('token'), searchParams.get('exp'))) {
    return NextResponse.json({ error: 'This invoice link is invalid or has expired.' }, { status: 403 });
  }

  const snap = await adminDb().doc(`invoices/${invoiceId}`).get();
  if (!snap.exists) return NextResponse.json({ error: 'Invoice not found.' }, { status: 404 });

  const invoice = { id: snap.id, ...snap.data() } as Invoice;
  const { base64, filename } = await generateInvoicePdf(invoice);

  return new NextResponse(Buffer.from(base64, 'base64'), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, max-age=0, no-store',
    },
  });
}
