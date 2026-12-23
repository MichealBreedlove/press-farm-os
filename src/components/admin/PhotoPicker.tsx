"use client";

import { useState, useRef } from "react";
import Image from "next/image";
import { Camera, X, Search, Upload } from "lucide-react";
import { uploadSinglePhoto } from "@/lib/photo-upload";

interface PhotoPickerProps {
  value: string | null;
  onChange: (url: string | null) => void;
}

interface Photo {
  name: string;
  path: string;
  url: string;
}

export function PhotoPicker({ value, onChange }: PhotoPickerProps) {
  const [open, setOpen] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [uploadError, setUploadError] = useState<string | null>(null);

  // Direct-to-Supabase upload (resize → signed URL → PUT). The old path
  // POSTed the raw file to /api/upload, which Vercel's 4.5MB body cap
  // rejected for most phone photos — and the error was swallowed, so the
  // button just appeared to do nothing. See src/lib/photo-upload.ts.
  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      const url = await uploadSinglePhoto(file);
      onChange(url);
      setPhotos((prev) => [
        { name: file.name, path: url, url },
        ...prev.filter((photo) => photo.url !== url),
      ]);
      setOpen(false);
      setSearch("");
    } catch (err: any) {
      setUploadError(err?.message ?? "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function openPicker() {
    setOpen(true);
    if (!loading && (!photos.length || loadFailed)) void loadPhotos();
  }

  async function loadPhotos() {
    setLoading(true);
    setLoadFailed(false);
    try {
      const res = await fetch("/api/photos");
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (!Array.isArray(data?.photos)) throw new Error();
      const library: Photo[] = data.photos;
      // A direct upload can finish before the initial library request.
      setPhotos((current) => {
        const uploaded = new Set(current.map((photo) => photo.url));
        return [...current, ...library.filter((photo) => !uploaded.has(photo.url))];
      });
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }

  const filtered = search
    ? photos.filter((p) => p.name.toLowerCase().includes(search.toLowerCase()))
    : photos;

  function selectPhoto(url: string) {
    onChange(url);
    setOpen(false);
    setSearch("");
  }

  function clearPhoto() {
    onChange(null);
  }

  return (
    <div>
      <label className="form-label">Photo</label>

      {/* Current photo or placeholder */}
      <button
        type="button"
        onClick={openPicker}
        className="w-48 h-48 rounded-xl border-2 border-dashed border-farm-dark/10 hover:border-farm-green flex items-center justify-center overflow-hidden transition-colors bg-farm-cream/40 min-h-0 min-w-0 relative group"
      >
        {value ? (
          <>
            <Image unoptimized width={192} height={192} src={value} alt="Item photo" className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              <span className="text-white text-xs font-medium">Change</span>
            </div>
          </>
        ) : (
          <div className="text-center">
            <Camera className="w-6 h-6 text-farm-muted/60 mx-auto" />
            <span className="text-[10px] text-farm-muted mt-1 block">Choose</span>
          </div>
        )}
      </button>

      {value && (
        <button
          type="button"
          onClick={clearPhoto}
          className="text-xs text-red-500 hover:text-red-700 mt-1 min-h-0 min-w-0"
        >
          Remove photo
        </button>
      )}

      {/* Modal */}
      {open && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl w-full sm:max-w-lg max-h-[85vh] flex flex-col">
            {/* Header */}
            <div className="px-4 pt-4 pb-2 flex items-center justify-between border-b border-farm-dark/5">
              <h3 className="font-display text-sm text-farm-dark">Choose Photo</h3>
              <button
                type="button"
                aria-label="Close photo picker"
                onClick={() => { setOpen(false); setSearch(""); setUploadError(null); }}
                className="p-2 text-farm-muted hover:text-farm-muted/90 min-h-0 min-w-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search + Upload */}
            <div className="px-4 py-2 space-y-2">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-farm-muted" />
                <input
                  type="text"
                  placeholder="Search photos..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  autoFocus
                  className="w-full pl-9 pr-3 py-2.5 border border-farm-dark/10 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-farm-green"
                />
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="w-full flex items-center justify-center gap-2 py-2.5 border-2 border-dashed border-farm-dark/10 rounded-xl text-sm text-farm-muted hover:border-farm-green hover:text-farm-green transition-colors min-h-0"
              >
                <Upload className="w-4 h-4" />
                {uploading ? "Uploading..." : "Upload New Photo"}
              </button>
              <input ref={fileInputRef} type="file" accept="image/*" onChange={handleUpload} className="hidden" />
              {uploadError && (
                <p className="text-xs text-red-700 text-center" role="alert">
                  {uploadError}
                </p>
              )}
            </div>

            {/* Photo grid */}
            <div className="flex-1 overflow-y-auto px-4 pb-4">
              {loading ? (
                <p className="text-center text-farm-muted text-sm py-8">Loading photos...</p>
              ) : loadFailed ? (
                <p role="alert" className="text-center text-red-700 text-sm py-8">
                  Could not load photos.{" "}
                  <button type="button" className="underline" onClick={loadPhotos}>Try again</button>
                </p>
              ) : filtered.length === 0 ? (
                <p className="text-center text-farm-muted text-sm py-8">No photos found</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {filtered.map((photo) => {
                    const isSelected = photo.url === value;
                    const label = photo.name.replace(/\.[^.]+$/, "").replace(/-/g, " ");
                    return (
                      <button
                        key={photo.path}
                        type="button"
                        onClick={() => selectPhoto(photo.url)}
                        className={`aspect-square rounded-lg overflow-hidden border-2 transition-all min-h-0 min-w-0 ${
                          isSelected
                            ? "border-farm-green ring-2 ring-farm-green/30"
                            : "border-transparent hover:border-farm-dark/15"
                        }`}
                        title={label}
                      >
                        <Image
                          unoptimized
                          width={192}
                          height={192}
                          src={photo.url}
                          alt={label}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Count */}
            <div className="px-4 py-2 border-t border-farm-dark/5 text-xs text-farm-muted text-center">
              {filtered.length} photos {search && `matching "${search}"`}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
