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
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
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
  createGreyId,
  normalizeAnalyzedGreyRows,
  normalizeGreyConstruction,
  normalizeGreyDate,
  parseSerialList,
  sortGreyRowsBySerial,
  type GreyPhotoItem,
} from "../utils/greyCalculations";
import { GreyImageModal } from "./GreyImageModal";

interface GreyEntryViewProps {
  accessToken: string | null;
  spreadsheetUrl: string | null;
  savedGreyRows: GreyEntryRow[];
  draftPage: GreyRegisterPage | null;
  isLoadingGreySheet: boolean;
  greySheetError: string | null;
  greySuccessMsg: string | null;
  onUpdateDraftPage: (page: GreyRegisterPage | null) => void;
  onSaveDraftToSheet: (page: GreyRegisterPage) => Promise<void>;
  onSaveEditedSheetRows: (rows: GreyEntryRow[]) => Promise<void>;
  onUploadRowPhoto: (
    row: GreyEntryRow,
    file: File,
    mode: "draft" | "sheet",
    photoKind?: "grey" | "program"
  ) => Promise<string>;
  onRefreshGreySheet: () => Promise<void>;
  onClearMessages: () => void;
  onReconnectDrive?: () => Promise<string | null>;
}

type GreySubTab = "draft" | "sheet";

async function compressGreyImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("ছবি পড়া সম্ভব হয়নি।"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("বৈধ ছবি নির্বাচন করুন।"));
      img.onload = () => {
        const maxDim = 3072;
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
        resolve(canvas.toDataURL("image/jpeg", 0.92));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const GreyEntryView: React.FC<GreyEntryViewProps> = ({
  accessToken,
  spreadsheetUrl,
  savedGreyRows,
  draftPage,
  isLoadingGreySheet,
  greySheetError,
  greySuccessMsg,
  onUpdateDraftPage,
  onSaveDraftToSheet,
  onSaveEditedSheetRows,
  onUploadRowPhoto,
  onRefreshGreySheet,
  onClearMessages,
  onReconnectDrive,
}) => {
  const [subTab, setSubTab] = useState<GreySubTab>(
    draftPage && draftPage.rows.length > 0 ? "draft" : "sheet"
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [showPhoto, setShowPhoto] = useState(true);
  const [draftPhotoZoom, setDraftPhotoZoom] = useState(1);
  const [isViewingDraftScan, setIsViewingDraftScan] = useState(false);

  // Main register scan upload modal
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [isScanningGrey, setIsScanningGrey] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Per-row photo upload & preview state (separated for Grey Photo vs Program Photo)
  const [photoTarget, setPhotoTarget] = useState<{
    row: GreyEntryRow;
    kind: "grey" | "program";
  } | null>(null);
  const [isUploadingRowPhoto, setIsUploadingRowPhoto] = useState(false);
  const [rowPhotoError, setRowPhotoError] = useState<string | null>(null);
  const [viewerState, setViewerState] = useState<{
    row: GreyEntryRow;
    kind: "grey" | "program";
  } | null>(null);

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
  const rowPhotoFileRef = useRef<HTMLInputElement>(null);
  const rowPhotoCameraRef = useRef<HTMLInputElement>(null);
  const originalDraftRowsRef = useRef<Map<string, Record<string, string>>>(new Map());

  const rememberGreyOriginal = (rows: GreyEntryRow[]) => {
    const map = new Map<string, Record<string, string>>();
    for (const r of rows) {
      map.set(r.id, {
        date: String(r.date || "").trim(),
        serialNumber: String(r.serialNumber || "").trim(),
        partyName: String(r.partyName || "").trim(),
        construction: String(r.construction || "").trim(),
        quality: String(r.quality || "").trim(),
        bahar: String(r.bahar || "").trim(),
        lotYards: String(r.lotYards || "").trim(),
        greyParty: String(r.greyParty || "").trim(),
      });
    }
    originalDraftRowsRef.current = map;
  };

  const learnGreyCellEdit = (
    row: GreyEntryRow,
    field:
      | "date"
      | "serialNumber"
      | "partyName"
      | "construction"
      | "quality"
      | "bahar"
      | "lotYards"
      | "greyParty"
  ) => {
    if (subTab !== "draft" || !draftPage?.imageUrl) return;
    const origRow = originalDraftRowsRef.current.get(row.id);
    if (!origRow) return;
    const fromVal = (origRow[field] || "").trim();
    const toVal = String(row[field] ?? "").trim();
    if (!fromVal || !toVal || fromVal === toVal) return;

    origRow[field] = toVal;

    const categoryMap: Record<typeof field, string> = {
      date: "date",
      serialNumber: "serial",
      partyName: "party",
      construction: "construction",
      quality: "quality",
      bahar: "bahar",
      lotYards: "lotYards",
      greyParty: "party",
    };

    void fetch("/api/learn-handwriting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        imageBase64: draftPage.imageUrl,
        category: categoryMap[field],
        misreadText: fromVal,
        correctedText: toVal,
      }),
    }).catch(() => {
      // Silent background learning
    });
  };

  const currentSheetRows = editableSheetRows ?? savedGreyRows;
  const activeRows =
    subTab === "draft" ? draftPage?.rows ?? [] : currentSheetRows;

  const totalLotYards = useMemo(
    () =>
      activeRows.reduce(
        (acc, r) => acc + (Number.isFinite(r.lotYards) ? r.lotYards : 0),
        0
      ),
    [activeRows]
  );

  const lotBySerial = useMemo(() => {
    const map = new Map<string, number>();
    const seenIds = new Set<string>();
    const combinedSource =
      subTab === "draft"
        ? [...currentSheetRows, ...(draftPage?.rows ?? [])]
        : currentSheetRows;

    for (const r of combinedSource) {
      if (seenIds.has(r.id)) continue;
      seenIds.add(r.id);
      const serials = parseSerialList(r.serialNumber);
      if (serials.length === 0) continue;
      const primarySerial = serials[0];
      const lotVal = Number.isFinite(r.lotYards) ? Math.max(0, r.lotYards) : 0;
      map.set(primarySerial, (map.get(primarySerial) ?? 0) + lotVal);
    }
    return map;
  }, [currentSheetRows, draftPage?.rows, subTab]);

  const filteredRows = useMemo(() => {
    const q = toEnglishDigits(searchQuery).trim().toLowerCase();
    if (!q) return activeRows;
    return activeRows.filter(
      (row) =>
        row.date.toLowerCase().includes(q) ||
        row.serialNumber.toLowerCase().includes(q) ||
        row.partyName.toLowerCase().includes(q) ||
        row.construction.toLowerCase().includes(q) ||
        row.quality.toLowerCase().includes(q) ||
        row.bahar.toLowerCase().includes(q) ||
        row.greyParty.toLowerCase().includes(q) ||
        (row.program || "").toLowerCase().includes(q)
    );
  }, [activeRows, searchQuery]);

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
      rememberGreyOriginal(normalizedRows);
      onUpdateDraftPage(nextDraft);
      setSubTab("draft");
      setShowPhoto(true);
      setDraftPhotoZoom(1);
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

  const handleRowPhotoSelected = async (file: File) => {
    if (!photoTarget || !file.type.startsWith("image/")) return;
    setIsUploadingRowPhoto(true);
    setRowPhotoError(null);
    const { row: targetRow, kind } = photoTarget;
    const targetField = kind === "grey" ? "sheetImageUrl" : "photoUrl";
    try {
      const uploadedUrl = await onUploadRowPhoto(
        targetRow,
        file,
        subTab,
        kind
      );
      if (subTab === "draft" && draftPage) {
        onUpdateDraftPage({
          ...draftPage,
          rows: draftPage.rows.map((r) =>
            r.id === targetRow.id ? { ...r, [targetField]: uploadedUrl } : r
          ),
        });
      } else if (editableSheetRows) {
        setEditableSheetRows((prev) =>
          (prev ?? savedGreyRows).map((r) =>
            r.id === targetRow.id ? { ...r, [targetField]: uploadedUrl } : r
          )
        );
      }
      setPhotoTarget(null);
    } catch (err: unknown) {
      setRowPhotoError(
        err instanceof Error ? err.message : "ছবি আপলোড করা যায়নি।"
      );
    } finally {
      setIsUploadingRowPhoto(false);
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
      if (field === "serialNumber") {
        const cleaned = toEnglishDigits(rawValue).replace(
          /\b(?:এল|l)[\s\-–_.:]*/gi,
          ""
        );
        return { ...row, serialNumber: cleaned };
      }
      if (field === "program") {
        const cleaned = toEnglishDigits(rawValue).replace(
          /\b(?:এল|l)[\s\-–_.:]*/gi,
          ""
        );
        return { ...row, program: cleaned };
      }
      if (field === "construction") {
        return { ...row, construction: toEnglishDigits(rawValue) };
      }
      if (field === "bahar") {
        return { ...row, bahar: toEnglishDigits(rawValue) };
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
    const csv = buildGreyCsvContent(activeRows);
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
          rows: sortGreyRowsBySerial(
            draftPage.rows.map((r) => ({
              ...r,
              date: normalizeGreyDate(r.date),
              serialNumber: parseSerialList(r.serialNumber).join(", "),
              construction: normalizeGreyConstruction(r.construction),
              program: parseSerialList(r.program).join(", "),
            }))
          ),
        });
        setEditableSheetRows(null);
        setSubTab("sheet");
      } else if (confirmSaveModal.mode === "sheet") {
        await onSaveEditedSheetRows(
          sortGreyRowsBySerial(
            currentSheetRows.map((r) => ({
              ...r,
              date: normalizeGreyDate(r.date),
              serialNumber: parseSerialList(r.serialNumber).join(", "),
              construction: normalizeGreyConstruction(r.construction),
              program: parseSerialList(r.program).join(", "),
            }))
          )
        );
        setEditableSheetRows(null);
      }
      setConfirmSaveModal(null);
    } finally {
      setIsSaving(false);
    }
  };

  const hasUnsavedSheetEdits = editableSheetRows !== null;
  const viewerPhotos: GreyPhotoItem[] = [];
  if (viewerState?.kind === "grey" && viewerState.row.sheetImageUrl) {
    viewerPhotos.push({
      serialNumber: viewerState.row.serialNumber,
      greyParty: viewerState.row.greyParty,
      partyName: viewerState.row.partyName,
      photoUrl: viewerState.row.sheetImageUrl,
      label: "গ্রে-এর ছবি",
    });
  } else if (viewerState?.kind === "program" && viewerState.row.photoUrl) {
    viewerPhotos.push({
      serialNumber: viewerState.row.serialNumber,
      greyParty: viewerState.row.greyParty,
      partyName: viewerState.row.partyName,
      photoUrl: viewerState.row.photoUrl,
      label: "প্রোগ্রামের ছবি",
    });
  }

  return (
    <div className="w-full min-w-0 space-y-3.5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 font-display">
            গ্রে এন্ট্রি শিট
          </h1>
          <p className="text-xs text-slate-500">
            শিট আকারে বাম-ডান স্ক্রল করে সব ঘর এডিট করুন এবং শেষ কলামে প্রোগ্রামের ছবি যোগ ও দেখুন।
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => {
              setScanError(null);
              setPreviewUrl(null);
              setUploadModalOpen(true);
            }}
            className="col-span-2 sm:col-span-1 min-w-0 min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap cursor-pointer"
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
            className="min-w-0 min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 shrink-0 ${isLoadingGreySheet ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span className="truncate">রিফ্রেশ</span>
          </button>

          {spreadsheetUrl && (
            <a
              href={spreadsheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-0 min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">Google Sheet</span>
            </a>
          )}
        </div>
      </div>

      {/* Notices */}
      {greySheetError && (
        <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 flex items-center justify-between gap-2 text-xs text-red-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{greySheetError}</span>
          </div>
          <button
            type="button"
            onClick={onClearMessages}
            className="font-medium hover:underline shrink-0 cursor-pointer"
          >
            বন্ধ
          </button>
        </div>
      )}

      {greySuccessMsg && (
        <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>{greySuccessMsg}</span>
          </div>
          <button
            type="button"
            onClick={onClearMessages}
            className="font-medium hover:underline shrink-0 cursor-pointer"
          >
            বন্ধ
          </button>
        </div>
      )}

      {/* Compact KPI Strip */}
      <div className="bg-slate-200 border border-slate-200 rounded-xl overflow-hidden grid grid-cols-2 gap-px">
        <div className="bg-white px-3.5 py-2.5 sm:px-4 sm:py-3 min-w-0">
          <p className="text-[11px] font-medium text-slate-500">মোট গ্রে লট</p>
          <p className="text-lg sm:text-2xl font-bold text-slate-900 font-mono tabular-nums truncate">
            {formatNumber(totalLotYards)}{" "}
            <span className="text-xs font-sans font-medium text-slate-600">গজ</span>
          </p>
        </div>
        <div className="bg-white px-3.5 py-2.5 sm:px-4 sm:py-3 min-w-0">
          <p className="text-[11px] font-medium text-slate-500">মোট সারি</p>
          <p className="text-lg sm:text-2xl font-bold text-teal-800 font-mono tabular-nums truncate">
            {activeRows.length}{" "}
            <span className="text-xs font-sans font-medium text-slate-600">টি এন্ট্রি</span>
          </p>
        </div>
      </div>

      {/* Mode + Search + Action Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="গ্রে এন্ট্রি মোড"
              className="grid grid-cols-2 sm:inline-flex items-center p-1 bg-slate-100 rounded-lg w-full sm:w-auto"
            >
              <button
                type="button"
                onClick={() => setSubTab("draft")}
                className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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
                className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  subTab === "sheet"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                সেভকৃত শিট ({currentSheetRows.length})
              </button>
            </div>

            {subTab === "draft" && draftPage?.imageUrl && (
              <button
                type="button"
                onClick={() => setShowPhoto((v) => !v)}
                className="min-h-[36px] sm:min-h-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
              >
                {showPhoto ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>ছবি লুকান</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>ছবি দেখুন</span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 sm:flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handleAddEmptyRow}
              className="min-w-0 min-h-[38px] sm:min-h-0 inline-flex items-center justify-center gap-1 px-1.5 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg whitespace-nowrap cursor-pointer overflow-hidden"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">সারি যোগ</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={activeRows.length === 0}
              className="min-w-0 min-h-[38px] sm:min-h-0 inline-flex items-center justify-center gap-1 px-1.5 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-40 overflow-hidden"
            >
              <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">CSV</span>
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
                className="min-w-0 min-h-[38px] sm:min-h-0 inline-flex items-center justify-center gap-1 px-1.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-40 overflow-hidden"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">শিটে সেভ</span>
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
                className="min-w-0 min-h-[38px] sm:min-h-0 inline-flex items-center justify-center gap-1 px-1.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-40 overflow-hidden"
              >
                <Save className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">সেভ করুন</span>
              </button>
            )}
          </div>
        </div>

        <div className="relative">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="তারিখ, সিরিয়াল (720), পার্টি বা গ্রে ঘর খুঁজুন..."
            className="w-full min-h-[40px] sm:min-h-0 pl-9 pr-3 py-1.5 text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/25 focus:border-teal-600"
          />
        </div>
      </div>

      {/* Collapsible Scanned Page Preview with inner Zoom In/Out */}
      {subTab === "draft" && draftPage?.imageUrl && showPhoto && (
        <div className="w-full min-w-0 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-xs text-slate-600">
            <input
              type="text"
              value={draftPage.title}
              aria-label="গ্রে এন্ট্রির শিরোনাম"
              onChange={(e) =>
                onUpdateDraftPage({ ...draftPage, title: e.target.value })
              }
              className="font-semibold text-slate-900 bg-transparent border-b border-transparent focus:border-teal-600 focus:outline-none flex-1 min-w-0"
            />
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setDraftPhotoZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))
                }
                disabled={draftPhotoZoom <= 1}
                aria-label="ছবি ছোট করুন"
                className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setDraftPhotoZoom(1)}
                className="min-h-[30px] px-1.5 font-mono text-[11px] rounded-md bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                {Math.round(draftPhotoZoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() =>
                  setDraftPhotoZoom((z) => Math.min(4, Number((z + 0.5).toFixed(1))))
                }
                disabled={draftPhotoZoom >= 4}
                aria-label="ছবি বড় করুন"
                className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              {draftPhotoZoom > 1 && (
                <button
                  type="button"
                  onClick={() => setDraftPhotoZoom(1)}
                  aria-label="রিসেট"
                  className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsViewingDraftScan(true)}
                aria-label="বড় করে দেখুন"
                title="বড় করে দেখুন"
                className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded-md bg-teal-50 border border-teal-200 text-teal-800 hover:bg-teal-100 cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div
            className={`relative w-full max-w-full p-2 bg-slate-100/70 max-h-[280px] overflow-auto overscroll-contain ${
              draftPhotoZoom > 1 ? "block" : "flex justify-center"
            }`}
          >
            <img
              src={draftPage.imageUrl}
              alt={draftPage.title}
              style={
                draftPhotoZoom > 1
                  ? { width: `${draftPhotoZoom * 100}%`, maxWidth: "none" }
                  : undefined
              }
              className={
                draftPhotoZoom > 1
                  ? "h-auto rounded-lg border border-slate-200 block"
                  : "max-w-full h-auto rounded-lg border border-slate-200 object-contain"
              }
            />
          </div>
        </div>
      )}

      {/* Unified Spreadsheet-Style Horizontal-Scrollable Grid (Mobile + Desktop) */}
      {isLoadingGreySheet && subTab === "sheet" ? (
        <div className="space-y-2">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-12 bg-white border border-slate-200 rounded-xl animate-pulse"
            />
          ))}
        </div>
      ) : activeRows.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mx-auto">
            <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold text-slate-900">
            {subTab === "draft"
              ? "এখনো কোনো গ্রে খাতার ছবি স্ক্যান করা হয়নি"
              : "Google Sheet-এ এখনো কোনো গ্রে এন্ট্রি সেভ করা হয়নি"}
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            “গ্রে ছবি আপলোড” বাটনে ক্লিক করে গ্রে খাতার ছবি দিন বা “সারি যোগ” দিয়ে নিজে লিখুন।
          </p>
        </div>
      ) : (
        <div className="w-full min-w-0 bg-white border border-slate-300 rounded-xl overflow-hidden shadow-xs">
          <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-[11px] text-slate-600">
            <span className="truncate font-medium">← শিট ডান-বাম স্ক্রল করে সব ঘর দেখুন →</span>
            <span className="font-mono shrink-0 text-slate-500">{filteredRows.length} সারি</span>
          </div>

          <div className="relative w-full max-w-full overflow-x-auto overscroll-x-contain touch-pan-x touch-pan-y">
            <table className="w-full min-w-[1380px] text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 text-[11px] font-semibold text-slate-700 border-b border-slate-300">
                  <th className="py-2 px-2 text-center border-r border-slate-200 w-9 sticky left-0 z-10 bg-slate-100 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)] touch-pan-y">
                    #
                  </th>
                  <th className="py-2 px-2 text-left border-r border-slate-200 whitespace-nowrap">
                    তারিখ
                  </th>
                  <th className="py-2 px-2 text-left border-r border-slate-200 whitespace-nowrap">
                    সিরিয়াল
                  </th>
                  <th className="py-2 px-2 text-left border-r border-slate-200 whitespace-nowrap">
                    পার্টি
                  </th>
                  <th className="py-2 px-2 text-left border-r border-slate-200 whitespace-nowrap">
                    কনস্ট্রাকশন
                  </th>
                  <th className="py-2 px-2 text-left border-r border-slate-200 whitespace-nowrap">
                    কোয়ালিটি
                  </th>
                  <th className="py-2 px-2 text-left border-r border-slate-200 whitespace-nowrap">
                    বহর
                  </th>
                  <th className="py-2 px-2 text-right border-r border-slate-200 whitespace-nowrap">
                    লট (গজ)
                  </th>
                  <th className="py-2 px-2 text-left border-r border-slate-200 whitespace-nowrap">
                    গ্রে ঘর
                  </th>
                  <th className="py-2 px-2 text-center border-r border-slate-200 whitespace-nowrap">
                    গ্রে-এর ছবি
                  </th>
                  <th className="py-2 px-2 text-center border-r border-slate-200 whitespace-nowrap">
                    প্রোগ্রামের ছবি
                  </th>
                  <th className="py-2 px-2 text-left border-r border-slate-200 whitespace-nowrap">
                    মার্কস প্রোগ্রাম
                  </th>
                  <th
                    aria-label="মুছুন"
                    className="py-2 px-1.5 w-9 text-center"
                  />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredRows.map((row, idx) => {
                  const programSerials = parseSerialList(row.program);
                  const matchedLots: Array<{ serial: string; yards: number }> = [];
                  const missingSerials: string[] = [];
                  for (const s of programSerials) {
                    const yards = lotBySerial.get(s);
                    if (yards !== undefined) {
                      matchedLots.push({ serial: s, yards });
                    } else {
                      missingSerials.push(s);
                    }
                  }
                  const combinedProgramYards = matchedLots.reduce(
                    (sum, item) => sum + item.yards,
                    0
                  );
                  return (
                  <tr
                    key={row.id}
                    className="hover:bg-teal-50/30 transition-colors bg-white"
                  >
                    <td className="py-1 px-2 text-center font-mono text-[11px] text-slate-400 border-r border-slate-200 sticky left-0 z-10 bg-slate-50 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)] touch-pan-y select-none">
                      {idx + 1}
                    </td>
                    <td className="p-0.5 border-r border-slate-200">
                      <input
                        type="text"
                        value={row.date}
                        aria-label="তারিখ"
                        placeholder="30-11-26"
                        onChange={(e) =>
                          updateRowField(row.id, "date", e.target.value)
                        }
                        onBlur={() => learnGreyCellEdit(row, "date")}
                        className="w-28 sm:w-24 min-h-[36px] sm:min-h-[34px] text-base sm:text-xs font-mono tabular-nums text-slate-800 bg-transparent focus:bg-teal-50/40 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-inset focus:ring-teal-600"
                      />
                    </td>
                    <td className="p-0.5 border-r border-slate-200">
                      <input
                        type="text"
                        value={row.serialNumber}
                        aria-label="সিরিয়াল"
                        placeholder="720"
                        onChange={(e) =>
                          updateRowField(row.id, "serialNumber", e.target.value)
                        }
                        onBlur={() => learnGreyCellEdit(row, "serialNumber")}
                        className="w-24 sm:w-20 min-h-[36px] sm:min-h-[34px] text-base sm:text-xs font-mono font-bold tabular-nums text-teal-950 bg-transparent focus:bg-teal-50/40 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-inset focus:ring-teal-600"
                      />
                    </td>
                    <td className="p-0.5 border-r border-slate-200">
                      <input
                        type="text"
                        value={row.partyName}
                        aria-label="পার্টি"
                        placeholder="পার্টি"
                        onChange={(e) =>
                          updateRowField(row.id, "partyName", e.target.value)
                        }
                        onBlur={() => learnGreyCellEdit(row, "partyName")}
                        className="w-40 sm:w-36 min-h-[36px] sm:min-h-[34px] text-base sm:text-xs font-medium text-slate-900 bg-transparent focus:bg-teal-50/40 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-inset focus:ring-teal-600"
                      />
                    </td>
                    <td className="p-0.5 border-r border-slate-200">
                      <input
                        type="text"
                        value={row.construction}
                        aria-label="কনস্ট্রাকশন"
                        placeholder="50×50"
                        onChange={(e) =>
                          updateRowField(row.id, "construction", e.target.value)
                        }
                        onBlur={() => learnGreyCellEdit(row, "construction")}
                        className="w-24 sm:w-20 min-h-[36px] sm:min-h-[34px] text-base sm:text-xs font-mono text-slate-800 bg-transparent focus:bg-teal-50/40 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-inset focus:ring-teal-600"
                      />
                    </td>
                    <td className="p-0.5 border-r border-slate-200">
                      <input
                        type="text"
                        value={row.quality}
                        aria-label="কোয়ালিটি"
                        placeholder="—"
                        onChange={(e) =>
                          updateRowField(row.id, "quality", e.target.value)
                        }
                        onBlur={() => learnGreyCellEdit(row, "quality")}
                        className="w-28 sm:w-24 min-h-[36px] sm:min-h-[34px] text-base sm:text-xs text-slate-800 bg-transparent focus:bg-teal-50/40 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-inset focus:ring-teal-600"
                      />
                    </td>
                    <td className="p-0.5 border-r border-slate-200">
                      <input
                        type="text"
                        value={row.bahar}
                        aria-label="বহর"
                        placeholder="—"
                        onChange={(e) =>
                          updateRowField(row.id, "bahar", e.target.value)
                        }
                        onBlur={() => learnGreyCellEdit(row, "bahar")}
                        className="w-20 sm:w-16 min-h-[36px] sm:min-h-[34px] text-base sm:text-xs font-mono tabular-nums text-slate-800 bg-transparent focus:bg-teal-50/40 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-inset focus:ring-teal-600"
                      />
                    </td>
                    <td className="p-0.5 border-r border-slate-200">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.lotYards ? String(row.lotYards) : ""}
                        aria-label="লট গজ"
                        placeholder="0"
                        onChange={(e) =>
                          updateRowField(row.id, "lotYards", e.target.value)
                        }
                        onBlur={() => learnGreyCellEdit(row, "lotYards")}
                        className="w-28 sm:w-24 min-h-[36px] sm:min-h-[34px] text-base sm:text-xs text-right font-mono font-bold tabular-nums text-slate-900 bg-slate-50/70 focus:bg-teal-50/40 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-inset focus:ring-teal-600"
                      />
                    </td>
                    <td className="p-0.5 border-r border-slate-200">
                      <input
                        type="text"
                        value={row.greyParty}
                        aria-label="গ্রে ঘর"
                        placeholder="গ্রে ঘর"
                        onChange={(e) =>
                          updateRowField(row.id, "greyParty", e.target.value)
                        }
                        onBlur={() => learnGreyCellEdit(row, "greyParty")}
                        className="w-40 sm:w-36 min-h-[36px] sm:min-h-[34px] text-base sm:text-xs text-slate-800 bg-transparent focus:bg-teal-50/40 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-inset focus:ring-teal-600"
                      />
                    </td>
                    {/* গ্রে-এর ছবি (Column M: sheetImageUrl) */}
                    <td className="py-1 px-2 border-r border-slate-200 text-center whitespace-nowrap">
                      {row.sheetImageUrl ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setViewerState({ row, kind: "grey" })}
                            className="min-h-[32px] inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md cursor-pointer"
                          >
                            <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>দেখুন</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRowPhotoError(null);
                              setPhotoTarget({ row, kind: "grey" });
                            }}
                            title="গ্রে-এর ছবি বদলান"
                            aria-label="গ্রে-এর ছবি বদলান"
                            className="min-h-[32px] min-w-[30px] inline-flex items-center justify-center text-slate-500 hover:text-teal-800 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setRowPhotoError(null);
                            setPhotoTarget({ row, kind: "grey" });
                          }}
                          className="min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-teal-50 hover:text-teal-900 border border-slate-200 hover:border-teal-200 rounded-md cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>আপলোড</span>
                        </button>
                      )}
                    </td>
                    {/* প্রোগ্রামের ছবি (Column L: photoUrl) */}
                    <td className="py-1 px-2 border-r border-slate-200 text-center whitespace-nowrap">
                      {row.photoUrl ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setViewerState({ row, kind: "program" })}
                            className="min-h-[32px] inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md cursor-pointer"
                          >
                            <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>দেখুন</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRowPhotoError(null);
                              setPhotoTarget({ row, kind: "program" });
                            }}
                            title="প্রোগ্রামের ছবি বদলান"
                            aria-label="প্রোগ্রামের ছবি বদলান"
                            className="min-h-[32px] min-w-[30px] inline-flex items-center justify-center text-slate-500 hover:text-teal-800 hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setRowPhotoError(null);
                            setPhotoTarget({ row, kind: "program" });
                          }}
                          className="min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-teal-50 hover:text-teal-900 border border-slate-200 hover:border-teal-200 rounded-md cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>আপলোড</span>
                        </button>
                      )}
                    </td>
                    {/* মার্কস প্রোগ্রাম (Column I: multiple serials + auto combined lot sum) */}
                    <td className="p-1 border-r border-slate-200 align-top">
                      <input
                        type="text"
                        value={row.program}
                        aria-label="মার্কস প্রোগ্রাম সিরিয়ালসমূহ"
                        placeholder="720, 730, 745"
                        onChange={(e) =>
                          updateRowField(row.id, "program", e.target.value)
                        }
                        className="w-44 sm:w-40 min-h-[34px] text-base sm:text-xs font-mono font-semibold text-teal-950 bg-slate-50/70 focus:bg-teal-50/40 border border-slate-200/80 focus:border-teal-600 rounded px-2 py-1 focus:outline-none placeholder:font-normal placeholder:text-slate-400"
                      />
                      {programSerials.length > 0 && (
                        <div className="mt-1 px-1 space-y-0.5 text-[10px] leading-tight">
                          {matchedLots.length > 0 && (
                            <p className="font-mono font-bold text-teal-800">
                              {matchedLots.length > 1
                                ? `${matchedLots
                                    .map((m) => formatNumber(m.yards, "en"))
                                    .join(" + ")} = ${formatNumber(combinedProgramYards, "en")} গজ`
                                : `মোট: ${formatNumber(combinedProgramYards, "en")} গজ`}
                            </p>
                          )}
                          {missingSerials.length > 0 && (
                            <p className="text-amber-700 font-medium">
                              পাওয়া যায়নি: {missingSerials.join(", ")}
                            </p>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-1 px-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => handleDeleteRow(row.id)}
                        title="সারি মুছুন"
                        aria-label="সারি মুছুন"
                        className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded cursor-pointer"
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

      {/* Dedicated Grey Register Scan Upload Modal */}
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
                  তারিখ অটো-ফিল হবে ও কনস্ট্রাকশন, লট ও গ্রে ঘর আলাদা হয়ে যাবে।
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

      {/* Per-Row Photo Upload Modal (Grey Photo or Program Photo) */}
      {photoTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="row-photo-upload-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2
                  id="row-photo-upload-title"
                  className="text-base font-bold text-slate-900 font-display"
                >
                  {photoTarget.kind === "grey"
                    ? "গ্রে-এর ছবি যোগ করুন"
                    : "প্রোগ্রামের ছবি যোগ করুন"}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  সিরিয়াল:{" "}
                  <span className="font-mono font-semibold text-slate-700">
                    {photoTarget.row.serialNumber || "—"}
                  </span>
                  {photoTarget.row.partyName
                    ? ` · ${photoTarget.row.partyName}`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !isUploadingRowPhoto && setPhotoTarget(null)}
                disabled={isUploadingRowPhoto}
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

              {isUploadingRowPhoto ? (
                <div className="py-10 flex flex-col items-center gap-3 text-center">
                  <Loader2 className="w-7 h-7 text-teal-700 animate-spin" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      ছবি আপলোড ও সেভ হচ্ছে...
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Google Drive ও শিটে যুক্ত করা হচ্ছে
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {photoTarget.kind === "grey"
                      ? "এই সিরিয়ালের গ্রে খাতার ছবি আপলোড করুন। পরবর্তীতে “গ্রে-এর ছবি” কলাম ও শিট সার্চ থেকে সরাসরি দেখতে পারবেন।"
                      : "এই সিরিয়ালের প্রোগ্রাম/ডিজাইনের ছবি আপলোড করুন। পরবর্তীতে “প্রোগ্রামের ছবি” কলাম ও শিট সার্চ থেকে সরাসরি দেখতে পারবেন।"}
                  </p>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => rowPhotoFileRef.current?.click()}
                      className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      <span>গ্যালারি থেকে নিন</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => rowPhotoCameraRef.current?.click()}
                      className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      <span>ক্যামেরা দিয়ে তুলুন</span>
                    </button>
                  </div>
                </>
              )}

              <input
                ref={rowPhotoFileRef}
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
                ref={rowPhotoCameraRef}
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

      {/* Save Confirmation Modal */}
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

      {/* Instant Photo Lightbox Viewer */}
      <GreyImageModal
        isOpen={Boolean(viewerState) || Boolean(isViewingDraftScan && draftPage?.imageUrl)}
        title={
          isViewingDraftScan && draftPage?.imageUrl
            ? draftPage.title || "স্ক্যান করা গ্রে খাতার ছবি"
            : viewerState?.kind === "grey"
            ? "গ্রে-এর ছবি"
            : "প্রোগ্রামের ছবি"
        }
        photos={
          isViewingDraftScan && draftPage?.imageUrl
            ? [
                {
                  serialNumber: "স্ক্যান",
                  greyParty: "",
                  partyName: draftPage.title,
                  photoUrl: draftPage.imageUrl,
                  label: "গ্রে-এর ছবি",
                },
              ]
            : viewerPhotos
        }
        accessToken={accessToken}
        onClose={() => {
          setViewerState(null);
          setIsViewingDraftScan(false);
        }}
        onReconnectDrive={onReconnectDrive}
        onRequestChangePhoto={
          viewerState && !isViewingDraftScan
            ? () => {
                const target = viewerState;
                setViewerState(null);
                setRowPhotoError(null);
                setPhotoTarget(target);
              }
            : undefined
        }
      />
    </div>
  );
};
