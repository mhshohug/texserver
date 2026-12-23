import React, { useMemo, useState } from "react";
import {
  Search,
  RefreshCw,
  ExternalLink,
  FileSpreadsheet,
  Trash2,
} from "lucide-react";
import type { DigitMode, SheetLedgerRecord } from "../types/ledger";
import {
  formatNumber,
  formatPlainNumber,
  getColorSwatchHex,
  normalizeSearchValue,
  normalizeSerialCode,
} from "../utils/bengaliNumbers";

type SearchFieldMode = "all" | "party" | "serial";

interface SheetSearchViewProps {
  records: SheetLedgerRecord[];
  spreadsheetUrl: string | null;
  isLoading: boolean;
  error: string | null;
  digitMode: DigitMode;
  onRefresh: () => void;
  onRequestDeleteRecords: (
    recordsToDelete: SheetLedgerRecord[],
    summaryLabel: string
  ) => void;
}

export const SheetSearchView: React.FC<SheetSearchViewProps> = ({
  records,
  spreadsheetUrl,
  isLoading,
  error,
  digitMode,
  onRefresh,
  onRequestDeleteRecords,
}) => {
  const [query, setQuery] = useState("");
  const [searchMode, setSearchMode] = useState<SearchFieldMode>("all");

  const filteredRecords = useMemo(() => {
    const raw = query.trim();
    if (!raw) return records;

    const qNorm = normalizeSearchValue(raw);
    const qSerial = normalizeSerialCode(raw);

    return records.filter((rec) => {
      const partyMatch =
        normalizeSearchValue(rec.partyName).includes(qNorm) ||
        normalizeSearchValue(rec.itemNote).includes(qNorm);
      const serialNorm = normalizeSerialCode(rec.serialNumber);
      const serialMatch =
        qSerial.length > 0 &&
        (serialNorm === qSerial || serialNorm.includes(qSerial));
      const colorMatch = normalizeSearchValue(rec.colorName).includes(qNorm);

      if (searchMode === "party") return partyMatch;
      if (searchMode === "serial") return serialMatch;
      return partyMatch || serialMatch || colorMatch;
    });
  }, [records, query, searchMode]);

  const groupedEntries = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        date: string;
        partyName: string;
        itemNote: string;
        serialNumber: string;
        quality: string;
        items: SheetLedgerRecord[];
        totalYards: number;
        totalBundles: number;
      }
    >();

    for (const rec of filteredRecords) {
      const key = `${rec.date}__${rec.partyName}__${rec.serialNumber}__${rec.quality}`;
      const existing = map.get(key);
      if (existing) {
        existing.items.push(rec);
        existing.totalYards += rec.totalYards;
        existing.totalBundles += rec.bundleCount;
      } else {
        map.set(key, {
          key,
          date: rec.date,
          partyName: rec.partyName,
          itemNote: rec.itemNote,
          serialNumber: rec.serialNumber,
          quality: rec.quality,
          items: [rec],
          totalYards: rec.totalYards,
          totalBundles: rec.bundleCount,
        });
      }
    }

    return Array.from(map.values());
  }, [filteredRecords]);

  const grandTotalYards = useMemo(
    () => filteredRecords.reduce((acc, r) => acc + r.totalYards, 0),
    [filteredRecords]
  );
  const grandTotalBundles = useMemo(
    () => filteredRecords.reduce((acc, r) => acc + r.bundleCount, 0),
    [filteredRecords]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 font-display">
            Google Sheets থেকে পার্টি ও সিরিয়াল সার্চ
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            পার্টির নাম বা সিরিয়াল নাম্বার লিখুন এবং প্রয়োজনে এখান থেকেই সরাসরি শিট থেকে ডিলিট করুন।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>রিফ্রেশ করুন</span>
          </button>

          {spreadsheetUrl && (
            <a
              href={spreadsheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              <span>Google Sheet খুলুন</span>
            </a>
          )}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-xl p-4 space-y-3 sm:space-y-0 sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="পার্টির নাম (সুজিত, মিম) বা সিরিয়াল (749, L-৭২৯)..."
              className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl sm:rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/25 focus:border-teal-600"
            />
          </div>

          <div
            role="group"
            aria-label="সার্চের ধরন"
            className="grid grid-cols-3 sm:inline-flex items-center p-1 bg-slate-100 rounded-xl sm:rounded-lg"
          >
            {(
              [
                { id: "all", label: "সব" },
                { id: "party", label: "পার্টির নাম" },
                { id: "serial", label: "সিরিয়াল" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSearchMode(opt.id)}
                className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-lg sm:rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  searchMode === opt.id
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-6 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 shrink-0">
          <div>
            <p className="text-xs text-slate-500">পাওয়া গেছে</p>
            <p className="text-sm sm:text-base font-bold text-slate-900 font-mono tabular-nums">
              {formatPlainNumber(groupedEntries.length, digitMode)} এন্ট্রি ·{" "}
              {formatPlainNumber(grandTotalBundles, digitMode)} বান্ডিল
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-500">মোট গজ</p>
            <p className="text-lg font-bold text-teal-800 font-mono tabular-nums">
              {formatNumber(grandTotalYards, digitMode)} গজ
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-28 bg-white border border-slate-200 rounded-2xl animate-pulse"
            />
          ))}
        </div>
      ) : groupedEntries.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-slate-800">
            {query
              ? `“${query}” নামে Google Sheet-এ কোনো হিসাব পাওয়া যায়নি`
              : "আপনার Google Sheet-এ এখনো কোনো খাতার হিসাব সেভ করা হয়নি"}
          </p>
          <p className="text-xs text-slate-500">
            {query
              ? "বানান পরিবর্তন করে অথবা বাংলা/ইংরেজি সংখ্যায় সিরিয়াল নাম্বার লিখে আবার দেখুন।"
              : "হিসাব বোর্ড থেকে খাতার তথ্য যাচাই করে “Google Sheet-এ সেভ করুন” বাটনে ক্লিক করুন।"}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {groupedEntries.map((group) => (
            <article
              key={group.key}
              className="bg-white border border-slate-200 rounded-2xl sm:rounded-xl overflow-hidden"
            >
              <div className="px-4 sm:px-5 py-3.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <h2 className="text-base font-bold text-slate-900 font-display">
                      {group.partyName}
                    </h2>
                    {group.itemNote && (
                      <span className="text-xs font-medium text-teal-800">
                        ({group.itemNote})
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    তারিখ: {group.date || "—"} · সিরিয়াল:{" "}
                    <span className="font-mono font-medium text-slate-700">
                      {group.serialNumber || "—"}
                    </span>{" "}
                    · কোয়ালিটি:{" "}
                    <span className="font-mono font-medium text-slate-700">
                      {group.quality || "—"}
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right">
                    <span className="text-xs text-slate-500 block">
                      {formatPlainNumber(group.totalBundles, digitMode)} বান্ডিল
                    </span>
                    <span className="text-lg font-bold text-teal-800 font-mono tabular-nums">
                      {formatNumber(group.totalYards, digitMode)} গজ
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onRequestDeleteRecords(
                        group.items,
                        `${group.partyName}${group.itemNote ? ` (${group.itemNote})` : ""} · ${group.serialNumber || "সিরিয়ালবিহীন"} · ${group.date || "তারিখবিহীন"}`
                      )
                    }
                    title="পুরো এন্ট্রি শিট থেকে মুছুন"
                    aria-label={`${group.partyName} পুরো এন্ট্রি শিট থেকে মুছুন`}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl sm:rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                    <span className="hidden sm:inline">শিট থেকে মুছুন</span>
                  </button>
                </div>
              </div>

              <div className="divide-y divide-slate-100">
                {group.items.map((item) => {
                  const bundleFormula = item.bundles
                    .map((b) => formatPlainNumber(b, digitMode))
                    .join(" + ");

                  return (
                    <div
                      key={item.rowIndex}
                      className="px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="flex items-baseline gap-2 min-w-0 flex-1">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0 self-center"
                          style={{
                            backgroundColor: getColorSwatchHex(item.colorName),
                          }}
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <span className="font-semibold text-slate-800 mr-2">
                            {item.colorName}:
                          </span>
                          <span className="text-xs text-slate-500 font-mono tabular-nums break-words">
                            {bundleFormula ? `${bundleFormula} = ` : ""}
                            <span className="font-semibold text-slate-900">
                              {formatNumber(item.totalYards, digitMode)} গজ
                            </span>
                          </span>
                          <span className="block sm:inline sm:ml-2 text-[11px] text-slate-500 font-mono tabular-nums">
                            ({formatPlainNumber(item.bundleCount, digitMode)} বান্ডিল
                            {item.totalCutPieces > 0
                              ? ` · কাট পিছ ${formatPlainNumber(item.totalCutPieces, digitMode)}`
                              : ""}
                            )
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onRequestDeleteRecords(
                            [item],
                            `${item.partyName} — ${item.colorName} (${formatNumber(item.totalYards, digitMode)} গজ)`
                          )
                        }
                        title="এই কালারটি শিট থেকে মুছুন"
                        aria-label={`${item.colorName} শিট থেকে মুছুন`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors cursor-pointer shrink-0 -mr-2"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
