'use client';

import { useMemo } from 'react';
import { collection, query, where, limit } from 'firebase/firestore';
import { useCollection, useFirestore, useMemoFirebase } from '@/firebase';
import { COMPANY } from '@/lib/company';

export interface CompanyProfileData {
  name: string;
  address: string;
  phones: string[];
  email: string;
  web: string;
  logoUrl?: string | null;
}

export function useDefaultCompanyProfile(): CompanyProfileData {
  const firestore = useFirestore();

  const q = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'company_profiles'), where('isDefault', '==', true), limit(1));
  }, [firestore]);

  const { data } = useCollection<any>(q);

  return useMemo(() => {
    const p = data?.[0];
    if (!p) return { ...COMPANY };
    return {
      name: p.name || COMPANY.name,
      address: p.address || COMPANY.address,
      phones: p.phone ? [p.phone] : COMPANY.phones,
      email: p.email || COMPANY.email,
      web: p.website || COMPANY.web,
      logoUrl: p.logoUrl ?? null,
    };
  }, [data]);
}
