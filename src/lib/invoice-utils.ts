import type { Invoice, InvoiceLineItem } from './types';

export const GST_RATES = [0, 5, 12, 18, 28];

export function computeLineItem(
  partial: Partial<InvoiceLineItem>,
  isInterstate: boolean,
): InvoiceLineItem {
  const qty = partial.qty ?? 1;
  const unitPrice = partial.unitPrice ?? 0;
  const gstRate = partial.gstRate ?? 18;
  const amount = qty * unitPrice;
  const taxAmount = (amount * gstRate) / 100;
  return {
    description: partial.description ?? '',
    hsn: partial.hsn,
    qty,
    unitPrice,
    amount,
    gstRate,
    cgst: isInterstate ? 0 : taxAmount / 2,
    sgst: isInterstate ? 0 : taxAmount / 2,
    igst: isInterstate ? taxAmount : 0,
  };
}

export function computeInvoiceTotals(
  items: InvoiceLineItem[],
  discountType: 'flat' | 'percent' | null | undefined,
  discountValue: number | undefined,
  isInterstate: boolean,
) {
  const subtotal = items.reduce((s, i) => s + i.amount, 0);
  let discountAmount = 0;
  if (discountType === 'flat') {
    discountAmount = discountValue ?? 0;
  } else if (discountType === 'percent') {
    discountAmount = (subtotal * (discountValue ?? 0)) / 100;
  }
  const taxableAmount = Math.max(0, subtotal - discountAmount);
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  for (const item of items) {
    const ratio = subtotal > 0 ? item.amount / subtotal : 0;
    const taxable = item.amount - discountAmount * ratio;
    const tax = (taxable * item.gstRate) / 100;
    if (isInterstate) {
      totalIgst += tax;
    } else {
      totalCgst += tax / 2;
      totalSgst += tax / 2;
    }
  }
  const totalTax = totalCgst + totalSgst + totalIgst;
  const total = taxableAmount + totalTax;
  return { subtotal, discountAmount, taxableAmount, totalCgst, totalSgst, totalIgst, totalTax, total };
}

export function deriveInvoiceStatus(invoice: Partial<Invoice>): Invoice['status'] {
  if (invoice.status === 'cancelled') return 'cancelled';
  const total = invoice.total ?? 0;
  const paid = invoice.amountPaid ?? 0;
  if (paid >= total && total > 0) return 'paid';
  if (paid > 0) return 'partial';
  const due = invoice.dueDate;
  if (due && new Date(due) < new Date() && paid < total) return 'overdue';
  if (invoice.status === 'sent') return 'sent';
  return 'draft';
}

export function upiPayLink(upiId: string, name: string, amount: number): string {
  const params = new URLSearchParams({
    pa: upiId,
    pn: name,
    am: amount.toFixed(2),
    cu: 'INR',
  });
  return `upi://pay?${params.toString()}`;
}
