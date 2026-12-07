'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, IndianRupee, CalendarDays, CreditCard, Hash, StickyNote } from 'lucide-react';
import type { Invoice } from '@/lib/types';
import { addInvoicePaymentAction } from '@/app/actions/invoice-actions';
import { useToast } from '@/hooks/use-toast';
import { useUser } from '@/firebase';
import { formatINR } from '@/lib/utils';

interface FormValues {
  amount: string;
  date: string;
  mode: string;
  reference: string;
  note: string;
}

interface Props {
  invoice: Invoice;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSuccess?: () => void;
}

const MODES = [
  { value: 'upi',    label: 'UPI' },
  { value: 'cash',   label: 'Cash' },
  { value: 'card',   label: 'Card' },
  { value: 'bank',   label: 'Bank Transfer' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'wallet', label: 'Wallet' },
  { value: 'other',  label: 'Other' },
];

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function InvoicePaymentDialog({ invoice, open, onOpenChange, onSuccess }: Props) {
  const { user } = useUser();
  const { toast } = useToast();
  const [submitting, setSubmitting] = useState(false);

  const { register, handleSubmit, reset, watch } = useForm<FormValues>({
    defaultValues: {
      amount: invoice.amountDue > 0 ? String(invoice.amountDue.toFixed(2)) : '',
      date: today(),
      mode: 'upi',
      reference: '',
      note: '',
    },
  });

  const watchedAmount = parseFloat(watch('amount')) || 0;

  const onSubmit = async (values: FormValues) => {
    if (!user) return;
    setSubmitting(true);
    try {
      const res = await addInvoicePaymentAction(invoice.id, {
        amount: parseFloat(values.amount) || 0,
        date: values.date,
        mode: values.mode as any,
        reference: values.reference || undefined,
        note: values.note || undefined,
        source: 'manual',
        recordedBy: user.uid,
        recordedByName: user.displayName || undefined,
      });
      if (res.success) {
        toast({ title: 'Payment recorded' });
        reset();
        onOpenChange(false);
        onSuccess?.();
      } else {
        toast({ variant: 'destructive', title: 'Error', description: res.error });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const remaining = Math.max(0, invoice.amountDue - watchedAmount);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm p-0 overflow-hidden">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] px-5 py-4">
          <DialogHeader>
            <DialogTitle className="text-white text-base">Record Payment</DialogTitle>
          </DialogHeader>
          <p className="text-blue-100 text-xs mt-0.5">{invoice.invoiceNumber} - {invoice.billingName}</p>
          {/* Due summary */}
          <div className="mt-3 flex gap-3">
            <div className="flex-1 bg-white/15 rounded-lg px-3 py-2">
              <p className="text-blue-200 text-[10px] mb-0.5">Amount Due</p>
              <p className="text-white font-bold text-sm">{formatINR(invoice.amountDue)}</p>
            </div>
            <div className="flex-1 bg-white/15 rounded-lg px-3 py-2">
              <p className="text-blue-200 text-[10px] mb-0.5">After Payment</p>
              <p className={`font-bold text-sm ${remaining === 0 ? 'text-green-400' : 'text-amber-300'}`}>
                {formatINR(remaining)}
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="px-5 py-4 space-y-3.5">
          {/* Amount */}
          <div>
            <label className="text-xs font-medium text-muted-foreground flex items-center gap-1 mb-1">
              <IndianRupee className="h-3 w-3" />Amount *
            </label>
            <Input
              type="number"
              min="0.01"
              step="0.01"
              max={invoice.amountDue}
              {...register('amount', { required: true })}
              className="h-9 text-sm font-mono"
            />
          </div>

          {/* Date + Mode in a row */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-muted-foreground flex items-center gap-1 mb-1">
                <CalendarDays className="h-3 w-3" />Date *
              </label>
              <Input type="date" {...register('date', { required: true })} className="h-9 text-sm" />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground flex items-center gap-1 mb-1">
                <CreditCard className="h-3 w-3" />Mode *
              </label>
              <select
                {...register('mode')}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              >
                {MODES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </div>
          </div>

          {/* Reference */}
          <div>
            <label className="text-xs font-medium text-muted-foreground flex items-center gap-1 mb-1">
              <Hash className="h-3 w-3" />Reference / UTR
            </label>
            <Input {...register('reference')} className="h-9 text-sm" placeholder="Optional" />
          </div>

          {/* Note */}
          <div>
            <label className="text-xs font-medium text-muted-foreground flex items-center gap-1 mb-1">
              <StickyNote className="h-3 w-3" />Note
            </label>
            <Textarea {...register('note')} rows={2} className="text-sm resize-none" placeholder="Optional" />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={submitting} className="bg-[#2563EB] hover:bg-[#1D4ED8]">
              {submitting && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Record Payment
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

