'use client';

import { addDoc, collection, Firestore, serverTimestamp } from 'firebase/firestore';

export interface CloudinaryUploadResult {
  url: string;
  publicId: string;
  name: string;
  bytes: number;
  mimeType: string;
  folder: string;
}

/** Upload a file to Cloudinary unsigned and return metadata. */
export async function uploadToCloudinary(
  file: File,
  folder = 'general'
): Promise<CloudinaryUploadResult> {
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const preset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;

  if (!cloudName || !preset) {
    throw new Error(
      'Cloudinary is not configured. Add NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME and NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET to your .env file.'
    );
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', preset);
  formData.append('folder', folder);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
    method: 'POST',
    body: formData,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || 'Upload failed');
  }

  const data = await res.json();
  return {
    url: data.secure_url as string,
    publicId: data.public_id as string,
    name: file.name,
    bytes: data.bytes as number,
    mimeType: file.type,
    folder,
  };
}

/** Upload a file to Cloudinary and record it in the media_library collection. */
export async function uploadToMediaLibrary(
  file: File,
  firestore: Firestore,
  userId: string,
  userName: string,
  folder = 'media'
): Promise<CloudinaryUploadResult> {
  const result = await uploadToCloudinary(file, folder);

  await addDoc(collection(firestore, 'media_library'), {
    url: result.url,
    name: result.name,
    folder: result.folder,
    bytes: result.bytes,
    mimeType: result.mimeType,
    uploadedBy: userId,
    uploadedByName: userName,
    createdAt: serverTimestamp(),
  });

  return result;
}
