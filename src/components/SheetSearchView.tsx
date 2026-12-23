import React, { useMemo, useState } from "react";
import {
  Search,
  RefreshCw,
  ExternalLink,
  FileSpreadsheet,
  Plus,
  Trash2,
  BookOpen,
} from "lucide-react";
import type {
  DigitMode,
  GlossaryCategory,
  LearningGlossary,
  SheetLedgerRecord,
} from "../types/ledger";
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
  glossary: LearningGlossary;
  onRefresh: () => void;
  onAddGlossaryRule: (
    category: GlossaryCategory,
    from: string,
    to: string
  ) => void;
  onDeleteGlossaryRule: (ruleId: string) => void;
}

export const SheetSearchView: React.FC<SheetSearchViewProps> = ({
  records,
  spreadsheetUrl,
  isLoading,
  error,
  digitMode,
  glossary,
  onRefresh,
  onAddGlossaryRule,
  onDeleteGlossaryRule,
}) => {
  const [query, setQuery] = useState("");
  const [searchMode, setSearchMode] = useState<SearchFieldMode>("all");
  const [showGlossary, setShowGlossary] = useState(false);
  const [ruleCategory, setRuleCategory] = useState<GlossaryCategory>("party");
  const [ruleFrom, setRuleFrom] = useState("");
  const [ruleTo, setRuleTo] = useState("");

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

  // Group filtered records by Date + Party + Serial so all colors under a party/serial appear cleanly together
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

  const handleAddRuleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleFrom.trim() || !ruleTo.trim()) return;
    onAddGlossaryRule(ruleCategory, ruleFrom.trim(), ruleTo.trim());
    setRuleFrom("");
    setRuleTo("");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display">
            Google Sheets থেকে পার্টি ও সিরিয়াল সার্চ
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            পার্টির নাম লিখলে ওই পার্টির সব হিসাব এবং সিরিয়াল নাম্বার লিখলে নির্দিষ্ট এন্ট্রি দেখতে পাবেন।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowGlossary((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              showGlossary
                ? "bg-teal-50 text-teal-800 border-teal-200"
                : "bg-white text-slate-700 hover:bg-slate-50 border-slate-200"
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>হাতের লেখা শব্দকোষ ({formatPlainNumber(glossary.corrections.length, digitMode)})</span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>রিফ্রেশ করুন</span>
          </button>

          {spreadsheetUrl && (
            <a
              href={spreadsheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Google Sheet খুলুন</span>
            </a>
          )}
        </div>
      </div>

      {showGlossary && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 font-display">
              বাংলা হাতের লেখা সংশোধন ও শিক্ষা (AI শব্দকোষ)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              AI কোনো নাম বা কালার ভুল পড়লে এখান থেকে বা হিসাব বোর্ডে ঠিক করে দিলে পরের বার থেকে সেগুলো সঠিকভাবে পড়বে।
            </p>
          </div>

          <form onSubmit={handleAddRuleSubmit} className="flex flex-wrap items-end gap-2.5">
            <div>
              <label className="block text-xs text-slate-500 mb-1">ধরন</label>
              <select
                value={ruleCategory}
                onChange={(e) => setRuleCategory(e.target.value as GlossaryCategory)}
                className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-teal-600"
              >
                <option value="party">পার্টির নাম</option>
                <option value="color">কালারের নাম</option>
                <option value="note">বিবরণ (যেমন: ওড়না)</option>
                <option value="quality">কোয়ালিটি</option>
              </select>
            </div>
            <div className="flex-1 min-w-[150px]">
              <label className="block text-xs text-slate-500 mb-1">AI ভুল করে যা পড়ে</label>
              <input
                type="text"
                value={ruleFrom}
                onChange={(e) => setRuleFrom(e.target.value)}
                placeholder="যেমন: লাল"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-600"
              />
            </div>
            <div className="flex-1 min-w-[150px]">
              <label className="block text-xs text-slate-500 mb-1">আসল সঠিক শব্দ</label>
              <input
                type="text"
                value={ruleTo}
                onChange={(e) => setRuleTo(e.target.value)}
                placeholder="যেমন: লাক্স"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-600"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>যোগ করুন</span>
            </button>
          </form>

          <div className="border-t border-slate-200 pt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {glossary.corrections.map((rule) => (
              <div
                key={rule.id}
                className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
              >
                <div className="min-w-0 truncate">
                  <span className="text-slate-400 mr-1.5">
                    {rule.category === "party"
                      ? "পার্টি:"
                      : rule.category === "color"
                      ? "কালার:"
                      : rule.category === "note"
                      ? "বিবরণ:"
                      : "কোয়ালিটি:"}
                  </span>
                  <span className="text-slate-500 line-through">{rule.from}</span>
                  <span className="mx-1.5 text-slate-400">→</span>
                  <span className="font-semibold text-slate-900">{rule.to}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteGlossaryRule(rule.id)}
                  aria-label="নিয়ম মুছুন"
                  className="p-1 text-slate-400 hover:text-red-600 rounded cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Search Bar & Filter Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="পার্টির নাম (সুজিত, মিম) বা সিরিয়াল (749, L-৭২৯) লিখুন..."
              className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/25 focus:border-teal-600"
            />
          </div>

          <div
            role="group"
            aria-label="সার্চের ধরন"
            className="inline-flex items-center p-1 bg-slate-100 rounded-lg"
          >
            {(
              [
                { id: "all", label: "সব" },
                { id: "party", label: "পার্টির নাম" },
                { id: "serial", label: "সিরিয়াল নাম্বার" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSearchMode(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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

        <div className="flex items-center gap-6 text-right shrink-0">
          <div>
            <p className="text-xs text-slate-500">পাওয়া গেছে</p>
            <p className="text-base font-bold text-slate-900 font-mono tabular-nums">
              {formatPlainNumber(groupedEntries.length, digitMode)} এন্ট্রি ·{" "}
              {formatPlainNumber(grandTotalBundles, digitMode)} বান্ডিল
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">মোট গজ</p>
            <p className="text-lg font-bold text-teal-800 font-mono tabular-nums">
              {formatNumber(grandTotalYards, digitMode)} গজ
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse"
            />
          ))}
        </div>
      ) : groupedEntries.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2">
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
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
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

                <div className="text-right">
                  <span className="text-xs text-slate-500 block">
                    {formatPlainNumber(group.totalBundles, digitMode)} বান্ডিল
                  </span>
                  <span className="text-lg font-bold text-teal-800 font-mono tabular-nums">
                    {formatNumber(group.totalYards, digitMode)} গজ
                  </span>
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
                      className="px-4 sm:px-5 py-3 flex flex-wrap items-baseline justify-between gap-3 text-sm"
                    >
                      <div className="flex items-baseline gap-2 min-w-0 flex-1">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0 self-center"
                          style={{
                            backgroundColor: getColorSwatchHex(item.colorName),
                          }}
                          aria-hidden="true"
                        />
                        <span className="font-semibold text-slate-800 shrink-0">
                          {item.colorName}:
                        </span>
                        <span className="text-xs text-slate-500 font-mono tabular-nums break-words">
                          {bundleFormula ? `${bundleFormula} = ` : ""}
                          <span className="font-semibold text-slate-900">
                            {formatNumber(item.totalYards, digitMode)} গজ
                          </span>
                        </span>
                      </div>

                      <div className="text-xs text-slate-500 shrink-0 font-mono tabular-nums">
                        {formatPlainNumber(item.bundleCount, digitMode)} বান্ডিল
                        {item.totalCutPieces > 0
                          ? ` · কাট পিছ ${formatPlainNumber(item.totalCutPieces, digitMode)}`
                          : ""}
                      </div>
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
