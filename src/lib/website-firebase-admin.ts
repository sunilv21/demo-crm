// Minimal Firebase Admin for the travel website's Firestore.
// Intentionally does NOT import firebase-admin/auth — that pulls in
// jwks-rsa → jose (ESM-only) which crashes serverless functions unless
// the full serverExternalPackages chain works perfectly.
// This file only needs firebase-admin/app + firebase-admin/firestore,
// both of which are safe CJS modules.
import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

function loadWebsiteServiceAccount(): ServiceAccount | null {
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
    return sa;
  } catch {
    return null;
  }
}

function getWebsiteApp(): App | null {
  const existing = getApps().find((a) => a.name === 'website');
  if (existing) return existing;
  const sa = loadWebsiteServiceAccount();
  if (!sa) return null;
  try {
    return initializeApp({ credential: cert(sa) }, 'website');
  } catch {
    return null;
  }
}

export function getWebsiteDb() {
  const app = getWebsiteApp();
  return app ? getFirestore(app) : null;
}
