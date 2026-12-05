import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/api-auth';
import { getAdminStorage } from '@/lib/firebase-admin-storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export async function POST(req: NextRequest) {
  const auth = await requireRole(req, ['admin', 'manager', 'agent']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const formData = await req.formData().catch(() => null);
  const file = formData?.get('image') as File | null;
  if (!file) return NextResponse.json({ error: 'No image provided.' }, { status: 400 });
  if (!ALLOWED_TYPES.includes(file.type)) {
    return NextResponse.json({ error: 'Only JPG, PNG, GIF and WebP images are allowed.' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: 'Image must be under 5 MB.' }, { status: 400 });
  }

  try {
    const bucket = getAdminStorage();
    const ext = file.type.split('/')[1] || 'jpg';
    const path = `whatsapp-campaign-images/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const bytes = await file.arrayBuffer();
    const fileRef = bucket.file(path);
    await fileRef.save(Buffer.from(bytes), { contentType: file.type, resumable: false });
    await fileRef.makePublic();
    const publicUrl = `https://storage.googleapis.com/${bucket.name}/${path}`;
    return NextResponse.json({ ok: true, url: publicUrl });
  } catch (err: any) {
    console.error('[upload-image]', err?.message);
    return NextResponse.json({ error: err?.message || 'Upload failed.' }, { status: 500 });
  }
}
