import type { SheetLedgerRecord } from "../types/ledger";
import type { AnalyzedGreyResponse, GreyEntryRow } from "../types/grey";
import {
  formatCleanSerial,
  formatNumber,
  normalizeDateDigits,
  parseFlexNumber,
  toEnglishDigits,
} from "./bengaliNumbers";

export function createGreyId(prefix = "grey"): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function isDittoToken(value: string): boolean {
  const cleaned = value.trim().toLowerCase();
  if (!cleaned) return false;
  return (
    /^[""''`.,।\-—–\s]+$/.test(cleaned) ||
    cleaned === "ঐ" ||
    cleaned === "do" ||
    cleaned === "ditto" ||
    cleaned === "h"
  );
}

export function normalizeGreyDate(input: string | undefined): string {
  const clean = normalizeDateDigits(input || "");
  if (!clean) return "";
  // Normalize single-digit day/month if possible while keeping DD-MM-YY style in English digits
  const match = clean.match(/^(\d{1,2})-(\d{1,2})-(\d{2,4})$/);
  if (!match) return clean;
  const day = match[1].padStart(2, "0");
  const month = match[2].padStart(2, "0");
  const year = match[3].length === 4 ? match[3].slice(2) : match[3];
  return `${day}-${month}-${year}`;
}

export function parseSerialList(input: string | undefined): string[] {
  const raw = toEnglishDigits(input || "").trim();
  if (!raw) return [];
  const parts = raw
    .split(/[,،;\s+/]+/)
    .map((part) => formatCleanSerial(part))
    .filter((s) => s.length > 0);
  return Array.from(new Set(parts));
}

export function normalizeGreyConstruction(input: string | undefined): string {
  const clean = toEnglishDigits(input || "").trim();
  if (!clean) return "";
  const match = clean.match(/^(\d{2})\s*[xX×*/\-\s]\s*(\d{2})$/);
  if (!match) return clean;
  return `${match[1]}×${match[2]}`;
}

export function normalizeAnalyzedGreyRows(
  data: AnalyzedGreyResponse
): GreyEntryRow[] {
  const rawRows = Array.isArray(data?.rows) ? data.rows : [];
  let lastDate = "";
  let lastGreyParty = "";

  return rawRows
    .map((row): GreyEntryRow => {
      const parsedDate = normalizeGreyDate(row.date);
      if (parsedDate) {
        lastDate = parsedDate;
      }

      const rawGrey = (row.greyParty || "").trim();
      let resolvedGrey = rawGrey;
      if (isDittoToken(rawGrey)) {
        resolvedGrey = lastGreyParty;
      } else if (rawGrey) {
        lastGreyParty = rawGrey;
      }

      const lotNum =
        typeof row.lotYards === "number" && Number.isFinite(row.lotYards)
          ? Math.max(0, row.lotYards)
          : parseFlexNumber(String(row.lotYards ?? "")) ?? 0;

      return {
        id: createGreyId("grow"),
        date: parsedDate || lastDate,
        serialNumber: formatCleanSerial(row.serialNumber),
        partyName: (row.partyName || "").trim(),
        construction: normalizeGreyConstruction(row.construction),
        quality: (row.quality || "").trim(),
        bahar: toEnglishDigits(row.bahar || "").trim(),
        lotYards: lotNum,
        greyParty: resolvedGrey,
        program: "",
      };
    })
    .filter(
      (r) =>
        r.serialNumber ||
        r.partyName ||
        r.lotYards > 0 ||
        r.greyParty
    );
}

export function normalizeGreyRowsList(rows: GreyEntryRow[]): GreyEntryRow[] {
  let lastDate = "";
  let lastGreyParty = "";

  return rows.map((r) => {
    const cleanDate = normalizeGreyDate(r.date);
    if (cleanDate) lastDate = cleanDate;

    const rawGrey = (r.greyParty || "").trim();
    const resolvedGrey = isDittoToken(rawGrey) ? lastGreyParty : rawGrey;
    if (resolvedGrey) lastGreyParty = resolvedGrey;

    return {
      ...r,
      date: cleanDate || lastDate,
      serialNumber: parseSerialList(r.serialNumber).join(", ") || formatCleanSerial(r.serialNumber),
      construction: normalizeGreyConstruction(r.construction),
      quality: (r.quality || "").trim(),
      bahar: toEnglishDigits(r.bahar || "").trim(),
      greyParty: resolvedGrey,
      program: parseSerialList(r.program).join(", "),
    };
  });
}

export interface GreyRowCalculation {
  isProgramMode: boolean;
  activeSerials: string[];
  targetLotYards: number;
  finishedYards: number;
  finishedCutPieces: number;
  remainingYards: number;
  lotBreakdown: Array<{ serialNumber: string; lotYards: number; partyName: string }>;
  colorBreakdown: Array<{ colorName: string; yards: number }>;
  linkedByProgramLabel: string | null;
}

export function computeGreyRowStatus(
  row: GreyEntryRow,
  allGreyRows: GreyEntryRow[],
  sheetRecords: SheetLedgerRecord[]
): GreyRowCalculation {
  const programSerials = parseSerialList(row.program);
  const rowSerials = parseSerialList(row.serialNumber);

  // Program takes higher priority whenever filled
  const isProgramMode = programSerials.length > 0 || rowSerials.length > 1;
  const activeSerials = programSerials.length > 0 ? programSerials : rowSerials;

  const lotBreakdown: Array<{
    serialNumber: string;
    lotYards: number;
    partyName: string;
  }> = [];

  let targetLotYards = 0;

  if (isProgramMode && activeSerials.length > 0) {
    const seenRowKeys = new Set<string>();
    const activeSet = new Set(activeSerials);

    for (const candidate of allGreyRows) {
      const candidateKey = candidate.rowIndex
        ? `sheet_${candidate.rowIndex}`
        : `local_${candidate.id}`;
      if (seenRowKeys.has(candidateKey)) continue;

      const candSerials = parseSerialList(candidate.serialNumber);
      const isCurrentRow =
        candidate.id === row.id ||
        (row.rowIndex !== undefined && candidate.rowIndex === row.rowIndex);

      const matches = candSerials.some((s) => activeSet.has(s));
      if (matches || (isCurrentRow && candSerials.length === 0)) {
        seenRowKeys.add(candidateKey);
        const lotVal = Number.isFinite(candidate.lotYards) ? candidate.lotYards : 0;
        targetLotYards += lotVal;
        lotBreakdown.push({
          serialNumber: candSerials.join(", ") || "—",
          lotYards: lotVal,
          partyName: candidate.partyName || "",
        });
      }
    }

    if (lotBreakdown.length === 0) {
      targetLotYards = Number.isFinite(row.lotYards) ? row.lotYards : 0;
    }
  } else {
    targetLotYards = Number.isFinite(row.lotYards) ? row.lotYards : 0;
  }

  const activeSet = new Set(activeSerials);
  const matchingLedger = sheetRecords.filter((rec) => {
    const recSerial = formatCleanSerial(rec.serialNumber);
    return recSerial.length > 0 && activeSet.has(recSerial);
  });

  let finishedYards = 0;
  let finishedCutPieces = 0;
  const colorTotals = new Map<string, number>();

  for (const rec of matchingLedger) {
    finishedYards += rec.totalYards || 0;
    finishedCutPieces += rec.totalCutPieces || 0;
    const cName = (rec.colorName || "অন্যান্য").trim();
    colorTotals.set(cName, (colorTotals.get(cName) || 0) + (rec.totalYards || 0));
  }

  const colorBreakdown = Array.from(colorTotals.entries()).map(
    ([colorName, yards]) => ({ colorName, yards })
  );

  let linkedByProgramLabel: string | null = null;
  if (programSerials.length === 0 && rowSerials.length === 1) {
    const mySerial = rowSerials[0];
    const owner = allGreyRows.find((other) => {
      if (other.id === row.id) return false;
      const otherProg = parseSerialList(other.program);
      return otherProg.length > 1 && otherProg.includes(mySerial);
    });
    if (owner) {
      linkedByProgramLabel = parseSerialList(owner.program).join(", ");
    }
  }

  return {
    isProgramMode,
    activeSerials,
    targetLotYards,
    finishedYards,
    finishedCutPieces,
    remainingYards: targetLotYards - finishedYards,
    lotBreakdown,
    colorBreakdown,
    linkedByProgramLabel,
  };
}

export interface SheetEntryGreyBalance {
  hasGreyMatch: boolean;
  isProgramMode: boolean;
  savedProgramValue: string;
  activeSerials: string[];
  targetLotYards: number;
  totalFinishedForTarget: number;
  remainingYards: number;
  greyParties: string[];
  lotBreakdown: Array<{ serialNumber: string; lotYards: number }>;
}

export function computeSheetEntryGreyBalance(
  serialNumber: string,
  savedGreyRows: GreyEntryRow[],
  allLedgerRecords: SheetLedgerRecord[]
): SheetEntryGreyBalance | null {
  const entrySerials = parseSerialList(serialNumber);
  if (entrySerials.length === 0) return null;

  const entrySet = new Set(entrySerials);
  const directRows = savedGreyRows.filter((gr) =>
    parseSerialList(gr.serialNumber).some((s) => entrySet.has(s))
  );

  // Check if a Program is defined directly on matching row(s), or if another row's Program covers this serial
  let programSerials: string[] = [];
  for (const dr of directRows) {
    const parsedProg = parseSerialList(dr.program);
    if (parsedProg.length > 0) {
      programSerials = parsedProg;
      break;
    }
  }

  if (programSerials.length === 0) {
    const coveringOwner = savedGreyRows.find((gr) =>
      parseSerialList(gr.program).some((p) => entrySet.has(p))
    );
    if (coveringOwner) {
      programSerials = parseSerialList(coveringOwner.program);
    }
  }

  // Also if the entry itself has comma-separated serials (e.g. "700, 720"), treat as combined
  const isProgramMode = programSerials.length > 0 || entrySerials.length > 1;
  const activeSerials =
    programSerials.length > 0 ? programSerials : entrySerials;
  const activeSet = new Set(activeSerials);

  const matchedGreyRows = savedGreyRows.filter((gr) =>
    parseSerialList(gr.serialNumber).some((s) => activeSet.has(s))
  );

  const lotBreakdown = matchedGreyRows.map((gr) => ({
    serialNumber: parseSerialList(gr.serialNumber).join(", ") || "—",
    lotYards: Number.isFinite(gr.lotYards) ? gr.lotYards : 0,
  }));

  const targetLotYards = lotBreakdown.reduce((acc, item) => acc + item.lotYards, 0);
  const greyParties = Array.from(
    new Set(matchedGreyRows.map((gr) => gr.greyParty.trim()).filter(Boolean))
  );

  const totalFinishedForTarget = allLedgerRecords.reduce((acc, rec) => {
    const recSerial = formatCleanSerial(rec.serialNumber);
    if (recSerial && activeSet.has(recSerial)) {
      return acc + (rec.totalYards || 0);
    }
    return acc;
  }, 0);

  return {
    hasGreyMatch: matchedGreyRows.length > 0,
    isProgramMode,
    savedProgramValue: programSerials.join(", "),
    activeSerials,
    targetLotYards,
    totalFinishedForTarget,
    remainingYards: targetLotYards - totalFinishedForTarget,
    greyParties,
    lotBreakdown,
  };
}

export function computeGreyGrandSummary(
  rows: GreyEntryRow[],
  sheetRecords: SheetLedgerRecord[]
): {
  totalLotYards: number;
  totalFinishedYards: number;
  totalRemainingYards: number;
  matchedSerialCount: number;
} {
  const totalLotYards = rows.reduce(
    (acc, r) => acc + (Number.isFinite(r.lotYards) ? r.lotYards : 0),
    0
  );

  const uniqueSerials = new Set<string>();
  for (const r of rows) {
    for (const s of parseSerialList(r.serialNumber)) uniqueSerials.add(s);
    for (const s of parseSerialList(r.program)) uniqueSerials.add(s);
  }

  const matchedSerials = new Set<string>();
  let totalFinishedYards = 0;

  for (const rec of sheetRecords) {
    const s = formatCleanSerial(rec.serialNumber);
    if (s && uniqueSerials.has(s)) {
      matchedSerials.add(s);
      totalFinishedYards += rec.totalYards || 0;
    }
  }

  return {
    totalLotYards,
    totalFinishedYards,
    totalRemainingYards: totalLotYards - totalFinishedYards,
    matchedSerialCount: matchedSerials.size,
  };
}

export function buildGreyCsvContent(
  rows: GreyEntryRow[],
  _allGreyRows?: GreyEntryRow[],
  _sheetRecords?: SheetLedgerRecord[]
): string {
  const header = [
    "তারিখ",
    "সিরিয়াল নাম্বার",
    "পার্টি",
    "কনস্ট্রাকশন",
    "কোয়ালিটি",
    "বহর",
    "লট (গজ)",
    "গ্রে ঘর",
  ];

  const csvRows = [header];
  for (const r of rows) {
    csvRows.push([
      r.date,
      r.serialNumber,
      r.partyName,
      r.construction,
      r.quality,
      r.bahar,
      String(r.lotYards),
      r.greyParty,
    ]);
  }

  const escapeCsv = (cell: string) => `"${cell.replace(/"/g, '""')}"`;
  return "\uFEFF" + csvRows.map((row) => row.map(escapeCsv).join(",")).join("\n");
}
