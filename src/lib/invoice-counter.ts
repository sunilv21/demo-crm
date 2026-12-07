import { adminDb } from '@/lib/firebase-admin';

export async function nextInvoiceNumber(): Promise<string> {
  const year = new Date().getFullYear();
  const ref = adminDb().doc('settings/invoice_counter');
  let num = 1;
  await adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.data() ?? {};
    if (!snap.exists || data.year !== year) {
      num = 1;
      tx.set(ref, { year, lastNumber: 1 });
    } else {
      num = (data.lastNumber ?? 0) + 1;
      tx.update(ref, { lastNumber: num });
    }
  });
  return `INV-${year}-${String(num).padStart(3, '0')}`;
}
