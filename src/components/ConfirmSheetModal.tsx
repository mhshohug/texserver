import React from "react";
import { FileSpreadsheet, Loader2, X } from "lucide-react";
import type { DigitMode, LedgerPage } from "../types/ledger";
import {
  countPageBundles,
  formatNumber,
  formatPlainNumber,
  sumPageYards,
} from "../utils/bengaliNumbers";
import { SPREADSHEET_TITLE } from "../services/googleSheets";

interface ConfirmSheetModalProps {
  isOpen: boolean;
  isSaving: boolean;
  page: LedgerPage;
  digitMode: DigitMode;
  newCorrectionCount: number;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmSheetModal: React.FC<ConfirmSheetModalProps> = ({
  isOpen,
  isSaving,
  page,
  digitMode,
  newCorrectionCount,
  onCancel,
  onConfirm,
}) => {
  if (!isOpen) return null;

  const totalColorRows = page.parties.reduce((acc, p) => acc + p.colors.length, 0);
  const totalBundles = countPageBundles(page);
  const totalYards = sumPageYards(page);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-sheet-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-teal-700" aria-hidden="true" />
            <h2 id="confirm-sheet-title" className="text-base font-bold text-slate-900 font-display">
              Google Sheets-এ সেভ নিশ্চিত করুন
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isSaving}
            aria-label="বন্ধ করুন"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm text-slate-700">
          <p className="leading-relaxed">
            নিচের হিসাবগুলো আপনার Google Drive-এর{" "}
            <span className="font-semibold text-slate-900">“{SPREADSHEET_TITLE}”</span>{" "}
            স্প্রেডশিটে নতুন সারি হিসেবে যুক্ত করা হবে:
          </p>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">খাতার তারিখ</span>
              <span className="font-semibold text-slate-900">{page.date || "উল্লেখ নেই"}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">মোট পার্টি</span>
              <span className="font-mono font-semibold text-slate-900">
                {formatPlainNumber(page.parties.length, digitMode)} টি
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">শিটে যুক্ত হবে (কালার সারি)</span>
              <span className="font-mono font-semibold text-slate-900">
                {formatPlainNumber(totalColorRows, digitMode)} টি সারি
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">মোট বান্ডিল / মোট গজ</span>
              <span className="font-mono font-semibold text-teal-800">
                {formatPlainNumber(totalBundles, digitMode)} বান্ডিল ·{" "}
                {formatNumber(totalYards, digitMode)} গজ
              </span>
            </div>
          </div>

          {newCorrectionCount > 0 && (
            <p className="text-xs text-teal-800 bg-teal-50 border border-teal-200 rounded-lg px-3 py-2">
              আপনার করা {formatPlainNumber(newCorrectionCount, digitMode)}টি বাংলা নামের সংশোধন “শব্দকোষ” ট্যাবেও সংরক্ষিত হবে যেন পরের বার AI আরও সঠিক পড়ে।
            </p>
          )}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSaving}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            বাতিল করুন
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSaving}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>সেভ হচ্ছে...</span>
              </>
            ) : (
              <span>নিশ্চিত করুন ও সেভ করুন</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
