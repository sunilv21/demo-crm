import { NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { adminDb } from '@/lib/firebase-admin';
import { getWebsiteDb } from '@/lib/website-firebase-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  applicationId: z.string().min(1).max(128).optional(),
  consultationId: z.string().min(1).max(128).optional(),
  consultationCollection: z.string().min(1).max(80).optional(),
  importAll: z.boolean().optional(),
});

function initialsFrom(name: string): string {
  return (
    name.split(/\s+/).filter(Boolean).map((p) => p[0]?.toUpperCase()).slice(0, 2).join('') || 'SV'
  );
}

async function importApplication(
  appData: Record<string, any>,
  appId: string,
  crmDb: ReturnType<typeof adminDb>,
  siteDb: ReturnType<typeof getWebsiteDb>,
): Promise<{ status: 'imported' | 'already_imported'; clientId?: string; bookingId?: string }> {
  if (appData.crmBookingId) {
    return { status: 'already_imported', clientId: appData.crmClientId, bookingId: appData.crmBookingId };
  }

  const email = (appData.email ?? '').toString().trim().toLowerCase();
  const phone = (appData.phone ?? '').toString().trim();
  const phoneDigits = phone.replace(/[^0-9]/g, '');
  const phoneSuffix10 = phoneDigits.slice(-10);
  const fullName = (appData.fullName ?? appData.name ?? 'Unknown').toString().trim();
  const reference = (appData.reference ?? `IMP-${appId.slice(0, 8)}`).toString();
  const services = appData.services ?? 'visa';
  const avatar = initialsFrom(fullName);

  // ── Find or create client ──────────────────────────────────────────────────
  let existingClientId: string | null = appData.crmClientId ?? null;
  let existingClientName: string | null = null;

  if (!existingClientId && email) {
    const snap = await crmDb.collection('clients').where('email', '==', email).limit(1).get();
    if (!snap.empty) {
      existingClientId = snap.docs[0].id;
      existingClientName = (snap.docs[0].data().name as string) || fullName;
    }
  }
  if (!existingClientId && phoneSuffix10) {
    const snap = await crmDb.collection('clients').where('phoneSuffix10', '==', phoneSuffix10).limit(1).get();
    if (!snap.empty) {
      existingClientId = snap.docs[0].id;
      existingClientName = (snap.docs[0].data().name as string) || fullName;
    }
  }

  const isReturning = !!existingClientId;
  const clientRef = isReturning
    ? crmDb.collection('clients').doc(existingClientId!)
    : crmDb.collection('clients').doc();
  const clientName = existingClientName ?? fullName;

  // ── Booking doc ────────────────────────────────────────────────────────────
  const bookingType = services === 'visa' ? 'visa' : 'package';
  const bookingRef = crmDb.collection('bookings').doc();
  const bookingDoc: Record<string, unknown> = {
    clientId: clientRef.id,
    clientName,
    bookingType,
    destination: appData.preferredDestination ?? appData.destination ?? '',
    startDate: appData.travelDateFrom ?? new Date().toISOString().slice(0, 10),
    endDate: appData.travelDateTo ?? null,
    status: 'draft',
    visaStatus: 'toStart',
    progress: 10,
    total: 0,
    pax: appData.pax ?? 1,
    companions: appData.companions ?? [],
    hotelPreference: appData.hotelPreference ?? '',
    additionalServices: appData.additionalServices ?? [],
    travelPurpose: appData.travelPurpose ?? '',
    services,
    applicationReference: reference,
    sourceWebsite: 'unfoldmaps.com',
    remarks: appData.notes ?? '',
    importedFromWebsite: true,
    websiteDocRef: { collection: 'website_applications', id: appId },
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    createdBy: 'website-import',
    updatedBy: 'website-import',
  };

  // ── Lead doc ───────────────────────────────────────────────────────────────
  const leadRef = crmDb.collection('leads').doc();
  const leadDoc = {
    name: fullName,
    email,
    phone,
    avatar,
    status: 'new' as const,
    source: 'website:application',
    reference,
    destination: appData.preferredDestination ?? '',
    message: appData.notes ?? null,
    localRef: { collection: 'website_applications', id: appId },
    clientRef: { collection: 'clients', id: clientRef.id },
    bookingRef: { collection: 'bookings', id: bookingRef.id },
    sourceWebsite: 'unfoldmaps.com',
    phoneDigits,
    phoneSuffix10,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    createdBy: 'website-import',
    updatedBy: 'website-import',
  };

  // ── Batch write ────────────────────────────────────────────────────────────
  const batch = crmDb.batch();

  if (!isReturning) {
    const clientDoc: Record<string, unknown> = {
      name: fullName,
      email,
      phone,
      avatar,
      preferences: appData.notes ?? '',
      status: 'prospect',
      nationality: appData.nationality ?? '',
      preferredDestination: appData.preferredDestination ?? '',
      travelPurpose: appData.travelPurpose ?? '',
      pax: appData.pax ?? 1,
      services,
      additionalServices: appData.additionalServices ?? [],
      hotelPreference: appData.hotelPreference ?? '',
      companions: appData.companions ?? [],
      requiredDocuments: [],
      visaHistory: [],
      previousTrips: [],
      reference,
      sourceWebsite: 'unfoldmaps.com',
      phoneDigits,
      phoneSuffix10,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdBy: 'website-import',
      updatedBy: 'website-import',
    };
    if (appData.dateOfBirth) clientDoc.dateOfBirth = appData.dateOfBirth;
    if (appData.gender) clientDoc.gender = appData.gender;
    if (appData.travelDateFrom || appData.travelDateTo) {
      clientDoc.preferredTravelDates = { from: appData.travelDateFrom ?? null, to: appData.travelDateTo ?? null };
    }
    batch.set(clientRef, clientDoc);
  } else {
    batch.update(clientRef, { updatedAt: FieldValue.serverTimestamp(), updatedBy: 'website-import' });
  }

  batch.set(bookingRef, bookingDoc);
  batch.set(leadRef, leadDoc);
  await batch.commit();

  // Mark the website_applications doc as imported (best-effort)
  if (siteDb) {
    await siteDb.collection('website_applications').doc(appId).update({
      crmClientId: clientRef.id,
      crmBookingId: bookingRef.id,
      importedAt: FieldValue.serverTimestamp(),
      status: 'handled',
    }).catch(() => { /* ignore if update fails */ });
  }

  return { status: 'imported', clientId: clientRef.id, bookingId: bookingRef.id };
}

// ── Consultation import (creates a CRM Lead only) ─────────────────────────────
async function importConsultation(
  data: Record<string, any>,
  docId: string,
  collectionName: string,
  crmDb: ReturnType<typeof adminDb>,
  siteDb: ReturnType<typeof getWebsiteDb>,
): Promise<{ status: 'imported' | 'already_imported'; leadId?: string }> {
  if (data.crmLeadId) return { status: 'already_imported', leadId: data.crmLeadId };

  const name = (data.fullName ?? data.name ?? 'Website Lead').toString().trim();
  const email = (data.email ?? '').toString().trim().toLowerCase();
  const phone = (data.phone ?? '').toString().trim();
  const phoneDigits = phone.replace(/[^0-9]/g, '');
  const phoneSuffix10 = phoneDigits.slice(-10);
  const initials = name.split(/\s+/).map((p: string) => p[0]?.toUpperCase()).filter(Boolean).slice(0, 2).join('') || 'WL';
  const reference = (data.reference ?? `WEB-${docId.slice(0, 8)}`).toString();

  const leadDoc = {
    name,
    email,
    phone,
    avatar: initials,
    status: 'new' as const,
    source: `website:${data.serviceType ? data.serviceType.toLowerCase().replace(/\s+/g, '_') : collectionName}`,
    reference,
    destination: data.destination ?? data.preferredDestination ?? null,
    message: data.message ?? data.notes ?? null,
    localRef: { collection: collectionName, id: docId },
    sourceWebsite: 'unfoldmaps.com',
    phoneDigits,
    phoneSuffix10,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    createdBy: 'website-import',
    updatedBy: 'website-import',
  };

  const leadRef = crmDb.collection('leads').doc();
  await leadRef.set(leadDoc);

  if (siteDb) {
    await siteDb.collection(collectionName).doc(docId).update({
      crmLeadId: leadRef.id,
      importedAt: FieldValue.serverTimestamp(),
      status: 'handled',
    }).catch(() => {});
  }

  return { status: 'imported', leadId: leadRef.id };
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: parsed.error.errors[0]?.message }, { status: 400 });
  }

  const siteDb = getWebsiteDb();
  if (!siteDb) {
    return NextResponse.json(
      { ok: false, error: 'Website Firebase not configured. Add WEBSITE_FIREBASE_SERVICE_ACCOUNT to your .env file.' },
      { status: 503 }
    );
  }

  const crmDb = adminDb();
  const { applicationId, consultationId, consultationCollection, importAll } = parsed.data;

  // ── Single consultation import ─────────────────────────────────────────────
  if (consultationId && consultationCollection) {
    try {
      const docSnap = await siteDb.collection(consultationCollection).doc(consultationId).get();
      if (!docSnap.exists) return NextResponse.json({ ok: false, error: 'Document not found.' }, { status: 404 });
      const result = await importConsultation(docSnap.data() as Record<string, any>, consultationId, consultationCollection, crmDb, siteDb);
      return NextResponse.json({ ok: true, ...result });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Import failed';
      return NextResponse.json({ ok: false, error: message }, { status: 500 });
    }
  }

  try {
    if (importAll) {
      const [appsSnap, consultSnap, pkgSnap, travelSnap, quoteSnap] = await Promise.all([
        siteDb.collection('website_applications').get(),
        siteDb.collection('consultations').get().catch(() => null),
        siteDb.collection('package_bookings').get().catch(() => null),
        siteDb.collection('travel_plans').get().catch(() => null),
        siteDb.collection('quote_requests').get().catch(() => null),
      ]);

      const toImportApps = appsSnap.docs.filter((d) => !d.data().crmBookingId);
      const consultDocs = [
        ...(consultSnap?.docs ?? []).filter((d) => !d.data().crmLeadId).map((d) => ({ doc: d, col: 'consultations' })),
        ...(pkgSnap?.docs ?? []).filter((d) => !d.data().crmLeadId).map((d) => ({ doc: d, col: 'package_bookings' })),
        ...(travelSnap?.docs ?? []).filter((d) => !d.data().crmLeadId).map((d) => ({ doc: d, col: 'travel_plans' })),
        ...(quoteSnap?.docs ?? []).filter((d) => !d.data().crmLeadId).map((d) => ({ doc: d, col: 'quote_requests' })),
      ];

      const results: { id: string; status: string }[] = [];

      for (const d of toImportApps) {
        try {
          const result = await importApplication(d.data() as Record<string, any>, d.id, crmDb, siteDb);
          results.push({ id: d.id, ...result });
        } catch (e: any) {
          console.error(`[import] App ${d.id}:`, e?.message);
          results.push({ id: d.id, status: 'error' });
        }
      }

      for (const { doc: d, col } of consultDocs) {
        try {
          const result = await importConsultation(d.data() as Record<string, any>, d.id, col, crmDb, siteDb);
          results.push({ id: d.id, ...result });
        } catch (e: any) {
          console.error(`[import] Consult ${d.id}:`, e?.message);
          results.push({ id: d.id, status: 'error' });
        }
      }

      const imported = results.filter((r) => r.status === 'imported').length;
      const skipped = results.filter((r) => r.status === 'already_imported').length;
      return NextResponse.json({ ok: true, imported, skipped, total: results.length, results });
    }

    if (applicationId) {
      const appDoc = await siteDb.collection('website_applications').doc(applicationId).get();
      if (!appDoc.exists) {
        return NextResponse.json({ ok: false, error: 'Application not found.' }, { status: 404 });
      }
      const result = await importApplication(appDoc.data() as Record<string, any>, applicationId, crmDb, siteDb);
      return NextResponse.json({ ok: true, ...result });
    }

    return NextResponse.json({ ok: false, error: 'Provide applicationId or importAll: true.' }, { status: 400 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Import failed';
    console.error('[website-applications/import]', err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
