import React from "react";
import { Trash2, ArrowRight, RotateCcw, Plus } from "lucide-react";
import type { DigitMode, LedgerPage } from "../types/ledger";
import {
  countPageBundles,
  formatNumber,
  formatPlainNumber,
  sumPageYards,
} from "../utils/bengaliNumbers";

interface SavedLedgersViewProps {
  pages: LedgerPage[];
  activePageId: string;
  digitMode: DigitMode;
  onSelectPage: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  onCreateBlankPage: () => void;
  onResetSample: () => void;
}

export const SavedLedgersView: React.FC<SavedLedgersViewProps> = ({
  pages,
  activePageId,
  digitMode,
  onSelectPage,
  onDeletePage,
  onCreateBlankPage,
  onResetSample,
}) => {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 font-display">
            সংরক্ষিত খাতার তালিকা
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            আগের স্ক্যান করা বা ম্যানুয়ালি তৈরি খাতার হিসাব এখানে জমা থাকে।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onResetSample}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>নমুনা খাতা রিসেট</span>
          </button>
          <button
            type="button"
            onClick={onCreateBlankPage}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>নতুন খালি হিসাব</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {pages.map((page) => {
          const isActive = page.id === activePageId;
          const totalYards = sumPageYards(page);
          const totalBundles = countPageBundles(page);

          return (
            <div
              key={page.id}
              className={`bg-white border rounded-xl p-4 flex flex-col justify-between gap-4 transition-colors ${
                isActive ? "border-teal-600 ring-1 ring-teal-600/20" : "border-slate-200"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 font-display truncate">
                    {page.title}
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    তারিখ: {page.date || "উল্লেখ নেই"} ·{" "}
                    {formatPlainNumber(page.parties.length, digitMode)} পার্টি ·{" "}
                    {formatPlainNumber(totalBundles, digitMode)} বান্ডিল
                  </p>
                </div>

                {page.imageUrl && (
                  <img
                    src={page.imageUrl}
                    alt={page.title}
                    referrerPolicy="no-referrer"
                    className="w-12 h-14 object-cover rounded-md border border-slate-200 shrink-0 bg-slate-100"
                  />
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                <div>
                  <span className="text-xs text-slate-500 block">সর্বমোট</span>
                  <span className="text-lg font-bold text-teal-800 font-mono tabular-nums">
                    {formatNumber(totalYards, digitMode)} গজ
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {pages.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeletePage(page.id)}
                      title="মুছুন"
                      aria-label={`${page.title} মুছুন`}
                      className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectPage(page.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      isActive
                        ? "bg-teal-50 text-teal-800 border border-teal-200"
                        : "bg-slate-900 text-white hover:bg-slate-800"
                    }`}
                  >
                    <span>{isActive ? "খোলা আছে" : "হিসাব দেখুন"}</span>
                    {!isActive && <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
