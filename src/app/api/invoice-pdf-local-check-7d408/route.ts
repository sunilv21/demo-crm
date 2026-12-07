import { generateInvoicePdf } from '@/app/actions/invoice-pdf';
import type { Invoice } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const invoice = {
    invoiceNumber: 'TEST-001',
    companyName: 'Test Company',
    billingName: 'Test Customer',
    items: [{ description: 'Service', qty: 1, unitPrice: 1000, gstRate: 18, cgst: 90, sgst: 90, amount: 1180 }],
    subtotal: 1000,
    discountAmount: 0,
    taxableAmount: 1000,
    totalCgst: 90,
    totalSgst: 90,
    total: 1180,
    amountPaid: 0,
    amountDue: 1180,
    upiId: new URL(request.url).searchParams.has('upi') ? 'sample@upi' : undefined,
  } as Invoice;
  try {
    const { base64, filename } = await generateInvoicePdf(invoice);
    return new Response(new Uint8Array(Buffer.from(base64, 'base64')), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="' + filename + '"' },
    });
  } catch (error) {
    console.error(error);
    return new Response(String(error), { status: 500 });
  }
}