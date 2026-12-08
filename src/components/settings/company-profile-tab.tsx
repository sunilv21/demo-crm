'use client';

import { useState, useRef } from 'react';
import Image from 'next/image';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  collection, doc, setDoc, deleteDoc, updateDoc,
  serverTimestamp, writeBatch,
} from 'firebase/firestore';
import { useCollection, useFirestore, useMemoFirebase, useUser } from '@/firebase';
import { uploadToMediaLibrary } from '@/lib/cloudinary-upload';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from '@/components/ui/form';
import { Loader2, Upload, Building2, X, PlusCircle, Pencil, Trash2, Star, Mail, Phone, Globe, MapPin, Hash, Wallet, Landmark, Images } from 'lucide-react';
import { MediaLibraryPicker } from '@/components/media/media-library-picker';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

const schema = z.object({
  name:         z.string().min(1, 'Company name is required'),
  email:        z.string().email('Invalid email').or(z.literal('')),
  phone:        z.string().max(50).optional().or(z.literal('')),
  address:      z.string().max(500).optional().or(z.literal('')),
  website:      z.string().url('Invalid URL').or(z.literal('')),
  gstin:        z.string().max(15).optional().or(z.literal('')),
  defaultNotes:          z.string().max(1000).optional().or(z.literal('')),
  defaultTerms:          z.string().max(1000).optional().or(z.literal('')),
  authorizedSignatory:   z.string().max(100).optional().or(z.literal('')),
});
type FormValues = z.infer<typeof schema>;

interface BankAccountEntry {
  id: string;
  label: string;
  accountName: string;
  bankName: string;
  accountNumber: string;
  ifsc: string;
  branch?: string;
  upiId?: string;
}

interface CompanyProfile {
  id: string;
  name?: string;
  email?: string;
  phone?: string;
  address?: string;
  website?: string;
  gstin?: string;
  bankAccounts?: BankAccountEntry[];
  defaultNotes?: string;
  defaultTerms?: string;
  authorizedSignatory?: string;
  signatureUrl?: string | null;
  logoUrl?: string | null;
  isDefault?: boolean;
  createdAt?: any;
}

export function CompanyProfileTab() {
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();

  const [dialogOpen, setDialogOpen]     = useState(false);
  const [editing, setEditing]           = useState<CompanyProfile | null>(null);
  const [isSaving, setIsSaving]         = useState(false);
  const [isUploading, setIsUploading]   = useState(false);
  const [logoUrl, setLogoUrl]           = useState<string | null>(null);
  const [deletingId, setDeletingId]     = useState<string | null>(null);
  const [defaultingId, setDefaultingId] = useState<string | null>(null);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const profilesQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return collection(firestore, 'company_profiles');
  }, [firestore]);
  const { data: profiles, isLoading } = useCollection<CompanyProfile>(profilesQuery);

  const list = (profiles || []).sort((a, b) => {
    if (a.isDefault) return -1;
    if (b.isDefault) return 1;
    return 0;
  });

  const emptyForm = { name: '', email: '', phone: '', address: '', website: '', gstin: '', defaultNotes: '', defaultTerms: '', authorizedSignatory: '' };
  const [signatureUrl, setSignatureUrl] = useState<string | null>(null);
  const [isUploadingSig, setIsUploadingSig] = useState(false);
  const sigInputRef = useRef<HTMLInputElement>(null);
  const [bankAccounts, setBankAccounts] = useState<BankAccountEntry[]>([]);
  const [bankDialogOpen, setBankDialogOpen] = useState(false);
  const [editingBank, setEditingBank] = useState<BankAccountEntry | null>(null);
  const [bankForm, setBankForm] = useState<Omit<BankAccountEntry, 'id'>>({ label: '', accountName: '', bankName: '', accountNumber: '', ifsc: '', branch: '', upiId: '' });

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: emptyForm,
  });

  function openNew() {
    setEditing(null);
    setLogoUrl(null);
    setSignatureUrl(null);
    setBankAccounts([]);
    form.reset(emptyForm);
    setDialogOpen(true);
  }

  function openEdit(profile: CompanyProfile) {
    setEditing(profile);
    setLogoUrl(profile.logoUrl ?? null);
    setSignatureUrl(profile.signatureUrl ?? null);
    setBankAccounts(profile.bankAccounts ?? []);
    form.reset({
      name: profile.name ?? '', email: profile.email ?? '',
      phone: profile.phone ?? '', address: profile.address ?? '',
      website: profile.website ?? '', gstin: profile.gstin ?? '',
      defaultNotes: profile.defaultNotes ?? '', defaultTerms: profile.defaultTerms ?? '',
      authorizedSignatory: profile.authorizedSignatory ?? '',
    });
    setDialogOpen(true);
  }

  function openAddBank() {
    setEditingBank(null);
    setBankForm({ label: '', accountName: '', bankName: '', accountNumber: '', ifsc: '', branch: '', upiId: '' });
    setBankDialogOpen(true);
  }

  function openEditBank(acc: BankAccountEntry) {
    setEditingBank(acc);
    setBankForm({ label: acc.label, accountName: acc.accountName, bankName: acc.bankName, accountNumber: acc.accountNumber, ifsc: acc.ifsc, branch: acc.branch ?? '', upiId: acc.upiId ?? '' });
    setBankDialogOpen(true);
  }

  function saveBankAccount() {
    if (!bankForm.accountName || !bankForm.bankName || !bankForm.accountNumber || !bankForm.ifsc) return;
    if (editingBank) {
      setBankAccounts(prev => prev.map(a => a.id === editingBank.id ? { ...editingBank, ...bankForm } : a));
    } else {
      const id = Math.random().toString(36).slice(2);
      setBankAccounts(prev => [...prev, { id, ...bankForm }]);
    }
    setBankDialogOpen(false);
  }

  function removeBank(id: string) {
    setBankAccounts(prev => prev.filter(a => a.id !== id));
  }

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !firestore || !user) return;
    setIsUploading(true);
    try {
      const result = await uploadToMediaLibrary(file, firestore, user.uid, user.displayName || user.email || user.uid, 'company');
      setLogoUrl(result.url);
    } catch (err: any) {
      toast({ title: 'Upload failed', description: err?.message, variant: 'destructive' });
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleSignatureUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !firestore || !user) return;
    setIsUploadingSig(true);
    try {
      const result = await uploadToMediaLibrary(file, firestore, user.uid, user.displayName || user.email || user.uid, 'company');
      setSignatureUrl(result.url);
    } catch (err: any) {
      toast({ title: 'Upload failed', description: err?.message, variant: 'destructive' });
    } finally {
      setIsUploadingSig(false);
      if (sigInputRef.current) sigInputRef.current.value = '';
    }
  }

  async function onSubmit(values: FormValues) {
    if (!firestore) return;
    setIsSaving(true);
    try {
      const isFirst = list.length === 0 && !editing;
      if (editing) {
        await updateDoc(doc(firestore, 'company_profiles', editing.id), {
          ...values, logoUrl: logoUrl ?? null, signatureUrl: signatureUrl ?? null, bankAccounts, updatedAt: serverTimestamp(),
        });
        toast({ title: 'Profile updated' });
      } else {
        const newRef = doc(collection(firestore, 'company_profiles'));
        await setDoc(newRef, {
          ...values, logoUrl: logoUrl ?? null, signatureUrl: signatureUrl ?? null, bankAccounts,
          isDefault: isFirst,
          createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        });
        toast({ title: 'Profile created' });
      }
      setDialogOpen(false);
    } catch (err: any) {
      toast({ title: 'Save failed', description: err?.message, variant: 'destructive' });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleSetDefault(profile: CompanyProfile) {
    if (!firestore) return;
    setDefaultingId(profile.id);
    try {
      const batch = writeBatch(firestore);
      (profiles || []).forEach((p) => {
        batch.update(doc(firestore, 'company_profiles', p.id), { isDefault: p.id === profile.id });
      });
      await batch.commit();
      toast({ title: `"${profile.name}" set as default` });
    } catch (err: any) {
      toast({ title: 'Failed', description: err?.message, variant: 'destructive' });
    } finally {
      setDefaultingId(null);
    }
  }

  async function handleDelete(profile: CompanyProfile) {
    if (!firestore) return;
    if (!confirm(`Delete profile "${profile.name}"?`)) return;
    setDeletingId(profile.id);
    try {
      await deleteDoc(doc(firestore, 'company_profiles', profile.id));
      if (profile.isDefault) {
        const remaining = (profiles || []).filter((p) => p.id !== profile.id);
        if (remaining.length > 0) {
          await updateDoc(doc(firestore, 'company_profiles', remaining[0].id), { isDefault: true });
        }
      }
      toast({ title: 'Profile deleted' });
    } catch (err: any) {
      toast({ title: 'Delete failed', description: err?.message, variant: 'destructive' });
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">

      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-base font-semibold">Company Profiles</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Multiple identities for letterheads, itineraries and documents. The default is used automatically.
          </p>
        </div>
        <Button onClick={openNew}>
          <PlusCircle className="mr-2 h-4 w-4" />
          New Profile
        </Button>
      </div>

      {/* Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="rounded-xl border overflow-hidden animate-pulse">
              <div className="h-28 bg-muted" />
              <div className="p-4 space-y-2">
                <div className="h-4 w-32 rounded bg-muted" />
                <div className="h-3 w-24 rounded bg-muted" />
                <div className="h-3 w-28 rounded bg-muted" />
              </div>
            </div>
          ))}
        </div>
      ) : list.length === 0 ? (
        <div
          className="flex flex-col items-center justify-center py-24 rounded-xl border-2 border-dashed bg-muted/10 text-center cursor-pointer hover:bg-muted/20 transition-colors"
          onClick={openNew}
        >
          <Building2 className="h-12 w-12 mb-4 text-muted-foreground/40" />
          <p className="text-sm font-medium text-muted-foreground">No company profiles yet</p>
          <p className="text-xs mt-1 text-muted-foreground/70">Click to create your first profile</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {list.map((profile) => (
            <div
              key={profile.id}
              className={cn(
                'group relative rounded-xl border overflow-hidden bg-card shadow-sm transition-shadow hover:shadow-md',
                profile.isDefault && 'ring-2 ring-primary'
              )}
            >
              {/* Logo banner */}
              <div className="relative h-32 bg-gradient-to-br from-muted to-muted/50 flex items-center justify-center">
                {profile.logoUrl ? (
                  <div className="relative h-20 w-48">
                    <Image
                      src={profile.logoUrl}
                      alt={profile.name || 'Logo'}
                      fill
                      className="object-contain"
                    />
                  </div>
                ) : (
                  <Building2 className="h-10 w-10 text-muted-foreground/30" />
                )}
                {/* Default star badge */}
                {profile.isDefault && (
                  <div className="absolute top-2.5 right-2.5 flex items-center gap-1 rounded-full bg-amber-100 border border-amber-200 px-2 py-0.5">
                    <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                    <span className="text-[10px] font-semibold text-amber-700">Default</span>
                  </div>
                )}
                {/* Quick-edit button on hover */}
                <button
                  type="button"
                  onClick={() => openEdit(profile)}
                  className="absolute top-2.5 left-2.5 opacity-0 group-hover:opacity-100 transition-opacity rounded-lg bg-black/50 px-2 py-1 text-[11px] text-white flex items-center gap-1"
                >
                  <Pencil className="h-3 w-3" /> Edit
                </button>
              </div>

              {/* Info */}
              <div className="p-4 space-y-3">
                <p className="font-semibold text-sm truncate">{profile.name || '—'}</p>

                <div className="space-y-1">
                  {profile.phone && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Phone className="h-3 w-3 shrink-0" />
                      <span className="truncate">{profile.phone}</span>
                    </div>
                  )}
                  {profile.email && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Mail className="h-3 w-3 shrink-0" />
                      <span className="truncate">{profile.email}</span>
                    </div>
                  )}
                  {profile.website && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Globe className="h-3 w-3 shrink-0" />
                      <span className="truncate">{profile.website}</span>
                    </div>
                  )}
                  {profile.address && (
                    <div className="flex items-start gap-2 text-xs text-muted-foreground">
                      <MapPin className="h-3 w-3 shrink-0 mt-0.5" />
                      <span className="line-clamp-2">{profile.address}</span>
                    </div>
                  )}
                  {profile.gstin && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Hash className="h-3 w-3 shrink-0" />
                      <span className="font-mono truncate">{profile.gstin}</span>
                    </div>
                  )}
                  {profile.upiId && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Wallet className="h-3 w-3 shrink-0" />
                      <span className="font-mono truncate">{profile.upiId}</span>
                    </div>
                  )}
                  {profile.bankName && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Landmark className="h-3 w-3 shrink-0" />
                      <span className="truncate">{profile.bankName}{profile.bankIfsc ? ` · ${profile.bankIfsc}` : ''}</span>
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="flex items-center gap-1 pt-2 border-t">
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => openEdit(profile)}>
                    <Pencil className="h-3 w-3 mr-1" /> Edit
                  </Button>
                  {!profile.isDefault && (
                    <Button
                      size="sm" variant="ghost"
                      className="h-7 px-2 text-xs text-amber-600 hover:text-amber-700"
                      disabled={defaultingId === profile.id}
                      onClick={() => handleSetDefault(profile)}
                    >
                      {defaultingId === profile.id
                        ? <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                        : <Star className="h-3 w-3 mr-1" />}
                      Set Default
                    </Button>
                  )}
                  <Button
                    size="sm" variant="ghost"
                    className="h-7 w-7 p-0 text-destructive hover:text-destructive ml-auto"
                    disabled={deletingId === profile.id}
                    onClick={() => handleDelete(profile)}
                  >
                    {deletingId === profile.id
                      ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      : <Trash2 className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </div>
            </div>
          ))}

          {/* Add new card */}
          <button
            type="button"
            onClick={openNew}
            className="rounded-xl border-2 border-dashed bg-muted/10 hover:bg-muted/20 transition-colors h-full min-h-[220px] flex flex-col items-center justify-center gap-2 text-muted-foreground"
          >
            <PlusCircle className="h-8 w-8 opacity-40" />
            <span className="text-sm font-medium">Add Profile</span>
          </button>
        </div>
      )}

      {/* Media Library Picker */}
      <MediaLibraryPicker
        open={mediaPickerOpen}
        onOpenChange={setMediaPickerOpen}
        onSelect={(url) => setLogoUrl(url)}
      />

      {/* Dialog */}
      <Dialog open={dialogOpen} onOpenChange={(o) => { if (!isSaving) setDialogOpen(o); }}>
        <DialogContent className="md:max-w-4xl w-[95vw] max-h-[90vh] overflow-y-auto" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Profile' : 'New Company Profile'}</DialogTitle>
          </DialogHeader>

          {/* Logo upload */}
          <div className="flex items-center gap-4 py-2">
            <div className="relative h-20 w-20 shrink-0 rounded-lg border bg-muted flex items-center justify-center overflow-hidden">
              {logoUrl ? (
                <>
                  <Image src={logoUrl} alt="Logo" fill className="object-contain p-1" />
                  <button
                    type="button"
                    onClick={() => setLogoUrl(null)}
                    className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-destructive-foreground shadow"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </>
              ) : (
                <Building2 className="h-8 w-8 text-muted-foreground" />
              )}
            </div>
            <div className="space-y-1.5">
              <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" disabled={isUploading} onClick={() => fileInputRef.current?.click()}>
                  {isUploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                  Upload
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setMediaPickerOpen(true)}>
                  <Images className="mr-2 h-4 w-4" />
                  From Library
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">PNG, JPG or SVG · max 5 MB</p>
            </div>
          </div>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <FormField control={form.control} name="name" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Company Name *</FormLabel>
                    <FormControl><Input placeholder="e.g. Sky Visa Consultants" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="gstin" render={({ field }) => (
                  <FormItem>
                    <FormLabel>GSTIN</FormLabel>
                    <FormControl><Input placeholder="22AAAAA0000A1Z5" className="font-mono" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <FormField control={form.control} name="phone" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Phone</FormLabel>
                    <FormControl><Input placeholder="+91 98765 43210" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="email" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email</FormLabel>
                    <FormControl><Input placeholder="info@company.com" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>

              <div className="grid grid-cols-2 gap-4 items-start">
                <FormField control={form.control} name="website" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Website</FormLabel>
                    <FormControl><Input placeholder="https://www.company.com" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="address" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Address</FormLabel>
                    <FormControl><Textarea placeholder="123 Main Street, City, State - 400001" rows={2} {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>

              {/* Bank Accounts */}
              <div className="border-t pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Bank / Payment Accounts</p>
                  <Button type="button" size="sm" variant="outline" onClick={openAddBank}>
                    <PlusCircle className="h-3.5 w-3.5 mr-1.5" />Add Account
                  </Button>
                </div>
                {bankAccounts.length === 0 && (
                  <p className="text-xs text-muted-foreground">No accounts added yet.</p>
                )}
                {bankAccounts.map((acc) => (
                  <div key={acc.id} className="flex items-start justify-between rounded-lg border px-3 py-2 text-sm gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-xs truncate">{acc.label || acc.accountName}</p>
                      <p className="text-xs text-muted-foreground truncate">{acc.bankName} · {acc.accountNumber}</p>
                      {acc.upiId && <p className="text-xs text-muted-foreground font-mono truncate">{acc.upiId}</p>}
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={() => openEditBank(acc)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => removeBank(acc.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="border-t pt-4 space-y-4">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Default Invoice Content</p>

                {/* Terms — bullet-point helper */}
                <FormField control={form.control} name="defaultTerms" render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center justify-between mb-1">
                      <FormLabel className="mb-0">Default Terms & Conditions</FormLabel>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          const el = document.getElementById('cp-defaultTerms') as HTMLTextAreaElement | null;
                          if (!el) { field.onChange((field.value || '') + (field.value ? '\n• ' : '• ')); return; }
                          const start = el.selectionStart ?? (field.value || '').length;
                          const val = field.value || '';
                          const before = val.slice(0, start);
                          const after = val.slice(start);
                          const insert = before.length === 0 || before.endsWith('\n') ? '• ' : '\n• ';
                          const next = before + insert + after;
                          field.onChange(next);
                          requestAnimationFrame(() => {
                            el.focus();
                            el.setSelectionRange(start + insert.length, start + insert.length);
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded border border-dashed border-muted-foreground/40 bg-muted/30 px-2 py-0.5 text-[11px] text-muted-foreground hover:border-primary hover:text-primary transition-colors"
                      >
                        + Add point
                      </button>
                    </div>
                    <FormControl>
                      <Textarea
                        id="cp-defaultTerms"
                        placeholder={'• Payment due within 30 days\n• All prices in INR\n• GST as applicable'}
                        rows={4}
                        className="font-[inherit] text-sm"
                        {...field}
                      />
                    </FormControl>
                    {field.value && (
                      <div className="mt-1.5 rounded-md border bg-muted/30 px-3 py-2">
                        <p className="text-[10px] text-muted-foreground mb-1 font-medium">Preview on invoice:</p>
                        {field.value.split('\n').filter(Boolean).map((line, i) => (
                          <p key={i} className="text-xs text-foreground leading-5">{line}</p>
                        ))}
                      </div>
                    )}
                    <FormMessage />
                  </FormItem>
                )} />

                <FormField control={form.control} name="defaultNotes" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Default Notes</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="e.g. Thank you for your business! For queries contact us at info@company.com"
                        rows={3}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>

              {/* Authorised Signatory */}
              <div className="border-t pt-4 space-y-3">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Authorised Signatory</p>
                <FormField control={form.control} name="authorizedSignatory" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Signatory Name</FormLabel>
                    <FormControl><Input placeholder="e.g. Ramesh Kumar (Director)" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <div className="space-y-1.5">
                  <p className="text-sm font-medium leading-none">Signature / Stamp Image</p>
                  <p className="text-xs text-muted-foreground">Upload a PNG/JPG of your signature or company stamp (transparent background recommended).</p>
                  <input ref={sigInputRef} type="file" accept="image/*" className="hidden" onChange={handleSignatureUpload} />
                  <div className="flex items-center gap-4">
                    {signatureUrl ? (
                      <div className="relative h-16 w-40 rounded border bg-muted/30 flex items-center justify-center overflow-hidden">
                        <Image src={signatureUrl} alt="Signature" fill className="object-contain p-1" />
                        <button
                          type="button"
                          onClick={() => setSignatureUrl(null)}
                          className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-destructive-foreground shadow"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ) : (
                      <div className="h-16 w-40 rounded border border-dashed bg-muted/10 flex items-center justify-center text-xs text-muted-foreground">
                        No image
                      </div>
                    )}
                    <Button type="button" variant="outline" size="sm" disabled={isUploadingSig} onClick={() => sigInputRef.current?.click()}>
                      {isUploadingSig ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                      Upload
                    </Button>
                  </div>
                </div>
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={isSaving || isUploading}>
                  {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {editing ? 'Save Changes' : 'Create Profile'}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Bank Account Dialog */}
      <Dialog open={bankDialogOpen} onOpenChange={setBankDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingBank ? 'Edit Account' : 'Add Bank / Payment Account'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <label className="text-xs font-medium mb-1 block">Label (display name)</label>
              <Input placeholder="e.g. HDFC Current Account" value={bankForm.label} onChange={e => setBankForm(f => ({ ...f, label: e.target.value }))} />
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">Account Holder Name *</label>
              <Input placeholder="e.g. Radsting Travel Pvt Ltd" value={bankForm.accountName} onChange={e => setBankForm(f => ({ ...f, accountName: e.target.value }))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium mb-1 block">Bank Name *</label>
                <Input placeholder="e.g. HDFC Bank" value={bankForm.bankName} onChange={e => setBankForm(f => ({ ...f, bankName: e.target.value }))} />
              </div>
              <div>
                <label className="text-xs font-medium mb-1 block">Account Number *</label>
                <Input placeholder="XXXXXXXXXXXX" className="font-mono" value={bankForm.accountNumber} onChange={e => setBankForm(f => ({ ...f, accountNumber: e.target.value }))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium mb-1 block">IFSC Code *</label>
                <Input placeholder="HDFC0001234" className="font-mono uppercase" value={bankForm.ifsc} onChange={e => setBankForm(f => ({ ...f, ifsc: e.target.value.toUpperCase() }))} />
              </div>
              <div>
                <label className="text-xs font-medium mb-1 block">Branch</label>
                <Input placeholder="e.g. Andheri West" value={bankForm.branch} onChange={e => setBankForm(f => ({ ...f, branch: e.target.value }))} />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium mb-1 block">UPI ID</label>
              <Input placeholder="yourname@upi" className="font-mono" value={bankForm.upiId} onChange={e => setBankForm(f => ({ ...f, upiId: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBankDialogOpen(false)}>Cancel</Button>
            <Button onClick={saveBankAccount} disabled={!bankForm.accountName || !bankForm.bankName || !bankForm.accountNumber || !bankForm.ifsc}>
              {editingBank ? 'Save Changes' : 'Add Account'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
