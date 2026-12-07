"use client";

import { collection, query, where, orderBy } from "firebase/firestore";
import { useAppUser, useCollection, useFirestore, useMemoFirebase } from "@/firebase";
import type { CustomerLog, Client } from "@/lib/types";
import { Skeleton } from "./ui/skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { Badge } from "./ui/badge";
import { format } from 'date-fns';
import Link from "next/link";
import { clientSlug } from "@/lib/utils";
import { useMemo, useState } from "react";
import { Input } from "./ui/input";
import { Search, User } from "lucide-react";

const LogItemSkeleton = () => (
    <div className="flex items-start gap-4">
        <Skeleton className="h-9 w-9 rounded-full" />
        <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/4" />
            <Skeleton className="h-8 w-full" />
        </div>
    </div>
);

export function CustomerLogs({ clientId }: { clientId?: string }) {
  const firestore = useFirestore();
  const { authUser, isAdminOrManager, isLoading: appUserLoading } = useAppUser();
  const [searchTerm, setSearchTerm] = useState('');

  const ready = !!firestore && !!authUser && !appUserLoading;

  const logsQuery = useMemoFirebase(() => {
    if (!ready) return null;
    const col = collection(firestore!, "customer_logs");

    if (clientId) {
      return query(col, where("clientId", "==", clientId), orderBy("createdAt", "desc"));
    }
    return col;
  }, [ready, firestore, clientId]);

  const { data: logs, isLoading, error } = useCollection<CustomerLog>(logsQuery);

  // On the global feed, non-admins may only see activity for clients assigned
  // to them (plus their own actions). Fetch their clients to scope by.
  const myClientsQuery = useMemoFirebase(() => {
    if (!ready || clientId || isAdminOrManager || !authUser) return null;
    return query(collection(firestore!, "clients"), where("assignedEmployees", "array-contains", authUser.uid));
  }, [ready, clientId, isAdminOrManager, authUser, firestore]);
  const { data: myClients } = useCollection<Client>(myClientsQuery);
  const myClientIds = useMemo(() => new Set((myClients ?? []).map((c) => c.id)), [myClients]);

  // Load all clients (IDs only needed) to detect deleted ones in the global feed.
  const allClientsQuery = useMemoFirebase(() => {
    if (!ready || clientId) return null;
    return collection(firestore!, 'clients');
  }, [ready, firestore, clientId]);
  const { data: allClients, isLoading: clientsLoading } = useCollection<Client>(allClientsQuery);
  const validClientIds = useMemo(() => new Set((allClients ?? []).map((c) => c.id)), [allClients]);

  const scopedLogs = useMemo(() => {
    if (clientId || isAdminOrManager) return logs ?? [];
    return (logs ?? []).filter(
      (l) => myClientIds.has(l.clientId) || l.userId === authUser?.uid || l.createdBy === authUser?.uid
    );
  }, [logs, clientId, isAdminOrManager, myClientIds, authUser?.uid]);

  const sortedLogs = useMemo(() => {
    return [...scopedLogs].sort((a, b) => {
      const aTime = a.createdAt?.toDate ? a.createdAt.toDate().getTime() : 0;
      const bTime = b.createdAt?.toDate ? b.createdAt.toDate().getTime() : 0;
      return bTime - aTime;
    });
  }, [scopedLogs]);

  const filteredLogs = useMemo(() => {
    if (!searchTerm) return sortedLogs;
    const lowercasedTerm = searchTerm.toLowerCase();
    return sortedLogs.filter(log => 
        (log.clientName && log.clientName.toLowerCase().includes(lowercasedTerm)) ||
        (log.userName && log.userName.toLowerCase().includes(lowercasedTerm)) ||
        (log.activity && log.activity.toLowerCase().includes(lowercasedTerm))
    );
  }, [sortedLogs, searchTerm]);

  if (error) return <p className="text-destructive">Error: {error.message}</p>;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <CardTitle>{clientId ? 'Logs Feed' : 'Activity Feed'}</CardTitle>
            {!clientId && (
                <div className="relative max-w-sm w-full">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Search logs by client, user, or content..."
                        className="pl-10 w-full"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>
            )}
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-8">
            {isLoading && Array.from({length: 3}).map((_, i) => <LogItemSkeleton key={i}/>)}
            {!isLoading && filteredLogs?.map(log => (
                <div key={log.id} className="flex items-start gap-4">
                    <Avatar className="h-9 w-9">
                        <AvatarFallback>
                            <User className="h-5 w-5" />
                        </AvatarFallback>
                    </Avatar>
                    <div className="flex-1">
                        <div className="flex items-center justify-between">
                            <div className="text-sm font-medium text-foreground">
                                {log.userName || 'System'}
                                {!clientId && log.clientName && (
                                    <>
                                        {' on '}
                                        {!clientsLoading && !validClientIds.has(log.clientId) ? (
                                          <span className="inline-flex items-center gap-1.5">
                                            <span className="font-semibold text-muted-foreground line-through">{log.clientName}</span>
                                            <Badge variant="destructive" className="text-[10px] px-1.5 py-0 h-4">Deleted</Badge>
                                          </span>
                                        ) : (
                                          <Link href={`/clients/${clientSlug(log.clientName ?? '', log.clientId)}`} className="font-semibold text-primary hover:underline">
                                            {log.clientName}
                                          </Link>
                                        )}
                                    </>
                                )}
                            </div>
                            <p className="text-xs text-muted-foreground">
                                {log.createdAt?.toDate ? format(log.createdAt.toDate(), "dd MMM yyyy, hh:mm a") : 'Just now'}
                            </p>
                        </div>
                        <p className="text-sm text-muted-foreground">{log.activity}</p>
                    </div>
                </div>
            ))}
            {!isLoading && filteredLogs?.length === 0 && (
                <div className="text-center py-8 text-muted-foreground">
                    <p>{searchTerm ? 'No logs match your search.' : 'No customer logs found.'}</p>
                </div>
            )}
        </div>
      </CardContent>
    </Card>
  );
}
