import { adminDb } from '@/lib/firebase-admin';
import type { Invoice } from '@/lib/types';
import { notFound } from 'next/navigation';
import { format } from 'date-fns';
import QRCode from 'qrcode';
import { upiPayLink } from '@/lib/invoice-utils';
import Image from 'next/image';
import type { Viewport } from 'next';

// Force a fixed viewport so mobile browsers zoom-to-fit rather than reflow text.
export const viewport: Viewport = {
  width: '675',
  initialScale: 1,
};

function fmt(iso?: string | null) {
  if (!iso) return '-';
  try { return format(new Date(iso), 'dd MMM yyyy'); } catch { return iso; }
}

function fmtINR(n: number) {
  return '₹' + new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0);
}

const STATUS_COLOR: Record<string, { bg: string; text: string }> = {
  draft:     { bg: '#F3F4F6', text: '#4B5563' },
  sent:      { bg: '#DBEAFE', text: '#1D4ED8' },
  partial:   { bg: '#FEF3C7', text: '#B45309' },
  paid:      { bg: '#DCFCE7', text: '#15803D' },
  overdue:   { bg: '#FEE2E2', text: '#B91C1C' },
  cancelled: { bg: '#F3F4F6', text: '#9CA3AF' },
};

export default async function PublicInvoicePage({ params }: { params: Promise<{ invoiceId: string }> }) {
  const { invoiceId } = await params;
  const snap = await adminDb().doc(`invoices/${invoiceId}`).get();
  if (!snap.exists) notFound();

  const invoice = { id: snap.id, ...snap.data() } as Invoice;
  const isInterstate = invoice.isInterstate;
  const status = STATUS_COLOR[invoice.status] || STATUS_COLOR.draft;

  // Generate QR code
  let qrDataUri: string | undefined;
  if (invoice.upiId && invoice.amountDue > 0) {
    try {
      const link = upiPayLink(invoice.upiId, invoice.companyName, invoice.amountDue);
      qrDataUri = await QRCode.toDataURL(link, { width: 180, margin: 1 });
    } catch {}
  }

  return (
    <div className="min-h-screen bg-gray-100 py-8 px-4 print:bg-white print:p-0">
      <div className="w-[675px] mx-auto bg-white shadow-xl rounded-lg overflow-hidden print:shadow-none">

        {/* ── Header ── */}
        <div className="px-10 pt-8 pb-4">
          <div className="flex items-start justify-between gap-4">
            {/* Logo + Company */}
            <div className="flex items-start gap-4">
              {invoice.companyLogoUrl && (
                <Image src={invoice.companyLogoUrl} alt="logo" width={80} height={80} className="object-contain" unoptimized />
              )}
              <div>
                <h1 className="text-2xl font-bold text-[#2563EB] leading-tight">{invoice.companyName}</h1>
                {invoice.companyAddress && <p className="text-xs text-gray-500 mt-0.5">{invoice.companyAddress}</p>}
                <div className="flex flex-wrap gap-x-4 mt-1">
                  {invoice.companyPhone && <p className="text-xs text-gray-500"><span className="font-semibold text-gray-700">Mobile: </span>{invoice.companyPhone}</p>}
                  {invoice.companyGstin && <p className="text-xs text-gray-500"><span className="font-semibold text-gray-700">GSTIN: </span>{invoice.companyGstin}</p>}
                  {invoice.companyEmail && <p className="text-xs text-gray-500"><span className="font-semibold text-gray-700">Email: </span>{invoice.companyEmail}</p>}
                </div>
              </div>
            </div>
            {/* TAX INVOICE badge */}
            <div className="border-2 border-[#2563EB] px-4 py-1.5 rounded shrink-0">
              <p className="text-[#2563EB] font-bold text-sm tracking-wide">TAX INVOICE</p>
            </div>
          </div>
          {/* Gold rule */}
          <div className="border-b-2 border-[#F49E09] mt-4" />
        </div>

        {/* ── Invoice Meta ── */}
        <div className="mx-10 mb-4 bg-blue-50 border-l-4 border-[#2563EB] rounded px-4 py-3 flex gap-6">
          {[
            ['Invoice No.', invoice.invoiceNumber],
            ['Issue Date',  fmt(invoice.issueDate)],
            ['Due Date',    fmt(invoice.dueDate)],
            ['Currency',    invoice.currency || 'INR'],
          ].map(([l, v]) => (
            <div key={l} className="flex-1">
              <p className="text-[10px] font-semibold text-gray-500 uppercase mb-0.5">{l}</p>
              <p className="text-sm font-bold text-gray-800">{v}</p>
            </div>
          ))}
          <div className="shrink-0">
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full" style={{ backgroundColor: status.bg, color: status.text }}>
              {invoice.status.charAt(0).toUpperCase() + invoice.status.slice(1)}
            </span>
          </div>
        </div>

        {/* ── Bill From / To ── */}
        <div className="mx-10 mb-5 grid grid-cols-2 gap-4">
          {[
            { label: 'Bill From', name: invoice.companyName, address: invoice.companyAddress, phone: invoice.companyPhone, email: invoice.companyEmail, gstin: invoice.companyGstin },
            { label: 'Bill To',   name: invoice.billingName,  address: invoice.billingAddress,  phone: invoice.billingPhone,  email: invoice.billingEmail,  gstin: invoice.billingGstin },
          ].map(({ label, name, address, phone, email, gstin }) => (
            <div key={label}>
              <p className="text-[10px] font-bold text-[#2563EB] uppercase mb-1">{label}</p>
              <p className="text-sm font-bold text-gray-800">{name}</p>
              {address && <p className="text-xs text-gray-500 mt-0.5">{address}</p>}
              {phone   && <p className="text-xs text-gray-500">Ph: {phone}</p>}
              {email   && <p className="text-xs text-gray-500">{email}</p>}
              {gstin   && <p className="text-xs text-gray-500">GSTIN: {gstin}</p>}
            </div>
          ))}
        </div>

        {/* ── Items Table ── */}
        <div className="mx-10 mb-5">
          <div className="bg-[#2563EB] text-white text-xs font-semibold grid px-3 py-2 rounded-t" style={{ gridTemplateColumns: '20px 1fr 55px 35px 65px 40px 60px 65px' }}>
            <span>#</span>
            <span>Description</span>
            <span>HSN/SAC</span>
            <span className="text-right">Qty</span>
            <span className="text-right">Unit Price</span>
            <span className="text-right">GST%</span>
            <span className="text-right">Tax</span>
            <span className="text-right">Amount</span>
          </div>
          {invoice.items.map((item, i) => {
            const tax = isInterstate ? item.igst : item.cgst + item.sgst;
            return (
              <div key={i} className={`grid px-3 py-2 text-xs border-b border-gray-100 ${i % 2 === 1 ? 'bg-blue-50/40' : ''}`} style={{ gridTemplateColumns: '20px 1fr 55px 35px 65px 40px 60px 65px' }}>
                <span className="text-gray-500">{i + 1}</span>
                <span className="text-gray-800">{item.description}</span>
                <span className="text-gray-500">{item.hsn || '-'}</span>
                <span className="text-right text-gray-600">{item.qty}</span>
                <span className="text-right text-gray-600">{fmtINR(item.unitPrice)}</span>
                <span className="text-right text-gray-600">{item.gstRate}%</span>
                <span className="text-right text-gray-600">{fmtINR(tax)}</span>
                <span className="text-right font-medium text-gray-800">{fmtINR(item.amount)}</span>
              </div>
            );
          })}
        </div>

        {/* ── QR + Bank + Totals ── */}
        <div className="mx-10 mb-6 flex gap-6 items-start">

          {/* QR + Bank */}
          <div className="flex gap-4 flex-1 items-start">
            {qrDataUri && (
              <div className="text-center shrink-0">
                <img src={qrDataUri} alt="UPI QR" width={90} height={90} className="rounded border border-gray-100" />
                <p className="text-[10px] text-gray-500 mt-1">Amount Due</p>
                <p className="text-xs font-bold text-[#2563EB]">{fmtINR(invoice.amountDue)}</p>
              </div>
            )}
            {(invoice.bankName || invoice.bankAccount) && (
              <div className="text-xs space-y-1.5">
                <p className="text-[10px] font-bold text-[#2563EB] uppercase mb-1">Bank Details</p>
                {invoice.upiId && qrDataUri && (
                  <div className="flex gap-2"><span className="font-semibold text-gray-600 w-20">Pay via UPI:</span><span className="font-mono text-gray-700">{invoice.upiId}</span></div>
                )}
                {[
                  invoice.bankAccountName ? ['Name',       invoice.bankAccountName] : null,
                  invoice.bankIfsc        ? ['IFSC Code',  invoice.bankIfsc] : null,
                  invoice.bankAccount     ? ['Account No', invoice.bankAccount] : null,
                  invoice.bankName        ? ['Bank',       `${invoice.bankName}${invoice.bankBranch ? ` - ${invoice.bankBranch}` : ''}`] : null,
                ].filter(Boolean).map(([l, v]) => (
                  <div key={l as string} className="flex gap-2">
                    <span className="font-semibold text-gray-600 w-20">{l}:</span>
                    <span className="font-mono text-gray-700">{v as string}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Totals */}
          <div className="w-52 text-sm space-y-1.5 shrink-0">
            {[
              ['Subtotal', fmtINR(invoice.subtotal)],
              invoice.discountAmount > 0 ? ['Discount', `- ${fmtINR(invoice.discountAmount)}`] : null,
              ['Taxable Amount', fmtINR(invoice.taxableAmount)],
              isInterstate ? ['IGST', fmtINR(invoice.totalIgst)] : null,
              !isInterstate ? ['CGST', fmtINR(invoice.totalCgst)] : null,
              !isInterstate ? ['SGST', fmtINR(invoice.totalSgst)] : null,
            ].filter(Boolean).map(([l, v]) => (
              <div key={l as string} className="flex justify-between text-gray-500 text-xs">
                <span>{l}</span><span>{v}</span>
              </div>
            ))}
            <div className="flex justify-between font-bold text-[#2563EB] border-t-2 border-[#2563EB] pt-2 mt-2">
              <span>TOTAL</span><span>{fmtINR(invoice.total)}</span>
            </div>
            <div className="flex justify-between text-xs text-green-600">
              <span>Amount Paid</span><span>{fmtINR(invoice.amountPaid)}</span>
            </div>
            <div className="flex justify-between text-sm font-bold">
              <span>Amount Due</span>
              <span className={invoice.amountDue > 0 ? 'text-red-600' : 'text-green-600'}>{fmtINR(invoice.amountDue)}</span>
            </div>
          </div>
        </div>

        {/* ── Authorised Signatory ── */}
        <div className="mx-10 mb-6 flex justify-end">
          <div className="w-44 text-center">
            {invoice.signatureUrl && (
              <img src={invoice.signatureUrl} alt="Signature" className="h-12 mx-auto object-contain mb-1" />
            )}
            <div className="border-b border-gray-700 mb-1.5" />
            <p className="text-xs font-bold text-gray-700 uppercase">Authorised Signatory</p>
            {invoice.authorizedSignatory && (
              <p className="text-xs font-medium text-gray-700 mt-0.5">{invoice.authorizedSignatory}</p>
            )}
            <p className="text-xs text-gray-500 mt-0.5">{invoice.companyName}</p>
          </div>
        </div>

        {/* ── Terms / Notes ── */}
        {(invoice.terms || invoice.notes) && (
          <div className="mx-10 mb-6 space-y-3 text-xs">
            {invoice.terms && (
              <div>
                <p className="font-bold text-gray-600 uppercase text-[10px] mb-1">Terms & Conditions</p>
                <ol className="list-decimal list-inside space-y-0.5 text-gray-500 leading-relaxed">
                  {invoice.terms.split('\n').filter((l: string) => l.trim()).map((line: string, i: number) => (
                    <li key={i}>{line.replace(/^\s*(\d+[\.\)]\s*|[•\-\*]\s*)/, '')}</li>
                  ))}
                </ol>
              </div>
            )}
            {invoice.notes && (
              <div>
                <p className="font-bold text-gray-600 uppercase text-[10px] mb-0.5">Notes</p>
                <p className="text-gray-500 leading-relaxed">{invoice.notes}</p>
              </div>
            )}
          </div>
        )}

        {/* ── Footer ── */}
        <div className="mx-10 mb-8 border-t border-gray-200 pt-3 flex justify-between text-[10px] text-gray-400">
          <span>Thank you for your business!</span>
          <span>{invoice.invoiceNumber}</span>
        </div>
      </div>
    </div>
  );
}
