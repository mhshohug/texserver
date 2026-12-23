import React, { useState } from "react";
import { ZoomIn, ZoomOut, RotateCcw, Sparkles, ImageOff, Upload } from "lucide-react";

interface ImageViewerPaneProps {
  imageUrl: string | null;
  title: string;
  isScanning: boolean;
  onRescan: () => void;
  onOpenUpload: () => void;
  fullHeight?: boolean;
}

export const ImageViewerPane: React.FC<ImageViewerPaneProps> = ({
  imageUrl,
  title,
  isScanning,
  onRescan,
  onOpenUpload,
  fullHeight = false,
}) => {
  const [zoom, setZoom] = useState(1);
  const [imgError, setImgError] = useState(false);

  const handleZoomIn = () => setZoom((z) => Math.min(2.75, +(z + 0.35).toFixed(2)));
  const handleZoomOut = () => setZoom((z) => Math.max(1, +(z - 0.35).toFixed(2)));
  const handleReset = () => setZoom(1);

  return (
    <section
      aria-label="খাতার আসল ছবি"
      className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
    >
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 truncate font-display">
            মূল খাতার ছবি
          </h2>
          <p className="text-xs text-slate-500 truncate">{title}</p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {imageUrl && !imgError && (
            <>
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoom <= 1}
                title="ছোট করুন"
                aria-label="ছবি ছোট করুন"
                className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono tabular-nums text-slate-600 min-w-[3rem] text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoom >= 2.75}
                title="বড় করুন"
                aria-label="ছবি বড় করুন"
                className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              {zoom > 1 && (
                <button
                  type="button"
                  onClick={handleReset}
                  title="স্বাভাবিক আকার"
                  aria-label="স্বাভাবিক আকার"
                  className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onRescan}
                disabled={isScanning}
                className="ml-1 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isScanning ? "পড়া হচ্ছে..." : "AI পুনরায় স্ক্যান"}</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div
        className={`relative overflow-auto bg-slate-100 flex items-start justify-center p-3 ${
          fullHeight ? "min-h-[70vh] max-h-[82vh]" : "max-h-[620px] lg:max-h-[calc(100vh-220px)]"
        }`}
      >
        {imageUrl && !imgError ? (
          <div
            className="transition-transform duration-150 origin-top-left"
            style={{
              width: `${zoom * 100}%`,
            }}
          >
            <img
              src={imageUrl}
              alt="হাতে লেখা কাপড়ের খাতার পৃষ্ঠা"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-auto rounded-lg border border-slate-200 bg-white block"
            />
          </div>
        ) : (
          <div className="w-full py-16 px-6 flex flex-col items-center justify-center text-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-slate-200/80 flex items-center justify-center text-slate-500">
              <ImageOff className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-800">
                এই হিসাবে কোনো খাতার ছবি যুক্ত নেই
              </p>
              <p className="text-xs text-slate-500 mt-1">
                হাতে লেখা খাতার ছবি আপলোড করলে স্বয়ংক্রিয়ভাবে গজের হিসাব তৈরি হবে।
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenUpload}
              className="mt-2 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>ছবি আপলোড করুন</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
