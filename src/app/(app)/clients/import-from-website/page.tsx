'use client';

import { useEffect, useState, useMemo } from 'react';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  CheckCircle2,
  Download,
  Globe,
  Loader2,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/lib/utils';

interface WebsiteApplication {
  id: string;
  _type: 'application';
  fullName: string;
  email: string;
  phone: string;
  reference: string;
  preferredDestination: string;
  services: string;
  pax: number;
  crmClientId: string | null;
  crmBookingId: string | null;
  createdAt: string | null;
}

interface WebsiteConsultation {
  id: string;
  _type: 'consultation';
  fullName: string;
  email: string;
  phone: string;
  reference: string;
  serviceType: string;
  message: string;
  destination: string;
  crmLeadId: string | null;
  createdAt: string | null;
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch { return '—'; }
}

function SearchBar({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative flex-1 max-w-sm">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
      <Input placeholder="Search name, email, phone…" className="pl-9" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function ImportBtn({
  id,
  alreadyImported,
  onImport,
}: {
  id: string;
  alreadyImported: boolean;
  onImport: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(alreadyImported);

  const handle = async () => {
    setBusy(true);
    await onImport();
    setDone(true);
    setBusy(false);
  };

  if (done) {
    return (
      <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 gap-1 font-normal">
        <CheckCircle2 className="h-3 w-3" /> In CRM
      </Badge>
    );
  }

  return (
    <Button size="sm" variant="outline" className="gap-1.5 border-sky-300 text-sky-700 hover:bg-sky-50" onClick={handle} disabled={busy}>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
      Import
    </Button>
  );
}

export default function ImportFromWebsitePage() {
  const { toast } = useToast();
  const [applications, setApplications] = useState<WebsiteApplication[]>([]);
  const [consultations, setConsultations] = useState<WebsiteConsultation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [appSearch, setAppSearch] = useState('');
  const [conSearch, setConSearch] = useState('');
  const [bulkImporting, setBulkImporting] = useState(false);

  const fetchAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/website-applications');
      const text = await res.text();
      let json: any;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(`Server returned an unexpected response (HTTP ${res.status}). Check that WEBSITE_FIREBASE_SERVICE_ACCOUNT is configured and the server has been restarted.`);
      }
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to load');
      setApplications(json.applications ?? []);
      setConsultations(json.consultations ?? []);
    } catch (e: any) {
      setError(e?.message ?? 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchAll(); }, []);

  const filteredApps = useMemo(() => {
    const t = appSearch.toLowerCase();
    return applications.filter(
      (a) => !t || a.fullName.toLowerCase().includes(t) || a.email.toLowerCase().includes(t) ||
        a.phone.includes(t) || a.reference.toLowerCase().includes(t) || a.preferredDestination.toLowerCase().includes(t)
    );
  }, [applications, appSearch]);

  const filteredCon = useMemo(() => {
    const t = conSearch.toLowerCase();
    return consultations.filter(
      (c) => !t || c.fullName.toLowerCase().includes(t) || c.email.toLowerCase().includes(t) ||
        c.phone.includes(t) || c.serviceType.toLowerCase().includes(t) || c.destination.toLowerCase().includes(t)
    );
  }, [consultations, conSearch]);

  const pendingApps = applications.filter((a) => !a.crmBookingId).length;
  const pendingCon = consultations.filter((c) => !c.crmLeadId).length;
  const totalPending = pendingApps + pendingCon;

  const importApplication = async (app: WebsiteApplication) => {
    const res = await fetch('/api/website-applications/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ applicationId: app.id }),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) throw new Error(json.error || 'Import failed');
    setApplications((prev) => prev.map((a) => a.id === app.id ? { ...a, crmBookingId: json.bookingId ?? 'imported', crmClientId: json.clientId ?? null } : a));
    toast({ title: 'Imported', description: `${app.fullName} → client & booking created` });
  };

  const importConsultation = async (con: WebsiteConsultation, collection: string) => {
    const res = await fetch('/api/website-applications/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ consultationId: con.id, consultationCollection: collection }),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) throw new Error(json.error || 'Import failed');
    setConsultations((prev) => prev.map((c) => c.id === con.id ? { ...c, crmLeadId: json.leadId ?? 'imported' } : c));
    toast({ title: 'Lead created', description: `${con.fullName} added to CRM leads` });
  };

  const handleBulkImport = async () => {
    setBulkImporting(true);
    try {
      const res = await fetch('/api/website-applications/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ importAll: true }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Bulk import failed');
      toast({
        title: `Imported ${json.imported} record${json.imported !== 1 ? 's' : ''} to CRM`,
        description: json.skipped > 0 ? `${json.skipped} were already in CRM.` : undefined,
      });
      await fetchAll();
    } catch (e: any) {
      toast({ title: 'Bulk import failed', description: e?.message, variant: 'destructive' });
    } finally {
      setBulkImporting(false);
    }
  };

  const SkeletonRows = () => (
    <>
      {Array.from({ length: 5 }).map((_, i) => (
        <TableRow key={i}>
          {Array.from({ length: 6 }).map((_, j) => (
            <TableCell key={j}><Skeleton className="h-4 w-24" /></TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Import from Website"
        description="Applications and consultations submitted on the travel website."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={fetchAll} disabled={loading}>
              <RefreshCw className={cn('h-4 w-4 mr-2', loading && 'animate-spin')} />
              Refresh
            </Button>
            {totalPending > 0 && (
              <Button size="sm" className="gap-2 bg-sky-600 hover:bg-sky-700 text-white" onClick={handleBulkImport} disabled={bulkImporting}>
                {bulkImporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                Import All ({totalPending})
              </Button>
            )}
          </div>
        }
      />

      {error && (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive space-y-1">
          <p className="font-semibold">Could not load website data</p>
          <p>{error}</p>
          {error.includes('WEBSITE_FIREBASE') && (
            <p className="text-xs opacity-80 mt-1">
              Ensure <code className="font-mono bg-destructive/20 px-1 rounded">WEBSITE_FIREBASE_SERVICE_ACCOUNT</code> is in your <code className="font-mono bg-destructive/20 px-1 rounded">.env</code> and the server has been restarted.
            </p>
          )}
        </div>
      )}

      <Tabs defaultValue="applications">
        <TabsList>
          <TabsTrigger value="applications">
            Applications
            {pendingApps > 0 && <Badge className="ml-2 bg-sky-100 text-sky-700 hover:bg-sky-100">{pendingApps}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="consultations">
            Consultations & Leads
            {pendingCon > 0 && <Badge className="ml-2 bg-sky-100 text-sky-700 hover:bg-sky-100">{pendingCon}</Badge>}
          </TabsTrigger>
        </TabsList>

        {/* ── Applications tab ─────────────────────────────────────────── */}
        <TabsContent value="applications" className="space-y-4 mt-4">
          <div className="flex items-center gap-3 flex-wrap">
            <SearchBar value={appSearch} onChange={setAppSearch} />
            {!loading && (
              <p className="text-sm text-muted-foreground">
                {applications.length} total · {pendingApps} not in CRM
              </p>
            )}
          </div>
          <div className="rounded-xl border bg-card overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Applicant</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead>Destination</TableHead>
                  <TableHead>Service</TableHead>
                  <TableHead className="text-center">PAX</TableHead>
                  <TableHead>Submitted</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading && <SkeletonRows />}
                {!loading && filteredApps.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-12 text-muted-foreground">
                      {appSearch ? 'No matches.' : 'No applications found on the website.'}
                    </TableCell>
                  </TableRow>
                )}
                {!loading && filteredApps.map((app) => (
                  <TableRow key={app.id} className={app.crmBookingId ? 'opacity-60' : ''}>
                    <TableCell>
                      <div className="font-medium">{app.fullName || '—'}</div>
                      <div className="text-xs text-muted-foreground">{app.email || app.phone}</div>
                    </TableCell>
                    <TableCell><span className="font-mono text-xs">{app.reference || '—'}</span></TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <Globe className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span className="text-sm">{app.preferredDestination || '—'}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={app.services === 'visa' ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-violet-50 text-violet-700 border-violet-200'}>
                        {app.services === 'visa' ? 'Visa' : app.services === 'fullPackage' ? 'Full Package' : 'Package'}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-center">
                      <div className="flex items-center justify-center gap-1">
                        <Users className="h-3.5 w-3.5 text-muted-foreground" />
                        <span>{app.pax}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground whitespace-nowrap">{formatDate(app.createdAt)}</TableCell>
                    <TableCell className="text-right">
                      {app.crmBookingId ? (
                        <div className="flex items-center justify-end gap-2">
                          <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 gap-1 font-normal">
                            <CheckCircle2 className="h-3 w-3" /> In CRM
                          </Badge>
                          {app.crmClientId && (
                            <Button asChild variant="ghost" size="sm" className="h-7 text-xs">
                              <Link href={`/clients/${app.crmClientId}`}>View</Link>
                            </Button>
                          )}
                        </div>
                      ) : (
                        <ImportBtn
                          id={app.id}
                          alreadyImported={false}
                          onImport={() => importApplication(app)}
                        />
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        {/* ── Consultations tab ─────────────────────────────────────────── */}
        <TabsContent value="consultations" className="space-y-4 mt-4">
          <div className="flex items-center gap-3 flex-wrap">
            <SearchBar value={conSearch} onChange={setConSearch} />
            {!loading && (
              <p className="text-sm text-muted-foreground">
                {consultations.length} total · {pendingCon} not in CRM
              </p>
            )}
          </div>
          <div className="rounded-xl border bg-card overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Destination</TableHead>
                  <TableHead>Message</TableHead>
                  <TableHead>Submitted</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading && <SkeletonRows />}
                {!loading && filteredCon.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-12 text-muted-foreground">
                      {conSearch ? 'No matches.' : 'No consultations found on the website.'}
                    </TableCell>
                  </TableRow>
                )}
                {!loading && filteredCon.map((con) => {
                  const collection =
                    con.serviceType === 'Package Booking' ? 'package_bookings'
                    : con.serviceType === 'Travel Plan' ? 'travel_plans'
                    : con.serviceType === 'Quote Request' ? 'quote_requests'
                    : 'consultations';
                  return (
                    <TableRow key={con.id} className={con.crmLeadId ? 'opacity-60' : ''}>
                      <TableCell>
                        <div className="font-medium">{con.fullName || '—'}</div>
                      </TableCell>
                      <TableCell>
                        <div className="text-sm">{con.email || '—'}</div>
                        <div className="text-xs text-muted-foreground flex items-center gap-1">
                          <Phone className="h-3 w-3" />{con.phone || '—'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 text-xs">
                          {con.serviceType || 'Consultation'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm">{con.destination || '—'}</TableCell>
                      <TableCell className="max-w-[200px]">
                        <div className="flex items-start gap-1 text-xs text-muted-foreground">
                          <MessageSquare className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                          <span className="line-clamp-2">{con.message || '—'}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground whitespace-nowrap">{formatDate(con.createdAt)}</TableCell>
                      <TableCell className="text-right">
                        {con.crmLeadId ? (
                          <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 gap-1 font-normal">
                            <CheckCircle2 className="h-3 w-3" /> In CRM
                          </Badge>
                        ) : (
                          <ImportBtn
                            id={con.id}
                            alreadyImported={false}
                            onImport={() => importConsultation(con, collection)}
                          />
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
