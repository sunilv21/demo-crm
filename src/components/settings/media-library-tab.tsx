'use client';

import { useRef, useState, useEffect } from 'react';
import Image from 'next/image';
import { collection, deleteDoc, doc, orderBy, query } from 'firebase/firestore';
import { useCollection, useFirestore, useMemoFirebase, useUser } from '@/firebase';
import type { MediaLibraryItem } from '@/lib/types';
import { uploadToMediaLibrary } from '@/lib/cloudinary-upload';
import { formatBytes } from '@/lib/format-bytes';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { ImagePlus, Loader2, Search, Trash2, Copy, Check, RefreshCw, Images } from 'lucide-react';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';

interface CloudinaryResource {
  publicId: string;
  url: string;
  bytes: number;
  format: string;
  createdAt: string;
  folder: string;
}

export function MediaLibraryTab() {
  const firestore = useFirestore();
  const { user }  = useUser();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch]           = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [copiedId, setCopiedId]       = useState<string | null>(null);
  const [deletingId, setDeletingId]   = useState<string | null>(null);
  const [isDragging, setIsDragging]   = useState(false);

  const [cloudResources, setCloudResources]   = useState<CloudinaryResource[]>([]);
  const [cloudNextCursor, setCloudNextCursor] = useState<string | null>(null);
  const [isFetchingCloud, setIsFetchingCloud] = useState(false);

  const mediaQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'media_library'), orderBy('createdAt', 'desc'));
  }, [firestore]);
  const { data: firestoreItems, isLoading: firestoreLoading } = useCollection<MediaLibraryItem>(mediaQuery);

  async function fetchFromCloudinary(cursor?: string) {
    if (!user) return;
    setIsFetchingCloud(true);
    try {
      const idToken = await user.getIdToken();
      const params = new URLSearchParams();
      if (cursor) params.set('next_cursor', cursor);
      const res = await fetch(`/api/settings/media/cloudinary-list?${params}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setCloudResources((prev) => cursor ? [...prev, ...data.resources] : data.resources);
      setCloudNextCursor(data.nextCursor ?? null);
    } catch {
      // silent — user may not have Cloudinary credentials yet
    } finally {
      setIsFetchingCloud(false);
    }
  }

  useEffect(() => { fetchFromCloudinary(); }, []);

  // Merge Firestore + Cloudinary, dedupe by URL
  const firestoreUrls = new Set((firestoreItems ?? []).map((i) => i.url));
  const cloudOnlyItems = cloudResources.filter((r) => !firestoreUrls.has(r.url));

  type DisplayItem = {
    id: string; url: string; name: string; bytes: number;
    createdAt?: any; uploadedByName?: string;
    source: 'firestore' | 'cloudinary';
  };

  const firestoreDisplay: DisplayItem[] = (firestoreItems ?? []).map((i) => ({
    id: i.id, url: i.url, name: i.name, bytes: i.bytes,
    createdAt: i.createdAt, uploadedByName: i.uploadedByName, source: 'firestore',
  }));
  const cloudDisplay: DisplayItem[] = cloudOnlyItems.map((r) => ({
    id: r.publicId, url: r.url,
    name: r.publicId.split('/').pop() ?? r.publicId,
    bytes: r.bytes, createdAt: r.createdAt, source: 'cloudinary',
  }));

  const allItems = [...firestoreDisplay, ...cloudDisplay];
  const filtered = allItems.filter(
    (item) => !search || item.name.toLowerCase().includes(search.toLowerCase())
  );

  async function doUpload(file: File) {
    if (!firestore || !user) return;
    setIsUploading(true);
    try {
      await uploadToMediaLibrary(file, firestore, user.uid,
        user.displayName || user.email || user.uid, 'media');
      fetchFromCloudinary();
      toast({ title: 'Image uploaded to media library' });
    } catch (err: any) {
      toast({ title: 'Upload failed', description: err?.message, variant: 'destructive' });
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  function handleFileInput(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) doUpload(file);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) doUpload(file);
  }

  async function handleCopy(item: DisplayItem) {
    await navigator.clipboard.writeText(item.url);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  async function handleDelete(item: DisplayItem) {
    if (!firestore || item.source !== 'firestore') return;
    setDeletingId(item.id);
    try {
      await deleteDoc(doc(firestore, 'media_library', item.id));
      toast({ title: 'Image removed from library' });
    } catch {
      toast({ title: 'Delete failed', variant: 'destructive' });
    } finally {
      setDeletingId(null);
    }
  }

  const totalBytes = allItems.reduce((s, i) => s + (i.bytes || 0), 0);

  return (
    <div className="space-y-5">

      {/* Toolbar */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search by filename…"
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {/* Stats */}
        <div className="hidden sm:flex items-center gap-1.5 rounded-lg border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
          <Images className="h-3.5 w-3.5" />
          <span>{allItems.length} image{allItems.length !== 1 ? 's' : ''}</span>
          {totalBytes > 0 && <span className="opacity-60">· {formatBytes(totalBytes)}</span>}
        </div>

        <Button
          type="button" variant="ghost" size="sm"
          disabled={isFetchingCloud}
          onClick={() => { setCloudResources([]); setCloudNextCursor(null); fetchFromCloudinary(); }}
          title="Refresh from Cloudinary"
        >
          <RefreshCw className={cn('h-4 w-4 mr-1.5', isFetchingCloud && 'animate-spin')} />
          Sync
        </Button>

        <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileInput} />
        <Button type="button" disabled={isUploading} onClick={() => fileInputRef.current?.click()}>
          {isUploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ImagePlus className="mr-2 h-4 w-4" />}
          Upload Image
        </Button>
      </div>

      {firestoreLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {[...Array(10)].map((_, i) => (
            <Skeleton key={i} className="aspect-square rounded-xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        /* Drop zone / empty state */
        <div
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={cn(
            'flex flex-col items-center justify-center py-28 rounded-xl border-2 border-dashed cursor-pointer transition-colors',
            isDragging
              ? 'border-primary bg-primary/5'
              : 'border-muted-foreground/20 bg-muted/10 hover:bg-muted/20'
          )}
        >
          <ImagePlus className="h-12 w-12 mb-4 text-muted-foreground/30" />
          <p className="text-sm font-medium text-muted-foreground">
            {search ? 'No matching images' : 'Drop images here or click to upload'}
          </p>
          {!search && (
            <p className="text-xs mt-1 text-muted-foreground/60">PNG, JPG, SVG, WebP supported</p>
          )}
        </div>
      ) : (
        <>
          {/* Drop overlay on existing grid */}
          <div
            className="relative"
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
          >
            {isDragging && (
              <div className="absolute inset-0 z-10 rounded-xl border-2 border-primary bg-primary/5 flex items-center justify-center">
                <p className="text-sm font-medium text-primary">Drop to upload</p>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
              {filtered.map((item) => (
                <div
                  key={item.id}
                  className="group relative rounded-xl border overflow-hidden bg-muted/10 shadow-sm hover:shadow-md transition-shadow"
                >
                  <div className="relative aspect-square">
                    <Image
                      src={item.url}
                      alt={item.name}
                      fill
                      className="object-cover transition-transform group-hover:scale-105"
                      sizes="200px"
                    />
                    {/* Hover overlay */}
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors" />
                    {/* Action buttons */}
                    <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button" title="Copy URL" onClick={() => handleCopy(item)}
                        className="rounded-lg bg-black/60 backdrop-blur-sm p-1.5 text-white hover:bg-black/80 transition-colors"
                      >
                        {copiedId === item.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                      {item.source === 'firestore' && (
                        <button
                          type="button" title="Remove from library"
                          onClick={() => handleDelete(item)}
                          disabled={deletingId === item.id}
                          className="rounded-lg bg-black/60 backdrop-blur-sm p-1.5 text-white hover:bg-destructive transition-colors"
                        >
                          {deletingId === item.id
                            ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            : <Trash2 className="h-3.5 w-3.5" />}
                        </button>
                      )}
                    </div>
                    {/* Source badge */}
                    {item.source === 'cloudinary' && (
                      <div className="absolute top-2 left-2">
                        <span className="rounded-md bg-black/50 backdrop-blur-sm px-1.5 py-0.5 text-[9px] font-medium text-white">
                          Cloudinary
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="p-2.5 space-y-0.5">
                    <p className="text-xs font-medium truncate leading-tight" title={item.name}>{item.name}</p>
                    <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                      <span>{formatBytes(item.bytes)}</span>
                      {item.createdAt && (
                        <>
                          <span>·</span>
                          <span>
                            {typeof item.createdAt === 'string'
                              ? format(new Date(item.createdAt), 'dd MMM yy')
                              : item.createdAt?.toDate
                              ? format(item.createdAt.toDate(), 'dd MMM yy')
                              : null}
                          </span>
                        </>
                      )}
                    </div>
                    {item.uploadedByName && (
                      <p className="text-[10px] text-muted-foreground/70 truncate">{item.uploadedByName}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {cloudNextCursor && (
            <div className="flex justify-center pt-2">
              <Button
                type="button" variant="outline" size="sm"
                disabled={isFetchingCloud}
                onClick={() => fetchFromCloudinary(cloudNextCursor)}
              >
                {isFetchingCloud && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Load more from Cloudinary
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
