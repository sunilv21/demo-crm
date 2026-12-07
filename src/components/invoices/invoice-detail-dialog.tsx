'use client';

import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Download,
  Loader2,
  PlusCircle,
  Pencil,
  XCircle,
  CheckCircle2,
  Copy,
  MessageCircle,
  Building2,
  User,
  Landmark,
  Link2,
} from 'lucide-react';
import type { Invoice } from '@/lib/types';
import { formatINR } from '@/lib/utils';
import { downloadInvoicePdfAction, cancelInvoiceAction, markInvoiceSentAction } from '@/app/actions/invoice-actions';
import { InvoicePaymentDialog } from './invoice-payment-dialog';
import { InvoiceForm } from './invoice-form';
import { WhatsAppInvoiceDialog } from './whatsapp-invoice-dialog';
import { useToast } from '@/hooks/use-toast';
import { useAppUser } from '@/firebase';
import { format } from 'date-fns';

const STATUS_META: Record<Invoice['status'], { label: string; classes: string; dot: string }> = {
  draft:     { label: 'Draft',     classes: 'bg-gray-100 text-gray-600 border-gray-200',    dot: 'bg-gray-400' },
  sent:      { label: 'Sent',      classes: 'bg-blue-100 text-blue-700 border-blue-200',    dot: 'bg-blue-500' },
  partial:   { label: 'Partial',   classes: 'bg-amber-100 text-amber-700 border-amber-200', dot: 'bg-amber-500' },
  paid:      { label: 'Paid',      classes: 'bg-green-100 text-green-700 border-green-200', dot: 'bg-green-500' },
  overdue:   { label: 'Overdue',   classes: 'bg-red-100 text-red-700 border-red-200',       dot: 'bg-red-500' },
  cancelled: { label: 'Cancelled', classes: 'bg-gray-100 text-gray-400 border-gray-200',    dot: 'bg-gray-300' },
};

function fmtDate(iso?: string | null): string {
  if (!iso) return 'â€”';
  try { return format(new Date(iso), 'dd MMM yyyy'); } catch { return iso; }
}

interface Props {
  invoice: Invoice;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onMutated?: () => void;
}

export function InvoiceDetailDialog({ invoice, open, onOpenChange, onMutated }: Props) {
  const { toast } = useToast();
  const { isAdmin, isAdminOrManager } = useAppUser();
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [waOpen, setWaOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [markingSent, setMarkingSent] = useState(false);

  const statusMeta = STATUS_META[invoice.status];

  const handleDownloadPdf = async () => {
    setDownloading(true);
    try {
      const res = await downloadInvoicePdfAction(invoice.id);
      if (res.success && res.base64) {
        const link = document.createElement('a');
        link.href = `data:application/pdf;base64,${res.base64}`;
        link.download = res.filename || `Invoice-${invoice.invoiceNumber}.pdf`;
        link.click();
      } else {
        toast({ variant: 'destructive', title: 'PDF Error', description: res.error });
      }
    } finally {
      setDownloading(false);
    }
  };

  const handleCancel = async () => {
    if (!confirm('Cancel this invoice? This cannot be undone.')) return;
    setCancelling(true);
    try {
      const res = await cancelInvoiceAction(invoice.id);
      if (res.success) {
        toast({ title: 'Invoice cancelled' });
        onMutated?.();
        onOpenChange(false);
      } else {
        toast({ variant: 'destructive', title: 'Error', description: res.error });
      }
    } finally {
      setCancelling(false);
    }
  };

  const handleMarkSent = async () => {
    setMarkingSent(true);
    try {
      const res = await markInvoiceSentAction(invoice.id);
      if (res.success) {
        toast({ title: 'Invoice marked as sent' });
        onMutated?.();
      } else {
        toast({ variant: 'destructive', title: 'Error', description: res.error });
      }
    } finally {
      setMarkingSent(false);
    }
  };


  const copyUpi = () => {
    if (invoice.upiId) {
      navigator.clipboard.writeText(invoice.upiId);
      toast({ title: 'UPI ID copied' });
    }
  };

  const handleShareLink = () => {
    const url = `${window.location.origin}/invoice/${invoice.id}`;
    navigator.clipboard.writeText(url);
    toast({ title: 'Link copied!', description: 'Share this link with your client to view the invoice.' });
  };

  if (editMode) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Invoice {invoice.invoiceNumber}</DialogTitle>
          </DialogHeader>
          <InvoiceForm
            invoice={invoice}
            onSuccess={() => { setEditMode(false); onMutated?.(); }}
            onCancel={() => setEditMode(false)}
          />
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-3xl h-[90vh] overflow-hidden flex flex-col p-0">
          <DialogHeader className="sr-only">
            <DialogTitle>{invoice.invoiceNumber}</DialogTitle>
          </DialogHeader>

          {/* Header strip */}
          <div className="bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] px-6 py-4 rounded-t-lg shrink-0">
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2.5 mb-1">
                  <span className="text-white font-mono text-lg font-semibold">{invoice.invoiceNumber}</span>
                  <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border ${statusMeta.classes}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} />
                    {statusMeta.label}
                  </span>
                </div>
                <div className="flex gap-4 text-xs text-blue-100">
                  <span>Issued: {fmtDate(invoice.issueDate)}</span>
                  <span>Due: {fmtDate(invoice.dueDate)}</span>
                </div>
              </div>
              {/* Amount summary */}
              <div className="text-right">
                <p className="text-xs text-blue-200 mb-0.5">Total Amount</p>
                <p className="text-2xl font-bold text-white">{formatINR(invoice.total)}</p>
                {invoice.amountDue > 0 && invoice.status !== 'cancelled' && (
                  <p className="text-xs text-amber-200 mt-0.5">Due: {formatINR(invoice.amountDue)}</p>
                )}
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex items-center gap-2 mt-3 flex-wrap">
              <Button size="sm" variant="secondary" className="h-7 text-xs bg-white/20 text-white border-white/30 hover:bg-white/30" onClick={handleDownloadPdf} disabled={downloading}>
                {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Download className="h-3.5 w-3.5 mr-1" />}
                PDF
              </Button>
              <Button size="sm" variant="secondary" className="h-7 text-xs bg-white/20 text-white border-white/30 hover:bg-white/30" onClick={handleShareLink}>
                <Link2 className="h-3.5 w-3.5 mr-1" />Share Link
              </Button>
              {invoice.status === 'draft' && (
                <Button size="sm" variant="secondary" className="h-7 text-xs bg-white/20 text-white border-white/30 hover:bg-white/30" onClick={handleMarkSent} disabled={markingSent}>
                  {markingSent ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <CheckCircle2 className="h-3.5 w-3.5 mr-1" />}
                  Mark Sent
                </Button>
              )}
              {invoice.status !== 'cancelled' && (
                <Button size="sm" variant="secondary" className="h-7 text-xs bg-green-500/80 text-white border-green-400/50 hover:bg-green-500" onClick={() => setWaOpen(true)}>
                  <MessageCircle className="h-3.5 w-3.5 mr-1" />WhatsApp
                </Button>
              )}
              {invoice.status !== 'cancelled' && invoice.status !== 'paid' && (
                <Button size="sm" variant="secondary" className="h-7 text-xs bg-white/20 text-white border-white/30 hover:bg-white/30" onClick={() => setEditMode(true)}>
                  <Pencil className="h-3.5 w-3.5 mr-1" />Edit
                </Button>
              )}
              {invoice.status !== 'cancelled' && invoice.status !== 'paid' && (
                <Button size="sm" variant="secondary" className="h-7 text-xs bg-red-500/80 text-white border-red-400/50 hover:bg-red-500" onClick={handleCancel} disabled={cancelling}>
                  <XCircle className="h-3.5 w-3.5 mr-1" />Cancel
                </Button>
              )}
            </div>
          </div>

          <ScrollArea className="flex-1 min-h-0">
            <div className="px-6 py-4 space-y-5">

              {/* From / Bill To */}
              <div className="grid grid-cols-2 gap-4">
                <div className="rounded-lg border bg-muted/30 p-3">
                  <div className="flex items-center gap-1.5 mb-2">
                    <Building2 className="h-3.5 w-3.5 text-[#2563EB]" />
                    <p className="text-xs font-semibold text-[#2563EB] uppercase tracking-wide">From</p>
                  </div>
                  <p className="font-semibold text-sm">{invoice.companyName}</p>
                  {invoice.companyAddress && <p className="text-xs text-muted-foreground mt-0.5">{invoice.companyAddress}</p>}
                  {invoice.companyEmail && <p className="text-xs text-muted-foreground">{invoice.companyEmail}</p>}
                  {invoice.companyPhone && <p className="text-xs text-muted-foreground">{invoice.companyPhone}</p>}
                  {invoice.companyGstin && <p className="text-xs text-muted-foreground">GSTIN: {invoice.companyGstin}</p>}
                </div>
                <div className="rounded-lg border bg-muted/30 p-3">
                  <div className="flex items-center gap-1.5 mb-2">
                    <User className="h-3.5 w-3.5 text-[#2563EB]" />
                    <p className="text-xs font-semibold text-[#2563EB] uppercase tracking-wide">Bill To</p>
                  </div>
                  <p className="font-semibold text-sm">{invoice.billingName}</p>
                  {invoice.billingAddress && <p className="text-xs text-muted-foreground mt-0.5">{invoice.billingAddress}</p>}
                  {invoice.billingEmail && <p className="text-xs text-muted-foreground">{invoice.billingEmail}</p>}
                  {invoice.billingPhone && <p className="text-xs text-muted-foreground">{invoice.billingPhone}</p>}
                  {invoice.billingGstin && <p className="text-xs text-muted-foreground">GSTIN: {invoice.billingGstin}</p>}
                </div>
              </div>

              {/* Items Table */}
              <div className="rounded-lg border overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-muted/50">
                      <th className="text-left px-3 py-2 text-xs font-semibold text-muted-foreground w-7">#</th>
                      <th className="text-left px-3 py-2 text-xs font-semibold text-muted-foreground">Description</th>
                      <th className="text-left px-3 py-2 text-xs font-semibold text-muted-foreground">HSN</th>
                      <th className="text-right px-3 py-2 text-xs font-semibold text-muted-foreground">Qty</th>
                      <th className="text-right px-3 py-2 text-xs font-semibold text-muted-foreground">Rate</th>
                      <th className="text-right px-3 py-2 text-xs font-semibold text-muted-foreground">GST%</th>
                      <th className="text-right px-3 py-2 text-xs font-semibold text-muted-foreground">Tax</th>
                      <th className="text-right px-3 py-2 text-xs font-semibold text-muted-foreground">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoice.items.map((item, i) => {
                      const tax = invoice.isInterstate ? item.igst : item.cgst + item.sgst;
                      return (
                        <tr key={i} className={`border-t ${i % 2 === 1 ? 'bg-muted/20' : ''}`}>
                          <td className="px-3 py-2.5 text-muted-foreground text-xs">{i + 1}</td>
                          <td className="px-3 py-2.5 font-medium text-sm">{item.description}</td>
                          <td className="px-3 py-2.5 text-muted-foreground text-xs">{item.hsn || 'â€”'}</td>
                          <td className="px-3 py-2.5 text-right text-xs">{item.qty}</td>
                          <td className="px-3 py-2.5 text-right text-xs">{formatINR(item.unitPrice)}</td>
                          <td className="px-3 py-2.5 text-right text-xs">{item.gstRate}%</td>
                          <td className="px-3 py-2.5 text-right text-xs text-muted-foreground">{formatINR(tax)}</td>
                          <td className="px-3 py-2.5 text-right font-semibold text-sm">{formatINR(item.amount)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Totals + Bank side by side */}
              <div className="flex gap-4 items-start">
                {/* Bank / UPI */}
                {(invoice.upiId || invoice.bankName) && (
                  <div className="flex-1 rounded-lg border bg-muted/30 p-3">
                    <div className="flex items-center gap-1.5 mb-2">
                      <Landmark className="h-3.5 w-3.5 text-[#2563EB]" />
                      <p className="text-xs font-semibold text-[#2563EB] uppercase tracking-wide">Payment Details</p>
                    </div>
                    {invoice.upiId && (
                      <div className="flex items-center gap-1.5 mb-1.5">
                        <span className="text-xs text-muted-foreground">UPI:</span>
                        <code className="text-xs font-mono">{invoice.upiId}</code>
                        <Button type="button" variant="ghost" size="icon" className="h-5 w-5" onClick={copyUpi}>
                          <Copy className="h-3 w-3" />
                        </Button>
                      </div>
                    )}
                    {invoice.bankAccountName && <p className="text-xs"><span className="text-muted-foreground">Name: </span>{invoice.bankAccountName}</p>}
                    {invoice.bankName && <p className="text-xs"><span className="text-muted-foreground">Bank: </span>{invoice.bankName}{invoice.bankBranch ? ` â€” ${invoice.bankBranch}` : ''}</p>}
                    {invoice.bankAccount && <p className="text-xs font-mono"><span className="text-muted-foreground font-sans">A/C: </span>{invoice.bankAccount}</p>}
                    {invoice.bankIfsc && <p className="text-xs font-mono"><span className="text-muted-foreground font-sans">IFSC: </span>{invoice.bankIfsc}</p>}
                  </div>
                )}

                {/* Totals */}
                <div className="w-64 shrink-0">
                  <div className="rounded-lg border overflow-hidden">
                    <div className="bg-muted/40 px-3 py-2 space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Subtotal</span>
                        <span>{formatINR(invoice.subtotal)}</span>
                      </div>
                      {invoice.discountAmount > 0 && (
                        <div className="flex justify-between text-xs">
                          <span className="text-muted-foreground">Discount</span>
                          <span className="text-red-600">âˆ’ {formatINR(invoice.discountAmount)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Taxable</span>
                        <span>{formatINR(invoice.taxableAmount)}</span>
                      </div>
                      {invoice.isInterstate ? (
                        <div className="flex justify-between text-xs">
                          <span className="text-muted-foreground">IGST</span>
                          <span>{formatINR(invoice.totalIgst)}</span>
                        </div>
                      ) : (
                        <>
                          <div className="flex justify-between text-xs">
                            <span className="text-muted-foreground">CGST</span>
                            <span>{formatINR(invoice.totalCgst)}</span>
                          </div>
                          <div className="flex justify-between text-xs">
                            <span className="text-muted-foreground">SGST</span>
                            <span>{formatINR(invoice.totalSgst)}</span>
                          </div>
                        </>
                      )}
                    </div>
                    <div className="bg-[#2563EB]/10 border-t border-[#2563EB]/20 px-3 py-2 space-y-1.5">
                      <div className="flex justify-between font-semibold text-sm text-[#2563EB]">
                        <span>Total</span>
                        <span>{formatINR(invoice.total)}</span>
                      </div>
                      <div className="flex justify-between text-xs text-green-600">
                        <span>Paid</span>
                        <span>{formatINR(invoice.amountPaid)}</span>
                      </div>
                      <div className={`flex justify-between text-xs font-semibold ${invoice.amountDue > 0 ? 'text-red-600' : 'text-green-600'}`}>
                        <span>Balance Due</span>
                        <span>{formatINR(invoice.amountDue)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Payments */}
              <div className="rounded-lg border overflow-hidden">
                <div className="flex items-center justify-between bg-muted/40 px-3 py-2 border-b">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Payment History</p>
                  {invoice.status !== 'cancelled' && invoice.status !== 'paid' && (
                    <Button size="sm" variant="outline" className="h-6 text-xs" onClick={() => setPaymentOpen(true)}>
                      <PlusCircle className="h-3 w-3 mr-1" />Add Payment
                    </Button>
                  )}
                </div>
                {(invoice.payments || []).length === 0 ? (
                  <p className="px-3 py-3 text-xs text-muted-foreground">No payments recorded yet.</p>
                ) : (
                  <div className="divide-y">
                    {invoice.payments.map((p) => (
                      <div key={p.id} className="flex items-center justify-between px-3 py-2.5 text-sm">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-green-700">{formatINR(p.amount)}</span>
                          <Badge variant="outline" className="text-[10px] capitalize h-4">{p.mode}</Badge>
                          {p.reference && <span className="text-xs text-muted-foreground">- {p.reference}</span>}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          {fmtDate(p.date)}
                          {p.source === 'booking' && <Badge variant="outline" className="text-[10px]">Booking</Badge>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Notes / Terms */}
              {(invoice.notes || invoice.terms) && (
                <div className="grid grid-cols-2 gap-4">
                  {invoice.notes && (
                    <div className="rounded-lg border bg-muted/20 p-3">
                      <p className="text-xs font-semibold text-muted-foreground uppercase mb-1.5">Notes</p>
                      <p className="text-xs text-muted-foreground leading-relaxed">{invoice.notes}</p>
                    </div>
                  )}
                  {invoice.terms && (
                    <div className="rounded-lg border bg-muted/20 p-3">
                      <p className="text-xs font-semibold text-muted-foreground uppercase mb-1.5">Terms & Conditions</p>
                      <p className="text-xs text-muted-foreground leading-relaxed">{invoice.terms}</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      <InvoicePaymentDialog
        invoice={invoice}
        open={paymentOpen}
        onOpenChange={setPaymentOpen}
        onSuccess={onMutated}
      />
      <WhatsAppInvoiceDialog
        invoice={invoice}
        open={waOpen}
        onOpenChange={setWaOpen}
      />
    </>
  );
}

