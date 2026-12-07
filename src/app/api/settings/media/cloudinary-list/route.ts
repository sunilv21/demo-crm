import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/api-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireRole(req, ['admin', 'manager', 'agent', 'employee']);
  if ('errorResponse' in auth) return auth.errorResponse;

  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) {
    return NextResponse.json(
      { error: 'Cloudinary credentials not configured. Set CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.' },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(req.url);
  const folder = searchParams.get('folder') ?? '';
  const nextCursor = searchParams.get('next_cursor') ?? '';

  try {
    // Cloudinary Admin API — list resources
    const params = new URLSearchParams({
      type: 'upload',
      max_results: '50',
      ...(folder ? { prefix: folder } : {}),
      ...(nextCursor ? { next_cursor: nextCursor } : {}),
    });

    const credentials = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${cloudName}/resources/image?${params}`,
      {
        headers: {
          Authorization: `Basic ${credentials}`,
        },
      }
    );

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return NextResponse.json(
        { error: err?.error?.message || 'Cloudinary API error' },
        { status: res.status }
      );
    }

    const data = await res.json();

    // Map to a simple shape the frontend expects
    const resources = (data.resources ?? []).map((r: any) => ({
      publicId: r.public_id,
      url: r.secure_url,
      bytes: r.bytes,
      format: r.format,
      createdAt: r.created_at,
      folder: r.folder ?? r.asset_folder ?? '',
    }));

    return NextResponse.json({
      resources,
      nextCursor: data.next_cursor ?? null,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to list resources' }, { status: 500 });
  }
}
