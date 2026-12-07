'use client';

import { useRef, useState, useEffect } from 'react';
import Image from 'next/image';
import { collection, orderBy, query } from 'firebase/firestore';
import { useCollection, useFirestore, useMemoFirebase, useUser } from '@/firebase';
import type { MediaLibraryItem } from '@/lib/types';
import { uploadToMediaLibrary } from '@/lib/cloudinary-upload';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { ImagePlus, Loader2, Search, Check, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatBytes } from '@/lib/format-bytes';

interface CloudinaryResource {
  publicId: string;
  url: string;
  bytes: number;
  format: string;
  createdAt: string;
  folder: string;
}

interface MediaLibraryPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (url: string) => void;
}

export function MediaLibraryPicker({ open, onOpenChange, onSelect }: MediaLibraryPickerProps) {
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [selectedUrl, setSelectedUrl] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  // Cloudinary source state
  const [cloudResources, setCloudResources] = useState<CloudinaryResource[]>([]);
  const [cloudNextCursor, setCloudNextCursor] = useState<string | null>(null);
  const [isFetchingCloud, setIsFetchingCloud] = useState(false);
  const [cloudLoaded, setCloudLoaded] = useState(false);

  // Firestore media library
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
      if (!res.ok) throw new Error(data.error || 'Failed to load');
      setCloudResources((prev) => cursor ? [...prev, ...data.resources] : data.resources);
      setCloudNextCursor(data.nextCursor ?? null);
      setCloudLoaded(true);
    } catch (err: any) {
      toast({ title: 'Could not load Cloudinary images', description: err?.message, variant: 'destructive' });
    } finally {
      setIsFetchingCloud(false);
    }
  }

  // Auto-load Cloudinary images when dialog opens
  useEffect(() => {
    if (open && !cloudLoaded) {
      fetchFromCloudinary();
    }
  }, [open]);

  // Merge Firestore + Cloudinary, dedupe by URL
  const firestoreUrls = new Set((firestoreItems ?? []).map((i) => i.url));
  const cloudOnlyItems = cloudResources.filter((r) => !firestoreUrls.has(r.url));

  // Build a unified list: Firestore items first (have richer metadata), then Cloudinary-only
  type UnifiedItem = {
    id: string;
    url: string;
    name: string;
    bytes: number;
  };

  const firestoreUnified: UnifiedItem[] = (firestoreItems ?? []).map((i) => ({
    id: i.id,
    url: i.url,
    name: i.name,
    bytes: i.bytes,
  }));

  const cloudUnified: UnifiedItem[] = cloudOnlyItems.map((r) => ({
    id: r.publicId,
    url: r.url,
    name: r.publicId.split('/').pop() ?? r.publicId,
    bytes: r.bytes,
  }));

  const allItems = [...firestoreUnified, ...cloudUnified];

  const filtered = allItems.filter(
    (item) => !search || item.name.toLowerCase().includes(search.toLowerCase())
  );

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !firestore || !user) return;
    setIsUploading(true);
    try {
      const result = await uploadToMediaLibrary(
        file,
        firestore,
        user.uid,
        user.displayName || user.email || user.uid,
        'media'
      );
      setSelectedUrl(result.url);
      // Refresh Cloudinary list so the new upload shows up
      fetchFromCloudinary();
      toast({ title: 'Image uploaded' });
    } catch (err: any) {
      toast({ title: 'Upload failed', description: err?.message, variant: 'destructive' });
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  function handleConfirm() {
    if (!selectedUrl) return;
    onSelect(selectedUrl);
    onOpenChange(false);
    setSelectedUrl(null);
  }

  const isLoading = firestoreLoading || (isFetchingCloud && !cloudLoaded);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl w-[95vw] h-[680px] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-4 border-b">
          <DialogTitle>Media Library</DialogTitle>
          <div className="flex items-center gap-3 mt-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search images…"
                className="pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isFetchingCloud}
              onClick={() => { setCloudResources([]); setCloudNextCursor(null); fetchFromCloudinary(); }}
              title="Refresh from Cloudinary"
            >
              <RefreshCw className={cn('h-4 w-4', isFetchingCloud && 'animate-spin')} />
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleUpload}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {isUploading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <ImagePlus className="mr-2 h-4 w-4" />
              )}
              Upload New
            </Button>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          {isLoading ? (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
              {[...Array(8)].map((_, i) => (
                <Skeleton key={i} className="aspect-square rounded-lg" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
              <ImagePlus className="h-10 w-10 mb-3 opacity-40" />
              <p className="text-sm font-medium">No images found</p>
              <p className="text-xs mt-1">Upload your first image using the button above.</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                {filtered.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedUrl(item.url === selectedUrl ? null : item.url)}
                    className={cn(
                      'group relative aspect-square rounded-lg border-2 overflow-hidden transition-all focus:outline-none focus-visible:ring-2',
                      item.url === selectedUrl
                        ? 'border-primary ring-2 ring-primary/20'
                        : 'border-transparent hover:border-muted-foreground/30'
                    )}
                  >
                    <Image
                      src={item.url}
                      alt={item.name}
                      fill
                      className="object-cover"
                      sizes="150px"
                    />
                    {item.url === selectedUrl && (
                      <div className="absolute inset-0 bg-primary/10 flex items-center justify-center">
                        <div className="rounded-full bg-primary text-primary-foreground p-1">
                          <Check className="h-4 w-4" />
                        </div>
                      </div>
                    )}
                    <div className="absolute inset-x-0 bottom-0 bg-black/60 px-2 py-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <p className="text-[10px] text-white truncate">{item.name}</p>
                      {item.bytes > 0 && <p className="text-[9px] text-white/70">{formatBytes(item.bytes)}</p>}
                    </div>
                  </button>
                ))}
              </div>

              {/* Load more from Cloudinary */}
              {cloudNextCursor && (
                <div className="mt-4 flex justify-center">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isFetchingCloud}
                    onClick={() => fetchFromCloudinary(cloudNextCursor)}
                  >
                    {isFetchingCloud ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : null}
                    Load more
                  </Button>
                </div>
              )}
            </>
          )}
        </div>

        <DialogFooter className="px-6 py-4 border-t">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={!selectedUrl} onClick={handleConfirm}>
            Use Selected Image
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
