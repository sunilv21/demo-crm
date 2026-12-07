'use client';

import { useState, useMemo } from 'react';
import { PageHeader } from '@/components/common/page-header';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  PlusCircle, Search, MoreHorizontal, Download, Eye, Loader2,
} from 'lucide-react';
import type { Invoice } from '@/lib/types';
import { useCollection, useFirestore, useMemoFirebase, useAppUser } from '@/firebase';
import { collection, query, orderBy } from 'firebase/firestore';
import { formatINR } from '@/lib/utils';
import { format } from 'date-fns';
import { InvoiceDetailDialog } from '@/components/invoices/invoice-detail-dialog';
import { InvoiceForm } from '@/components/invoices/invoice-form';
import { downloadInvoicePdfAction } from '@/app/actions/invoice-actions';
import { useToast } from '@/hooks/use-toast';

const STATUS_COLORS: Record<Invoice['status'], string> = {
  draft: 'bg-gray-100 text-gray-700 border-gray-200',
  sent: 'bg-blue-100 text-blue-700 border-blue-200',
  partial: 'bg-yellow-100 text-yellow-700 border-yellow-200',
  paid: 'bg-green-100 text-green-700 border-green-200',
  overdue: 'bg-red-100 text-red-700 border-red-200',
  cancelled: 'bg-gray-100 text-gray-400 border-gray-200',
};

const STATUSES: Array<Invoice['status'] | 'all'> = ['all', 'draft', 'sent', 'partial', 'paid', 'overdue', 'cancelled'];

function fmtDate(iso?: string | null): string {
  if (!iso) return '—';
  try { return format(new Date(iso), 'dd MMM yyyy'); } catch { return iso; }
}

function RowSkeleton() {
  return (
    <TableRow>
      {[1,2,3,4,5,6,7,8].map(i => <TableCell key={i}><Skeleton className="h-4 w-full" /></TableCell>)}
    </TableRow>
  );
}

export default function InvoicesPage() {
  const firestore = useFirestore();
  const { canManageInvoices } = useAppUser();
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<Invoice['status'] | 'all'>('all');
  const [newOpen, setNewOpen] = useState(false);
  const [selected, setSelected] = useState<Invoice | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const invoicesQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'invoices'), orderBy('createdAt', 'desc'));
  }, [firestore]);
  const { data: invoices, isLoading } = useCollection<Invoice>(invoicesQuery);

  const filtered = useMemo(() => {
    let list = invoices ?? [];
    if (statusFilter !== 'all') list = list.filter(i => i.status === statusFilter);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(i =>
        i.invoiceNumber?.toLowerCase().includes(q) ||
        i.clientName?.toLowerCase().includes(q) ||
        i.billingName?.toLowerCase().includes(q)
      );
    }
    return list;
  }, [invoices, statusFilter, search]);

  // Stats
  const stats = useMemo(() => {
    const all = invoices ?? [];
    const active = all.filter(i => i.status !== 'cancelled');
    return {
      total: active.reduce((s, i) => s + (i.total || 0), 0),
      paid: active.reduce((s, i) => s + (i.amountPaid || 0), 0),
      due: active.reduce((s, i) => s + (i.amountDue || 0), 0),
      overdue: active.filter(i => i.status === 'overdue').length,
    };
  }, [invoices]);

  const handleDownload = async (inv: Invoice, e: React.MouseEvent) => {
    e.stopPropagation();
    setDownloadingId(inv.id);
    try {
      const res = await downloadInvoicePdfAction(inv.id);
      if (res.success && res.base64) {
        const link = document.createElement('a');
        link.href = `data:application/pdf;base64,${res.base64}`;
        link.download = res.filename || `Invoice-${inv.invoiceNumber}.pdf`;
        link.click();
      } else {
        toast({ variant: 'destructive', title: 'PDF Error', description: res.error });
      }
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <>
      <PageHeader title="Invoices" description="Generate and track GST invoices.">
        {canManageInvoices && (
          <Button onClick={() => setNewOpen(true)}>
            <PlusCircle className="mr-2 h-4 w-4" />New Invoice
          </Button>
        )}
      </PageHeader>

      {/* Stats bar */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        {[
          { label: 'Total Invoiced', value: formatINR(stats.total), color: 'text-foreground' },
          { label: 'Total Paid', value: formatINR(stats.paid), color: 'text-green-600' },
          { label: 'Total Due', value: formatINR(stats.due), color: 'text-orange-600' },
          { label: 'Overdue', value: String(stats.overdue), color: stats.overdue > 0 ? 'text-red-600' : 'text-muted-foreground' },
        ].map(s => (
          <div key={s.label} className="rounded-lg border bg-card px-4 py-3">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className={`text-lg font-semibold ${s.color}`}>{s.value}</p>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-3 mb-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search invoice number or client..."
            className="pl-10"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {STATUSES.map(s => (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={`rounded-full border px-3 py-1 text-xs capitalize transition-colors ${
                statusFilter === s
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Invoice #</TableHead>
              <TableHead>Client</TableHead>
              <TableHead>Booking</TableHead>
              <TableHead>Issue Date</TableHead>
              <TableHead>Due Date</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">Paid</TableHead>
              <TableHead className="text-right">Due</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-10"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && Array.from({ length: 5 }).map((_, i) => <RowSkeleton key={i} />)}
            {!isLoading && filtered.map(inv => (
              <TableRow
                key={inv.id}
                className="cursor-pointer"
                onClick={() => setSelected(inv)}
              >
                <TableCell className="font-mono font-medium">{inv.invoiceNumber}</TableCell>
                <TableCell>{inv.clientName || inv.billingName}</TableCell>
                <TableCell className="text-muted-foreground text-xs">
                  {inv.bookingId ? `BK-${inv.bookingId.slice(-5)}` : '—'}
                </TableCell>
                <TableCell className="text-xs">{fmtDate(inv.issueDate)}</TableCell>
                <TableCell className="text-xs">{fmtDate(inv.dueDate)}</TableCell>
                <TableCell className="text-right">{formatINR(inv.total || 0)}</TableCell>
                <TableCell className="text-right text-green-600">{formatINR(inv.amountPaid || 0)}</TableCell>
                <TableCell className={`text-right ${(inv.amountDue || 0) > 0 ? 'text-red-600' : 'text-green-600'}`}>{formatINR(inv.amountDue || 0)}</TableCell>
                <TableCell>
                  <Badge variant="outline" className={`text-xs capitalize ${STATUS_COLORS[inv.status] || ''}`}>
                    {inv.status}
                  </Badge>
                </TableCell>
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild onClick={e => e.stopPropagation()}>
                      <Button variant="ghost" size="icon" className="h-7 w-7">
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setSelected(inv)}>
                        <Eye className="mr-2 h-4 w-4" />View
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={(e) => handleDownload(inv, e as any)}>
                        {downloadingId === inv.id
                          ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          : <Download className="mr-2 h-4 w-4" />}
                        Download PDF
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!isLoading && filtered.length === 0 && (
          <div className="p-10 text-center text-muted-foreground text-sm">
            {invoices?.length === 0
              ? 'No invoices yet. Click "New Invoice" to create one.'
              : 'No invoices match your filters.'}
          </div>
        )}
      </div>
      <div className="mt-2 text-xs text-muted-foreground">
        Showing {filtered.length} of {invoices?.length ?? 0} invoices
      </div>

      {/* New Invoice Dialog */}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="max-w-6xl">
          <DialogHeader>
            <DialogTitle>New Invoice</DialogTitle>
          </DialogHeader>
          <InvoiceForm
            onSuccess={() => setNewOpen(false)}
            onCancel={() => setNewOpen(false)}
          />
        </DialogContent>
      </Dialog>

      {/* Detail Dialog */}
      {selected && (
        <InvoiceDetailDialog
          invoice={selected}
          open={!!selected}
          onOpenChange={v => { if (!v) setSelected(null); }}
          onMutated={() => setSelected(null)}
        />
      )}
    </>
  );
}
