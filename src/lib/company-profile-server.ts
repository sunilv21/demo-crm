// Server-only helper — fetches the default company profile from Firestore.
// Falls back to the hardcoded COMPANY constant if no profile is set.
import { adminDb } from './firebase-admin';
import { COMPANY } from './company';
import type { BankAccount } from './types';

export interface CompanyIdentityResolved {
  name: string;
  address: string;
  phones: string[];
  email: string;
  web: string;
  logoUrl?: string | null;
  gstin?: string;
  upiId?: string;
  bankAccountName?: string;
  bankName?: string;
  bankAccount?: string;
  bankIfsc?: string;
  bankBranch?: string;
  bankAccounts?: BankAccount[];
}

function mapProfile(d: FirebaseFirestore.DocumentData, fallback: typeof COMPANY): CompanyIdentityResolved {
  return {
    name: d.name || fallback.name,
    address: d.address || fallback.address,
    phones: d.phone ? [d.phone] : fallback.phones,
    email: d.email || fallback.email,
    web: d.website || fallback.web,
    logoUrl: d.logoUrl ?? null,
    gstin: d.gstin || undefined,
    upiId: d.upiId || undefined,
    bankAccountName: d.bankAccountName || undefined,
    bankName: d.bankName || undefined,
    bankAccount: d.bankAccount || undefined,
    bankIfsc: d.bankIfsc || undefined,
    bankBranch: d.bankBranch || undefined,
    bankAccounts: d.bankAccounts || [],
  };
}

export async function getDefaultCompanyProfile(): Promise<CompanyIdentityResolved> {
  try {
    const db = adminDb();
    const snap = await db.collection('company_profiles').where('isDefault', '==', true).limit(1).get();
    if (!snap.empty) return mapProfile(snap.docs[0].data(), COMPANY);
    const all = await db.collection('company_profiles').limit(1).get();
    if (!all.empty) return mapProfile(all.docs[0].data(), COMPANY);
  } catch {
    // Fall through to static fallback
  }
  return { ...COMPANY };
}
