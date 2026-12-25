import type {
  CorrectionRule,
  GlossaryCategory,
  LearningGlossary,
  LedgerPage,
  SheetLedgerRecord,
} from "../types/ledger";
import {
  formatCleanSerial,
  getEffectiveColorPartyName,
  getEffectiveColorSerial,
  normalizeDateDigits,
  parseFlexNumber,
  resolveCarriedSerial,
  sumColorCutPieces,
  toEnglishDigits,
} from "../utils/bengaliNumbers";

export const SHEET_BUNDLE_COUNT_FORMULA =
  '=IF(TRIM(TO_TEXT(INDIRECT("G"&ROW())))="",0,IFERROR(COUNTA(SPLIT(REGEXREPLACE(REGEXREPLACE(TRIM(TO_TEXT(INDIRECT("G"&ROW()))),"[^0-9.]+",","),"^,+|,+$",""),",")),0))';

export const SHEET_TOTAL_YARDS_FORMULA =
  '=IF(TRIM(TO_TEXT(INDIRECT("G"&ROW())))="",0,IFERROR(SUM(ARRAYFORMULA(VALUE(SPLIT(REGEXREPLACE(REGEXREPLACE(TRIM(TO_TEXT(INDIRECT("G"&ROW()))),"[^0-9.]+",","),"^,+|,+$",""),",")))),0))';

export const SPREADSHEET_TITLE = "খাতা হিসাব — কাপড়ের রেজিস্টার";
export const LEDGER_TAB = "হিসাব";
export const GLOSSARY_TAB = "শব্দকোষ";

export class UnauthorizedWorkspaceError extends Error {
  constructor(
    message = "Google সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার সাইন ইন করুন।"
  ) {
    super(message);
    this.name = "UnauthorizedWorkspaceError";
  }
}

export class InsufficientScopeError extends Error {
  constructor(
    message = "Google Sheets ও Drive-এ লেখার অনুমতি প্রয়োজন। অনুগ্রহ করে আবার সাইন ইন করে অনুমতি দিন।"
  ) {
    super(message);
    this.name = "InsufficientScopeError";
  }
}

async function googleFetch(
  url: string,
  accessToken: string,
  options: RequestInit = {}
): Promise<Response> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
  };
  if (options.body) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(url, {
    ...options,
    headers: {
      ...headers,
      ...(options.headers as Record<string, string> | undefined),
    },
  });

  if (res.status === 401) {
    throw new UnauthorizedWorkspaceError();
  }

  if (res.status === 403) {
    const cloned = res.clone();
    try {
      const bodyText = await cloned.text();
      if (
        bodyText.includes("ACCESS_TOKEN_SCOPE_INSUFFICIENT") ||
        bodyText.includes("insufficientPermissions") ||
        bodyText.includes("Request had insufficient authentication scopes")
      ) {
        throw new InsufficientScopeError();
      }
    } catch (e) {
      if (e instanceof InsufficientScopeError) throw e;
    }
  }

  return res;
}

const LEDGER_HEADERS = [
  "তারিখ",
  "পার্টির নাম",
  "বিবরণ",
  "সিরিয়াল নাম্বার",
  "কোয়ালিটি",
  "কালার",
  "বান্ডিলসমূহ (গজ)",
  "বান্ডিল সংখ্যা",
  "মোট গজ",
  "কাট পিছ",
  "সংরক্ষণের সময়",
  "পৃষ্ঠা আইডি",
];

const GLOSSARY_HEADERS = ["ধরন", "ভুল লেখা", "সঠিক লেখা", "হাতের লেখার ধরন", "তারিখ"];

async function ensureTabsAndHeaders(
  accessToken: string,
  spreadsheetId: string
): Promise<void> {
  const metaRes = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`,
    accessToken
  );
  if (!metaRes.ok) {
    throw new Error("Google Sheet তথ্য পড়া যায়নি।");
  }
  const meta = (await metaRes.json()) as {
    sheets?: Array<{ properties?: { title?: string } }>;
  };
  const existingTitles = new Set(
    (meta.sheets || []).map((s) => s.properties?.title).filter(Boolean)
  );

  const addSheetRequests: Array<{ addSheet: { properties: { title: string } } }> = [];
  if (!existingTitles.has(LEDGER_TAB)) {
    addSheetRequests.push({ addSheet: { properties: { title: LEDGER_TAB } } });
  }
  if (!existingTitles.has(GLOSSARY_TAB)) {
    addSheetRequests.push({ addSheet: { properties: { title: GLOSSARY_TAB } } });
  }

  if (addSheetRequests.length > 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      accessToken,
      {
        method: "POST",
        body: JSON.stringify({ requests: addSheetRequests }),
      }
    );
  }

  const ledgerCheck = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${LEDGER_TAB}!A1:L1`
    )}`,
    accessToken
  );
  if (ledgerCheck.ok) {
    const data = (await ledgerCheck.json()) as { values?: string[][] };
    if (!data.values || data.values.length === 0) {
      await googleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          `${LEDGER_TAB}!A1:L1`
        )}?valueInputOption=USER_ENTERED`,
        accessToken,
        {
          method: "PUT",
          body: JSON.stringify({ values: [LEDGER_HEADERS] }),
        }
      );
    }
  }

  const glossaryCheck = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${GLOSSARY_TAB}!A1:E1`
    )}`,
    accessToken
  );
  if (glossaryCheck.ok) {
    const data = (await glossaryCheck.json()) as { values?: string[][] };
    if (!data.values || data.values.length === 0) {
      await googleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          `${GLOSSARY_TAB}!A1:E1`
        )}?valueInputOption=USER_ENTERED`,
        accessToken,
        {
          method: "PUT",
          body: JSON.stringify({ values: [GLOSSARY_HEADERS] }),
        }
      );
    }
  }
}

export async function findOrCreateLedgerSpreadsheet(
  accessToken: string,
  preferredId?: string | null
): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> {
  if (preferredId) {
    const check = await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${preferredId}?fields=spreadsheetId,spreadsheetUrl`,
      accessToken
    );
    if (check.ok) {
      const data = (await check.json()) as {
        spreadsheetId: string;
        spreadsheetUrl: string;
      };
      await ensureTabsAndHeaders(accessToken, data.spreadsheetId);
      return data;
    }
  }

  const query = encodeURIComponent(
    `name = '${SPREADSHEET_TITLE}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`
  );
  const driveRes = await googleFetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,webViewLink)&orderBy=modifiedTime desc&pageSize=1`,
    accessToken
  );

  if (driveRes.ok) {
    const driveData = (await driveRes.json()) as {
      files?: Array<{ id: string; webViewLink?: string }>;
    };
    const found = driveData.files?.[0];
    if (found?.id) {
      await ensureTabsAndHeaders(accessToken, found.id);
      return {
        spreadsheetId: found.id,
        spreadsheetUrl:
          found.webViewLink ||
          `https://docs.google.com/spreadsheets/d/${found.id}`,
      };
    }
  }

  const createRes = await googleFetch(
    "https://sheets.googleapis.com/v4/spreadsheets",
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({
        properties: { title: SPREADSHEET_TITLE },
        sheets: [
          {
            properties: {
              title: LEDGER_TAB,
              gridProperties: { frozenRowCount: 1 },
            },
          },
          {
            properties: {
              title: GLOSSARY_TAB,
              gridProperties: { frozenRowCount: 1 },
            },
          },
        ],
      }),
    }
  );

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`নতুন Google Sheet তৈরি করা যায়নি: ${errText}`);
  }

  const created = (await createRes.json()) as {
    spreadsheetId: string;
    spreadsheetUrl: string;
  };
  await ensureTabsAndHeaders(accessToken, created.spreadsheetId);
  return created;
}

export async function appendLedgerPageToSheet(
  accessToken: string,
  spreadsheetId: string,
  page: LedgerPage
): Promise<number> {
  const savedAt = new Date().toISOString();
  const rows: Array<Array<string | number>> = [];
  const cleanDate = normalizeDateDigits(page.date);

  for (const party of page.parties) {
    const cleanQuality = toEnglishDigits(party.quality || "").trim();

    for (const color of party.colors) {
      const effectiveParty = getEffectiveColorPartyName(party, color) || "";
      const effectiveSerial = formatCleanSerial(
        getEffectiveColorSerial(party, color)
      );
      const bundlesStr = color.rows.map((r) => String(r.yards)).join(", ");
      const totalCut = sumColorCutPieces(color);
      rows.push([
        cleanDate,
        effectiveParty,
        party.itemNote || "",
        effectiveSerial,
        cleanQuality,
        color.colorName || "",
        bundlesStr,
        SHEET_BUNDLE_COUNT_FORMULA,
        SHEET_TOTAL_YARDS_FORMULA,
        totalCut,
        savedAt,
        page.id,
      ]);
    }
  }

  if (rows.length === 0) {
    return 0;
  }

  const appendRes = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${LEDGER_TAB}!A:L`
    )}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({ values: rows }),
    }
  );

  if (!appendRes.ok) {
    const errText = await appendRes.text();
    throw new Error(`Google Sheet-এ তথ্য সেভ করা যায়নি: ${errText}`);
  }

  return rows.length;
}

export async function fetchLedgerRecordsFromSheet(
  accessToken: string,
  spreadsheetId: string
): Promise<SheetLedgerRecord[]> {
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${LEDGER_TAB}!A2:L`
    )}`,
    accessToken
  );
  if (!res.ok) {
    throw new Error("Google Sheet থেকে হিসাবের তালিকা আনা যায়নি।");
  }
  const data = (await res.json()) as { values?: string[][] };
  const rawRows = data.values || [];

  const parsedRecords = rawRows
    .map((cells, idx): SheetLedgerRecord => {
      const bundlesText = cells[6] || "";
      const bundles = bundlesText
        .split(/[,+\s\n]+/)
        .map((part) => parseFlexNumber(part))
        .filter((n): n is number => n !== null);

      // Always recalculate count & total yards from Col G (বান্ডিলসমূহ) when bundles exist
      // so manual bundle edits in Google Sheets immediately reflect accurately on refresh.
      const bundleCount =
        bundles.length > 0
          ? bundles.length
          : parseFlexNumber(cells[7] || "") ?? 0;
      const totalYards =
        bundles.length > 0
          ? bundles.reduce((a, b) => a + b, 0)
          : parseFlexNumber(cells[8] || "") ?? 0;
      const totalCutPieces = parseFlexNumber(cells[9] || "") ?? 0;

      return {
        rowIndex: idx + 2,
        date: normalizeDateDigits(cells[0] || ""),
        partyName: (cells[1] || "").trim(),
        itemNote: (cells[2] || "").trim(),
        serialNumber: formatCleanSerial(cells[3] || ""),
        quality: toEnglishDigits(cells[4] || "").trim(),
        colorName: (cells[5] || "").trim(),
        bundles,
        bundleCount,
        totalYards,
        totalCutPieces,
        savedAt: cells[10] || "",
        pageId: cells[11] || "",
      };
    })
    .filter((r) => r.partyName || r.serialNumber || r.colorName);

  // Carry forward serial numbers from previous dates for any party missing a serial on later dates
  return parsedRecords.map((rec) => {
    if (rec.serialNumber) return rec;
    const carried = resolveCarriedSerial(rec.partyName, rec.date, parsedRecords);
    if (!carried) return rec;
    return {
      ...rec,
      serialNumber: carried,
      serialAutoFilled: true,
    };
  });
}

export async function upgradeLedgerSheetRows(
  accessToken: string,
  spreadsheetId: string
): Promise<{ updatedCount: number; carriedSerialCount: number }> {
  await ensureTabsAndHeaders(accessToken, spreadsheetId);

  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${LEDGER_TAB}!A2:L`
    )}`,
    accessToken
  );
  if (!res.ok) {
    throw new Error("Google Sheet-এর পুরনো তথ্য পড়া যায়নি।");
  }
  const data = (await res.json()) as { values?: string[][] };
  const rawRows = data.values || [];
  if (rawRows.length === 0) {
    return { updatedCount: 0, carriedSerialCount: 0 };
  }

  const parsedForCarry = rawRows
    .map((cells) => ({
      date: normalizeDateDigits(cells[0] || ""),
      partyName: (cells[1] || "").trim(),
      serialNumber: formatCleanSerial(cells[3] || ""),
    }))
    .filter((r) => r.partyName && r.serialNumber);

  let updatedCount = 0;
  let carriedSerialCount = 0;

  const updatedMatrix: Array<Array<string | number>> = rawRows.map((cells) => {
    const cleanDate = normalizeDateDigits(cells[0] || "");
    const partyName = (cells[1] || "").trim();
    const itemNote = (cells[2] || "").trim();
    let cleanSerial = formatCleanSerial(cells[3] || "");
    const cleanQuality = toEnglishDigits(cells[4] || "").trim();
    const colorName = (cells[5] || "").trim();

    if (!partyName && !cleanSerial && !colorName) {
      return cells.slice(0, 12);
    }

    if (!cleanSerial && partyName) {
      const carried = resolveCarriedSerial(partyName, cleanDate, parsedForCarry);
      if (carried) {
        cleanSerial = carried;
        carriedSerialCount += 1;
      }
    }

    const bundlesText = cells[6] || "";
    const parsedBundles = bundlesText
      .split(/[,+\s\n]+/)
      .map((part) => parseFlexNumber(part))
      .filter((n): n is number => n !== null);

    const normalizedBundlesText =
      parsedBundles.length > 0
        ? parsedBundles.map((n) => String(n)).join(", ")
        : toEnglishDigits(bundlesText).trim();

    const cutPieceVal = parseFlexNumber(cells[9] || "") ?? 0;
    const savedAt = cells[10] || "";
    const pageId = cells[11] || "";

    updatedCount += 1;

    return [
      cleanDate,
      partyName,
      itemNote,
      cleanSerial,
      cleanQuality,
      colorName,
      normalizedBundlesText,
      SHEET_BUNDLE_COUNT_FORMULA,
      SHEET_TOTAL_YARDS_FORMULA,
      cutPieceVal,
      savedAt,
      pageId,
    ];
  });

  const endRow = rawRows.length + 1;
  const writeRes = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${LEDGER_TAB}!A2:L${endRow}`
    )}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: "PUT",
      body: JSON.stringify({ values: updatedMatrix }),
    }
  );

  if (!writeRes.ok) {
    const errText = await writeRes.text();
    throw new Error(`Google Sheet আপডেট করা যায়নি: ${errText}`);
  }

  return { updatedCount, carriedSerialCount };
}

export async function syncCorrectionsToSheet(
  accessToken: string,
  spreadsheetId: string,
  glossary: LearningGlossary
): Promise<void> {
  const rows: string[][] = [GLOSSARY_HEADERS];
  for (const rule of glossary.corrections) {
    rows.push([
      rule.category,
      rule.from,
      rule.to,
      rule.handwritingNote || "",
      rule.updatedAt || new Date().toISOString(),
    ]);
  }
  for (const style of glossary.handwritingStyleNotes || []) {
    if (style.trim()) {
      rows.push(["handwriting_style", "", style.trim(), "", ""]);
    }
  }
  for (const p of glossary.knownParties) {
    rows.push(["known_party", "", p, "", ""]);
  }
  for (const c of glossary.knownColors) {
    rows.push(["known_color", "", c, "", ""]);
  }
  for (const n of glossary.knownNotes) {
    rows.push(["known_note", "", n, "", ""]);
  }
  for (const q of glossary.knownQualities) {
    rows.push(["known_quality", "", q, "", ""]);
  }

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${GLOSSARY_TAB}!A1:E`
    )}:clear`,
    accessToken,
    { method: "POST" }
  );

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${GLOSSARY_TAB}!A1:E${rows.length}`
    )}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: "PUT",
      body: JSON.stringify({ values: rows }),
    }
  );
}

export async function fetchGlossaryFromSheet(
  accessToken: string,
  spreadsheetId: string
): Promise<Partial<LearningGlossary> | null> {
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${GLOSSARY_TAB}!A2:E`
    )}`,
    accessToken
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { values?: string[][] };
  const rawRows = data.values || [];
  if (rawRows.length === 0) return null;

  const corrections: CorrectionRule[] = [];
  const knownParties: string[] = [];
  const knownColors: string[] = [];
  const knownNotes: string[] = [];
  const knownQualities: string[] = [];
  const handwritingStyleNotes: string[] = [];

  rawRows.forEach((cells, idx) => {
    const kind = (cells[0] || "").trim();
    const fromVal = (cells[1] || "").trim();
    const toVal = (cells[2] || "").trim();
    const col4 = (cells[3] || "").trim();
    const col5 = (cells[4] || "").trim();

    if (!toVal) return;

    if (kind === "handwriting_style") {
      if (!handwritingStyleNotes.includes(toVal)) handwritingStyleNotes.push(toVal);
    } else if (kind === "known_party") {
      if (!knownParties.includes(toVal)) knownParties.push(toVal);
    } else if (kind === "known_color") {
      if (!knownColors.includes(toVal)) knownColors.push(toVal);
    } else if (kind === "known_note") {
      if (!knownNotes.includes(toVal)) knownNotes.push(toVal);
    } else if (kind === "known_quality") {
      if (!knownQualities.includes(toVal)) knownQualities.push(toVal);
    } else if (
      (kind === "party" || kind === "color" || kind === "note" || kind === "quality") &&
      fromVal
    ) {
      // Support both 4-column legacy rows (col4=ISO timestamp) and 5-column rows (col4=handwritingNote, col5=ISO timestamp)
      const isLegacyTimestamp = /^\d{4}-\d{2}-\d{2}T/.test(col4) && !col5;
      const handwritingNote = isLegacyTimestamp ? "" : col4;
      const updatedAt = isLegacyTimestamp ? col4 : col5;

      corrections.push({
        id: `sheet_corr_${idx}_${toEnglishDigits(toVal)}`,
        category: kind as GlossaryCategory,
        from: fromVal,
        to: toVal,
        handwritingNote: handwritingNote || undefined,
        updatedAt,
      });
    }
  });

  return {
    knownParties,
    knownColors,
    knownNotes,
    knownQualities,
    handwritingStyleNotes,
    corrections,
  };
}

async function getTabSheetId(
  accessToken: string,
  spreadsheetId: string,
  tabTitle: string
): Promise<number | null> {
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties(sheetId,title)`,
    accessToken
  );
  if (!res.ok) return null;
  const data = (await res.json()) as {
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  };
  const match = (data.sheets || []).find(
    (s) => s.properties?.title === tabTitle
  );
  return typeof match?.properties?.sheetId === "number"
    ? match.properties.sheetId
    : null;
}

export async function deleteSheetRowsByIndices(
  accessToken: string,
  spreadsheetId: string,
  rowIndices: number[]
): Promise<number> {
  const validSorted = Array.from(
    new Set(rowIndices.filter((n) => Number.isInteger(n) && n >= 2))
  ).sort((a, b) => b - a);

  if (validSorted.length === 0) return 0;

  const sheetId = await getTabSheetId(accessToken, spreadsheetId, LEDGER_TAB);
  if (sheetId === null) {
    throw new Error(`Google Sheet-এ "${LEDGER_TAB}" ট্যাবটি পাওয়া যায়নি।`);
  }

  const requests = validSorted.map((rowIndex) => ({
    deleteDimension: {
      range: {
        sheetId,
        dimension: "ROWS",
        startIndex: rowIndex - 1,
        endIndex: rowIndex,
      },
    },
  }));

  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({ requests }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Sheet থেকে সারি মুছে ফেলা যায়নি: ${errText}`);
  }

  return validSorted.length;
}

export async function deleteSheetRowsByPageId(
  accessToken: string,
  spreadsheetId: string,
  pageId: string
): Promise<number> {
  const records = await fetchLedgerRecordsFromSheet(accessToken, spreadsheetId);
  const matchingIndices = records
    .filter((r) => r.pageId === pageId)
    .map((r) => r.rowIndex);
  return deleteSheetRowsByIndices(accessToken, spreadsheetId, matchingIndices);
}

