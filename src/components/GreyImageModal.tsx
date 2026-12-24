import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { GreyPhotoItem } from "../utils/greyCalculations";
import { resolvePhotoPreviewUrl } from "../services/driveImages";

interface GreyImageModalProps {
  isOpen: boolean;
  title: string;
  photos: GreyPhotoItem[];
  accessToken: string | null;
  onClose: () => void;
  onRequestChangePhoto?: () => void;
  onReconnectDrive?: () => Promise<string | null>;
}

export const GreyImageModal: React.FC<GreyImageModalProps> = ({
  isOpen,
  title,
  photos,
  accessToken,
  onClose,
  onRequestChangePhoto,
  onReconnectDrive,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    setActiveIndex(0);
    setZoom(1);
  }, [isOpen, photos]);

  useEffect(() => {
    setZoom(1);
  }, [activeIndex]);

  const currentPhoto = photos[activeIndex] || photos[0] || null;

  useEffect(() => {
    if (!isOpen || !currentPhoto?.photoUrl) {
      setResolvedUrl(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setError(null);

    resolvePhotoPreviewUrl(currentPhoto.photoUrl, accessToken)
      .then((url) => {
        if (!cancelled) {
          setResolvedUrl(url);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "ছবি লোড করা যায়নি।"
          );
          setResolvedUrl(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, currentPhoto?.photoUrl, accessToken]);

  if (!isOpen || !currentPhoto) return null;

  const isExternalLink =
    currentPhoto.photoUrl.startsWith("http://") ||
    currentPhoto.photoUrl.startsWith("https://");

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="grey-photo-viewer-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/75 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-2xl sm:rounded-xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
          <div className="min-w-0">
            <h2
              id="grey-photo-viewer-title"
              className="text-sm sm:text-base font-bold text-slate-900 font-display truncate"
            >
              {title}
            </h2>
            <p className="text-xs text-slate-500 truncate">
              সিরিয়াল: <span className="font-mono font-semibold text-slate-700">{currentPhoto.serialNumber || "—"}</span>
              {currentPhoto.partyName ? ` · ${currentPhoto.partyName}` : ""}
              {currentPhoto.greyParty ? ` (${currentPhoto.greyParty})` : ""}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onRequestChangePhoto && (
              <button
                type="button"
                onClick={onRequestChangePhoto}
                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>বদলান</span>
              </button>
            )}

            {isExternalLink && (
              <a
                href={currentPhoto.photoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Drive-এ দেখুন</span>
              </a>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="বন্ধ করুন"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {photos.length > 1 && (
          <div className="px-4 py-2 border-b border-slate-200 bg-white flex flex-wrap gap-1.5">
            {photos.map((ph, idx) => (
              <button
                key={`${ph.serialNumber}-${ph.label || idx}-${idx}`}
                type="button"
                onClick={() => setActiveIndex(idx)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                  idx === activeIndex
                    ? "bg-teal-700 text-white border-teal-700"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                }`}
              >
                {ph.label ? `${ph.label} · ` : "সিরিয়াল "}
                {ph.serialNumber || idx + 1}
              </button>
            ))}
          </div>
        )}

        {resolvedUrl && !isLoading && !error && (
          <div className="px-4 py-1.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-200">
            <span className="text-[11px] text-slate-400 truncate">
              জুম করে ডান-বাম বা উপর-নিচ স্ক্রল করে লেখা দেখুন
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                disabled={zoom <= 1}
                aria-label="ছোট করুন"
                className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="min-h-[30px] px-2 font-mono text-[11px] rounded-md bg-slate-800 hover:bg-slate-700 cursor-pointer"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(4, Number((z + 0.5).toFixed(1))))}
                disabled={zoom >= 4}
                aria-label="বড় করুন"
                className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              {zoom > 1 && (
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  aria-label="রিসেট করুন"
                  className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md bg-slate-800 hover:bg-slate-700 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        <div
          className={`flex-1 overflow-auto bg-slate-950/90 p-3 sm:p-4 min-h-[280px] ${
            zoom > 1 ? "block" : "flex items-center justify-center"
          }`}
        >
          {isLoading ? (
            <div className="flex flex-col items-center gap-2 text-slate-200 py-12">
              <Loader2 className="w-7 h-7 animate-spin text-teal-400" />
              <p className="text-xs">ছবি লোড হচ্ছে...</p>
            </div>
          ) : error ? (
            <div className="max-w-sm bg-white rounded-xl p-5 text-center space-y-3 mx-auto">
              <div className="w-10 h-10 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                <AlertCircle className="w-5 h-5" />
              </div>
              <p className="text-xs text-slate-700">{error}</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {onReconnectDrive && (
                  <button
                    type="button"
                    disabled={isReconnecting}
                    onClick={async () => {
                      setIsReconnecting(true);
                      try {
                        await onReconnectDrive();
                      } finally {
                        setIsReconnecting(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    {isReconnecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Drive সংযুক্ত করে দেখুন</span>
                  </button>
                )}
                {isExternalLink && (
                  <a
                    href={currentPhoto.photoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Google Drive-এ খুলুন</span>
                  </a>
                )}
              </div>
            </div>
          ) : resolvedUrl ? (
            <img
              src={resolvedUrl}
              alt={`${title} - সিরিয়াল ${currentPhoto.serialNumber}`}
              style={
                zoom > 1
                  ? { width: `${zoom * 100}%`, maxWidth: "none" }
                  : undefined
              }
              className={
                zoom > 1
                  ? "h-auto rounded-lg shadow-lg block"
                  : "max-w-full max-h-[72vh] object-contain rounded-lg shadow-lg"
              }
            />
          ) : (
            <div className="text-slate-400 flex flex-col items-center gap-2 py-10">
              <ImageIcon className="w-8 h-8" />
              <p className="text-xs">কোনো ছবি পাওয়া যায়নি</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
