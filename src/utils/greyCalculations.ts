import type { SheetLedgerRecord } from "../types/ledger";
import type {
  AnalyzedGreyResponse,
  GreyEntryRow,
  ProgramAssignment,
} from "../types/grey";
import {
  formatCleanSerial,
  normalizeDateDigits,
  parseFlexNumber,
  parseLedgerDateValue,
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
  const match = clean.match(/^(\d{1,2})-(\d{1,2})-(\d{2,4})$/);
  if (!match) return clean;
  const day = match[1].padStart(2, "0");
  const month = match[2].padStart(2, "0");
  const year = match[3].length === 4 ? match[3].slice(2) : match[3];
  return `${day}-${month}-${year}`;
}

function canonicalSerialToken(value: string): string {
  const cleaned = formatCleanSerial(value);
  if (!cleaned) return "";
  if (/^\d+$/.test(cleaned)) {
    return String(Number(cleaned));
  }
  return cleaned;
}

export function parseSerialList(input: string | undefined): string[] {
  const raw = toEnglishDigits(input || "").trim();
  if (!raw) return [];
  // Normalize numeric serial pairs separated by hyphen/dash like "720-730" without disturbing "L-720"
  const normalizedSeparators = raw
    .replace(/\b(?:এল|l)[\s\-–_:：.]*/gi, "")
    .replace(/(\d)\s*[\-–—]\s*(\d)/g, "$1, $2");
  const parts = normalizedSeparators
    .split(/[,،;\s+/&]+/)
    .map((part) => canonicalSerialToken(part))
    .filter((s) => s.length > 0);
  return Array.from(new Set(parts));
}

export function compareSerialStrings(
  rawA: string | undefined,
  rawB: string | undefined
): number {
  const listA = parseSerialList(rawA);
  const listB = parseSerialList(rawB);
  const a = listA[0] || "";
  const b = listB[0] || "";

  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;

  const numMatchA = a.match(/^(\d+)/);
  const numMatchB = b.match(/^(\d+)/);

  if (numMatchA && numMatchB) {
    const numA = Number(numMatchA[1]);
    const numB = Number(numMatchB[1]);
    if (Number.isFinite(numA) && Number.isFinite(numB) && numA !== numB) {
      return numA - numB;
    }
  } else if (numMatchA) {
    return -1;
  } else if (numMatchB) {
    return 1;
  }

  return a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });
}

export function sortGreyRowsBySerial(rows: GreyEntryRow[]): GreyEntryRow[] {
  return [...rows].sort((a, b) => {
    const serialCmp = compareSerialStrings(a.serialNumber, b.serialNumber);
    if (serialCmp !== 0) return serialCmp;

    const dateA = parseLedgerDateValue(normalizeDateDigits(a.date || ""));
    const dateB = parseLedgerDateValue(normalizeDateDigits(b.date || ""));
    if (dateA !== null && dateB !== null && dateA !== dateB) {
      return dateA - dateB;
    }
    if (dateA !== null && dateB === null) return -1;
    if (dateA === null && dateB !== null) return 1;

    const partyCmp = (a.partyName || "").localeCompare(b.partyName || "", "bn");
    if (partyCmp !== 0) return partyCmp;

    return 0;
  });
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

  return sortGreyRowsBySerial(
    rawRows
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
      )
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
      serialNumber:
        parseSerialList(r.serialNumber).join(", ") ||
        formatCleanSerial(r.serialNumber),
      construction: normalizeGreyConstruction(r.construction),
      quality: (r.quality || "").trim(),
      bahar: toEnglishDigits(r.bahar || "").trim(),
      greyParty: resolvedGrey,
      program: parseSerialList(r.program).join(", "),
      photoUrl: r.photoUrl?.trim() || undefined,
      sheetImageUrl: r.sheetImageUrl?.trim() || undefined,
    };
  });
}

export function makeSheetEntryGroupKey(
  date: string,
  partyName: string,
  serialNumber: string,
  quality: string
): string {
  return `${date}__${partyName}__${serialNumber}__${quality}`;
}

export interface GreyPhotoItem {
  serialNumber: string;
  greyParty: string;
  partyName: string;
  photoUrl: string;
  label?: string;
}

export interface SheetEntryGreyBalance {
  groupKey: string;
  hasGreyMatch: boolean;
  isProgramMode: boolean;
  savedProgramValue: string;
  activeSerials: string[];
  lotBreakdown: Array<{
    serialNumber: string;
    lotYards: number;
    greyParty: string;
  }>;
  matchedGreyRows: GreyEntryRow[];
  targetLotYards: number;
  usedBeforeYards: number;
  availableBeforeThisEntry: number;
  thisEntryYards: number;
  remainingAfterThisEntry: number;
  usedLaterYards: number;
  laterUsages: Array<{
    date: string;
    partyName: string;
    serialNumber: string;
    yards: number;
  }>;
  finalRemainingOverall: number;
  greyParties: string[];
  photos: GreyPhotoItem[];
}

export function computeAllSheetGreyBalances(
  allLedgerRecords: SheetLedgerRecord[],
  savedGreyRows: GreyEntryRow[],
  programAssignments: ProgramAssignment[]
): Map<string, SheetEntryGreyBalance> {
  const result = new Map<string, SheetEntryGreyBalance>();

  // 1. Index Grey Lot inventory by individual serial number
  const initialPoolBySerial = new Map<string, number>();
  const greyMetaBySerial = new Map<
    string,
    {
      greyParties: Set<string>;
      partyNames: Set<string>;
      photos: GreyPhotoItem[];
      rows: GreyEntryRow[];
      fallbackProgram: string;
    }
  >();

  for (const gr of savedGreyRows) {
    const rowSerials = parseSerialList(gr.serialNumber);
    if (rowSerials.length === 0) continue;

    // If a Grey row itself holds a single serial (standard case), attribute full lot to it.
    // If multiple serials are written in one Grey row, attribute to the first so it isn't double-counted.
    const primarySerial = rowSerials[0];
    const lotVal = Number.isFinite(gr.lotYards) ? Math.max(0, gr.lotYards) : 0;
    initialPoolBySerial.set(
      primarySerial,
      (initialPoolBySerial.get(primarySerial) ?? 0) + lotVal
    );

    for (const s of rowSerials) {
      let meta = greyMetaBySerial.get(s);
      if (!meta) {
        meta = {
          greyParties: new Set(),
          partyNames: new Set(),
          photos: [],
          rows: [],
          fallbackProgram: "",
        };
        greyMetaBySerial.set(s, meta);
      }
      meta.rows.push(gr);
      if (gr.greyParty.trim()) meta.greyParties.add(gr.greyParty.trim());
      if (gr.partyName.trim()) meta.partyNames.add(gr.partyName.trim());
      if (gr.program.trim() && !meta.fallbackProgram) {
        meta.fallbackProgram = gr.program.trim();
      }
      if (gr.photoUrl?.trim()) {
        const cleanUrl = gr.photoUrl.trim();
        if (!meta.photos.some((p) => p.photoUrl === cleanUrl)) {
          meta.photos.push({
            serialNumber: rowSerials.join(", "),
            greyParty: gr.greyParty.trim(),
            partyName: gr.partyName.trim(),
            photoUrl: cleanUrl,
            label: "প্রোগ্রাম ছবি",
          });
        }
      }
      if (gr.sheetImageUrl?.trim()) {
        const cleanSheetUrl = gr.sheetImageUrl.trim();
        if (!meta.photos.some((p) => p.photoUrl === cleanSheetUrl)) {
          meta.photos.push({
            serialNumber: rowSerials.join(", "),
            greyParty: gr.greyParty.trim(),
            partyName: gr.partyName.trim(),
            photoUrl: cleanSheetUrl,
            label: "গ্রে খাতার ছবি",
          });
        }
      }
    }
  }

  // 2. Group ledger records identically to SheetSearchView
  interface ChronologicalGroup {
    key: string;
    date: string;
    partyName: string;
    serialNumber: string;
    quality: string;
    totalYards: number;
    minRowIndex: number;
    dateSortVal: number;
  }

  const groupMap = new Map<string, ChronologicalGroup>();
  for (const rec of allLedgerRecords) {
    const key = makeSheetEntryGroupKey(
      rec.date,
      rec.partyName,
      rec.serialNumber,
      rec.quality
    );
    const existing = groupMap.get(key);
    if (existing) {
      existing.totalYards += rec.totalYards || 0;
      if (rec.rowIndex < existing.minRowIndex) {
        existing.minRowIndex = rec.rowIndex;
      }
    } else {
      groupMap.set(key, {
        key,
        date: rec.date,
        partyName: rec.partyName,
        serialNumber: rec.serialNumber,
        quality: rec.quality,
        totalYards: rec.totalYards || 0,
        minRowIndex: rec.rowIndex,
        dateSortVal: parseLedgerDateValue(normalizeDateDigits(rec.date)) ?? 0,
      });
    }
  }

  const chronologicalGroups = Array.from(groupMap.values()).sort((a, b) => {
    if (a.dateSortVal !== b.dateSortVal) return a.dateSortVal - b.dateSortVal;
    return a.minRowIndex - b.minRowIndex;
  });

  // 3. Map explicit per-entry Program assignments
  const assignmentByKey = new Map<string, ProgramAssignment>();
  for (const a of programAssignments) {
    assignmentByKey.set(a.entryKey, a);
  }

  // 4. Run chronological FIFO pool allocation
  const runningPool = new Map<string, number>(initialPoolBySerial);

  interface StepTrace {
    group: ChronologicalGroup;
    hasGreyMatch: boolean;
    isProgramMode: boolean;
    savedProgramValue: string;
    activeSerials: string[];
    lotBreakdown: Array<{
      serialNumber: string;
      lotYards: number;
      greyParty: string;
    }>;
    matchedGreyRows: GreyEntryRow[];
    targetLotYards: number;
    usedBeforeYards: number;
    availableBeforeThisEntry: number;
    remainingAfterThisEntry: number;
    consumedBySerial: Map<string, number>;
    greyParties: string[];
    photos: GreyPhotoItem[];
  }

  const traces: StepTrace[] = [];

  for (const g of chronologicalGroups) {
    const entrySerials = parseSerialList(g.serialNumber);
    const explicitAssign = assignmentByKey.get(g.key);

    let programSerials: string[] = [];
    if (explicitAssign) {
      programSerials = parseSerialList(explicitAssign.programSerials);
    } else if (entrySerials.length > 0) {
      for (const s of entrySerials) {
        const fb = greyMetaBySerial.get(s)?.fallbackProgram;
        if (fb) {
          programSerials = parseSerialList(fb);
          break;
        }
      }
    }

    const activeSerials =
      programSerials.length > 0
        ? Array.from(new Set([...entrySerials, ...programSerials])).sort(
            (a, b) => compareSerialStrings(a, b)
          )
        : entrySerials;
    const isProgramMode =
      programSerials.length > 0 || entrySerials.length > 1;

    const lotBreakdown: Array<{
      serialNumber: string;
      lotYards: number;
      greyParty: string;
    }> = [];
    const matchedGreyRows: GreyEntryRow[] = [];
    const seenRowIds = new Set<string>();
    const greyPartySet = new Set<string>();
    const photos: GreyPhotoItem[] = [];
    const seenPhotoUrls = new Set<string>();

    for (const s of activeSerials) {
      const lotTotal = initialPoolBySerial.get(s);
      const meta = greyMetaBySerial.get(s);
      if (lotTotal !== undefined || meta) {
        const gParties = meta ? Array.from(meta.greyParties) : [];
        gParties.forEach((gp) => greyPartySet.add(gp));
        if (lotTotal !== undefined) {
          lotBreakdown.push({
            serialNumber: s,
            lotYards: lotTotal,
            greyParty: gParties.join(", "),
          });
        }
        if (meta) {
          for (const rowItem of meta.rows) {
            if (!seenRowIds.has(rowItem.id)) {
              seenRowIds.add(rowItem.id);
              matchedGreyRows.push(rowItem);
            }
          }
          for (const ph of meta.photos) {
            if (!seenPhotoUrls.has(ph.photoUrl)) {
              seenPhotoUrls.add(ph.photoUrl);
              photos.push(ph);
            }
          }
        }
      }
    }

    const sortedMatchedGreyRows = sortGreyRowsBySerial(matchedGreyRows);
    const hasGreyMatch = lotBreakdown.length > 0;
    const targetLotYards = lotBreakdown.reduce((acc, b) => acc + b.lotYards, 0);

    if (!hasGreyMatch) {
      traces.push({
        group: g,
        hasGreyMatch: false,
        isProgramMode,
        savedProgramValue: programSerials.join(", "),
        activeSerials,
        lotBreakdown: [],
        matchedGreyRows: sortedMatchedGreyRows,
        targetLotYards: 0,
        usedBeforeYards: 0,
        availableBeforeThisEntry: 0,
        remainingAfterThisEntry: 0,
        consumedBySerial: new Map(),
        greyParties: Array.from(greyPartySet),
        photos,
      });
      continue;
    }

    // Available yards across activeSerials BEFORE this entry runs
    const matchedSerials = lotBreakdown.map((b) => b.serialNumber);
    const availableBeforeThisEntry = matchedSerials.reduce(
      (acc, s) => acc + (runningPool.get(s) ?? 0),
      0
    );
    const usedBeforeYards = targetLotYards - availableBeforeThisEntry;

    // Deduct this entry's dyed yards in FIFO order across matchedSerials
    let needLeft = g.totalYards;
    const consumedBySerial = new Map<string, number>();

    for (const s of matchedSerials) {
      if (needLeft <= 0) break;
      const cur = runningPool.get(s) ?? 0;
      if (cur > 0) {
        const take = Math.min(cur, needLeft);
        runningPool.set(s, cur - take);
        consumedBySerial.set(s, (consumedBySerial.get(s) ?? 0) + take);
        needLeft -= take;
      }
    }

    // If all lots in activeSerials are exhausted and dyed yards exceed the lot, record excess on last matched serial
    if (needLeft > 0 && matchedSerials.length > 0) {
      const lastSerial = matchedSerials[matchedSerials.length - 1];
      const cur = runningPool.get(lastSerial) ?? 0;
      runningPool.set(lastSerial, cur - needLeft);
      consumedBySerial.set(
        lastSerial,
        (consumedBySerial.get(lastSerial) ?? 0) + needLeft
      );
    }

    const remainingAfterThisEntry = availableBeforeThisEntry - g.totalYards;

    traces.push({
      group: g,
      hasGreyMatch: true,
      isProgramMode,
      savedProgramValue: programSerials.join(", "),
      activeSerials,
      lotBreakdown,
      matchedGreyRows: sortedMatchedGreyRows,
      targetLotYards,
      usedBeforeYards,
      availableBeforeThisEntry,
      remainingAfterThisEntry,
      consumedBySerial,
      greyParties: Array.from(greyPartySet),
      photos,
    });
  }

  // 5. Compute forward-looking "usedLaterYards" on overlapping serials so user sees if leftover cloth was used elsewhere
  for (let i = 0; i < traces.length; i++) {
    const tr = traces[i];
    const mySerialSet = new Set(tr.lotBreakdown.map((b) => b.serialNumber));
    const laterUsages: Array<{
      date: string;
      partyName: string;
      serialNumber: string;
      yards: number;
    }> = [];
    let usedLaterYards = 0;

    if (tr.hasGreyMatch) {
      for (let j = i + 1; j < traces.length; j++) {
        const later = traces[j];
        if (!later.hasGreyMatch) continue;
        let overlapTaken = 0;
        for (const [s, amt] of later.consumedBySerial.entries()) {
          if (mySerialSet.has(s)) {
            overlapTaken += amt;
          }
        }
        if (overlapTaken > 0) {
          usedLaterYards += overlapTaken;
          laterUsages.push({
            date: later.group.date,
            partyName: later.group.partyName,
            serialNumber: later.group.serialNumber || later.activeSerials.join(", "),
            yards: overlapTaken,
          });
        }
      }
    }

    result.set(tr.group.key, {
      groupKey: tr.group.key,
      hasGreyMatch: tr.hasGreyMatch,
      isProgramMode: tr.isProgramMode,
      savedProgramValue: tr.savedProgramValue,
      activeSerials: tr.activeSerials,
      lotBreakdown: tr.lotBreakdown,
      matchedGreyRows: tr.matchedGreyRows,
      targetLotYards: tr.targetLotYards,
      usedBeforeYards: tr.usedBeforeYards,
      availableBeforeThisEntry: tr.availableBeforeThisEntry,
      thisEntryYards: tr.group.totalYards,
      remainingAfterThisEntry: tr.remainingAfterThisEntry,
      usedLaterYards,
      laterUsages,
      finalRemainingOverall: tr.remainingAfterThisEntry - usedLaterYards,
      greyParties: tr.greyParties,
      photos: tr.photos,
    });
  }

  return result;
}

export function buildGreyCsvContent(rows: GreyEntryRow[]): string {
  const header = [
    "তারিখ",
    "সিরিয়াল নাম্বার",
    "পার্টি",
    "কনস্ট্রাকশন",
    "কোয়ালিটি",
    "বহর",
    "লট (গজ)",
    "গ্রে ঘর",
    "ছবি",
    "গ্রে পাতার ছবি",
  ];

  const csvRows = [header];
  for (const r of sortGreyRowsBySerial(rows)) {
    csvRows.push([
      r.date,
      r.serialNumber,
      r.partyName,
      r.construction,
      r.quality,
      r.bahar,
      String(r.lotYards),
      r.greyParty,
      r.photoUrl || "",
      r.sheetImageUrl || "",
    ]);
  }

  const escapeCsv = (cell: string) => `"${cell.replace(/"/g, '""')}"`;
  return "\uFEFF" + csvRows.map((row) => row.map(escapeCsv).join(",")).join("\n");
}
