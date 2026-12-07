'use client';

import { useState, useEffect } from 'react';
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { useFirestore } from '@/firebase';
import { Button } from '@/components/ui/button';
import { Loader2, RotateCcw, Save } from 'lucide-react';
import { DEFAULT_ITINERARY_THEME, type OFTheme } from '@/app/(app)/itinerary-builder/other-format-types';
import { useToast } from '@/hooks/use-toast';

const THEME_DOC = 'settings/itinerary_theme';

const COLOR_FIELDS: { key: keyof OFTheme; label: string; hint: string; previewLabel: string }[] = [
  { key: 'primary', label: 'Primary Color',  hint: 'Headers, banners & section titles', previewLabel: 'Section Header' },
  { key: 'accent',  label: 'Accent Color',   hint: 'Icons, highlights & cost totals',   previewLabel: 'Highlights & Icons' },
  { key: 'dark',    label: 'Dark Color',      hint: 'Branded template backgrounds',       previewLabel: 'Dark Background' },
];

export function ItineraryThemeTab() {
  const firestore = useFirestore();
  const { toast } = useToast();

  const [theme, setTheme] = useState<OFTheme>({ ...DEFAULT_ITINERARY_THEME });
  const [saved, setSaved] = useState<OFTheme>({ ...DEFAULT_ITINERARY_THEME });
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!firestore) return;
    getDoc(doc(firestore, THEME_DOC)).then((snap) => {
      if (snap.exists()) {
        const data = snap.data() as Partial<OFTheme>;
        const loaded: OFTheme = {
          primary: data.primary || DEFAULT_ITINERARY_THEME.primary,
          accent:  data.accent  || DEFAULT_ITINERARY_THEME.accent,
          dark:    data.dark    || DEFAULT_ITINERARY_THEME.dark,
        };
        setTheme(loaded);
        setSaved(loaded);
      }
      setIsLoading(false);
    });
  }, [firestore]);

  const handleSave = async () => {
    if (!firestore) return;
    setIsSaving(true);
    try {
      await setDoc(doc(firestore, THEME_DOC), { ...theme, updatedAt: serverTimestamp() }, { merge: true });
      setSaved({ ...theme });
      toast({ title: 'Theme saved', description: 'New itineraries will use these colors by default.' });
    } catch {
      toast({ variant: 'destructive', title: 'Failed to save theme' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => setTheme({ ...DEFAULT_ITINERARY_THEME });

  const isDirty = COLOR_FIELDS.some(({ key }) => theme[key] !== saved[key]);

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {COLOR_FIELDS.map(({ key }) => (
          <div key={key} className="rounded-xl border bg-card animate-pulse">
            <div className="h-36 rounded-t-xl bg-muted" />
            <div className="p-4 space-y-2">
              <div className="h-3 w-24 rounded bg-muted" />
              <div className="h-8 w-full rounded bg-muted" />
              <div className="h-3 w-32 rounded bg-muted" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">

      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-base font-semibold">Default Itinerary Colors</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Applied to all new itineraries. Override per-itinerary from the Theme Colors panel in the builder.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleReset} disabled={isSaving}>
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
            Reset
          </Button>
          <Button size="sm" onClick={handleSave} disabled={!isDirty || isSaving}>
            {isSaving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1.5 h-3.5 w-3.5" />}
            Save Changes
          </Button>
        </div>
      </div>

      {/* Color cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {COLOR_FIELDS.map(({ key, label, hint, previewLabel }) => {
          const color = theme[key];
          const isAccent = key === 'accent';
          return (
            <div
              key={key}
              className="rounded-xl border bg-card overflow-hidden shadow-sm transition-shadow hover:shadow-md"
            >
              {/* Large color preview */}
              <div
                className="relative h-36 w-full flex items-end p-4"
                style={{ backgroundColor: color }}
              >
                {/* Show contrast check chip */}
                <span
                  className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                  style={
                    isAccent
                      ? { backgroundColor: 'rgba(0,0,0,0.25)', color: '#fff' }
                      : { backgroundColor: 'rgba(255,255,255,0.2)', color: '#fff' }
                  }
                >
                  {previewLabel}
                </span>

                {/* Unsaved dot */}
                {theme[key] !== saved[key] && (
                  <span className="absolute top-3 right-3 h-2 w-2 rounded-full bg-white shadow" />
                )}
              </div>

              {/* Controls */}
              <div className="p-4 space-y-3">
                <p className="text-sm font-medium">{label}</p>

                <div className="flex items-center gap-2">
                  {/* Native color picker styled as a large swatch button */}
                  <label className="relative cursor-pointer">
                    <div
                      className="h-9 w-9 rounded-lg border-2 border-white shadow ring-1 ring-border"
                      style={{ backgroundColor: color }}
                    />
                    <input
                      type="color"
                      value={color}
                      onChange={(e) => setTheme((t) => ({ ...t, [key]: e.target.value }))}
                      className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                    />
                  </label>

                  {/* Hex input */}
                  <input
                    type="text"
                    value={color}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (/^#[0-9a-fA-F]{0,6}$/.test(v)) {
                        setTheme((t) => ({ ...t, [key]: v }));
                      }
                    }}
                    className="h-9 flex-1 rounded-lg border border-input bg-background px-3 font-mono text-sm tracking-wider"
                    maxLength={7}
                    spellCheck={false}
                  />
                </div>

                <p className="text-xs text-muted-foreground">{hint}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Live preview strip */}
      <div className="rounded-xl border overflow-hidden">
        <div className="px-4 py-2 text-xs font-semibold text-muted-foreground bg-muted/60 uppercase tracking-wider">
          Live Preview
        </div>
        <div className="grid grid-cols-3 divide-x">
          {/* Primary */}
          <div className="flex flex-col">
            <div className="h-3" style={{ backgroundColor: theme.primary }} />
            <div className="p-4 space-y-2">
              <div className="h-5 rounded" style={{ backgroundColor: theme.primary, opacity: 0.15 }} />
              <div
                className="h-px w-3/4 rounded"
                style={{ backgroundColor: theme.primary, opacity: 0.4 }}
              />
              <p className="text-xs font-semibold" style={{ color: theme.primary }}>Primary</p>
              <p className="text-[10px] text-muted-foreground">Headers & banners</p>
            </div>
          </div>
          {/* Accent */}
          <div className="flex flex-col">
            <div className="h-3" style={{ backgroundColor: theme.accent }} />
            <div className="p-4 space-y-2">
              <div className="flex items-center gap-1.5">
                <div className="h-4 w-4 rounded-full" style={{ backgroundColor: theme.accent }} />
                <div className="h-2 flex-1 rounded" style={{ backgroundColor: theme.accent, opacity: 0.2 }} />
              </div>
              <div className="h-px w-3/4 rounded" style={{ backgroundColor: theme.accent, opacity: 0.4 }} />
              <p className="text-xs font-semibold" style={{ color: theme.accent }}>Accent</p>
              <p className="text-[10px] text-muted-foreground">Icons & highlights</p>
            </div>
          </div>
          {/* Dark */}
          <div className="flex flex-col">
            <div className="h-3" style={{ backgroundColor: theme.dark }} />
            <div className="p-4 space-y-2">
              <div
                className="h-5 rounded flex items-center justify-center"
                style={{ backgroundColor: theme.dark }}
              >
                <div className="h-1.5 w-8 rounded" style={{ backgroundColor: 'rgba(255,255,255,0.3)' }} />
              </div>
              <div className="h-px w-3/4 rounded" style={{ backgroundColor: theme.dark, opacity: 0.4 }} />
              <p className="text-xs font-semibold" style={{ color: theme.dark }}>Dark</p>
              <p className="text-[10px] text-muted-foreground">Branded backgrounds</p>
            </div>
          </div>
        </div>
      </div>

    </div>
  );
}
