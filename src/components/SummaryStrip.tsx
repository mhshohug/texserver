import React from "react";
import {
  Search,
  Copy,
  Check,
  Download,
  Printer,
  Plus,
  FileSpreadsheet,
} from "lucide-react";
import type { DigitMode, LedgerPage } from "../types/ledger";
import {
  countPageBundles,
  formatNumber,
  formatPlainNumber,
  sumPageYards,
} from "../utils/bengaliNumbers";

interface SummaryStripProps {
  page: LedgerPage;
  digitMode: DigitMode;
  searchQuery: string;
  copied: boolean;
  learnedNotice: string | null;
  onChangeDigitMode: (mode: DigitMode) => void;
  onChangeSearch: (q: string) => void;
  onChangeDate: (nextDate: string) => void;
  onCopySummary: () => void;
  onDownloadCsv: () => void;
  onPrint: () => void;
  onAddParty: () => void;
  onSaveToSheet: () => void;
}

export const SummaryStrip: React.FC<SummaryStripProps> = ({
  page,
  digitMode,
  searchQuery,
  copied,
  learnedNotice,
  onChangeDigitMode,
  onChangeSearch,
  onChangeDate,
  onCopySummary,
  onDownloadCsv,
  onPrint,
  onAddParty,
  onSaveToSheet,
}) => {
  const totalYards = sumPageYards(page);
  const totalParties = page.parties.length;
  const totalBundles = countPageBundles(page);

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">সর্বমোট গজ</p>
          <p className="mt-1 text-2xl sm:text-3xl font-bold text-teal-800 font-mono tabular-nums">
            {formatNumber(totalYards, digitMode)}{" "}
            <span className="text-sm font-sans font-medium text-slate-600">গজ</span>
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">মোট পার্টি</p>
          <p className="mt-1 text-2xl sm:text-3xl font-bold text-slate-900 font-mono tabular-nums">
            {formatPlainNumber(totalParties, digitMode)}{" "}
            <span className="text-sm font-sans font-medium text-slate-600">টি</span>
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">মোট বান্ডিল</p>
          <p className="mt-1 text-2xl sm:text-3xl font-bold text-slate-900 font-mono tabular-nums">
            {formatPlainNumber(totalBundles, digitMode)}{" "}
            <span className="text-sm font-sans font-medium text-slate-600">টি</span>
          </p>
        </div>

        <div className="p-4 sm:p-5">
          <label htmlFor="ledger-date-input" className="block text-xs font-medium text-slate-500">
            খাতার তারিখ
          </label>
          <input
            id="ledger-date-input"
            type="text"
            value={page.date}
            placeholder="যেমন: ২৩-১২-২৬"
            onChange={(e) => onChangeDate(e.target.value)}
            className="mt-1 w-full text-lg sm:text-xl font-semibold text-slate-900 font-display bg-transparent border-b border-transparent hover:border-slate-300 focus:border-teal-600 focus:outline-none py-0.5 transition-colors"
          />
        </div>
      </div>

      {learnedNotice && (
        <div className="no-print px-3.5 py-2 rounded-lg bg-teal-50 border border-teal-200 text-xs text-teal-900 font-medium">
          {learnedNotice}
        </div>
      )}

      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-xs">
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
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/25 focus:border-teal-600"
            />
          </div>

          <div
            role="group"
            aria-label="সংখ্যার ধরন"
            className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg shrink-0"
          >
            <button
              type="button"
              onClick={() => onChangeDigitMode("bn")}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                digitMode === "bn"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              ১২৩ বাংলা
            </button>
            <button
              type="button"
              onClick={() => onChangeDigitMode("en")}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                digitMode === "en"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              123 English
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onSaveToSheet}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {page.savedToSheetAt ? "Google Sheet-এ আবার সেভ" : "Google Sheet-এ সেভ করুন"}
            </span>
          </button>

          <button
            type="button"
            onClick={onCopySummary}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                <span className="text-emerald-700">কপি হয়েছে</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>হিসাব কপি</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onDownloadCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={onPrint}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>প্রিন্ট</span>
          </button>

          <button
            type="button"
            onClick={onAddParty}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>নতুন পার্টি</span>
          </button>
        </div>
      </div>
    </div>
  );
};
