'use server';

import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { nextInvoiceNumber } from '@/lib/invoice-counter';
import { deriveInvoiceStatus } from '@/lib/invoice-utils';
import type { Invoice, InvoicePayment } from '@/lib/types';
import { generateInvoicePdf } from './invoice-pdf';

type CreateInvoiceInput = Omit<Invoice, 'id' | 'invoiceNumber' | 'createdAt' | 'updatedAt'>;

export async function createInvoiceAction(data: CreateInvoiceInput): Promise<{ success: boolean; invoiceId?: string; invoiceNumber?: string; error?: string }> {
  try {
    const invoiceNumber = await nextInvoiceNumber();
    const ref = adminDb().collection('invoices').doc();
    const now = FieldValue.serverTimestamp();
    const status = deriveInvoiceStatus({ ...data, status: data.status || 'draft' });
    await ref.set({
      ...data,
      id: ref.id,
      invoiceNumber,
      status,
      createdAt: now,
      updatedAt: now,
    });
    return { success: true, invoiceId: ref.id, invoiceNumber };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to create invoice' };
  }
}

export async function updateInvoiceAction(invoiceId: string, data: Partial<Invoice>): Promise<{ success: boolean; error?: string }> {
  try {
    const status = deriveInvoiceStatus({ ...data });
    await adminDb().doc(`invoices/${invoiceId}`).update({
      ...data,
      status,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to update invoice' };
  }
}

export async function deleteInvoiceAction(invoiceId: string): Promise<{ success: boolean; error?: string }> {
  try {
    await adminDb().doc(`invoices/${invoiceId}`).delete();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to delete invoice' };
  }
}

export async function addInvoicePaymentAction(
  invoiceId: string,
  payment: Omit<InvoicePayment, 'id' | 'recordedAt'>,
): Promise<{ success: boolean; error?: string }> {
  try {
    const ref = adminDb().doc(`invoices/${invoiceId}`);
    const snap = await ref.get();
    if (!snap.exists) return { success: false, error: 'Invoice not found' };
    const invoice = snap.data() as Invoice;

    const newPayment: InvoicePayment = {
      ...payment,
      id: adminDb().collection('_').doc().id,
      recordedAt: Timestamp.now(),
    };

    const payments = [...(invoice.payments ?? []), newPayment];
    const amountPaid = payments.reduce((s, p) => s + p.amount, 0);
    const amountDue = Math.max(0, invoice.total - amountPaid);
    const updatedInvoice = { ...invoice, payments, amountPaid, amountDue };
    const status = deriveInvoiceStatus(updatedInvoice);

    await ref.update({
      payments,
      amountPaid,
      amountDue,
      status,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to record payment' };
  }
}

export async function downloadInvoicePdfAction(invoiceId: string): Promise<{ success: boolean; base64?: string; filename?: string; error?: string }> {
  try {
    const snap = await adminDb().doc(`invoices/${invoiceId}`).get();
    if (!snap.exists) return { success: false, error: 'Invoice not found' };
    const invoice = { id: snap.id, ...snap.data() } as Invoice;
    const { base64, filename } = await generateInvoicePdf(invoice);
    return { success: true, base64, filename };
  } catch (err: any) {
    console.error('[PDF] generateInvoicePdf error:', err);
    const msg = (err?.message || 'Failed to generate PDF') + (err?.stack ? '\n' + err.stack.slice(0, 500) : '');
    return { success: false, error: msg };
  }
}

export async function markInvoiceSentAction(invoiceId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const ref = adminDb().doc(`invoices/${invoiceId}`);
    const snap = await ref.get();
    if (!snap.exists) return { success: false, error: 'Invoice not found' };
    const invoice = snap.data() as Invoice;
    if (invoice.status === 'draft') {
      await ref.update({ status: 'sent', updatedAt: FieldValue.serverTimestamp() });
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to mark as sent' };
  }
}

export async function cancelInvoiceAction(invoiceId: string): Promise<{ success: boolean; error?: string }> {
  try {
    await adminDb().doc(`invoices/${invoiceId}`).update({
      status: 'cancelled',
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to cancel invoice' };
  }
}
