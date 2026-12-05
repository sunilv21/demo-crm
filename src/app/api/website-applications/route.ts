import { NextResponse } from 'next/server';
import { getWebsiteDb } from '@/lib/website-firebase-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function toIso(ts: any): string | null {
  try {
    if (!ts) return null;
    if (ts?.toDate) return ts.toDate().toISOString();
    if (typeof ts === 'string') return ts;
    return null;
  } catch {
    return null;
  }
}

function sortByCreatedAt<T extends { createdAt: string | null }>(arr: T[]): T[] {
  return arr.sort((a, b) => {
    const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tb - ta;
  });
}

export async function GET() {
  let db: ReturnType<typeof getWebsiteDb>;
  try {
    db = getWebsiteDb();
  } catch (initErr: any) {
    console.error('[website-applications GET] websiteDb init error:', initErr?.message);
    return NextResponse.json(
      { ok: false, error: `Firebase init error: ${initErr?.message ?? 'unknown'}` },
      { status: 500 }
    );
  }

  if (!db) {
    return NextResponse.json(
      { ok: false, error: 'Website Firebase not configured. Add WEBSITE_FIREBASE_SERVICE_ACCOUNT to your environment.' },
      { status: 503 }
    );
  }

  try {
    // Fetch both collections in parallel — no orderBy to avoid index requirement
    const [appsSnap, consultSnap, pkgSnap, travelPlanSnap, quoteSnap] = await Promise.all([
      db.collection('website_applications').get(),
      db.collection('consultations').get().catch(() => null),
      db.collection('package_bookings').get().catch(() => null),
      db.collection('travel_plans').get().catch(() => null),
      db.collection('quote_requests').get().catch(() => null),
    ]);

    const applications = sortByCreatedAt(
      appsSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          _type: 'application' as const,
          fullName: data.fullName ?? data.name ?? '',
          email: data.email ?? '',
          phone: data.phone ?? '',
          reference: data.reference ?? '',
          preferredDestination: data.preferredDestination ?? data.destination ?? '',
          services: data.services ?? 'visa',
          travelPurpose: data.travelPurpose ?? '',
          travelDateFrom: data.travelDateFrom ?? null,
          travelDateTo: data.travelDateTo ?? null,
          pax: data.pax ?? 1,
          budget: data.budget ?? null,
          nationality: data.nationality ?? '',
          dateOfBirth: data.dateOfBirth ?? null,
          gender: data.gender ?? null,
          additionalServices: data.additionalServices ?? [],
          hotelPreference: data.hotelPreference ?? '',
          companions: data.companions ?? [],
          notes: data.notes ?? '',
          status: data.status ?? 'submitted',
          crmClientId: data.crmClientId ?? null,
          crmBookingId: data.crmBookingId ?? null,
          crmLeadId: data.crmLeadId ?? null,
          importedAt: toIso(data.importedAt),
          createdAt: toIso(data.createdAt),
        };
      })
    );

    const consultations = sortByCreatedAt([
      ...(consultSnap?.docs ?? []).map((d) => {
        const data = d.data();
        return {
          id: d.id,
          _type: 'consultation' as const,
          fullName: data.fullName ?? data.name ?? '',
          email: data.email ?? '',
          phone: data.phone ?? '',
          reference: data.reference ?? '',
          serviceType: data.serviceType ?? '',
          message: data.message ?? '',
          destination: data.destination ?? '',
          crmLeadId: data.crmLeadId ?? null,
          importedAt: toIso(data.importedAt),
          createdAt: toIso(data.createdAt),
        };
      }),
      ...(travelPlanSnap?.docs ?? []).map((d) => {
        const data = d.data();
        return {
          id: d.id,
          _type: 'consultation' as const,
          fullName: data.fullName ?? data.name ?? '',
          email: data.email ?? '',
          phone: data.phone ?? '',
          reference: data.reference ?? '',
          serviceType: 'Travel Plan',
          message: data.message ?? data.notes ?? '',
          destination: data.destination ?? data.preferredDestination ?? '',
          crmLeadId: data.crmLeadId ?? null,
          importedAt: toIso(data.importedAt),
          createdAt: toIso(data.createdAt),
        };
      }),
      ...(quoteSnap?.docs ?? []).map((d) => {
        const data = d.data();
        return {
          id: d.id,
          _type: 'consultation' as const,
          fullName: data.fullName ?? data.name ?? '',
          email: data.email ?? '',
          phone: data.phone ?? '',
          reference: data.reference ?? '',
          serviceType: 'Quote Request',
          message: data.message ?? data.notes ?? '',
          destination: data.destination ?? data.preferredDestination ?? '',
          crmLeadId: data.crmLeadId ?? null,
          importedAt: toIso(data.importedAt),
          createdAt: toIso(data.createdAt),
        };
      }),
      ...(pkgSnap?.docs ?? []).map((d) => {
        const data = d.data();
        return {
          id: d.id,
          _type: 'consultation' as const,
          fullName: data.leadName ?? data.fullName ?? data.name ?? '',
          email: data.leadEmail ?? data.email ?? '',
          phone: data.phone ?? '',
          reference: data.reference ?? '',
          serviceType: 'Package Booking',
          message: data.specialRequests ?? data.notes ?? '',
          destination: data.destination ?? '',
          crmLeadId: data.crmLeadId ?? null,
          importedAt: toIso(data.importedAt),
          createdAt: toIso(data.createdAt),
        };
      }),
    ]);

    return NextResponse.json({ ok: true, applications, consultations });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to fetch applications';
    console.error('[website-applications GET]', err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
