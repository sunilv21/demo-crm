'use client';

import { useDoc, useFirestore, useMemoFirebase, addDocumentNonBlocking, useUser } from '@/firebase';
import type { Client, CustomerLog } from '@/lib/types';
import { collection, doc, serverTimestamp } from 'firebase/firestore';
import { useParams } from 'next/navigation';
import { clientIdFromSlug } from '@/lib/utils';
import { ClientQuickAccess } from '@/components/clients/client-quick-access';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CustomerLogForm } from '@/components/forms/customer-log-form';
import { useToast } from '@/hooks/use-toast';
import { setDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import { FollowUpManager } from '@/components/clients/follow-up-manager';

function ClientDetailLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const params = useParams();
  const clientId = clientIdFromSlug(params.clientId as string);
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();

  const clientRef = useMemoFirebase(() => {
    if (!firestore || !clientId) return null;
    return doc(firestore, 'clients', clientId);
  }, [firestore, clientId]);
  
  const logsCollectionRef = useMemoFirebase(() => {
    if(!firestore) return null;
    return collection(firestore, 'customer_logs');
  }, [firestore]);

  const { data: client } = useDoc<Client>(clientRef);
  
  const handleUpdateClient = (updatedData: Partial<Client>) => {
    if (!clientRef) return;
    setDocumentNonBlocking(clientRef, { ...updatedData, updatedAt: serverTimestamp() }, { merge: true });
    toast({
        title: 'Client Updated',
        description: 'The client details have been successfully saved.',
    });
  };

  const handleAddLog = (newLogData: Omit<CustomerLog, 'id' | 'timestamp' | 'clientId' | 'clientName' | 'userName'>) => {
    if (!logsCollectionRef || !client || !user || !clientRef) return;
    
    // Add the new log entry
    addDocumentNonBlocking(logsCollectionRef, {
      ...newLogData,
      clientId: client.id,
      clientName: client.name,
      userName: user.displayName,
    });

    // Also update the client's updatedAt timestamp
    setDocumentNonBlocking(clientRef, { updatedAt: serverTimestamp() }, { merge: true });
    
    toast({
        title: "Log Added",
        description: "A new entry has been added to the customer's log.",
    })
  };

  return (
    <div className="relative">
      {/* Main content — right margin reserves space for the fixed aside */}
      <div className="lg:mr-80 space-y-8">
        {children}
      </div>

      {/* Fixed sidebar */}
      <aside className="hidden lg:flex flex-col gap-1.5 fixed top-10 right-6 w-72 max-h-[calc(100vh-3rem)] overflow-y-auto pr-1">
        <ClientQuickAccess />
        {client && (
          <>
            <Card>
              <CardHeader className="pb-2 pt-3 px-3">
                <CardTitle className="text-sm">Add a Log</CardTitle>
              </CardHeader>
              <CardContent className="px-3 pb-3">
                <CustomerLogForm client={client} onSubmit={handleAddLog} />
              </CardContent>
            </Card>
            <FollowUpManager client={client} />
          </>
        )}
      </aside>

      {/* Mobile: stacked below */}
      <div className="lg:hidden mt-8 space-y-6">
        <ClientQuickAccess />
        {client && (
          <>
            <Card>
              <CardHeader>
                <CardTitle>Add a Log</CardTitle>
              </CardHeader>
              <CardContent>
                <CustomerLogForm client={client} onSubmit={handleAddLog} />
              </CardContent>
            </Card>
            <FollowUpManager client={client} />
          </>
        )}
      </div>
    </div>
  );
}

export default ClientDetailLayout;
