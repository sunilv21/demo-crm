'use client';

import { useState, useEffect } from 'react';
import { useForm, useFieldArray, useWatch } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import {
  PlusCircle, Trash2, Loader2, ChevronsUpDown, Check, Phone,
  User, CalendarDays, Package, ChevronRight, ChevronLeft, FileText,
} from 'lucide-react';
import { cn, formatINR } from '@/lib/utils';
import { useCollection, useFirestore, useMemoFirebase, useUser } from '@/firebase';
import { addDoc, collection, query, where, orderBy, serverTimestamp } from 'firebase/firestore';
import type { Invoice, InvoiceLineItem, Client, Booking } from '@/lib/types';
import { GST_RATES, computeInvoiceTotals } from '@/lib/invoice-utils';
import { createInvoiceAction, updateInvoiceAction } from '@/app/actions/invoice-actions';
import { useToast } from '@/hooks/use-toast';
import { format } from 'date-fns';

interface LineItemRow {
  description: string;
  hsn: string;
  qty: string;
  unitPrice: string;
  gstRate: string;
}

interface FormValues {
  clientId: string;
  newClientName: string;
  bookingIds: string[];
  billingName: string;
  billingEmail: string;
  billingPhone: string;
  billingAddress: string;
  billingGstin: string;
  companyName: string;
  companyEmail: string;
  companyPhone: string;
  companyAddress: string;
  companyGstin: string;
  issueDate: string;
  dueDate: string;
  isInterstate: boolean;
  upiId: string;
  bankAccountName: string;
  bankName: string;
  bankAccount: string;
  bankIfsc: string;
  bankBranch: string;
  discountType: 'flat' | 'percent' | '';
  discountValue: string;
  notes: string;
  terms: string;
  authorizedSignatory: string;
  items: LineItemRow[];
}

interface Props {
  invoice?: Invoice;
  clientId?: string;
  bookingId?: string;
  onSuccess?: (id: string) => void;
  onCancel?: () => void;
}

function today(): string { return new Date().toISOString().slice(0, 10); }
function thirtyDaysLater(): string {
  const d = new Date(); d.setDate(d.getDate() + 30); return d.toISOString().slice(0, 10);
}

const STEPS = [
  { number: 1, label: 'Biller Details' },
  { number: 2, label: 'Link Booking' },
  { number: 3, label: 'Line Items' },
];

export function InvoiceForm({ invoice, clientId: initClientId, bookingId: initBookingId, onSuccess, onCancel }: Props) {
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const [submitting, setSubmitting] = useState(false);
  const [step, setStep] = useState(1);
  const [totals, setTotals] = useState({ subtotal: 0, discountAmount: 0, taxableAmount: 0, totalCgst: 0, totalSgst: 0, totalIgst: 0, totalTax: 0, total: 0 });
  const [clientComboOpen, setClientComboOpen] = useState(false);
  const [addingNewClient, setAddingNewClient] = useState(false);
  const [companyLogoUrl, setCompanyLogoUrl] = useState<string | null>(invoice?.companyLogoUrl ?? null);
  const [signatureUrl, setSignatureUrl] = useState<string | null>(invoice?.signatureUrl ?? null);

  const isEdit = !!invoice;

  const defaultValues: FormValues = {
    clientId: invoice?.clientId || initClientId || '',
    newClientName: '',
    bookingIds: invoice?.bookingId ? [invoice.bookingId] : initBookingId ? [initBookingId] : [],
    billingName: invoice?.billingName || '',
    billingEmail: invoice?.billingEmail || '',
    billingPhone: invoice?.billingPhone || '',
    billingAddress: invoice?.billingAddress || '',
    billingGstin: invoice?.billingGstin || '',
    companyName: invoice?.companyName || '',
    companyEmail: invoice?.companyEmail || '',
    companyPhone: invoice?.companyPhone || '',
    companyAddress: invoice?.companyAddress || '',
    companyGstin: invoice?.companyGstin || '',
    issueDate: invoice?.issueDate || today(),
    dueDate: invoice?.dueDate || thirtyDaysLater(),
    isInterstate: invoice?.isInterstate ?? false,
    upiId: invoice?.upiId || '',
    bankAccountName: invoice?.bankAccountName || '',
    bankName: invoice?.bankName || '',
    bankAccount: invoice?.bankAccount || '',
    bankIfsc: invoice?.bankIfsc || '',
    bankBranch: invoice?.bankBranch || '',
    discountType: (invoice?.discountType as 'flat' | 'percent' | '') || '',
    discountValue: invoice?.discountValue ? String(invoice.discountValue) : '',
    notes: invoice?.notes || '',
    terms: invoice?.terms || '',
    authorizedSignatory: invoice?.authorizedSignatory || '',
    items: invoice?.items?.map(i => ({
      description: i.description, hsn: i.hsn || '',
      qty: String(i.qty), unitPrice: String(i.unitPrice), gstRate: String(i.gstRate),
    })) || [{ description: '', hsn: '', qty: '1', unitPrice: '', gstRate: '18' }],
  };

  const { register, control, watch, setValue, handleSubmit } = useForm<FormValues>({ defaultValues });
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });

  const watchedItems = useWatch({ control, name: 'items', defaultValue: [] });
  const watchedIsInterstate = watch('isInterstate');
  const watchedDiscountType = watch('discountType');
  const watchedDiscountValue = watch('discountValue');
  const watchedClientId = watch('clientId');
  const watchedBookingIds = watch('bookingIds');

  // Clients
  const clientsQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'clients'), orderBy('name', 'asc'));
  }, [firestore]);
  const { data: clients } = useCollection<Client>(clientsQuery);

  // Bookings for selected client
  const bookingsQuery = useMemoFirebase(() => {
    if (!firestore || !watchedClientId) return null;
    return query(collection(firestore, 'bookings'), where('clientId', '==', watchedClientId));
  }, [firestore, watchedClientId]);
  const { data: clientBookings } = useCollection<Booking>(bookingsQuery);

  // Company profile auto-fill
  const companyProfilesQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'company_profiles'), where('isDefault', '==', true));
  }, [firestore]);
  const { data: companyProfiles } = useCollection<{ id: string; name?: string; email?: string; phone?: string; address?: string; gstin?: string; logoUrl?: string | null; isDefault?: boolean; defaultNotes?: string; defaultTerms?: string; bankAccounts?: Array<{ id: string; label: string; accountName: string; bankName: string; accountNumber: string; ifsc: string; branch?: string; upiId?: string }> }>(companyProfilesQuery);

  useEffect(() => {
    if (isEdit) return;
    const profile = companyProfiles?.[0];
    if (!profile) return;
    if (!watch('companyName')) setValue('companyName', profile.name || '');
    if (!watch('companyEmail')) setValue('companyEmail', profile.email || '');
    if (!watch('companyPhone')) setValue('companyPhone', profile.phone || '');
    if (!watch('companyAddress')) setValue('companyAddress', profile.address || '');
    if (!watch('companyGstin')) setValue('companyGstin', profile.gstin || '');
    // Bank fields are now filled via account selector — skip auto-fill here
    if (!companyLogoUrl && profile.logoUrl) setCompanyLogoUrl(profile.logoUrl);
    if (!signatureUrl && profile.signatureUrl) setSignatureUrl(profile.signatureUrl);
    if (!watch('authorizedSignatory') && profile.authorizedSignatory) setValue('authorizedSignatory', profile.authorizedSignatory);
    if (!watch('notes') && profile.defaultNotes) setValue('notes', profile.defaultNotes);
    if (!watch('terms') && profile.defaultTerms) setValue('terms', profile.defaultTerms);
  }, [companyProfiles, isEdit, setValue, watch, companyLogoUrl]);

  // Auto-fill billing from client
  useEffect(() => {
    if (!watchedClientId || !clients) return;
    const client = clients.find(c => c.id === watchedClientId);
    if (client && !isEdit) {
      setValue('billingName', client.name || '');
      setValue('billingEmail', client.email || '');
      setValue('billingPhone', client.phone || '');
    }
  }, [watchedClientId, clients, setValue, isEdit]);

  // Recompute totals
  useEffect(() => {
    const lineItems: InvoiceLineItem[] = watchedItems.map(r => {
      const qty = parseFloat(r.qty) || 0;
      const unitPrice = parseFloat(r.unitPrice) || 0;
      const gstRate = parseFloat(r.gstRate) || 0;
      const amount = qty * unitPrice;
      const taxAmount = (amount * gstRate) / 100;
      return {
        description: r.description, hsn: r.hsn, qty, unitPrice, gstRate, amount,
        cgst: watchedIsInterstate ? 0 : taxAmount / 2,
        sgst: watchedIsInterstate ? 0 : taxAmount / 2,
        igst: watchedIsInterstate ? taxAmount : 0,
      };
    });
    const discType = watchedDiscountType || null;
    const discVal = parseFloat(watchedDiscountValue) || 0;
    setTotals(computeInvoiceTotals(lineItems, discType as any, discVal, watchedIsInterstate));
  }, [watchedItems, watchedIsInterstate, watchedDiscountType, watchedDiscountValue]);

  const onSubmit = async (values: FormValues) => {
    if (!user) return;
    setSubmitting(true);
    try {
      // Create new client if needed
      let resolvedClientId = values.clientId;
      let resolvedClientName = clients?.find(c => c.id === values.clientId)?.name || values.billingName;
      const newName = values.newClientName?.trim();
      if (addingNewClient && newName && firestore) {
        const ref = await addDoc(collection(firestore, 'clients'), {
          name: newName, createdAt: serverTimestamp(), createdBy: user.uid,
        });
        resolvedClientId = ref.id;
        resolvedClientName = newName;
      }

      const lineItems: InvoiceLineItem[] = values.items.map(r => {
        const qty = parseFloat(r.qty) || 1;
        const unitPrice = parseFloat(r.unitPrice) || 0;
        const gstRate = parseFloat(r.gstRate) || 0;
        const amount = qty * unitPrice;
        const taxAmount = (amount * gstRate) / 100;
        return {
          description: r.description, hsn: r.hsn || undefined, qty, unitPrice, gstRate, amount,
          cgst: values.isInterstate ? 0 : taxAmount / 2,
          sgst: values.isInterstate ? 0 : taxAmount / 2,
          igst: values.isInterstate ? taxAmount : 0,
        };
      });
      const discType = (values.discountType as 'flat' | 'percent') || null;
      const discVal = parseFloat(values.discountValue) || 0;
      const t = computeInvoiceTotals(lineItems, discType, discVal, values.isInterstate);

      // If no booking was linked and new items exist → create an "other" booking
      let resolvedBookingId = values.bookingIds?.[0] || null;
      const hasItems = lineItems.some(l => l.amount > 0);
      if (!resolvedBookingId && hasItems && resolvedClientId && firestore && !isEdit) {
        const descriptions = lineItems.map(l => l.description).filter(Boolean).join(', ');
        const bookingRef = await addDoc(collection(firestore, 'bookings'), {
          clientId: resolvedClientId,
          clientName: resolvedClientName,
          bookingType: 'other',
          destination: descriptions.slice(0, 100) || 'Invoice Items',
          total: t.total,
          amountPaid: 0,
          balanceAmount: t.total,
          paymentStatus: 'unpaid',
          status: 'confirmed',
          startDate: values.issueDate,
          payments: [],
          remarks: `Auto-created from invoice. Items: ${descriptions}`,
          createdAt: serverTimestamp(),
          createdBy: user.uid,
          updatedAt: serverTimestamp(),
        });
        resolvedBookingId = bookingRef.id;
      }

      const selectedClient = clients?.find(c => c.id === resolvedClientId);
      const payload = {
        clientId: resolvedClientId,
        clientName: selectedClient?.name || resolvedClientName || values.billingName,
        bookingId: resolvedBookingId,
        billingName: values.billingName,
        billingEmail: values.billingEmail || undefined,
        billingPhone: values.billingPhone || undefined,
        billingAddress: values.billingAddress || undefined,
        billingGstin: values.billingGstin || undefined,
        companyName: values.companyName,
        companyEmail: values.companyEmail || undefined,
        companyPhone: values.companyPhone || undefined,
        companyAddress: values.companyAddress || undefined,
        companyGstin: values.companyGstin || undefined,
        companyLogoUrl: companyLogoUrl ?? null,
        authorizedSignatory: values.authorizedSignatory || undefined,
        signatureUrl: signatureUrl ?? null,
        issueDate: values.issueDate,
        dueDate: values.dueDate,
        items: lineItems,
        ...t,
        isInterstate: values.isInterstate,
        discountType: discType,
        discountValue: discVal,
        payments: invoice?.payments || [],
        amountPaid: invoice?.amountPaid || 0,
        amountDue: t.total - (invoice?.amountPaid || 0),
        status: invoice?.status || ('draft' as const),
        upiId: values.upiId || undefined,
        bankAccountName: values.bankAccountName || undefined,
        bankName: values.bankName || undefined,
        bankAccount: values.bankAccount || undefined,
        bankIfsc: values.bankIfsc || undefined,
        bankBranch: values.bankBranch || undefined,
        notes: values.notes || undefined,
        terms: values.terms || undefined,
        currency: 'INR',
        createdBy: invoice?.createdBy || user.uid,
        updatedBy: user.uid,
      };

      if (isEdit && invoice) {
        const res = await updateInvoiceAction(invoice.id, payload);
        if (res.success) { toast({ title: 'Invoice updated' }); onSuccess?.(invoice.id); }
        else toast({ variant: 'destructive', title: 'Error', description: res.error });
      } else {
        const res = await createInvoiceAction(payload as any);
        if (res.success && res.invoiceId) {
          toast({ title: `Invoice ${res.invoiceNumber} created` });
          onSuccess?.(res.invoiceId);
        } else {
          toast({ variant: 'destructive', title: 'Error', description: res.error });
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  // ── Step indicator ──────────────────────────────────────────────────────
  const StepIndicator = () => (
    <div className="flex items-center gap-0 mb-6">
      {STEPS.map((s, i) => (
        <div key={s.number} className="flex items-center gap-0 flex-1">
          <button
            type="button"
            onClick={() => s.number < step && setStep(s.number)}
            className={cn(
              'flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors flex-1',
              step === s.number
                ? 'bg-primary text-primary-foreground'
                : s.number < step
                ? 'bg-primary/15 text-primary cursor-pointer hover:bg-primary/20'
                : 'bg-muted text-muted-foreground cursor-default',
            )}
          >
            <span className={cn(
              'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold',
              step === s.number ? 'bg-primary-foreground/20' : s.number < step ? 'bg-primary text-primary-foreground' : 'bg-muted-foreground/20',
            )}>
              {s.number < step ? <Check className="h-3 w-3" /> : s.number}
            </span>
            <span className="truncate">{s.label}</span>
          </button>
          {i < STEPS.length - 1 && (
            <ChevronRight className={cn('h-4 w-4 shrink-0 mx-1', step > s.number ? 'text-primary' : 'text-muted-foreground/40')} />
          )}
        </div>
      ))}
    </div>
  );

  // ── Customer picker (shared across all steps) ───────────────────────────
  const CustomerPicker = () => (
    <div className="flex items-center gap-3 flex-wrap pb-3 mb-4 border-b">
      <span className="text-sm font-medium shrink-0 flex items-center gap-1.5"><User className="h-4 w-4 text-muted-foreground" />Customer</span>
      <div className="flex items-center gap-2 flex-1 min-w-[200px]">
        {initClientId ? (
          <div className="flex-1 h-9 flex items-center px-3 rounded-md border border-input bg-muted/40 text-sm font-semibold">
            {clients?.find(c => c.id === initClientId)?.name || initClientId}
          </div>
        ) : addingNewClient ? (
          <Input className="flex-1" placeholder="Enter new customer name" {...register('newClientName')} />
        ) : (
          <Popover open={clientComboOpen} onOpenChange={setClientComboOpen}>
            <PopoverTrigger asChild>
              <Button type="button" variant="outline" role="combobox" className="flex-1 justify-between font-normal">
                {watch('clientId')
                  ? (() => { const c = clients?.find(c => c.id === watch('clientId')); return c ? <span>{c.name}{c.phone && <span className="ml-2 text-muted-foreground text-xs">{c.phone}</span>}</span> : 'Select customer'; })()
                  : 'Search customer...'}
                <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-[300px] p-0" align="start">
              <Command>
                <CommandInput placeholder="Search by name or phone..." />
                <CommandList>
                  <CommandEmpty>No customer found.</CommandEmpty>
                  <CommandGroup>
                    {(clients || []).map(c => (
                      <CommandItem key={c.id} value={`${c.name} ${c.phone ?? ''}`}
                        onSelect={() => { setValue('clientId', c.id); setClientComboOpen(false); }}>
                        <Check className={cn('mr-2 h-4 w-4 shrink-0', watch('clientId') === c.id ? 'opacity-100' : 'opacity-0')} />
                        <div className="flex flex-col">
                          <span>{c.name}</span>
                          {c.phone && <span className="text-xs text-muted-foreground flex items-center gap-1"><Phone className="h-3 w-3" />{c.phone}</span>}
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        )}
        {!initClientId && (
          <Button type="button" variant="link" className="h-auto p-0 text-xs shrink-0"
            onClick={() => { setAddingNewClient(v => !v); setValue('clientId', ''); setValue('newClientName', ''); }}>
            {addingNewClient ? 'Select existing' : '+ Add new'}
          </Button>
        )}
      </div>
      {isEdit && invoice && (
        <span className="ml-auto font-mono text-xs text-muted-foreground">{invoice.invoiceNumber}</span>
      )}
    </div>
  );

  // ── STEP 1: Biller & Invoice Details ───────────────────────────────────
  const Step1 = () => (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3">
        {/* Billing Details */}
        <Card>
          <CardHeader className="pb-2 pt-3 px-4"><CardTitle className="text-sm">Billing Details</CardTitle></CardHeader>
          <CardContent className="space-y-2 px-4 pb-3">
            <div>
              <Label htmlFor="billingName" className="text-xs">Billing Name *</Label>
              <Input id="billingName" {...register('billingName', { required: true })} className="mt-1 h-8 text-sm" placeholder="Customer / Company name" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label htmlFor="billingEmail" className="text-xs">Email</Label>
                <Input id="billingEmail" type="email" {...register('billingEmail')} className="mt-1 h-8 text-sm" />
              </div>
              <div>
                <Label htmlFor="billingPhone" className="text-xs">Phone</Label>
                <Input id="billingPhone" {...register('billingPhone')} className="mt-1 h-8 text-sm" />
              </div>
            </div>
            <div>
              <Label htmlFor="billingAddress" className="text-xs">Address</Label>
              <Input id="billingAddress" {...register('billingAddress')} className="mt-1 h-8 text-sm" />
            </div>
            <div>
              <Label htmlFor="billingGstin" className="text-xs">GSTIN</Label>
              <Input id="billingGstin" {...register('billingGstin')} className="mt-1 h-8 text-sm" placeholder="22AAAAA0000A1Z5" />
            </div>
          </CardContent>
        </Card>

        {/* Company (Biller) */}
        <Card>
          <CardHeader className="pb-2 pt-3 px-4">
            <div className="flex items-center gap-3">
              {companyLogoUrl && (
                <img src={companyLogoUrl} alt="Logo" className="h-8 max-w-[80px] object-contain rounded" />
              )}
              <CardTitle className="text-sm">Company (Biller)</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 px-4 pb-3">
            <div>
              <Label htmlFor="companyName" className="text-xs">Company Name *</Label>
              <Input id="companyName" {...register('companyName', { required: true })} className="mt-1 h-8 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label htmlFor="companyEmail" className="text-xs">Email</Label>
                <Input id="companyEmail" {...register('companyEmail')} className="mt-1 h-8 text-sm" />
              </div>
              <div>
                <Label htmlFor="companyPhone" className="text-xs">Phone</Label>
                <Input id="companyPhone" {...register('companyPhone')} className="mt-1 h-8 text-sm" />
              </div>
            </div>
            <div>
              <Label htmlFor="companyAddress" className="text-xs">Address</Label>
              <Input id="companyAddress" {...register('companyAddress')} className="mt-1 h-8 text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label htmlFor="companyGstin" className="text-xs">GSTIN</Label>
                <Input id="companyGstin" {...register('companyGstin')} className="mt-1 h-8 text-sm" placeholder="22AAAAA0000A1Z5" />
              </div>
            </div>
            {/* Bank Account Selector */}
            {(() => {
              const accounts = companyProfiles?.[0]?.bankAccounts || [];
              if (accounts.length === 0) return null;
              const watchedAccount = watch('bankAccount');
              const selectedAcc = accounts.find(a => a.accountNumber === watchedAccount);
              return (
                <div>
                  <Label className="text-xs">Payment Account</Label>
                  <select
                    className="mt-1 h-8 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring"
                    value={selectedAcc?.id || ''}
                    onChange={e => {
                      const acc = accounts.find(a => a.id === e.target.value);
                      if (acc) {
                        setValue('upiId', acc.upiId || '');
                        setValue('bankAccountName', acc.accountName);
                        setValue('bankName', acc.bankName);
                        setValue('bankAccount', acc.accountNumber);
                        setValue('bankIfsc', acc.ifsc);
                        setValue('bankBranch', acc.branch || '');
                      } else {
                        setValue('upiId', '');
                        setValue('bankAccountName', '');
                        setValue('bankName', '');
                        setValue('bankAccount', '');
                        setValue('bankIfsc', '');
                        setValue('bankBranch', '');
                      }
                    }}
                  >
                    <option value="">— Select account —</option>
                    {accounts.map(a => (
                      <option key={a.id} value={a.id}>{a.label || a.accountName} ({a.bankName})</option>
                    ))}
                  </select>
                  {selectedAcc && (
                    <div className="mt-1 rounded bg-muted/40 px-2 py-1.5 text-xs text-muted-foreground space-y-0.5">
                      <div><span className="font-medium">Account:</span> {selectedAcc.accountName}</div>
                      <div><span className="font-medium">A/C No:</span> <span className="font-mono">{selectedAcc.accountNumber}</span> · <span className="font-medium">IFSC:</span> <span className="font-mono">{selectedAcc.ifsc}</span></div>
                      {selectedAcc.upiId && <div><span className="font-medium">UPI:</span> <span className="font-mono">{selectedAcc.upiId}</span></div>}
                    </div>
                  )}
                </div>
              );
            })()}
          </CardContent>
        </Card>
      </div>

      {/* Invoice Dates — inline, no card */}
      <div className="rounded-lg border bg-muted/30 px-4 py-2.5 grid grid-cols-3 gap-4 items-end">
        {isEdit && (
          <div>
            <Label className="text-xs text-muted-foreground">Invoice Number</Label>
            <p className="mt-0.5 font-mono font-semibold text-sm">{invoice!.invoiceNumber}</p>
          </div>
        )}
        <div>
          <Label htmlFor="issueDate" className="text-xs">Issue Date</Label>
          <Input id="issueDate" type="date" {...register('issueDate', { required: true })} className="mt-1 h-8 text-sm" />
        </div>
        <div>
          <Label htmlFor="dueDate" className="text-xs">Due Date</Label>
          <Input id="dueDate" type="date" {...register('dueDate', { required: true })} className="mt-1 h-8 text-sm" />
        </div>
        <div className="flex items-center gap-2 pb-1">
          <Checkbox id="isInterstate" checked={watchedIsInterstate} onCheckedChange={(v) => setValue('isInterstate', !!v)} />
          <Label htmlFor="isInterstate" className="text-sm cursor-pointer">Interstate (IGST)</Label>
        </div>
      </div>
    </div>
  );

  // Auto-populate line items when bookings are selected/deselected
  useEffect(() => {
    if (!watchedBookingIds || watchedBookingIds.length === 0) return;
    const rows = watchedBookingIds
      .map(id => clientBookings?.find(b => b.id === id))
      .filter(Boolean)
      .map(b => {
        const label = [b!.destination, b!.bookingType].filter(Boolean).join(' — ');
        const amount = b!.balanceAmount ?? b!.total ?? 0;
        return { description: label || 'Booking Services', hsn: '', qty: '1', unitPrice: String(amount), gstRate: '0' };
      });
    if (rows.length > 0) setValue('items', rows);
  }, [watchedBookingIds, clientBookings, setValue]);

  // ── STEP 2: Link Booking ────────────────────────────────────────────────
  const Step2 = () => {
    const bookings = clientBookings || [];
    const toggleBooking = (id: string) => {
      const current = watchedBookingIds || [];
      const next = current.includes(id) ? current.filter(x => x !== id) : [...current, id];
      setValue('bookingIds', next);
    };

    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">Select one or more bookings to link. Each booking adds a line item.</p>
          {(watchedBookingIds?.length ?? 0) > 0 && (
            <button type="button" className="text-xs text-muted-foreground underline" onClick={() => { setValue('bookingIds', []); setValue('items', [{ description: '', hsn: '', qty: '1', unitPrice: '', gstRate: '18' }]); }}>
              Clear selection
            </button>
          )}
        </div>

        {/* Grid of cards */}
        <div className="grid grid-cols-2 gap-3">
          {bookings.map(b => {
            const checked = watchedBookingIds?.includes(b.id) ?? false;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => toggleBooking(b.id)}
                className={cn(
                  'h-24 text-left rounded-lg border-2 p-4 transition-colors',
                  checked ? 'border-primary bg-primary/5' : 'border-muted hover:border-muted-foreground/40',
                )}
              >
                <div className="flex items-start gap-3 h-full">
                  <div className={cn('mt-0.5 h-4 w-4 rounded-sm border-2 flex items-center justify-center shrink-0', checked ? 'border-primary bg-primary' : 'border-muted-foreground/40')}>
                    {checked && <Check className="h-3 w-3 text-primary-foreground" />}
                  </div>
                  <div className="flex-1 min-w-0 overflow-hidden">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-medium truncate">{b.destination || b.bookingType}</span>
                      <Badge variant="outline" className="text-[10px] capitalize shrink-0">{b.bookingType}</Badge>
                    </div>
                    <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
                      {b.startDate && <span>{format(new Date(b.startDate), 'dd MMM yy')}</span>}
                      <span className={cn('font-semibold', (b.balanceAmount ?? 0) > 0 ? 'text-orange-600' : 'text-green-600')}>
                        {(b.balanceAmount ?? 0) > 0 ? `Due: ${formatINR(b.balanceAmount!)}` : formatINR(b.total || 0)}
                      </span>
                    </div>
                    <Badge variant="outline" className={cn('mt-1 text-[10px] capitalize', b.status === 'confirmed' ? 'border-green-200 text-green-700' : '')}>{b.status}</Badge>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {bookings.length === 0 && (
          <div className="rounded-lg border border-dashed bg-muted/20 p-6 text-center col-span-2">
            <Package className="h-8 w-8 mx-auto mb-2 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">No bookings found for this customer.</p>
            <p className="text-xs text-muted-foreground/70 mt-1">Continue — a new booking will be created from the items you add.</p>
          </div>
        )}
      </div>
    );
  };

  // ── STEP 3: Line Items ──────────────────────────────────────────────────
  const Step3 = () => {
    const linkedBookings = (watchedBookingIds || [])
      .map(id => clientBookings?.find(b => b.id === id))
      .filter(Boolean);
    return (
    <div className="space-y-5">
      {linkedBookings.length > 0 ? (
        <div className="rounded-md border border-green-200 bg-green-50 dark:bg-green-950/20 dark:border-green-900 px-4 py-2.5 text-xs text-green-700 dark:text-green-400 flex items-center gap-2">
          <Check className="h-3.5 w-3.5 shrink-0" />
          <span>Linked to <strong>{linkedBookings.map(b => b!.destination || b!.bookingType).join(', ')}</strong> — {linkedBookings.length} booking{linkedBookings.length > 1 ? 's' : ''} pre-filled as line items. You can edit or add more rows.</span>
        </div>
      ) : (
        <div className="rounded-md border border-blue-200 bg-blue-50 dark:bg-blue-950/20 dark:border-blue-900 px-4 py-2.5 text-xs text-blue-700 dark:text-blue-400 flex items-start gap-2">
          <FileText className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          Items you add here will automatically create a new <strong>Other</strong> booking for this customer.
        </div>
      )}

      {/* Line Items table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-sm">Line Items</CardTitle>
          <Button type="button" variant="outline" size="sm"
            onClick={() => append({ description: '', hsn: '', qty: '1', unitPrice: '', gstRate: '18' })}>
            <PlusCircle className="mr-1.5 h-3.5 w-3.5" />Add Row
          </Button>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-muted-foreground">
                  <th className="text-left pb-2 w-6">#</th>
                  <th className="text-left pb-2">Description</th>
                  <th className="text-left pb-2 w-20">HSN/SAC</th>
                  <th className="text-left pb-2 w-16">Qty</th>
                  <th className="text-left pb-2 w-24">Unit Price</th>
                  <th className="text-left pb-2 w-24">Amount</th>
                  <th className="text-left pb-2 w-20">GST%</th>
                  <th className="text-left pb-2 w-24">Tax</th>
                  <th className="w-8"></th>
                </tr>
              </thead>
              <tbody>
                {fields.map((field, i) => {
                  const qty = parseFloat(watchedItems[i]?.qty) || 0;
                  const up = parseFloat(watchedItems[i]?.unitPrice) || 0;
                  const gr = parseFloat(watchedItems[i]?.gstRate) || 0;
                  const amount = qty * up;
                  const tax = (amount * gr) / 100;
                  return (
                    <tr key={field.id} className="border-b last:border-0">
                      <td className="py-1.5 pr-2 text-muted-foreground">{i + 1}</td>
                      <td className="py-1.5 pr-2">
                        <Input {...register(`items.${i}.description`)} placeholder="Service description" className="h-7 text-xs" required />
                      </td>
                      <td className="py-1.5 pr-2">
                        <Input {...register(`items.${i}.hsn`)} placeholder="996511" className="h-7 text-xs" />
                      </td>
                      <td className="py-1.5 pr-2">
                        <Input {...register(`items.${i}.qty`)} type="number" min="0.01" step="0.01" className="h-7 text-xs" />
                      </td>
                      <td className="py-1.5 pr-2">
                        <Input {...register(`items.${i}.unitPrice`)} type="number" min="0" step="0.01" placeholder="0.00" className="h-7 text-xs" />
                      </td>
                      <td className="py-1.5 pr-2 text-right font-medium">{formatINR(amount)}</td>
                      <td className="py-1.5 pr-2">
                        <select {...register(`items.${i}.gstRate`)} className="h-7 w-full rounded border border-input bg-background px-2 text-xs">
                          {GST_RATES.map(r => <option key={r} value={r}>{r}%</option>)}
                        </select>
                      </td>
                      <td className="py-1.5 pr-2 text-right">{formatINR(tax)}</td>
                      <td className="py-1.5">
                        {fields.length > 1 && (
                          <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => remove(i)}>
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Discount & Totals */}
      <div className="grid grid-cols-2 gap-4 items-start">
        <Card>
          <CardHeader><CardTitle className="text-sm">Discount</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div>
              <Label className="text-xs">Discount Type</Label>
              <select {...register('discountType')} className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                <option value="">No discount</option>
                <option value="flat">Flat (₹)</option>
                <option value="percent">Percent (%)</option>
              </select>
            </div>
            {watchedDiscountType && (
              <div>
                <Label className="text-xs">Value</Label>
                <Input {...register('discountValue')} type="number" min="0" step="0.01" className="mt-1" />
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-sm">Totals</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Subtotal</span>
              <span>{formatINR(totals.subtotal)}</span>
            </div>
            {totals.discountAmount > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Discount</span>
                <span className="text-red-600">− {formatINR(totals.discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-muted-foreground">Taxable</span>
              <span>{formatINR(totals.taxableAmount)}</span>
            </div>
            {watchedIsInterstate ? (
              <div className="flex justify-between">
                <span className="text-muted-foreground">IGST</span>
                <span>{formatINR(totals.totalIgst)}</span>
              </div>
            ) : (
              <>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">CGST</span>
                  <span>{formatINR(totals.totalCgst)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">SGST</span>
                  <span>{formatINR(totals.totalSgst)}</span>
                </div>
              </>
            )}
            <Separator />
            <div className="flex justify-between font-semibold text-base pt-1">
              <span>Total</span>
              <span>{formatINR(totals.total)}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Notes & Terms */}
      <Card>
        <CardHeader><CardTitle className="text-sm">Notes & Terms</CardTitle></CardHeader>
        <CardContent className="grid grid-cols-2 gap-4">
          <div>
            <Label htmlFor="notes" className="text-xs">Notes</Label>
            <Textarea id="notes" {...register('notes')} rows={4} className="mt-1 text-sm" placeholder="Additional notes..." />
          </div>
          <div>
            <Label htmlFor="terms" className="text-xs">Terms & Conditions</Label>
            <Textarea id="terms" {...register('terms')} rows={4} className="mt-1 text-sm" placeholder="Payment terms..." />
          </div>
        </CardContent>
      </Card>
    </div>
    );
  };

  // ── Main render ─────────────────────────────────────────────────────────
  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-0">
      {CustomerPicker()}
      {StepIndicator()}

      <div className="h-[62vh] overflow-y-auto pr-1">
        {step === 1 && Step1()}
        {step === 2 && Step2()}
        {step === 3 && Step3()}
      </div>

      {/* Nav buttons */}
      <div className="flex items-center justify-between pt-6 mt-6 border-t">
        <div>
          {onCancel && step === 1 && (
            <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
          )}
          {step > 1 && (
            <Button type="button" variant="outline" onClick={() => setStep(s => s - 1)}>
              <ChevronLeft className="mr-1.5 h-4 w-4" />Back
            </Button>
          )}
        </div>
        <div>
          {step < 3 && (
            <Button type="button" onClick={() => setStep(s => s + 1)}>
              Next<ChevronRight className="ml-1.5 h-4 w-4" />
            </Button>
          )}
          {step === 3 && (
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEdit ? 'Update Invoice' : 'Create Invoice'}
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}
