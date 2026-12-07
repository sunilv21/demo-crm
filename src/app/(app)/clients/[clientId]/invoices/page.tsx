'use client';

import { useState, useMemo } from 'react';
import { PageHeader } from '@/components/common/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { PlusCircle, Download, Eye, Loader2 } from 'lucide-react';
import { useAppUser, useCollection, useFirestore, useMemoFirebase } from '@/firebase';
import { collection, query, where } from 'firebase/firestore';
import type { Invoice } from '@/lib/types';
import { useParams } from 'next/navigation';
import { clientIdFromSlug, formatINR } from '@/lib/utils';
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

function fmtDate(iso?: string | null): string {
  if (!iso) return '—';
  try { return format(new Date(iso), 'dd MMM yyyy'); } catch { return iso; }
}

export default function ClientInvoicesPage() {
  const params = useParams();
  const clientId = clientIdFromSlug(params.clientId as string);
  const firestore = useFirestore();
  const { canManageInvoices } = useAppUser();
  const { toast } = useToast();
  const [newOpen, setNewOpen] = useState(false);
  const [selected, setSelected] = useState<Invoice | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const invoicesQuery = useMemoFirebase(
    () => (firestore && canManageInvoices && clientId
      ? query(collection(firestore, 'invoices'), where('clientId', '==', clientId))
      : null),
    [firestore, canManageInvoices, clientId],
  );
  const { data: invoices, isLoading } = useCollection<Invoice>(invoicesQuery);

  const stats = useMemo(() => {
    const list = (invoices ?? []).filter(i => i.status !== 'cancelled');
    return {
      total: list.reduce((s, i) => s + (i.total || 0), 0),
      paid: list.reduce((s, i) => s + (i.amountPaid || 0), 0),
      due: list.reduce((s, i) => s + (i.amountDue || 0), 0),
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

  if (!canManageInvoices) {
    return (
      <>
        <PageHeader title="Client Invoices" description="Manage invoices for this client." />
        <div className="rounded-lg border bg-card p-8 text-center text-muted-foreground">
          You don&apos;t have permission to view invoices.
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Invoices" description="Invoices for this client.">
        <Button onClick={() => setNewOpen(true)}>
          <PlusCircle className="mr-2 h-4 w-4" />New Invoice
        </Button>
      </PageHeader>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3 mb-4">
        {[
          { label: 'Total Invoiced', value: formatINR(stats.total), color: 'text-foreground' },
          { label: 'Total Paid', value: formatINR(stats.paid), color: 'text-green-600' },
          { label: 'Balance Due', value: formatINR(stats.due), color: stats.due > 0 ? 'text-red-600' : 'text-green-600' },
        ].map(s => (
          <div key={s.label} className="rounded-lg border bg-card px-4 py-3">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className={`text-lg font-semibold ${s.color}`}>{s.value}</p>
          </div>
        ))}
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Invoice #</TableHead>
                <TableHead>Issue Date</TableHead>
                <TableHead>Due Date</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Paid</TableHead>
                <TableHead className="text-right">Due</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-20"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={i}>
                  {[1,2,3,4,5,6,7,8].map(j => <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>)}
                </TableRow>
              ))}
              {!isLoading && (invoices ?? []).map(inv => (
                <TableRow key={inv.id} className="cursor-pointer" onClick={() => setSelected(inv)}>
                  <TableCell className="font-mono font-medium">{inv.invoiceNumber}</TableCell>
                  <TableCell className="text-xs">{fmtDate(inv.issueDate)}</TableCell>
                  <TableCell className="text-xs">{fmtDate(inv.dueDate)}</TableCell>
                  <TableCell className="text-right">{formatINR(inv.total || 0)}</TableCell>
                  <TableCell className="text-right text-green-600">{formatINR(inv.amountPaid || 0)}</TableCell>
                  <TableCell className={`text-right ${(inv.amountDue || 0) > 0 ? 'text-red-600' : 'text-green-600'}`}>
                    {formatINR(inv.amountDue || 0)}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={`text-xs capitalize ${STATUS_COLORS[inv.status] || ''}`}>
                      {inv.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="flex items-center gap-1">
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setSelected(inv)}>
                      <Eye className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={e => handleDownload(inv, e)}>
                      {downloadingId === inv.id
                        ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        : <Download className="h-3.5 w-3.5" />}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {!isLoading && (invoices ?? []).length === 0 && (
            <div className="p-8 text-center text-muted-foreground text-sm">
              No invoices for this client yet.
            </div>
          )}
        </CardContent>
      </Card>

      {/* New Invoice Dialog */}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="max-w-6xl">
          <DialogHeader>
            <DialogTitle>New Invoice</DialogTitle>
          </DialogHeader>
          <InvoiceForm
            clientId={clientId}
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
