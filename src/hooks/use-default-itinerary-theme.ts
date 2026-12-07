'use client';

import { useState, useEffect } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { useFirestore } from '@/firebase';
import { DEFAULT_ITINERARY_THEME, type OFTheme } from '@/app/(app)/itinerary-builder/other-format-types';

export function useDefaultItineraryTheme(): OFTheme {
  const firestore = useFirestore();
  const [theme, setTheme] = useState<OFTheme>({ ...DEFAULT_ITINERARY_THEME });

  useEffect(() => {
    if (!firestore) return;
    getDoc(doc(firestore, 'settings/itinerary_theme')).then((snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as Partial<OFTheme>;
      setTheme({
        primary: data.primary || DEFAULT_ITINERARY_THEME.primary,
        accent: data.accent || DEFAULT_ITINERARY_THEME.accent,
        dark: data.dark || DEFAULT_ITINERARY_THEME.dark,
      });
    });
  }, [firestore]);

  return theme;
}
