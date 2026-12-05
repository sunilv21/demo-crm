import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getStorage } from 'firebase-admin/storage';

function getAdminApp() {
  const existing = getApps().find((a) => a.name === '[DEFAULT]') ?? getApps()[0];
  if (existing) return existing;

  const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  let jsonStr: string | undefined;
  if (b64) jsonStr = Buffer.from(b64, 'base64').toString('utf8');
  else if (raw) jsonStr = raw;
  if (!jsonStr) throw new Error('Firebase Admin credentials missing.');

  const sa = JSON.parse(jsonStr) as ServiceAccount & { private_key?: string };
  if (typeof sa.private_key === 'string' && sa.private_key.includes('\\n')) {
    sa.private_key = sa.private_key.replace(/\\n/g, '\n');
  }
  return initializeApp({ credential: cert(sa) });
}

export function getAdminStorage() {
  const app = getAdminApp();
  const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  return getStorage(app).bucket(bucketName);
}
