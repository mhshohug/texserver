import React, { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { SheetLedgerRecord } from "../types/ledger";
import type {
  AnalyzedGreyResponse,
  GreyEntryRow,
  GreyRegisterPage,
} from "../types/grey";
import {
  formatNumber,
  parseFlexNumber,
  toEnglishDigits,
} from "../utils/bengaliNumbers";
import {
  buildGreyCsvContent,
  computeGreyGrandSummary,
  computeGreyRowStatus,
  createGreyId,
  normalizeAnalyzedGreyRows,
  normalizeGreyDate,
  parseSerialList,
} from "../utils/greyCalculations";

interface GreyEntryViewProps {
  sheetRecords: SheetLedgerRecord[];
  spreadsheetUrl: string | null;
  savedGreyRows: GreyEntryRow[];
  draftPage: GreyRegisterPage | null;
  isLoadingGreySheet: boolean;
  greySheetError: string | null;
  greySuccessMsg: string | null;
  onUpdateDraftPage: (page: GreyRegisterPage | null) => void;
  onSaveDraftToSheet: (page: GreyRegisterPage) => Promise<void>;
  onSaveEditedSheetRows: (rows: GreyEntryRow[]) => Promise<void>;
  onRefreshGreySheet: () => Promise<void>;
  onClearMessages: () => void;
}

type GreySubTab = "draft" | "sheet";
type GreyBalanceFilter = "all" | "remaining" | "done" | "program";

async function compressGreyImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("ছবি পড়া সম্ভব হয়নি।"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("বৈধ ছবি নির্বাচন করুন।"));
      img.onload = () => {
        const maxDim = 2200;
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
        resolve(canvas.toDataURL("image/jpeg", 0.9));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const GreyEntryView: React.FC<GreyEntryViewProps> = ({
  sheetRecords,
  spreadsheetUrl,
  savedGreyRows,
  draftPage,
  isLoadingGreySheet,
  greySheetError,
  greySuccessMsg,
  onUpdateDraftPage,
  onSaveDraftToSheet,
  onSaveEditedSheetRows,
  onRefreshGreySheet,
  onClearMessages,
}) => {
  const [subTab, setSubTab] = useState<GreySubTab>(
    draftPage && draftPage.rows.length > 0 ? "draft" : "sheet"
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [balanceFilter, setBalanceFilter] = useState<GreyBalanceFilter>("all");
  const [showPhoto, setShowPhoto] = useState(true);

  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [isScanningGrey, setIsScanningGrey] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [editableSheetRows, setEditableSheetRows] = useState<GreyEntryRow[] | null>(
    null
  );
  const [isSaving, setIsSaving] = useState(false);
  const [confirmSaveModal, setConfirmSaveModal] = useState<{
    mode: "draft" | "sheet";
    rowCount: number;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const currentSheetRows = editableSheetRows ?? savedGreyRows;
  const activeRows =
    subTab === "draft" ? draftPage?.rows ?? [] : currentSheetRows;

  // Combine both saved sheet rows + draft rows so comma-serial Programs can reference across any row
  const allCombinedGreyRows = useMemo(() => {
    const map = new Map<string, GreyEntryRow>();
    for (const r of currentSheetRows) {
      map.set(`sheet_${r.rowIndex ?? r.id}`, r);
    }
    if (draftPage) {
      for (const r of draftPage.rows) {
        map.set(`draft_${r.id}`, r);
      }
    }
    return Array.from(map.values());
  }, [currentSheetRows, draftPage]);

  const grandSummary = useMemo(
    () => computeGreyGrandSummary(activeRows, sheetRecords),
    [activeRows, sheetRecords]
  );

  const filteredRowsWithCalc = useMemo(() => {
    const q = toEnglishDigits(searchQuery).trim().toLowerCase();

    return activeRows
      .map((row) => ({
        row,
        calc: computeGreyRowStatus(row, allCombinedGreyRows, sheetRecords),
      }))
      .filter(({ row, calc }) => {
        if (balanceFilter === "remaining" && calc.remainingYards <= 0) {
          return false;
        }
        if (balanceFilter === "done" && calc.remainingYards > 0) {
          return false;
        }
        if (balanceFilter === "program" && !calc.isProgramMode) {
          return false;
        }

        if (!q) return true;

        return (
          row.date.toLowerCase().includes(q) ||
          row.serialNumber.toLowerCase().includes(q) ||
          row.partyName.toLowerCase().includes(q) ||
          row.construction.toLowerCase().includes(q) ||
          row.quality.toLowerCase().includes(q) ||
          row.bahar.toLowerCase().includes(q) ||
          row.greyParty.toLowerCase().includes(q) ||
          row.program.toLowerCase().includes(q) ||
          calc.colorBreakdown.some((c) => c.colorName.toLowerCase().includes(q))
        );
      });
  }, [activeRows, allCombinedGreyRows, sheetRecords, searchQuery, balanceFilter]);

  const handleAnalyzeGreyFile = async (file: File) => {
    if (!file.type.startsWith("image/")) return;
    setIsScanningGrey(true);
    setScanError(null);
    onClearMessages();
    try {
      const compressed = await compressGreyImage(file);
      setPreviewUrl(compressed);

      const res = await fetch("/api/analyze-grey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: compressed }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "গ্রে খাতার ছবি পড়া যায়নি।");
      }

      const normalizedRows = normalizeAnalyzedGreyRows(
        data as AnalyzedGreyResponse
      );
      const nextDraft: GreyRegisterPage = {
        id: createGreyId("gpage"),
        title: `গ্রে এন্ট্রি · ${normalizedRows[0]?.date || file.name.replace(/\.[^.]+$/, "")}`,
        imageUrl: compressed,
        createdAt: new Date().toISOString(),
        rows: normalizedRows,
      };
      onUpdateDraftPage(nextDraft);
      setSubTab("draft");
      setShowPhoto(true);
      setUploadModalOpen(false);
    } catch (err: unknown) {
      setScanError(
        err instanceof Error
          ? err.message
          : "গ্রে খাতার ছবি বিশ্লেষণ করতে সমস্যা হয়েছে।"
      );
    } finally {
      setIsScanningGrey(false);
    }
  };

  const updateRowField = (
    rowId: string,
    field: keyof GreyEntryRow,
    rawValue: string
  ) => {
    const transform = (row: GreyEntryRow): GreyEntryRow => {
      if (row.id !== rowId) return row;
      if (field === "lotYards") {
        return { ...row, lotYards: parseFlexNumber(rawValue) ?? 0 };
      }
      if (field === "date") {
        return { ...row, date: toEnglishDigits(rawValue) };
      }
      if (field === "serialNumber" || field === "program") {
        // Allow user to type commas naturally while converting Bengali digits to English & stripping L-
        const cleaned = toEnglishDigits(rawValue).replace(/\b(?:এল|l)[\s\-–_.:]*/gi, "");
        return { ...row, [field]: cleaned };
      }
      if (field === "construction" || field === "bahar") {
        return { ...row, [field]: toEnglishDigits(rawValue) };
      }
      return { ...row, [field]: rawValue };
    };

    if (subTab === "draft") {
      if (!draftPage) return;
      onUpdateDraftPage({
        ...draftPage,
        rows: draftPage.rows.map(transform),
      });
    } else {
      setEditableSheetRows((prev) => (prev ?? savedGreyRows).map(transform));
    }
  };

  const handleAddEmptyRow = () => {
    const lastRow = activeRows[activeRows.length - 1];
    const newRow: GreyEntryRow = {
      id: createGreyId("grow"),
      date: lastRow?.date || "",
      serialNumber: "",
      partyName: "",
      construction: "",
      quality: "",
      bahar: "",
      lotYards: 0,
      greyParty: "",
      program: "",
    };

    if (subTab === "draft") {
      const base: GreyRegisterPage = draftPage ?? {
        id: createGreyId("gpage"),
        title: "নতুন গ্রে এন্ট্রি",
        imageUrl: null,
        createdAt: new Date().toISOString(),
        rows: [],
      };
      onUpdateDraftPage({ ...base, rows: [...base.rows, newRow] });
    } else {
      setEditableSheetRows((prev) => [...(prev ?? savedGreyRows), newRow]);
    }
  };

  const handleDeleteRow = (rowId: string) => {
    if (subTab === "draft") {
      if (!draftPage) return;
      onUpdateDraftPage({
        ...draftPage,
        rows: draftPage.rows.filter((r) => r.id !== rowId),
      });
    } else {
      setEditableSheetRows((prev) =>
        (prev ?? savedGreyRows).filter((r) => r.id !== rowId)
      );
    }
  };

  const handleDownloadCsv = () => {
    const csv = buildGreyCsvContent(activeRows, allCombinedGreyRows, sheetRecords);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `grey-entry-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleConfirmSave = async () => {
    if (!confirmSaveModal) return;
    setIsSaving(true);
    try {
      if (confirmSaveModal.mode === "draft" && draftPage) {
        await onSaveDraftToSheet({
          ...draftPage,
          rows: draftPage.rows.map((r) => ({
            ...r,
            date: normalizeGreyDate(r.date),
            serialNumber: parseSerialList(r.serialNumber).join(", "),
            program: parseSerialList(r.program).join(", "),
          })),
        });
        setEditableSheetRows(null);
        setSubTab("sheet");
      } else if (confirmSaveModal.mode === "sheet") {
        await onSaveEditedSheetRows(currentSheetRows);
        setEditableSheetRows(null);
      }
      setConfirmSaveModal(null);
    } finally {
      setIsSaving(false);
    }
  };

  const hasUnsavedSheetEdits = editableSheetRows !== null;

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 font-display">
            গ্রে এন্ট্রি ও লট ব্যালেন্স
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            গ্রে খাতা স্ক্যান করে সিরিয়াল অনুযায়ী লট রাখুন এবং হিসাব শিট থেকে কালার হওয়া গজ অটো বিয়োগ দেখুন
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setScanError(null);
              setPreviewUrl(null);
              setUploadModalOpen(true);
            }}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>গ্রে ছবি আপলোড</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              setEditableSheetRows(null);
              await onRefreshGreySheet();
            }}
            disabled={isLoadingGreySheet}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-4 h-4 ${isLoadingGreySheet ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>রিফ্রেশ</span>
          </button>

          {spreadsheetUrl && (
            <a
              href={spreadsheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              <span>Google Sheet</span>
            </a>
          )}
        </div>
      </div>

      {/* Notices */}
      {greySheetError && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-center justify-between gap-3 text-xs text-red-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{greySheetError}</span>
          </div>
          <button
            type="button"
            onClick={onClearMessages}
            className="font-medium hover:underline shrink-0 cursor-pointer"
          >
            বন্ধ করুন
          </button>
        </div>
      )}

      {greySuccessMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3 text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>{greySuccessMsg}</span>
          </div>
          <button
            type="button"
            onClick={onClearMessages}
            className="font-medium hover:underline shrink-0 cursor-pointer"
          >
            বন্ধ করুন
          </button>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="bg-slate-200 border border-slate-200 rounded-2xl sm:rounded-xl overflow-hidden grid grid-cols-2 lg:grid-cols-4 gap-px">
        <div className="bg-white p-3.5 sm:p-5 min-w-0">
          <p className="text-xs font-medium text-slate-500 truncate">মোট গ্রে লট</p>
          <p className="mt-1 text-xl sm:text-3xl font-bold text-slate-900 font-mono tabular-nums truncate">
            {formatNumber(grandSummary.totalLotYards)}{" "}
            <span className="text-xs sm:text-sm font-sans font-medium text-slate-600">গজ</span>
          </p>
        </div>

        <div className="bg-white p-3.5 sm:p-5 min-w-0">
          <p className="text-xs font-medium text-slate-500 truncate">
            কালার হয়েছে (হিসাব শিট)
          </p>
          <p className="mt-1 text-xl sm:text-3xl font-bold text-teal-800 font-mono tabular-nums truncate">
            {formatNumber(grandSummary.totalFinishedYards)}{" "}
            <span className="text-xs sm:text-sm font-sans font-medium text-slate-600">গজ</span>
          </p>
        </div>

        <div className="bg-white p-3.5 sm:p-5 min-w-0">
          <p className="text-xs font-medium text-slate-500 truncate">
            {grandSummary.totalRemainingYards >= 0 ? "মোট বাকি আছে" : "মোট বেশি হয়েছে"}
          </p>
          <p
            className={`mt-1 text-xl sm:text-3xl font-bold font-mono tabular-nums truncate ${
              grandSummary.totalRemainingYards > 0
                ? "text-amber-700"
                : grandSummary.totalRemainingYards < 0
                ? "text-red-700"
                : "text-emerald-700"
            }`}
          >
            {formatNumber(Math.abs(grandSummary.totalRemainingYards))}{" "}
            <span className="text-xs sm:text-sm font-sans font-medium text-slate-600">গজ</span>
          </p>
        </div>

        <div className="bg-white p-3.5 sm:p-5 min-w-0">
          <p className="text-xs font-medium text-slate-500 truncate">এন্ট্রি ও ম্যাচিং</p>
          <p className="mt-1 text-xl sm:text-3xl font-bold text-slate-900 font-mono tabular-nums truncate">
            {activeRows.length}{" "}
            <span className="text-xs sm:text-sm font-sans font-medium text-slate-600">
              সারি · {grandSummary.matchedSerialCount} ম্যাচ
            </span>
          </p>
        </div>
      </div>

      {/* Mode Switcher + Search + Save Actions */}
      <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="গ্রে এন্ট্রি মোড"
              className="grid grid-cols-2 sm:inline-flex items-center p-1 bg-slate-100 rounded-xl sm:rounded-lg"
            >
              <button
                type="button"
                onClick={() => setSubTab("draft")}
                className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-lg sm:rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  subTab === "draft"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                নতুন স্ক্যান ({draftPage?.rows.length ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setSubTab("sheet")}
                className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-lg sm:rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  subTab === "sheet"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                সেভকৃত গ্রে শিট ({currentSheetRows.length})
              </button>
            </div>

            {subTab === "draft" && draftPage?.imageUrl && (
              <button
                type="button"
                onClick={() => setShowPhoto((v) => !v)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {showPhoto ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>ছবি লুকান</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>খাতার ছবি দেখুন</span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAddEmptyRow}
              className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>নতুন সারি</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={activeRows.length === 0}
              className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>CSV</span>
            </button>

            {subTab === "draft" ? (
              <button
                type="button"
                onClick={() => {
                  if (draftPage && draftPage.rows.length > 0) {
                    setConfirmSaveModal({
                      mode: "draft",
                      rowCount: draftPage.rows.length,
                    });
                  }
                }}
                disabled={!draftPage || draftPage.rows.length === 0}
                className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                <span>গ্রে শিটে সেভ করুন</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setConfirmSaveModal({
                    mode: "sheet",
                    rowCount: currentSheetRows.length,
                  })
                }
                disabled={!hasUnsavedSheetEdits}
                className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                <span>পরিবর্তন শিটে সেভ করুন</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2 border-t border-slate-100">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="তারিখ, সিরিয়াল (706), পার্টি, গ্রে ঘর বা প্রোগ্রাম খুঁজুন..."
              className="w-full min-h-[42px] sm:min-h-0 pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/25 focus:border-teal-600"
            />
          </div>

          <div
            role="group"
            aria-label="অবস্থা ফিল্টার"
            className="grid grid-cols-4 sm:inline-flex items-center p-1 bg-slate-100 rounded-lg shrink-0"
          >
            {(
              [
                { id: "all", label: "সব" },
                { id: "remaining", label: "বাকি" },
                { id: "done", label: "সম্পূর্ণ/বেশি" },
                { id: "program", label: "প্রোগ্রাম" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setBalanceFilter(f.id)}
                className={`min-h-[36px] sm:min-h-0 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  balanceFilter === f.id
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Collapsible Reference Photo for Scanned Draft */}
      {subTab === "draft" && draftPage?.imageUrl && showPhoto && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <span className="font-semibold text-slate-800">{draftPage.title}</span>
            <span>প্রয়োজনে নিচের টেবিলে সরাসরি এডিট বা প্রোগ্রাম কলাম পূরণ করুন</span>
          </div>
          <div className="p-3 bg-slate-100/70 max-h-[360px] overflow-auto flex justify-center">
            <img
              src={draftPage.imageUrl}
              alt={draftPage.title}
              className="max-w-full h-auto rounded-lg border border-slate-200 object-contain"
            />
          </div>
        </div>
      )}

      {/* Main Editable Data Grid */}
      {isLoadingGreySheet && subTab === "sheet" ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-14 bg-white border border-slate-200 rounded-xl animate-pulse"
            />
          ))}
        </div>
      ) : activeRows.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mx-auto">
            <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-900">
              {subTab === "draft"
                ? "এখনো কোনো গ্রে খাতার ছবি স্ক্যান করা হয়নি"
                : "Google Sheet-এ এখনো কোনো গ্রে এন্ট্রি সেভ করা হয়নি"}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              উপরের “গ্রে ছবি আপলোড” বাটনে ক্লিক করে গ্রে রেজিস্টার খাতার ছবি দিন—স্বয়ংক্রিয়ভাবে তারিখ পূরণ ও হিসাব শিট থেকে কালার গজ বিয়োগ হয়ে যাবে।
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setScanError(null);
              setPreviewUrl(null);
              setUploadModalOpen(true);
            }}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>গ্রে ছবি আপলোড করুন</span>
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong className="text-slate-900">প্রোগ্রাম টিপস:</strong> একাধিক লট এক প্রোগ্রামে জুড়তে{" "}
              <span className="font-mono font-semibold text-slate-900">প্রোগ্রাম</span> ঘরে কমা দিয়ে সিরিয়াল লিখুন (যেমন{" "}
              <span className="font-mono font-semibold text-teal-800">700, 720</span>) — তাহলে প্রোগ্রাম প্রাধান্য পাবে ও দুই লট যোগ হয়ে বিয়োগ হবে।
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1160px] text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 pl-3.5 pr-2 text-left whitespace-nowrap">তারিখ</th>
                  <th className="py-2.5 px-2 text-left whitespace-nowrap">সিরিয়াল</th>
                  <th className="py-2.5 px-2 text-left whitespace-nowrap">পার্টি</th>
                  <th className="py-2.5 px-2 text-left whitespace-nowrap">কনস্ট্রাকশন</th>
                  <th className="py-2.5 px-2 text-left whitespace-nowrap">কোয়ালিটি</th>
                  <th className="py-2.5 px-2 text-left whitespace-nowrap">বহর</th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">লট (গজ)</th>
                  <th className="py-2.5 px-2 text-left whitespace-nowrap">গ্রে ঘর</th>
                  <th className="py-2.5 px-2 text-left whitespace-nowrap text-teal-900">
                    প্রোগ্রাম (সিরিয়াল কমা)
                  </th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">
                    হয়েছে (হিসাব শিট)
                  </th>
                  <th className="py-2.5 px-2 text-right whitespace-nowrap">
                    বাকি / পার্থক্য
                  </th>
                  <th className="py-2.5 pl-2 pr-3.5 w-10 text-right">
                    <span className="sr-only">মুছুন</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRowsWithCalc.map(({ row, calc }) => {
                  const isOver = calc.remainingYards < 0;
                  const isComplete = calc.remainingYards === 0 && calc.targetLotYards > 0;

                  return (
                    <tr
                      key={row.id}
                      className={`hover:bg-slate-50/80 transition-colors align-top ${
                        calc.isProgramMode ? "bg-teal-50/25" : ""
                      }`}
                    >
                      <td className="py-2 pl-3.5 pr-1.5">
                        <input
                          type="text"
                          value={row.date}
                          aria-label="তারিখ"
                          placeholder="30-11-26"
                          onChange={(e) =>
                            updateRowField(row.id, "date", e.target.value)
                          }
                          className="w-24 font-mono tabular-nums text-slate-800 bg-transparent border border-transparent hover:border-slate-200 focus:border-teal-600 focus:bg-white rounded px-1.5 py-1 focus:outline-none"
                        />
                      </td>

                      <td className="py-2 px-1.5">
                        <input
                          type="text"
                          value={row.serialNumber}
                          aria-label="সিরিয়াল নাম্বার"
                          placeholder="706"
                          onChange={(e) =>
                            updateRowField(row.id, "serialNumber", e.target.value)
                          }
                          className="w-20 font-mono font-semibold tabular-nums text-slate-900 bg-transparent border border-transparent hover:border-slate-200 focus:border-teal-600 focus:bg-white rounded px-1.5 py-1 focus:outline-none"
                        />
                        {calc.linkedByProgramLabel && (
                          <span className="block text-[10px] text-teal-700 px-1.5">
                            প্রোগ্রাম ({calc.linkedByProgramLabel})
                          </span>
                        )}
                      </td>

                      <td className="py-2 px-1.5">
                        <input
                          type="text"
                          value={row.partyName}
                          aria-label="পার্টির নাম"
                          placeholder="পার্টি"
                          onChange={(e) =>
                            updateRowField(row.id, "partyName", e.target.value)
                          }
                          className="w-32 font-medium text-slate-900 bg-transparent border border-transparent hover:border-slate-200 focus:border-teal-600 focus:bg-white rounded px-1.5 py-1 focus:outline-none"
                        />
                      </td>

                      <td className="py-2 px-1.5">
                        <input
                          type="text"
                          value={row.construction}
                          aria-label="কনস্ট্রাকশন"
                          placeholder="50×50"
                          onChange={(e) =>
                            updateRowField(row.id, "construction", e.target.value)
                          }
                          className="w-20 font-mono text-slate-700 bg-transparent border border-transparent hover:border-slate-200 focus:border-teal-600 focus:bg-white rounded px-1.5 py-1 focus:outline-none"
                        />
                      </td>

                      <td className="py-2 px-1.5">
                        <input
                          type="text"
                          value={row.quality}
                          aria-label="কোয়ালিটি"
                          placeholder="—"
                          onChange={(e) =>
                            updateRowField(row.id, "quality", e.target.value)
                          }
                          className="w-20 text-slate-700 bg-transparent border border-transparent hover:border-slate-200 focus:border-teal-600 focus:bg-white rounded px-1.5 py-1 focus:outline-none"
                        />
                      </td>

                      <td className="py-2 px-1.5">
                        <input
                          type="text"
                          value={row.bahar}
                          aria-label="বহর"
                          placeholder="—"
                          onChange={(e) =>
                            updateRowField(row.id, "bahar", e.target.value)
                          }
                          className="w-14 font-mono tabular-nums text-slate-700 bg-transparent border border-transparent hover:border-slate-200 focus:border-teal-600 focus:bg-white rounded px-1.5 py-1 focus:outline-none"
                        />
                      </td>

                      <td className="py-2 px-1.5 text-right">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.lotYards ? String(row.lotYards) : ""}
                          aria-label="লট গজ"
                          placeholder="0"
                          onChange={(e) =>
                            updateRowField(row.id, "lotYards", e.target.value)
                          }
                          className={`w-24 text-right font-mono font-semibold tabular-nums bg-slate-50 border border-slate-200/80 focus:border-teal-600 focus:bg-white rounded px-2 py-1 focus:outline-none ${
                            calc.isProgramMode ? "text-slate-400" : "text-slate-900"
                          }`}
                        />
                      </td>

                      <td className="py-2 px-1.5">
                        <input
                          type="text"
                          value={row.greyParty}
                          aria-label="গ্রে ঘর"
                          placeholder="গ্রে ঘর"
                          onChange={(e) =>
                            updateRowField(row.id, "greyParty", e.target.value)
                          }
                          className="w-32 text-slate-800 bg-transparent border border-transparent hover:border-slate-200 focus:border-teal-600 focus:bg-white rounded px-1.5 py-1 focus:outline-none"
                        />
                      </td>

                      <td className="py-2 px-1.5">
                        <input
                          type="text"
                          value={row.program}
                          aria-label="প্রোগ্রাম সিরিয়াল কমা দিয়ে"
                          placeholder="যেমন: 700, 720"
                          onChange={(e) =>
                            updateRowField(row.id, "program", e.target.value)
                          }
                          className="w-28 font-mono font-semibold tabular-nums text-teal-900 bg-teal-50/50 border border-teal-200/80 focus:border-teal-600 focus:bg-white rounded px-2 py-1 focus:outline-none placeholder:font-sans placeholder:font-normal placeholder:text-[11px] placeholder:text-slate-400"
                        />
                        {calc.isProgramMode && (
                          <div className="mt-1 text-[10px] leading-snug text-teal-800 font-mono">
                            <span className="font-semibold">
                              প্রোগ্রাম মোট: {formatNumber(calc.targetLotYards)} গজ
                            </span>
                            {calc.lotBreakdown.length > 0 && (
                              <span className="block text-slate-500">
                                {calc.lotBreakdown
                                  .map(
                                    (b) =>
                                      `${b.serialNumber}(${formatNumber(b.lotYards)})`
                                  )
                                  .join(" + ")}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-2 px-2 text-right font-mono tabular-nums">
                        <span className="font-semibold text-slate-900">
                          {formatNumber(calc.finishedYards)} গজ
                        </span>
                        {calc.colorBreakdown.length > 0 && (
                          <span className="block mt-0.5 text-[10px] font-sans text-slate-500 max-w-[160px] ml-auto leading-snug">
                            {calc.colorBreakdown
                              .map((c) => `${c.colorName} ${formatNumber(c.yards)}`)
                              .join(" · ")}
                          </span>
                        )}
                      </td>

                      <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                        {isOver ? (
                          <div>
                            <span className="font-bold text-red-700">
                              +{formatNumber(Math.abs(calc.remainingYards))} গজ
                            </span>
                            <span className="block text-[10px] font-sans font-medium text-red-600">
                              বেশি হয়েছে
                            </span>
                          </div>
                        ) : isComplete ? (
                          <div>
                            <span className="font-bold text-emerald-700">0 গজ</span>
                            <span className="block text-[10px] font-sans font-medium text-emerald-700">
                              সম্পূর্ণ
                            </span>
                          </div>
                        ) : (
                          <div>
                            <span className="font-bold text-amber-700">
                              {formatNumber(calc.remainingYards)} গজ
                            </span>
                            <span className="block text-[10px] font-sans font-medium text-slate-500">
                              বাকি আছে
                            </span>
                          </div>
                        )}
                      </td>

                      <td className="py-2 pl-1 pr-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(row.id)}
                          title="সারি মুছুন"
                          aria-label="সারি মুছুন"
                          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Dedicated Grey Upload Modal */}
      {uploadModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="grey-upload-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2
                  id="grey-upload-title"
                  className="text-base font-bold text-slate-900 font-display"
                >
                  গ্রে এন্ট্রি খাতার ছবি আপলোড করুন
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  তারিখ অটো-ফিল হবে এবং সিরিয়াল অনুযায়ী লট ও গ্রে ঘর আলাদা হয়ে যাবে।
                </p>
              </div>
              <button
                type="button"
                onClick={() => !isScanningGrey && setUploadModalOpen(false)}
                disabled={isScanningGrey}
                aria-label="বন্ধ করুন"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer disabled:opacity-40"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {scanError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-800">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{scanError}</span>
                </div>
              )}

              {isScanningGrey ? (
                <div className="py-10 px-4 border border-slate-200 rounded-xl bg-slate-50 flex flex-col items-center text-center gap-3">
                  {previewUrl && (
                    <img
                      src={previewUrl}
                      alt="গ্রে খাতার প্রিভিউ"
                      className="w-36 h-28 object-cover rounded-lg border border-slate-200 opacity-85"
                    />
                  )}
                  <Loader2 className="w-6 h-6 text-teal-700 animate-spin" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      গ্রে রেজিস্টার খাতা পড়া হচ্ছে...
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      তারিখ, সিরিয়াল, পার্টি, কনস্ট্রাকশন, কোয়ালিটি, বহর, লট ও গ্রে ঘর আলাদা করা হচ্ছে
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="border-2 border-dashed border-slate-300 hover:border-teal-600 hover:bg-slate-50 rounded-xl p-8 text-center cursor-pointer transition-colors"
                  >
                    <div className="w-11 h-11 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mx-auto mb-3">
                      <Upload className="w-5 h-5" />
                    </div>
                    <p className="text-sm font-semibold text-slate-900">
                      গ্রে খাতার দুই পৃষ্ঠার ছবি বেছে নিন
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      ডান ও বাম পৃষ্ঠা স্পষ্টভাবে থাকলে সবচেয়ে নিখুঁত হিসাব আসবে
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      <span>গ্যালারি থেকে নিন</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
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
                  if (f) void handleAnalyzeGreyFile(f);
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
                  if (f) void handleAnalyzeGreyFile(f);
                  e.target.value = "";
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Saving Grey Sheet */}
      {confirmSaveModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="grey-save-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-teal-700" />
                <h2
                  id="grey-save-confirm-title"
                  className="text-base font-bold text-slate-900 font-display"
                >
                  {confirmSaveModal.mode === "draft"
                    ? "গ্রে এন্ট্রি Google Sheet-এ সেভ করুন"
                    : "গ্রে শিটের পরিবর্তন সেভ করুন"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => !isSaving && setConfirmSaveModal(null)}
                disabled={isSaving}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-sm text-slate-700">
              <p>
                {confirmSaveModal.mode === "draft"
                  ? `মোট ${confirmSaveModal.rowCount}টি গ্রে এন্ট্রি আপনার Google Sheet-এর আলাদা “গ্রে এন্ট্রি” ট্যাবে যুক্ত হবে (হিসাব ট্যাবে কোনো পরিবর্তন হবে না)।`
                  : `আপনার এডিট করা ${confirmSaveModal.rowCount}টি সারি Google Sheet-এর “গ্রে এন্ট্রি” ট্যাবে আপডেট হবে।`}
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmSaveModal(null)}
                disabled={isSaving}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSave()}
                disabled={isSaving}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-60"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>সেভ হচ্ছে...</span>
                  </>
                ) : (
                  <span>নিশ্চিত করুন ও সেভ করুন</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
