import React from "react";
import {
  Search,
  Copy,
  Check,
  Download,
  Printer,
  Plus,
  FileSpreadsheet,
  BookOpen,
  Trash2,
  Brain,
  FileJson,
  Loader2,
} from "lucide-react";
import type { DigitMode, LedgerPage } from "../types/ledger";
import {
  countPageBundles,
  formatNumber,
  formatPlainNumber,
  sumPageCutPieces,
  sumPageYards,
} from "../utils/bengaliNumbers";

interface SummaryStripProps {
  page: LedgerPage;
  digitMode: DigitMode;
  searchQuery: string;
  copied: boolean;
  jsonCopied?: boolean;
  isTrainingBrain?: boolean;
  brainTrained?: boolean;
  learnedNotice: string | null;
  onChangeSearch: (q: string) => void;
  onChangeDate: (nextDate: string) => void;
  onCopySummary: () => void;
  onCopyJson?: () => void;
  onTrainAiBrain?: () => void;
  onDownloadCsv: () => void;
  onPrint: () => void;
  onAddParty: () => void;
  onSaveToSheet: () => void;
  onSaveGlossaryOnly: () => void;
  onDeletePageFromSheet: () => void;
}

export const SummaryStrip: React.FC<SummaryStripProps> = ({
  page,
  digitMode,
  searchQuery,
  copied,
  jsonCopied = false,
  isTrainingBrain = false,
  brainTrained = false,
  learnedNotice,
  onChangeSearch,
  onChangeDate,
  onCopySummary,
  onCopyJson,
  onTrainAiBrain,
  onDownloadCsv,
  onPrint,
  onAddParty,
  onSaveToSheet,
  onSaveGlossaryOnly,
  onDeletePageFromSheet,
}) => {
  const totalYards = sumPageYards(page);
  const totalCutPieces = sumPageCutPieces(page);
  const totalParties = page.parties.length;
  const totalBundles = countPageBundles(page);

  return (
    <div className="space-y-4">
      {/* Crisp 2x2 mobile / 4x1 desktop KPI strip using 1px gap-bg grid */}
      <div className="bg-slate-200 border border-slate-200 rounded-2xl sm:rounded-xl overflow-hidden grid grid-cols-2 lg:grid-cols-4 gap-px">
        <div className="bg-white p-3.5 sm:p-5 min-w-0">
          <p className="text-xs font-medium text-slate-500 truncate">সর্বমোট ফোল্ডিং</p>
          <p className="mt-1 text-xl sm:text-3xl font-bold text-teal-800 font-mono tabular-nums truncate">
            {formatNumber(totalYards, digitMode)}{" "}
            <span className="text-xs sm:text-sm font-sans font-medium text-slate-600">গজ</span>
          </p>
          {totalCutPieces > 0 && (
            <p className="mt-0.5 text-[11px] font-medium text-amber-700 font-mono tabular-nums truncate">
              কাট পিছ: {formatNumber(totalCutPieces, digitMode)} গজ
            </p>
          )}
        </div>

        <div className="bg-white p-3.5 sm:p-5 min-w-0">
          <p className="text-xs font-medium text-slate-500 truncate">মোট পার্টি</p>
          <p className="mt-1 text-xl sm:text-3xl font-bold text-slate-900 font-mono tabular-nums truncate">
            {formatPlainNumber(totalParties, digitMode)}{" "}
            <span className="text-xs sm:text-sm font-sans font-medium text-slate-600">টি</span>
          </p>
        </div>

        <div className="bg-white p-3.5 sm:p-5 min-w-0">
          <p className="text-xs font-medium text-slate-500 truncate">মোট বান্ডিল</p>
          <p className="mt-1 text-xl sm:text-3xl font-bold text-slate-900 font-mono tabular-nums truncate">
            {formatPlainNumber(totalBundles, digitMode)}{" "}
            <span className="text-xs sm:text-sm font-sans font-medium text-slate-600">টি</span>
          </p>
        </div>

        <div className="bg-white p-3.5 sm:p-5 min-w-0">
          <label
            htmlFor="ledger-date-input"
            className="block text-xs font-medium text-slate-500 truncate"
          >
            খাতার তারিখ
          </label>
          <input
            id="ledger-date-input"
            type="text"
            value={page.date}
            placeholder="23-12-26"
            onChange={(e) => onChangeDate(e.target.value)}
            className="mt-1 w-full min-w-0 min-h-[34px] text-lg sm:text-xl font-semibold text-slate-900 font-display bg-transparent border-b border-transparent hover:border-slate-300 focus:border-teal-600 focus:outline-none py-0.5 transition-colors"
          />
        </div>
      </div>

      {learnedNotice && (
        <div className="no-print px-3.5 py-2.5 rounded-xl bg-teal-50 border border-teal-200 text-xs text-teal-900 font-medium leading-relaxed">
          {learnedNotice}
        </div>
      )}

      {/* Primary Action Strip: Mobile-first grid + desktop flex */}
      <div className="no-print space-y-3">
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onSaveToSheet}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm sm:text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {page.savedToSheetAt ? "Google Sheet-এ আবার সেভ" : "Google Sheet-এ সেভ করুন"}
            </span>
          </button>

          <button
            type="button"
            onClick={onSaveGlossaryOnly}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm sm:text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>শুধু শব্দকোষ সেভ (AI শিক্ষা)</span>
          </button>

          {onTrainAiBrain && (
            <button
              type="button"
              disabled={isTrainingBrain || page.parties.length === 0}
              onClick={onTrainAiBrain}
              className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm sm:text-xs font-semibold rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55 ${
                brainTrained
                  ? "text-emerald-900 bg-emerald-50 border border-emerald-300"
                  : "text-white bg-indigo-700 hover:bg-indigo-800"
              }`}
            >
              {isTrainingBrain ? (
                <>
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
                  <span>AI ব্রেইনে শেখানো হচ্ছে...</span>
                </>
              ) : brainTrained ? (
                <>
                  <Check className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden="true" />
                  <span>ছবিসহ AI শিখে নিয়েছে</span>
                </>
              ) : (
                <>
                  <Brain className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {page.imageUrl
                      ? "ছবিসহ AI-কে শেখান (ব্রেইনে সেভ)"
                      : "AI-কে শেখান (ব্রেইনে সেভ)"}
                  </span>
                </>
              )}
            </button>
          )}

          {page.savedToSheetAt && (
            <button
              type="button"
              onClick={onDeletePageFromSheet}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 py-2.5 text-sm sm:text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>শিট থেকে মুছুন</span>
            </button>
          )}
        </div>

        <div className="space-y-2.5 sm:space-y-0 sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
            <div className="relative flex-1 sm:max-w-xs min-w-0">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onChangeSearch(e.target.value)}
                placeholder="পার্টি, সিরিয়াল বা কালার খুঁজুন..."
                aria-label="পার্টি, সিরিয়াল বা কালার খুঁজুন"
                className="w-full min-h-[44px] sm:min-h-0 pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-xl sm:rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/25 focus:border-teal-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onCopySummary}
              className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                  <span className="text-emerald-700">কপি হয়েছে</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>হিসাব কপি</span>
                </>
              )}
            </button>

            {onCopyJson && (
              <button
                type="button"
                onClick={onCopyJson}
                className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {jsonCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                    <span className="text-emerald-700">JSON কপি হয়েছে</span>
                  </>
                ) : (
                  <>
                    <FileJson className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>JSON কপি</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onDownloadCsv}
              className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={onPrint}
              className="hidden sm:inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>প্রিন্ট</span>
            </button>

            <button
              type="button"
              onClick={onAddParty}
              className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>নতুন পার্টি</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
