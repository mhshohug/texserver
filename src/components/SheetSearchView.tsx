import React, { useMemo, useRef, useState } from "react";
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
  compareSerialStrings,
  computeAllSheetGreyBalances,
  type GreyPhotoItem,
} from "../utils/greyCalculations";
import { GreyImageModal } from "./GreyImageModal";

type SearchFieldMode = "all" | "party" | "serial" | "date";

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
  const [searchMode, setSearchMode] = useState<SearchFieldMode>("all");
  const [selectedDate, setSelectedDate] = useState<string>("all");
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

  const filteredRecords = useMemo(() => {
    const raw = query.trim();
    const qNorm = normalizeSearchValue(raw);
    const qDate = normalizeDateDigits(raw).toLowerCase();
    const qSerial = normalizeSerialCode(raw);

    return records.filter((rec) => {
      const recDateNorm = normalizeDateDigits(rec.date).toLowerCase();
      if (selectedDate !== "all" && recDateNorm !== selectedDate.toLowerCase()) {
        return false;
      }

      if (!raw) return true;

      const partyMatch =
        normalizeSearchValue(rec.partyName).includes(qNorm) ||
        normalizeSearchValue(rec.itemNote).includes(qNorm);
      const serialNorm = normalizeSerialCode(rec.serialNumber);
      const serialMatch =
        qSerial.length > 0 &&
        (serialNorm === qSerial || serialNorm.includes(qSerial));
      const colorMatch = normalizeSearchValue(rec.colorName).includes(qNorm);
      const dateMatch = qDate.length > 0 && recDateNorm.includes(qDate);

      if (searchMode === "party") return partyMatch;
      if (searchMode === "serial") return serialMatch;
      if (searchMode === "date") return dateMatch;
      return partyMatch || serialMatch || colorMatch || dateMatch;
    });
  }, [records, query, searchMode, selectedDate]);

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
      }
    >();

    for (const rec of filteredRecords) {
      const key = `${rec.date}__${rec.partyName}__${rec.serialNumber}__${rec.quality}`;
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
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      const serialCmp = compareSerialStrings(a.serialNumber, b.serialNumber);
      if (serialCmp !== 0) return serialCmp;
      const dateA = parseLedgerDateValue(normalizeDateDigits(a.date || "")) ?? 0;
      const dateB = parseLedgerDateValue(normalizeDateDigits(b.date || "")) ?? 0;
      if (dateA !== dateB) return dateA - dateB;
      return (a.partyName || "").localeCompare(b.partyName || "", "bn");
    });
  }, [filteredRecords]);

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
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="পার্টি (সুজিত, মিম), সিরিয়াল (690, 729) বা তারিখ (23-12-26)..."
              className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl sm:rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/25 focus:border-teal-600"
            />
          </div>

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

        <div className="grid grid-cols-3 gap-3 pt-3 border-t border-slate-100">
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
            {query || selectedDate !== "all"
              ? `“${query || selectedDate}” নামে Google Sheet-এ কোনো হিসাব পাওয়া যায়নি`
              : "আপনার Google Sheet-এ এখনো কোনো খাতার হিসাব সেভ করা হয়নি"}
          </p>
          <p className="text-xs text-slate-500">
            {query || selectedDate !== "all"
              ? "অন্য তারিখ নির্বাচন করুন অথবা পার্টি ও সিরিয়াল নাম্বার লিখে দেখুন।"
              : "হিসাব বোর্ড থেকে খাতার তথ্য যাচাই করে “Google Sheet-এ সেভ করুন” বাটনে ক্লিক করুন।"}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {groupedEntries.map((group) => {
            const greyBal = greyBalanceMap.get(group.key);
            const draftProgramVal =
              programDrafts[group.key] !== undefined
                ? programDrafts[group.key]
                : greyBal?.savedProgramValue ?? "";
            const feedback = programFeedback[group.key];
            const isSavingThisProgram = savingProgramKey === group.key;

            return (
            <article
              key={group.key}
              className="bg-white border border-slate-200 rounded-2xl sm:rounded-xl overflow-hidden"
            >
              <div className="px-4 sm:px-5 py-3.5 bg-slate-50/70 border-b border-slate-200 space-y-2.5">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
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
                    <p className="text-xs text-slate-500 mt-0.5">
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
                    </p>
                  </div>

                  {/* Always-visible far-right corner photo button */}
                  {greyBal && greyBal.photos.length > 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setPhotoViewer({
                          title: `${group.partyName}${group.serialNumber ? ` · সিরিয়াল ${group.serialNumber}` : ""}`,
                          photos: greyBal.photos,
                          targetRow:
                            greyBal.matchedGreyRows.find((r) => Boolean(r.photoUrl)) ||
                            greyBal.matchedGreyRows[0],
                        })
                      }
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                      <span>
                        ছবি দেখুন
                        {greyBal.photos.length > 1 ? ` (${greyBal.photos.length})` : ""}
                      </span>
                    </button>
                  ) : greyBal && greyBal.matchedGreyRows.length > 0 && onUploadGreyRowPhoto ? (
                    <button
                      type="button"
                      onClick={() => {
                        setRowPhotoError(null);
                        setPhotoUploadRow(greyBal.matchedGreyRows[0]);
                      }}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-teal-50 hover:text-teal-900 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>+ ছবি</span>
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
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white hover:bg-teal-50 hover:text-teal-900 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>ছবি</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 pt-1 border-t border-slate-200/60">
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
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
                    <div className="space-y-1 min-w-0">
                      {greyBal.hasGreyMatch ? (
                        <>
                          {/* Side-by-side Lot Numbers + Combined Total + Available + Remaining */}
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                            <span className="text-slate-700">
                              <span className="font-semibold text-slate-800">
                                {greyBal.isProgramMode ? "প্রোগ্রাম লট:" : "গ্রে লট:"}
                              </span>{" "}
                              {greyBal.lotBreakdown.length > 1 ? (
                                <span className="font-mono tabular-nums">
                                  {greyBal.lotBreakdown
                                    .map(
                                      (b) =>
                                        `${b.serialNumber} (${formatNumber(b.lotYards, digitMode)})`
                                    )
                                    .join(" + ")}{" "}
                                  ={" "}
                                  <span className="font-bold text-slate-900">
                                    {formatNumber(greyBal.targetLotYards, digitMode)} গজ
                                  </span>
                                </span>
                              ) : (
                                <span className="font-mono tabular-nums">
                                  {greyBal.lotBreakdown[0]?.serialNumber} —{" "}
                                  <span className="font-bold text-slate-900">
                                    {formatNumber(greyBal.targetLotYards, digitMode)} গজ
                                  </span>
                                  {greyBal.greyParties.length > 0 && (
                                    <span className="font-sans text-slate-500 ml-1">
                                      ({greyBal.greyParties.join(", ")})
                                    </span>
                                  )}
                                </span>
                              )}
                            </span>

                            {greyBal.usedBeforeYards > 0 && (
                              <>
                                <span className="text-slate-300" aria-hidden="true">
                                  ·
                                </span>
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
                              </>
                            )}

                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>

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

                          {/* Subsequent usages from remaining cloth */}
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
                        </>
                      ) : (
                        <p className="text-xs text-slate-500">
                          {group.serialNumber
                            ? `গ্রে এন্ট্রি শিটে সিরিয়াল ${group.serialNumber}-এর লট পাওয়া যায়নি — প্রোগ্রামে লট সিরিয়াল (যেমন: 720, 730) লিখে সেভ করুন।`
                            : "প্রোগ্রামে লট সিরিয়াল লিখে সেভ করলে বাকি গজ হিসাব হবে।"}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {greyBal.photos.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPhotoViewer({
                              title: `${group.partyName}${group.serialNumber ? ` · সিরিয়াল ${group.serialNumber}` : ""}`,
                              photos: greyBal.photos,
                              targetRow:
                                greyBal.matchedGreyRows.find((r) => Boolean(r.photoUrl)) ||
                                greyBal.matchedGreyRows[0],
                            })
                          }
                          className="min-h-[36px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-teal-900 bg-white hover:bg-teal-50 border border-teal-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <ImageIcon className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                          <span>
                            প্রোগ্রামের ছবি দেখুন
                            {greyBal.photos.length > 1
                              ? ` (${greyBal.photos.length})`
                              : ""}
                          </span>
                        </button>
                      )}

                      <label className="flex items-center gap-1.5 text-xs text-slate-700 min-w-0 flex-1 sm:flex-initial">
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
                          className="w-full sm:w-36 min-h-[36px] sm:min-h-[32px] px-2.5 py-1 text-xs font-mono font-semibold text-teal-950 bg-white border border-teal-200 rounded-lg placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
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

                  {/* Full Grey Entry Details per Linked Lot */}
                  {greyBal.matchedGreyRows.length > 0 && (
                    <div className="pt-2 border-t border-teal-100/80 space-y-1.5">
                      <p className="text-[11px] font-semibold text-teal-900">
                        গ্রে এন্ট্রির বিস্তারিত ও প্রোগ্রামের ছবি:
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {greyBal.matchedGreyRows.map((gr) => {
                          const rowPhotos: GreyPhotoItem[] = [];
                          if (gr.photoUrl) {
                            rowPhotos.push({
                              serialNumber: gr.serialNumber,
                              greyParty: gr.greyParty,
                              partyName: gr.partyName,
                              photoUrl: gr.photoUrl,
                              label: "প্রোগ্রাম ছবি",
                            });
                          }
                          if (
                            gr.sheetImageUrl &&
                            gr.sheetImageUrl !== gr.photoUrl
                          ) {
                            rowPhotos.push({
                              serialNumber: gr.serialNumber,
                              greyParty: gr.greyParty,
                              partyName: gr.partyName,
                              photoUrl: gr.sheetImageUrl,
                              label: "গ্রে খাতার ছবি",
                            });
                          }

                          return (
                          <div
                            key={gr.id}
                            className="bg-white/95 border border-teal-200/70 rounded-lg px-2.5 py-2 text-[11px] flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="font-mono font-bold text-teal-950">
                                  সিরিয়াল: {gr.serialNumber || "—"}
                                </span>
                                <span className="font-mono font-bold text-slate-900 tabular-nums">
                                  লট: {formatNumber(gr.lotYards, digitMode)} গজ
                                </span>
                                {gr.date && (
                                  <span className="font-mono text-slate-500">
                                    · গ্রে তারিখ: {gr.date}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-600">
                                <span>
                                  পার্টি:{" "}
                                  <span className="font-medium text-slate-800">
                                    {gr.partyName || "—"}
                                  </span>
                                </span>
                                <span className="font-mono">
                                  কনস্ট্রাকশন: {gr.construction || "—"}
                                </span>
                                <span>কোয়ালিটি: {gr.quality || "—"}</span>
                                <span className="font-mono">বহর: {gr.bahar || "—"}</span>
                                <span>গ্রে ঘর: {gr.greyParty || "—"}</span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              {rowPhotos.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPhotoViewer({
                                      title: `${gr.partyName || group.partyName} · সিরিয়াল ${gr.serialNumber}`,
                                      photos: rowPhotos,
                                      targetRow: gr,
                                    })
                                  }
                                  className="min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md cursor-pointer whitespace-nowrap"
                                >
                                  <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>
                                    ছবি দেখুন
                                    {rowPhotos.length > 1 ? ` (${rowPhotos.length})` : ""}
                                  </span>
                                </button>
                              )}
                              {!gr.photoUrl && onUploadGreyRowPhoto && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRowPhotoError(null);
                                    setPhotoUploadRow(gr);
                                  }}
                                  className="min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-teal-50 hover:text-teal-900 border border-slate-200 rounded-md cursor-pointer whitespace-nowrap"
                                >
                                  <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>+ ছবি</span>
                                </button>
                              )}
                            </div>
                          </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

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
