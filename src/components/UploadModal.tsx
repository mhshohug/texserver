import React, { useRef, useState } from "react";
import { Upload, X, Loader2, Camera, AlertCircle } from "lucide-react";

interface UploadModalProps {
  isOpen: boolean;
  isUploading: boolean;
  error: string | null;
  onClose: () => void;
  onAnalyzeImage: (dataUrl: string, fileName: string) => void;
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("ছবি পড়া সম্ভব হয়নি।"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("বৈধ ছবি নির্বাচন করুন।"));
      img.onload = () => {
        const maxDim = 2048;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.88));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const UploadModal: React.FC<UploadModalProps> = ({
  isOpen,
  isUploading,
  error,
  onClose,
  onAnalyzeImage,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>("");

  if (!isOpen) return null;

  const handleFile = async (file: File) => {
    if (!file.type.startsWith("image/")) return;
    const compressed = await compressImageToDataUrl(file);
    setPreviewUrl(compressed);
    setFileName(file.name);
    onAnalyzeImage(compressed, file.name);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-xl">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="upload-modal-title" className="text-base font-bold text-slate-900 font-display">
              নতুন খাতার ছবি আপলোড করুন
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              পার্টি, সিরিয়াল, কোয়ালিটি ও কালার অনুযায়ী গজ স্বয়ংক্রিয়ভাবে যোগ হবে।
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isUploading}
            aria-label="বন্ধ করুন"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {isUploading ? (
            <div className="py-10 px-4 border border-slate-200 rounded-xl bg-slate-50 flex flex-col items-center justify-center text-center gap-3">
              {previewUrl && (
                <img
                  src={previewUrl}
                  alt={fileName || "আপলোড করা খাতার ছবি"}
                  className="w-28 h-36 object-cover rounded-lg border border-slate-200 opacity-85"
                />
              )}
              <Loader2 className="w-6 h-6 text-teal-700 animate-spin" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  খাতার লেখা পড়া হচ্ছে...
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  ডানদিকের গজ কলাম ও কালার অনুযায়ী হিসাব তৈরি করা হচ্ছে
                </p>
              </div>
            </div>
          ) : (
            <>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) void handleFile(dropped);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors ${
                  dragOver
                    ? "border-teal-600 bg-teal-50/70"
                    : "border-slate-300 hover:border-teal-600 hover:bg-slate-50"
                }`}
              >
                <div className="w-11 h-11 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mx-auto mb-3">
                  <Upload className="w-5 h-5" aria-hidden="true" />
                </div>
                <p className="text-sm font-semibold text-slate-900">
                  খাতার ছবি এখানে টেনে আনুন বা ক্লিক করে বেছে নিন
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  JPG, PNG বা মোবাইল ক্যামেরায় তোলা স্পষ্ট ছবি
                </p>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
                >
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  <span>গ্যালারি থেকে নিন</span>
                </button>
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                >
                  <Camera className="w-4 h-4" aria-hidden="true" />
                  <span>ক্যামেরা দিয়ে তুলুন</span>
                </button>
              </div>
            </>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = "";
            }}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = "";
            }}
          />
        </div>
      </div>
    </div>
  );
};
