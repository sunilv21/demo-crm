// Syncs CRM booking/lead status changes back to the Unfold Maps website Firebase.
//
// When a website_application is imported into the CRM, the website doc gets
// crmBookingId / crmLeadId written on it. These triggers listen for status
// changes and push them back so the website can show live status to applicants.
//
// Requires WEBSITE_FIREBASE_SERVICE_ACCOUNT (raw JSON) or
//          WEBSITE_FIREBASE_SERVICE_ACCOUNT_BASE64 (base64 of JSON)
// set as a Cloud Functions secret / environment variable.

import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { getApps, initializeApp, cert, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

function getWebsiteDb() {
  const existing = getApps().find((a) => a.name === 'website-sync');
  const app = existing ?? (() => {
    const b64 = process.env.WEBSITE_FIREBASE_SERVICE_ACCOUNT_BASE64;
    const raw = process.env.WEBSITE_FIREBASE_SERVICE_ACCOUNT;
    let jsonStr: string | undefined;
    if (b64) jsonStr = Buffer.from(b64, 'base64').toString('utf8');
    else if (raw) jsonStr = raw;
    if (!jsonStr) return null;
    try {
      const sa = JSON.parse(jsonStr) as ServiceAccount & { private_key?: string };
      if (typeof sa.private_key === 'string' && sa.private_key.includes('\\n')) {
        sa.private_key = sa.private_key.replace(/\\n/g, '\n');
      }
      return initializeApp({ credential: cert(sa) }, 'website-sync');
    } catch {
      return null;
    }
  })();
  return app ? getFirestore(app) : null;
}

// Map CRM booking status → website-facing status label
function bookingStatusForWebsite(crmStatus: string): string {
  switch (crmStatus) {
    case 'confirmed': return 'confirmed';
    case 'completed': return 'completed';
    case 'cancelled': return 'cancelled';
    case 'hold':
    case 'pending': return 'in_review';
    case 'draft': return 'received';
    default: return crmStatus;
  }
}

// Map CRM lead status → website-facing status label
function leadStatusForWebsite(crmStatus: string): string {
  switch (crmStatus) {
    case 'converted': return 'confirmed';
    case 'closed': return 'closed';
    case 'contacted': return 'in_review';
    case 'new': return 'received';
    default: return crmStatus;
  }
}

// ── Booking status sync ────────────────────────────────────────────────────────
// Fires when any booking document changes. If the booking was imported from
// the website (importedFromWebsite === true) and status has changed, finds
// the website_applications doc with crmBookingId === this booking ID and
// updates its status.
export const syncBookingStatusToWebsite = onDocumentUpdated(
  { document: 'bookings/{bookingId}', region: 'us-central1' },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after) return;

    // Only act if status actually changed and booking came from website
    if (before.status === after.status) return;
    if (!after.importedFromWebsite) return;

    const bookingId = event.params.bookingId;
    const websiteStatus = bookingStatusForWebsite(after.status);

    const siteDb = getWebsiteDb();
    if (!siteDb) {
      logger.warn('syncBookingStatusToWebsite: website Firebase not configured');
      return;
    }

    try {
      const statusPayload = {
        crmStatus: websiteStatus,
        crmStatusRaw: after.status,
        crmStatusUpdatedAt: new Date().toISOString(),
      };

      // If the booking stores websiteDocRef, use it directly (no query needed)
      const docRef = after.websiteDocRef as { collection?: string; id?: string } | undefined;
      if (docRef?.collection && docRef?.id) {
        await siteDb.collection(docRef.collection).doc(docRef.id).update(statusPayload);
        logger.info(`syncBookingStatusToWebsite: booking ${bookingId} → ${websiteStatus}`);
        return;
      }

      // Fallback: query website_applications by crmBookingId
      const snap = await siteDb
        .collection('website_applications')
        .where('crmBookingId', '==', bookingId)
        .limit(1)
        .get();

      if (snap.empty) {
        logger.info(`syncBookingStatusToWebsite: no website doc for booking ${bookingId}`);
        return;
      }

      await snap.docs[0].ref.update(statusPayload);

      logger.info(`syncBookingStatusToWebsite: booking ${bookingId} → ${websiteStatus}`);
    } catch (err: any) {
      logger.error('syncBookingStatusToWebsite error', { bookingId, err: err?.message });
    }
  },
);

// ── Lead status sync ────────────────────────────────────────────────────────────
// Fires when any lead changes. If the lead has a localRef (set at import time),
// uses it to update the corresponding website document's status directly.
export const syncLeadStatusToWebsite = onDocumentUpdated(
  { document: 'leads/{leadId}', region: 'us-central1' },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after) return;

    if (before.status === after.status) return;

    // localRef is set on import: { collection: 'consultations', id: '...' }
    const localRef = after.localRef as { collection?: string; id?: string } | undefined;
    if (!localRef?.collection || !localRef?.id) return;

    const leadId = event.params.leadId;
    const websiteStatus = leadStatusForWebsite(after.status);

    const siteDb = getWebsiteDb();
    if (!siteDb) {
      logger.warn('syncLeadStatusToWebsite: website Firebase not configured');
      return;
    }

    try {
      await siteDb.collection(localRef.collection).doc(localRef.id).update({
        crmStatus: websiteStatus,
        crmStatusRaw: after.status,
        crmStatusUpdatedAt: new Date().toISOString(),
      });

      logger.info(`syncLeadStatusToWebsite: lead ${leadId} → ${websiteStatus} in ${localRef.collection}/${localRef.id}`);
    } catch (err: any) {
      logger.error('syncLeadStatusToWebsite error', { leadId, err: err?.message });
    }
  },
);
