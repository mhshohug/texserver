import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  RefreshCw,
  ExternalLink,
  FileSpreadsheet,
  Trash2,
  Wand2,
  Calendar,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Image as ImageIcon,
  Camera,
  Upload,
  X,
} from "lucide-react";
import type { DigitMode, SheetLedgerRecord } from "../types/ledger";
import type { GreyEntryRow, ProgramAssignment } from "../types/grey";
import {
  formatNumber,
  formatPlainNumber,
  getColorSwatchHex,
  normalizeDateDigits,
  normalizeSearchValue,
  normalizeSerialCode,
  parseLedgerDateValue,
  toEnglishDigits,
} from "../utils/bengaliNumbers";
import {
  computeAllSheetGreyBalances,
  makeSheetEntryGroupKey,
  parseSerialList,
  type GreyPhotoItem,
} from "../utils/greyCalculations";
import { GreyImageModal } from "./GreyImageModal";

type SearchFieldMode = "all" | "party" | "serial" | "date";

const SEARCH_PAGE_SIZE = 30;

interface IndexedSheetRecord {
  record: SheetLedgerRecord;
  groupKey: string;
  recDateNorm: string;
  dateVariants: string[];
  partyNorm: string;
  greyPartyNorm: string;
  qualityNorm: string;
  colorNorm: string;
  serialTokens: string[];
  allSerialBlob: string;
  allTextBlob: string;
}

function buildDateVariants(rawDate: string): string[] {
  const norm = normalizeDateDigits(rawDate).toLowerCase();
  if (!norm) return [];
  const variants = new Set<string>([norm]);
  const m = norm.match(/^(\d{1,2})-(\d{1,2})-(\d{2,4})$/);
  if (m) {
    const dNum = String(Number(m[1]));
    const mNum = String(Number(m[2]));
    const dPad = dNum.padStart(2, "0");
    const mPad = mNum.padStart(2, "0");
    const yShort = m[3].length === 4 ? m[3].slice(2) : m[3];
    const yFull = m[3].length === 2 ? `20${m[3]}` : m[3];
    variants.add(`${dNum}-${mNum}-${yShort}`);
    variants.add(`${dPad}-${mPad}-${yShort}`);
    variants.add(`${dNum}-${mNum}-${yFull}`);
    variants.add(`${dPad}-${mPad}-${yFull}`);
  }
  return Array.from(variants);
}

function matchDateToken(variants: string[], tokenRaw: string): boolean {
  const qDate = normalizeDateDigits(tokenRaw).toLowerCase();
  if (!qDate) return false;
  if (variants.some((v) => v.includes(qDate))) return true;
  const partial = qDate.match(/^(\d{1,2})-(\d{1,2})(?:-(\d{2,4}))?$/);
  if (partial) {
    const dNum = String(Number(partial[1]));
    const mNum = String(Number(partial[2]));
    const yPart = partial[3]
      ? partial[3].length === 4
        ? partial[3].slice(2)
        : partial[3]
      : "";
    const needle = yPart ? `${dNum}-${mNum}-${yPart}` : `${dNum}-${mNum}`;
    return variants.some((v) => v.includes(needle));
  }
  return false;
}

function matchSingleToken(
  item: IndexedSheetRecord,
  rawToken: string,
  mode: SearchFieldMode
): boolean {
  const qNorm = normalizeSearchValue(rawToken);
  if (!qNorm) return true;
  const qSerial = normalizeSerialCode(rawToken);
  const qSerialNoZero = /^\d+$/.test(qSerial) ? String(Number(qSerial)) : qSerial;

  const partyMatch =
    item.partyNorm.includes(qNorm) || item.greyPartyNorm.includes(qNorm);
  const serialMatch =
    qSerial.length > 0 &&
    (item.serialTokens.some(
      (t) => t === qSerialNoZero || t === qSerial || t.includes(qSerialNoZero)
    ) ||
      item.allSerialBlob.includes(qSerial));
  const dateMatch = matchDateToken(item.dateVariants, rawToken);

  if (mode === "party") return partyMatch;
  if (mode === "serial") return serialMatch;
  if (mode === "date") return dateMatch;

  return (
    partyMatch ||
    serialMatch ||
    dateMatch ||
    item.colorNorm.includes(qNorm) ||
    item.qualityNorm.includes(qNorm) ||
    item.allTextBlob.includes(qNorm)
  );
}

function matchesIndexedQuery(
  item: IndexedSheetRecord,
  queryStr: string,
  mode: SearchFieldMode
): boolean {
  const trimmed = queryStr.trim();
  if (!trimmed) return true;

  // Comma / semicolon separates OR alternatives (e.g. "690, 729" or "নূর, সুজিত")
  const orGroups = trimmed
    .split(/[,،;]+/)
    .map((g) => g.trim())
    .filter(Boolean);
  if (orGroups.length === 0) return true;

  return orGroups.some((group) => {
    const tokens = group.split(/\s+/).filter(Boolean);
    return tokens.every((tok) => matchSingleToken(item, tok, mode));
  });
}

function extractSortSerialMeta(serial: string): {
  kind: number;
  num: number;
  text: string;
} {
  const list = parseSerialList(serial);
  const first = list[0] || "";
  if (!first) return { kind: 2, num: 0, text: "" };
  const match = first.match(/^(\d+)/);
  if (match) {
    return { kind: 0, num: Number(match[1]) || 0, text: first };
  }
  return { kind: 1, num: 0, text: first };
}

interface SheetSearchViewProps {
  records: SheetLedgerRecord[];
  savedGreyRows: GreyEntryRow[];
  programAssignments: ProgramAssignment[];
  accessToken: string | null;
  spreadsheetUrl: string | null;
  isLoading: boolean;
  error: string | null;
  digitMode: DigitMode;
  onRefresh: () => void;
  onRequestUpgradeSheet: () => void;
  onRequestDeleteRecords: (
    recordsToDelete: SheetLedgerRecord[],
    summaryLabel: string
  ) => void;
  onSaveEntryProgram: (assignment: ProgramAssignment) => Promise<void>;
  onUploadGreyRowPhoto?: (row: GreyEntryRow, file: File) => Promise<void>;
  onReconnectDrive?: () => Promise<string | null>;
}

export const SheetSearchView: React.FC<SheetSearchViewProps> = ({
  records,
  savedGreyRows,
  programAssignments,
  accessToken,
  spreadsheetUrl,
  isLoading,
  error,
  digitMode,
  onRefresh,
  onRequestUpgradeSheet,
  onRequestDeleteRecords,
  onSaveEntryProgram,
  onUploadGreyRowPhoto,
  onReconnectDrive,
}) => {
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const isSearching = query !== deferredQuery;
  const [searchMode, setSearchMode] = useState<SearchFieldMode>("all");
  const [selectedDate, setSelectedDate] = useState<string>("all");
  const [visibleCount, setVisibleCount] = useState<number>(SEARCH_PAGE_SIZE);
  const [searchFeedbackPulse, setSearchFeedbackPulse] = useState<number>(0);
  const searchStatusRef = useRef<HTMLDivElement>(null);
  const [programDrafts, setProgramDrafts] = useState<Record<string, string>>({});
  const [savingProgramKey, setSavingProgramKey] = useState<string | null>(null);
  const [programFeedback, setProgramFeedback] = useState<
    Record<string, { type: "ok" | "err"; text: string }>
  >({});
  const [photoViewer, setPhotoViewer] = useState<{
    title: string;
    photos: GreyPhotoItem[];
    targetRow?: GreyEntryRow;
  } | null>(null);
  const [photoUploadRow, setPhotoUploadRow] = useState<GreyEntryRow | null>(null);
  const [unlinkedPhotoInfo, setUnlinkedPhotoInfo] = useState<{
    partyName: string;
    serialNumber: string;
  } | null>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [rowPhotoError, setRowPhotoError] = useState<string | null>(null);
  const rowFileRef = useRef<HTMLInputElement>(null);
  const rowCameraRef = useRef<HTMLInputElement>(null);

  const handleRowPhotoSelected = async (file: File) => {
    if (!photoUploadRow || !onUploadGreyRowPhoto || !file.type.startsWith("image/")) {
      return;
    }
    setIsUploadingPhoto(true);
    setRowPhotoError(null);
    try {
      await onUploadGreyRowPhoto(photoUploadRow, file);
      setPhotoUploadRow(null);
    } catch (err: unknown) {
      setRowPhotoError(
        err instanceof Error ? err.message : "ছবি আপলোড করা যায়নি।"
      );
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const greyBalanceMap = useMemo(
    () =>
      computeAllSheetGreyBalances(records, savedGreyRows, programAssignments),
    [records, savedGreyRows, programAssignments]
  );

  const handleSaveProgramClick = async (
    group: {
      key: string;
      date: string;
      partyName: string;
      serialNumber: string;
    },
    programValue: string
  ) => {
    setSavingProgramKey(group.key);
    setProgramFeedback((prev) => {
      const next = { ...prev };
      delete next[group.key];
      return next;
    });
    try {
      await onSaveEntryProgram({
        entryKey: group.key,
        date: group.date,
        partyName: group.partyName,
        serialNumber: group.serialNumber,
        programSerials: programValue,
      });
      setProgramDrafts((prev) => {
        const next = { ...prev };
        delete next[group.key];
        return next;
      });
      setProgramFeedback((prev) => ({
        ...prev,
        [group.key]: {
          type: "ok",
          text: programValue.trim()
            ? "প্রোগ্রাম শিটে সেভ হয়েছে ও হিসাব আপডেট হয়েছে।"
            : "প্রোগ্রাম মুছে একক লট হিসাব চালু হয়েছে।",
        },
      }));
    } catch (err: unknown) {
      setProgramFeedback((prev) => ({
        ...prev,
        [group.key]: {
          type: "err",
          text:
            err instanceof Error
              ? err.message
              : "প্রোগ্রাম সেভ করা যায়নি।",
        },
      }));
    } finally {
      setSavingProgramKey(null);
    }
  };

  const availableDates = useMemo(() => {
    const unique = Array.from(
      new Set(
        records
          .map((r) => normalizeDateDigits(r.date))
          .filter((d) => d.length > 0)
      )
    );
    return unique.sort((a, b) => {
      const valA = parseLedgerDateValue(a) ?? 0;
      const valB = parseLedgerDateValue(b) ?? 0;
      return valB - valA;
    });
  }, [records]);

  useEffect(() => {
    setVisibleCount(SEARCH_PAGE_SIZE);
  }, [deferredQuery, searchMode, selectedDate]);

  useEffect(() => {
    if (!searchFeedbackPulse) return;
    const timer = window.setTimeout(() => setSearchFeedbackPulse(0), 1200);
    return () => window.clearTimeout(timer);
  }, [searchFeedbackPulse]);

  const indexedRecords = useMemo<IndexedSheetRecord[]>(() => {
    return records.map((rec) => {
      const groupKey = makeSheetEntryGroupKey(
        rec.date,
        rec.partyName,
        rec.serialNumber,
        rec.quality
      );
      const greyBal = greyBalanceMap.get(groupKey);
      const recDateNorm = normalizeDateDigits(rec.date).toLowerCase();
      const dateVariants = buildDateVariants(rec.date);
      const partyNorm = normalizeSearchValue(
        `${rec.partyName} ${rec.itemNote || ""}`
      );
      const greyPartyNorm = normalizeSearchValue(
        (greyBal?.greyParties || []).join(" ")
      );
      const qualityParts = [rec.quality || ""];
      if (greyBal?.matchedGreyRows?.length) {
        for (const gr of greyBal.matchedGreyRows) {
          if (gr.quality) qualityParts.push(gr.quality);
          if (gr.construction) qualityParts.push(gr.construction);
          if (gr.bahar) qualityParts.push(gr.bahar);
        }
      }
      const qualityNorm = normalizeSearchValue(qualityParts.join(" "));
      const colorNorm = normalizeSearchValue(rec.colorName || "");

      const tokenSet = new Set<string>();
      const addSerialTokens = (raw: string | undefined) => {
        if (!raw) return;
        const clean = normalizeSerialCode(raw);
        if (clean) {
          tokenSet.add(clean);
          if (/^\d+$/.test(clean)) tokenSet.add(String(Number(clean)));
        }
        for (const tok of parseSerialList(raw)) {
          const norm = normalizeSerialCode(tok);
          if (norm) tokenSet.add(norm);
        }
      };
      addSerialTokens(rec.serialNumber);
      if (greyBal) {
        for (const s of greyBal.activeSerials) addSerialTokens(s);
        if (greyBal.savedProgramValue) addSerialTokens(greyBal.savedProgramValue);
      }
      const serialTokens = Array.from(tokenSet);
      const allSerialBlob = serialTokens.join(" ");
      const allTextBlob = normalizeSearchValue(
        [
          partyNorm,
          greyPartyNorm,
          qualityNorm,
          colorNorm,
          dateVariants.join(" "),
          allSerialBlob,
        ].join(" ")
      );

      return {
        record: rec,
        groupKey,
        recDateNorm,
        dateVariants,
        partyNorm,
        greyPartyNorm,
        qualityNorm,
        colorNorm,
        serialTokens,
        allSerialBlob,
        allTextBlob,
      };
    });
  }, [records, greyBalanceMap]);

  const filteredRecords = useMemo(() => {
    const raw = deferredQuery.trim();
    const selDateNorm = selectedDate.toLowerCase();

    return indexedRecords
      .filter((item) => {
        if (selectedDate !== "all" && item.recDateNorm !== selDateNorm) {
          return false;
        }
        if (!raw) return true;
        return matchesIndexedQuery(item, raw, searchMode);
      })
      .map((item) => item.record);
  }, [indexedRecords, deferredQuery, searchMode, selectedDate]);

  // If current filters return 0 results, check whether matches exist across all dates/modes
  const relaxedMatchCount = useMemo(() => {
    const raw = deferredQuery.trim();
    if (!raw || filteredRecords.length > 0) return 0;
    if (selectedDate === "all" && searchMode === "all") return 0;
    let count = 0;
    for (const item of indexedRecords) {
      if (matchesIndexedQuery(item, raw, "all")) count += 1;
    }
    return count;
  }, [indexedRecords, deferredQuery, filteredRecords.length, selectedDate, searchMode]);

  const groupedEntries = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        date: string;
        partyName: string;
        itemNote: string;
        serialNumber: string;
        serialAutoFilled: boolean;
        quality: string;
        items: SheetLedgerRecord[];
        totalYards: number;
        totalBundles: number;
        totalCutPieces: number;
        sortSerial: { kind: number; num: number; text: string };
        sortDate: number;
      }
    >();

    for (const rec of filteredRecords) {
      const key = makeSheetEntryGroupKey(
        rec.date,
        rec.partyName,
        rec.serialNumber,
        rec.quality
      );
      const existing = map.get(key);
      if (existing) {
        existing.items.push(rec);
        existing.totalYards += rec.totalYards;
        existing.totalBundles += rec.bundleCount;
        existing.totalCutPieces += rec.totalCutPieces;
        if (rec.serialAutoFilled) existing.serialAutoFilled = true;
      } else {
        map.set(key, {
          key,
          date: rec.date,
          partyName: rec.partyName,
          itemNote: rec.itemNote,
          serialNumber: rec.serialNumber,
          serialAutoFilled: Boolean(rec.serialAutoFilled),
          quality: rec.quality,
          items: [rec],
          totalYards: rec.totalYards,
          totalBundles: rec.bundleCount,
          totalCutPieces: rec.totalCutPieces,
          sortSerial: extractSortSerialMeta(rec.serialNumber),
          sortDate: parseLedgerDateValue(normalizeDateDigits(rec.date || "")) ?? 0,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.sortSerial.kind !== b.sortSerial.kind) {
        return a.sortSerial.kind - b.sortSerial.kind;
      }
      if (a.sortSerial.kind === 0 && a.sortSerial.num !== b.sortSerial.num) {
        return a.sortSerial.num - b.sortSerial.num;
      }
      if (a.sortSerial.text !== b.sortSerial.text) {
        return a.sortSerial.text.localeCompare(b.sortSerial.text, "en", {
          numeric: true,
          sensitivity: "base",
        });
      }
      if (a.sortDate !== b.sortDate) return a.sortDate - b.sortDate;
      return (a.partyName || "").localeCompare(b.partyName || "", "bn");
    });
  }, [filteredRecords]);

  const visibleEntries = useMemo(
    () => groupedEntries.slice(0, visibleCount),
    [groupedEntries, visibleCount]
  );

  const hasActiveFilter =
    query.trim().length > 0 || selectedDate !== "all" || searchMode !== "all";

  const handleClearSearchFilters = () => {
    setQuery("");
    setSelectedDate("all");
    setSearchMode("all");
    setVisibleCount(SEARCH_PAGE_SIZE);
  };

  const handleSearchFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchFeedbackPulse(Date.now());
    searchStatusRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
  };

  const grandTotalYards = useMemo(
    () => filteredRecords.reduce((acc, r) => acc + r.totalYards, 0),
    [filteredRecords]
  );
  const grandTotalCutPieces = useMemo(
    () => filteredRecords.reduce((acc, r) => acc + r.totalCutPieces, 0),
    [filteredRecords]
  );
  const grandTotalBundles = useMemo(
    () => filteredRecords.reduce((acc, r) => acc + r.bundleCount, 0),
    [filteredRecords]
  );

  return (
    <div className="w-full min-w-0 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 font-display">
            Google Sheets হিসাব ও তারিখ সার্চ
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            পার্টির নাম, সিরিয়াল বা তারিখ দিয়ে খুঁজুন — শিট এডিট করলে রিফ্রেশেই সঠিক অটো-যোগ দেখাবে।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRequestUpgradeSheet}
            disabled={isLoading}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Wand2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>শিট আপডেট (L ছাড়া ও অটো-যোগ)</span>
          </button>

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

      <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-xl p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <form
            onSubmit={handleSearchFormSubmit}
            className="flex items-center gap-2 flex-1 min-w-0"
          >
            <div className="relative flex-1 min-w-0">
              {isSearching ? (
                <Loader2
                  className="w-4 h-4 text-teal-600 animate-spin absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              ) : (
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              )}
              <input
                type="text"
                inputMode="search"
                enterKeyHint="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="পার্টি, প্রোগ্রাম, সিরিয়াল (690, 729), কালার বা তারিখ..."
                className="w-full min-h-[44px] pl-9 pr-9 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl sm:rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/25 focus:border-teal-600"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="সার্চ মুছুন"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <button
              type="submit"
              className="min-h-[44px] px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap cursor-pointer shrink-0"
            >
              খুঁজুন
            </button>
          </form>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0">
            <div className="relative">
              <Calendar
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <select
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                aria-label="তারিখ অনুযায়ী ফিল্টার"
                className="w-full sm:w-44 min-h-[42px] sm:min-h-[38px] pl-9 pr-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl sm:rounded-lg text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/25 focus:border-teal-600"
              >
                <option value="all">সব তারিখ ({availableDates.length})</option>
                {availableDates.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div
              role="group"
              aria-label="সার্চের ধরন"
              className="grid grid-cols-4 sm:inline-flex items-center p-1 bg-slate-100 rounded-xl sm:rounded-lg"
            >
              {(
                [
                  { id: "all", label: "সব" },
                  { id: "party", label: "পার্টি" },
                  { id: "serial", label: "সিরিয়াল" },
                  { id: "date", label: "তারিখ" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSearchMode(opt.id)}
                  className={`min-h-[38px] sm:min-h-0 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg sm:rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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
        </div>

        <div
          ref={searchStatusRef}
          className={`flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100 text-xs transition-colors ${
            searchFeedbackPulse ? "text-teal-800 font-semibold" : "text-slate-600"
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {isLoading && records.length > 0 ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700 shrink-0" />
                <span className="text-teal-800 font-medium">
                  Google Sheet আপডেট হচ্ছে... (আগের তথ্য দেখানো হচ্ছে)
                </span>
              </>
            ) : isSearching ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700 shrink-0" />
                <span className="text-teal-800 font-medium">সার্চ হচ্ছে...</span>
              </>
            ) : hasActiveFilter ? (
              <>
                <CheckCircle2
                  className={`w-3.5 h-3.5 shrink-0 ${
                    groupedEntries.length > 0 ? "text-emerald-600" : "text-amber-600"
                  }`}
                />
                <span>
                  সার্চ রেজাল্ট:{" "}
                  <span className="font-bold text-slate-900">
                    {formatPlainNumber(groupedEntries.length, digitMode)} টি এন্ট্রি
                  </span>
                  {query.trim() ? ` (“${query.trim()}”)` : ""}
                  {selectedDate !== "all" ? ` · তারিখ: ${selectedDate}` : ""}
                </span>
              </>
            ) : (
              <span>
                মোট{" "}
                <span className="font-semibold text-slate-800">
                  {formatPlainNumber(groupedEntries.length, digitMode)} টি এন্ট্রি
                </span>{" "}
                দেখানো হচ্ছে
              </span>
            )}
          </div>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleClearSearchFilters}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              <span>রিসেট</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-3 pt-2.5 border-t border-slate-100">
          <div>
            <p className="text-[11px] sm:text-xs text-slate-500">পাওয়া গেছে</p>
            <p className="text-sm sm:text-base font-bold text-slate-900 font-mono tabular-nums">
              {formatPlainNumber(groupedEntries.length, digitMode)} এন্ট্রি ·{" "}
              {formatPlainNumber(grandTotalBundles, digitMode)} বান্ডিল
            </p>
          </div>

          <div className="text-center sm:text-left">
            <p className="text-[11px] sm:text-xs text-slate-500">মোট কাট পিছ</p>
            <p className="text-base sm:text-lg font-bold text-amber-700 font-mono tabular-nums">
              {formatNumber(grandTotalCutPieces, digitMode)} গজ
            </p>
          </div>

          <div className="text-right">
            <p className="text-[11px] sm:text-xs text-slate-500">মোট ফোল্ডিং</p>
            <p className="text-base sm:text-lg font-bold text-teal-800 font-mono tabular-nums">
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

      {isLoading && records.length === 0 ? (
        <div className="space-y-3">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-28 bg-white border border-slate-200 rounded-2xl animate-pulse"
            />
          ))}
        </div>
      ) : groupedEntries.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-slate-800">
            {query.trim() || selectedDate !== "all"
              ? `“${query.trim() || selectedDate}” নামে Google Sheet-এ কোনো হিসাব পাওয়া যায়নি`
              : "আপনার Google Sheet-এ এখনো কোনো খাতার হিসাব সেভ করা হয়নি"}
          </p>
          {relaxedMatchCount > 0 ? (
            <div className="space-y-2">
              <p className="text-xs text-amber-800">
                বর্তমান ফিল্টার (
                {selectedDate !== "all" ? `তারিখ: ${selectedDate}` : ""}
                {selectedDate !== "all" && searchMode !== "all" ? ", " : ""}
                {searchMode !== "all" ? `ধরন: ${searchMode === "party" ? "পার্টি" : searchMode === "serial" ? "সিরিয়াল" : "তারিখ"}` : ""}
                )-এর বাইরে অন্য জায়গায় এই সার্চে তথ্য আছে!
              </p>
              <button
                type="button"
                onClick={() => {
                  setSelectedDate("all");
                  setSearchMode("all");
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                <span>সব তারিখ ও সব ক্ষেত্রে খুঁজুন</span>
              </button>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              {query.trim() || selectedDate !== "all"
                ? "অন্য তারিখ নির্বাচন করুন অথবা পার্টি, সিরিয়াল বা প্রোগ্রাম নাম্বার লিখে দেখুন।"
                : "হিসাব বোর্ড থেকে খাতার তথ্য যাচাই করে “Google Sheet-এ সেভ করুন” বাটনে ক্লিক করুন।"}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {visibleEntries.map((group) => {
            const greyBal = greyBalanceMap.get(group.key);
            const draftProgramVal =
              programDrafts[group.key] !== undefined
                ? programDrafts[group.key]
                : greyBal?.savedProgramValue ?? "";
            const feedback = programFeedback[group.key];
            const isSavingThisProgram = savingProgramKey === group.key;

            const programPhotos: GreyPhotoItem[] = [];
            const greyPhotos: GreyPhotoItem[] = [];
            const seenProgUrls = new Set<string>();
            const seenGreyUrls = new Set<string>();
            if (greyBal) {
              for (const gr of greyBal.matchedGreyRows) {
                if (gr.photoUrl?.trim() && !seenProgUrls.has(gr.photoUrl.trim())) {
                  seenProgUrls.add(gr.photoUrl.trim());
                  programPhotos.push({
                    serialNumber: gr.serialNumber,
                    greyParty: gr.greyParty,
                    partyName: gr.partyName,
                    photoUrl: gr.photoUrl.trim(),
                    label: "প্রোগ্রামের ছবি",
                  });
                }
                if (
                  gr.sheetImageUrl?.trim() &&
                  !seenGreyUrls.has(gr.sheetImageUrl.trim())
                ) {
                  seenGreyUrls.add(gr.sheetImageUrl.trim());
                  greyPhotos.push({
                    serialNumber: gr.serialNumber,
                    greyParty: gr.greyParty,
                    partyName: gr.partyName,
                    photoUrl: gr.sheetImageUrl.trim(),
                    label: "গ্রে এন্ট্রির ছবি",
                  });
                }
              }
            }

            const linkedPrimaryRow =
              greyBal?.matchedGreyRows.find((r) => Boolean(r.photoUrl)) ||
              greyBal?.matchedGreyRows[0];

            const ownSerialSet = new Set(parseSerialList(group.serialNumber));
            const ownLotYards = greyBal?.hasGreyMatch
              ? greyBal.lotBreakdown
                  .filter((b) => ownSerialSet.has(b.serialNumber))
                  .reduce((sum, b) => sum + b.lotYards, 0)
              : 0;
            const isMultiLot = Boolean(
              greyBal?.hasGreyMatch && greyBal.lotBreakdown.length > 1
            );

            return (
            <article
              key={group.key}
              className="bg-white border border-slate-200 rounded-2xl sm:rounded-xl overflow-hidden"
            >
              <div className="px-4 sm:px-5 py-3.5 bg-slate-50/70 border-b border-slate-200 space-y-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <h2 className="text-base font-bold text-slate-900 font-display">
                      {group.partyName}
                    </h2>
                    {group.itemNote && (
                      <span className="text-xs font-medium text-teal-800">
                        ({group.itemNote})
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    তারিখ:{" "}
                    <span className="font-mono font-medium text-slate-700">
                      {group.date || "—"}
                    </span>{" "}
                    · সিরিয়াল:{" "}
                    <span className="font-mono font-medium text-slate-700">
                      {group.serialNumber || "—"}
                    </span>
                    {group.serialAutoFilled && group.serialNumber && (
                      <span className="ml-1 text-[10px] font-medium text-teal-700">
                        (আগের তারিখ থেকে)
                      </span>
                    )}{" "}
                    · কোয়ালিটি:{" "}
                    <span className="font-mono font-medium text-slate-700">
                      {group.quality || "—"}
                    </span>
                    {greyBal?.hasGreyMatch && !isMultiLot && (
                      <>
                        {" "}
                        · লট:{" "}
                        <span className="font-mono font-bold text-slate-900">
                          {formatNumber(greyBal.targetLotYards, digitMode)} গজ
                        </span>{" "}
                        · প্রোগ্রাম:{" "}
                        <span className="font-mono font-bold text-teal-900">
                          {formatNumber(greyBal.targetLotYards, digitMode)} গজ
                        </span>
                      </>
                    )}
                    {isMultiLot && ownLotYards > 0 && (
                      <>
                        {" "}
                        · লট:{" "}
                        <span className="font-mono font-bold text-slate-900">
                          {formatNumber(ownLotYards, digitMode)} গজ
                        </span>
                      </>
                    )}
                  </p>

                  {/* Multi-serial combined program breakdown */}
                  {isMultiLot && greyBal && (
                    <div className="mt-2 px-3 py-2 bg-teal-50/70 border border-teal-200/80 rounded-lg text-xs text-teal-950 space-y-1">
                      <div className="font-semibold text-teal-900">
                        মিলিত প্রোগ্রাম ({formatPlainNumber(greyBal.lotBreakdown.length, digitMode)} লট):
                      </div>
                      <div className="font-mono tabular-nums space-y-0.5">
                        {greyBal.lotBreakdown.map((b, idx) => (
                          <div
                            key={b.serialNumber}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="text-slate-700">
                              <span className="inline-block w-3 text-teal-700 font-bold">
                                {idx === 0 ? "" : "+"}
                              </span>
                              সিরিয়াল{" "}
                              <span className="font-semibold text-slate-900">
                                {b.serialNumber}
                              </span>
                            </span>
                            <span className="font-semibold text-slate-900 whitespace-nowrap">
                              {formatNumber(b.lotYards, digitMode)} গজ
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="pt-1 border-t border-teal-200/90 flex items-center justify-between gap-2 font-mono tabular-nums">
                        <span className="font-sans font-semibold text-teal-900">
                          মোট প্রোগ্রাম:
                        </span>
                        <span className="font-bold text-teal-950 whitespace-nowrap">
                          {formatNumber(greyBal.targetLotYards, digitMode)} গজ
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 pt-1.5 border-t border-slate-200/60">
                  <div>
                    <span className="text-xs text-slate-500 block font-mono">
                      {formatPlainNumber(group.totalBundles, digitMode)} বান্ডিল
                      {group.totalCutPieces > 0
                        ? ` · কাট ${formatPlainNumber(group.totalCutPieces, digitMode)}`
                        : ""}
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
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl sm:rounded-lg transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                    <span className="hidden sm:inline">শিট থেকে মুছুন</span>
                  </button>
                </div>
              </div>

              {greyBal && (
                <div className="px-4 sm:px-5 py-2.5 bg-teal-50/35 border-b border-slate-200 space-y-2">
                  {/* Single concise balance summary */}
                  {greyBal.hasGreyMatch ? (
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                        {greyBal.usedBeforeYards > 0 && (
                          <>
                            <span className="text-slate-600 font-mono tabular-nums">
                              আগে হয়েছে:{" "}
                              <span className="font-semibold text-slate-800">
                                {formatNumber(greyBal.usedBeforeYards, digitMode)}
                              </span>{" "}
                              · অবশিষ্ট ছিল:{" "}
                              <span className="font-bold text-teal-900">
                                {formatNumber(greyBal.availableBeforeThisEntry, digitMode)} গজ
                              </span>
                            </span>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                          </>
                        )}

                        <span className="text-slate-600 font-mono tabular-nums">
                          এই এন্ট্রি:{" "}
                          <span className="font-semibold text-slate-900">
                            {formatNumber(greyBal.thisEntryYards, digitMode)} গজ
                          </span>
                        </span>

                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>

                        {greyBal.remainingAfterThisEntry > 0 ? (
                          <span className="font-mono font-bold text-emerald-700 tabular-nums">
                            {formatNumber(greyBal.remainingAfterThisEntry, digitMode)} গজ বাকি
                          </span>
                        ) : greyBal.remainingAfterThisEntry === 0 ? (
                          <span className="font-mono font-bold text-slate-700 tabular-nums">
                            0 গজ (সম্পূর্ণ)
                          </span>
                        ) : (
                          <span className="font-mono font-bold text-amber-700 tabular-nums">
                            +{formatNumber(Math.abs(greyBal.remainingAfterThisEntry), digitMode)} গজ বেশি হয়েছে
                          </span>
                        )}
                      </div>

                      {greyBal.usedLaterYards > 0 && (
                        <p className="text-[11px] text-slate-600 font-mono tabular-nums">
                          পরবর্তী অন্য কাজে ব্যবহৃত:{" "}
                          <span className="font-semibold text-slate-900">
                            {formatNumber(greyBal.usedLaterYards, digitMode)} গজ
                          </span>{" "}
                          (
                          {greyBal.laterUsages
                            .map(
                              (u) =>
                                `${u.date || "—"} · ${u.serialNumber}: ${formatNumber(u.yards, digitMode)}`
                            )
                            .join(", ")}
                          ) ·{" "}
                          <span
                            className={`font-bold ${
                              greyBal.finalRemainingOverall > 0
                                ? "text-emerald-700"
                                : greyBal.finalRemainingOverall === 0
                                ? "text-slate-800"
                                : "text-amber-700"
                            }`}
                          >
                            সর্বমোট চূড়ান্ত বাকি:{" "}
                            {greyBal.finalRemainingOverall < 0
                              ? `+${formatNumber(Math.abs(greyBal.finalRemainingOverall), digitMode)} বেশি`
                              : `${formatNumber(greyBal.finalRemainingOverall, digitMode)} গজ`}
                          </span>
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      {group.serialNumber
                        ? `গ্রে এন্ট্রি শিটে সিরিয়াল ${group.serialNumber}-এর লট পাওয়া যায়নি — প্রোগ্রামে লট সিরিয়াল (যেমন: 720, 730) লিখে সেভ করুন।`
                        : "প্রোগ্রামে লট সিরিয়াল লিখে সেভ করলে বাকি গজ হিসাব হবে।"}
                    </p>
                  )}

                  {/* Clean, single row: প্রোগ্রামের ছবি + গ্রে এন্ট্রির ছবি + প্রোগ্রাম input */}
                  <div className="flex flex-wrap items-center gap-2">
                    {programPhotos.length > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setPhotoViewer({
                            title: `${group.partyName}${group.serialNumber ? ` · সিরিয়াল ${group.serialNumber}` : ""} — প্রোগ্রামের ছবি`,
                            photos: programPhotos,
                            targetRow: linkedPrimaryRow,
                          })
                        }
                        className="min-h-[36px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-teal-900 bg-white hover:bg-teal-50 border border-teal-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                        <span>
                          প্রোগ্রামের ছবি দেখুন
                          {programPhotos.length > 1
                            ? ` (${programPhotos.length})`
                            : ""}
                        </span>
                      </button>
                    ) : linkedPrimaryRow && onUploadGreyRowPhoto ? (
                      <button
                        type="button"
                        onClick={() => {
                          setRowPhotoError(null);
                          setPhotoUploadRow(linkedPrimaryRow);
                        }}
                        className="min-h-[36px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-teal-50 hover:text-teal-900 border border-slate-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>প্রোগ্রামের ছবি</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setUnlinkedPhotoInfo({
                            partyName: group.partyName,
                            serialNumber: group.serialNumber,
                          })
                        }
                        className="min-h-[36px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-600 bg-white hover:bg-teal-50 hover:text-teal-900 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>প্রোগ্রামের ছবি</span>
                      </button>
                    )}

                    {greyPhotos.length > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setPhotoViewer({
                            title: `${group.partyName}${group.serialNumber ? ` · সিরিয়াল ${group.serialNumber}` : ""} — গ্রে এন্ট্রির ছবি`,
                            photos: greyPhotos,
                          })
                        }
                        className="min-h-[36px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-teal-900 bg-white hover:bg-teal-50 border border-teal-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                        <span>
                          গ্রে এন্ট্রির ছবি
                          {greyPhotos.length > 1
                            ? ` (${greyPhotos.length})`
                            : ""}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setUnlinkedPhotoInfo({
                            partyName: group.partyName,
                            serialNumber: group.serialNumber,
                          })
                        }
                        className="min-h-[36px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-500 bg-white hover:bg-teal-50 hover:text-teal-900 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>গ্রে এন্ট্রির ছবি</span>
                      </button>
                    )}

                    <div className="flex items-center gap-1.5 flex-1 sm:flex-initial min-w-[190px]">
                      <label className="flex items-center gap-1.5 text-xs text-slate-700 min-w-0 flex-1">
                        <span className="font-semibold text-teal-900 whitespace-nowrap">
                          প্রোগ্রাম:
                        </span>
                        <input
                          type="text"
                          value={draftProgramVal}
                          placeholder="যেমন: 720, 730"
                          aria-label={`সিরিয়াল ${group.serialNumber || group.partyName} প্রোগ্রাম`}
                          onChange={(e) => {
                            const cleaned = toEnglishDigits(e.target.value).replace(
                              /\b(?:এল|l)[\s\-–_.:]*/gi,
                              ""
                            );
                            setProgramDrafts((prev) => ({
                              ...prev,
                              [group.key]: cleaned,
                            }));
                          }}
                          className="w-full sm:w-32 min-h-[36px] sm:min-h-[32px] px-2.5 py-1 text-xs font-mono font-semibold text-teal-950 bg-white border border-teal-200 rounded-lg placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                        />
                      </label>

                      <button
                        type="button"
                        disabled={isSavingThisProgram}
                        onClick={() =>
                          void handleSaveProgramClick(group, draftProgramVal)
                        }
                        className="min-h-[36px] sm:min-h-[32px] inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        {isSavingThisProgram ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Save className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{isSavingThisProgram ? "সেভ হচ্ছে..." : "সেভ"}</span>
                      </button>
                    </div>
                  </div>

                  {feedback && (
                    <div
                      className={`flex items-center gap-1.5 text-[11px] font-medium ${
                        feedback.type === "ok"
                          ? "text-emerald-800"
                          : "text-red-700"
                      }`}
                    >
                      {feedback.type === "ok" ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{feedback.text}</span>
                    </div>
                  )}
                </div>
              )}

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
            );
          })}

          {groupedEntries.length > visibleEntries.length && (
            <div className="pt-1 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + SEARCH_PAGE_SIZE)}
                className="min-h-[44px] px-5 py-2 text-xs font-semibold text-teal-900 bg-white hover:bg-teal-50 border border-teal-200 rounded-xl transition-colors cursor-pointer"
              >
                আরও দেখুন ({formatPlainNumber(groupedEntries.length - visibleEntries.length, digitMode)} টি বাকি)
              </button>
            </div>
          )}
        </div>
      )}

      <GreyImageModal
        isOpen={Boolean(photoViewer)}
        title={photoViewer?.title || "প্রোগ্রামের ছবি"}
        photos={photoViewer?.photos || []}
        accessToken={accessToken}
        onClose={() => setPhotoViewer(null)}
        onReconnectDrive={onReconnectDrive}
        onRequestChangePhoto={
          photoViewer?.targetRow && onUploadGreyRowPhoto
            ? () => {
                const target = photoViewer.targetRow!;
                setPhotoViewer(null);
                setRowPhotoError(null);
                setPhotoUploadRow(target);
              }
            : undefined
        }
      />

      {photoUploadRow && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sheet-row-photo-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2
                  id="sheet-row-photo-title"
                  className="text-base font-bold text-slate-900 font-display"
                >
                  প্রোগ্রামের ছবি যোগ করুন
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  সিরিয়াল:{" "}
                  <span className="font-mono font-semibold text-slate-700">
                    {photoUploadRow.serialNumber || "—"}
                  </span>
                  {photoUploadRow.partyName ? ` · ${photoUploadRow.partyName}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !isUploadingPhoto && setPhotoUploadRow(null)}
                disabled={isUploadingPhoto}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {rowPhotoError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-800">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{rowPhotoError}</span>
                </div>
              )}

              {isUploadingPhoto ? (
                <div className="py-10 flex flex-col items-center gap-3 text-center">
                  <Loader2 className="w-7 h-7 text-teal-700 animate-spin" />
                  <p className="text-sm font-semibold text-slate-900">
                    ছবি আপলোড ও সেভ হচ্ছে...
                  </p>
                </div>
              ) : (
                <>
                  <p className="text-xs text-slate-600">
                    এই সিরিয়ালের প্রোগ্রামের ছবি আপলোড করলে তা গ্রে এন্ট্রি ও গুগল শিট সার্চ—দুই জায়গা থেকেই দেখা যাবে।
                  </p>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => rowFileRef.current?.click()}
                      className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      <span>গ্যালারি থেকে নিন</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => rowCameraRef.current?.click()}
                      className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      <span>ক্যামেরা দিয়ে তুলুন</span>
                    </button>
                  </div>
                </>
              )}

              <input
                ref={rowFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleRowPhotoSelected(f);
                  e.target.value = "";
                }}
              />
              <input
                ref={rowCameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleRowPhotoSelected(f);
                  e.target.value = "";
                }}
              />
            </div>
          </div>
        </div>
      )}

      {unlinkedPhotoInfo && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
          onClick={() => setUnlinkedPhotoInfo(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 font-display">
                  ছবি এখনো যুক্ত হয়নি
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {unlinkedPhotoInfo.partyName}
                  {unlinkedPhotoInfo.serialNumber
                    ? ` · সিরিয়াল ${unlinkedPhotoInfo.serialNumber}`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUnlinkedPhotoInfo(null)}
                aria-label="বন্ধ করুন"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-600 leading-relaxed">
              <p>
                এই এন্ট্রির সিরিয়ালের সাথে এখনো কোনো গ্রে এন্ট্রি লট Google Sheet-এ সেভ বা লিংক করা হয়নি।
              </p>
              <p>
                ১. <span className="font-semibold text-slate-800">গ্রে এন্ট্রি</span> ট্যাবে নতুন স্ক্যান করা শিটটি থাকলে আগে <span className="font-semibold text-slate-800">“শিটে সেভ”</span> করুন এবং প্রয়োজনে শেষ কলামে প্রোগ্রামের ছবি যোগ করুন।
              </p>
              <p>
                ২. এরপর এই কার্ডের <span className="font-semibold text-slate-800">“প্রোগ্রাম”</span> ঘরে গ্রে লটের সিরিয়াল লিখে <span className="font-semibold text-slate-800">“সেভ”</span> করলেই এখানে গ্রে-এর সব বিস্তারিত তথ্য চলে আসবে এবং এই <span className="font-semibold text-slate-800">“ছবি দেখুন”</span> বাটনে ক্লিক করে সরাসরি ছবি দেখতে পারবেন।
              </p>
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setUnlinkedPhotoInfo(null)}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                >
                  ঠিক আছে
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
