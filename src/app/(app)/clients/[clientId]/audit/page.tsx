'use client';

import { useMemo } from 'react';
import { useFirestore, useMemoFirebase, useCollection } from '@/firebase';
import { collection, query, where } from 'firebase/firestore';
import { useParams } from 'next/navigation';
import type { AuditLog } from '@/lib/types';
import { PageHeader } from '@/components/common/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { clientIdFromSlug } from '@/lib/utils';
import { ClipboardList, User, BookOpen, IndianRupee, XCircle, Trash2, Archive } from 'lucide-react';
import { format } from 'date-fns';

function actionLabel(action: string): { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' } {
  switch (action) {
    case 'client.created':    return { label: 'Client Created',    variant: 'default' };
    case 'client.updated':    return { label: 'Profile Updated',   variant: 'secondary' };
    case 'booking.created':   return { label: 'Booking Created',   variant: 'default' };
    case 'booking.updated':   return { label: 'Booking Updated',   variant: 'secondary' };
    case 'booking.deleted':   return { label: 'Booking Deleted',   variant: 'destructive' };
    case 'booking.cancelled': return { label: 'Booking Cancelled', variant: 'destructive' };
    case 'booking.payment_updated': return { label: 'Payment Added', variant: 'outline' };
    case 'booking.archived':  return { label: 'Booking Archived',  variant: 'secondary' };
    default:                  return { label: action,              variant: 'outline' };
  }
}

function ActionIcon({ action }: { action: string }) {
  if (action.startsWith('client'))            return <User className="h-4 w-4" />;
  if (action === 'booking.payment_updated')   return <IndianRupee className="h-4 w-4" />;
  if (action === 'booking.cancelled')         return <XCircle className="h-4 w-4" />;
  if (action === 'booking.deleted')           return <Trash2 className="h-4 w-4" />;
  if (action === 'booking.archived')          return <Archive className="h-4 w-4" />;
  return <BookOpen className="h-4 w-4" />;
}

function formatTimestamp(ts: any): string {
  if (!ts) return '—';
  try {
    const d = ts?.toDate ? ts.toDate() : new Date(ts);
    return format(d, 'dd MMM yyyy, hh:mm a');
  } catch {
    return '—';
  }
}

function DiffTable({ changes }: { changes: Record<string, { from: any; to: any }> }) {
  return (
    <div className="mt-2 rounded-md border text-xs overflow-hidden">
      <table className="w-full">
        <thead className="bg-muted/50">
          <tr>
            <th className="px-3 py-1.5 text-left font-medium text-muted-foreground">Field</th>
            <th className="px-3 py-1.5 text-left font-medium text-muted-foreground">Before</th>
            <th className="px-3 py-1.5 text-left font-medium text-muted-foreground">After</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(changes).map(([field, { from, to }]) => (
            <tr key={field} className="border-t">
              <td className="px-3 py-1.5 font-medium capitalize">{field.replace(/([A-Z])/g, ' $1')}</td>
              <td className="px-3 py-1.5 text-muted-foreground line-through">{String(from ?? '—')}</td>
              <td className="px-3 py-1.5">{String(to ?? '—')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AuditPage() {
  const params = useParams();
  const clientId = clientIdFromSlug(params.clientId as string);
  const firestore = useFirestore();

  const auditQuery = useMemoFirebase(
    () =>
      firestore
        ? query(
            collection(firestore, 'audit_logs'),
            where('clientId', '==', clientId)
          )
        : null,
    [firestore, clientId]
  );

  const { data: rawLogs, isLoading } = useCollection<AuditLog>(auditQuery);

  // Sort client-side — avoids needing a composite index on clientId + createdAt.
  const logs = useMemo(
    () => (rawLogs ?? []).slice().sort((a, b) => {
      const at = (a.createdAt as any)?.toDate ? (a.createdAt as any).toDate().getTime() : 0;
      const bt = (b.createdAt as any)?.toDate ? (b.createdAt as any).toDate().getTime() : 0;
      return bt - at;
    }),
    [rawLogs]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Change Log"
        description="Complete audit trail of all changes made to this client's profile and bookings."
      />

      {isLoading ? (
        <div className="space-y-3">
          {[...Array(5)].map((_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-xl" />
          ))}
        </div>
      ) : !logs || logs.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <ClipboardList className="h-10 w-10 text-muted-foreground mb-3" />
            <p className="text-sm font-medium">No changes recorded yet</p>
            <p className="text-xs text-muted-foreground mt-1">
              Changes to this client's profile and bookings will appear here.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="relative space-y-0">
          {/* Timeline line */}
          <div className="absolute left-5 top-5 bottom-5 w-px bg-border" />

          {logs.map((log) => {
            const { label, variant } = actionLabel(log.action);
            return (
              <div key={log.id} className="relative flex gap-4 pb-4">
                {/* Icon bubble */}
                <div className="relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border bg-background shadow-sm">
                  <ActionIcon action={log.action} />
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0 pt-1.5">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <Badge variant={variant} className="text-xs">{label}</Badge>
                    <span className="text-xs text-muted-foreground">{formatTimestamp(log.createdAt)}</span>
                    <span className="text-xs text-muted-foreground">· {log.actorName}</span>
                  </div>
                  <p className="text-sm text-muted-foreground truncate">{log.targetLabel}</p>

                  {/* Changes diff */}
                  {log.metadata?.changes && Object.keys(log.metadata.changes).length > 0 && (
                    <DiffTable changes={log.metadata.changes} />
                  )}

                  {/* Payment info */}
                  {log.action === 'booking.payment_updated' && log.metadata && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      ₹{log.metadata.amount?.toLocaleString('en-IN')} via {log.metadata.mode}
                      {log.metadata.reference ? ` · Ref: ${log.metadata.reference}` : ''}
                    </div>
                  )}

                  {/* Cancellation info */}
                  {log.action === 'booking.cancelled' && log.metadata && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      {log.metadata.reason ? `Reason: ${log.metadata.reason} · ` : ''}
                      Charges: ₹{(log.metadata.cancellationCharges || 0).toLocaleString('en-IN')} ·
                      Refund: ₹{(log.metadata.refundAmount || 0).toLocaleString('en-IN')}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
