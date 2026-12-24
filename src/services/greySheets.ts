import type { GreyEntryRow, GreyRegisterPage } from "../types/grey";
import {
  formatCleanSerial,
  parseFlexNumber,
  toEnglishDigits,
} from "../utils/bengaliNumbers";
import {
  createGreyId,
  normalizeGreyDate,
  parseSerialList,
} from "../utils/greyCalculations";
import {
  InsufficientScopeError,
  UnauthorizedWorkspaceError,
} from "./googleSheets";

export const GREY_TAB = "গ্রে এন্ট্রি";

const GREY_HEADERS = [
  "তারিখ",
  "সিরিয়াল নাম্বার",
  "পার্টি",
  "কনস্ট্রাকশন",
  "কোয়ালিটি",
  "বহর",
  "লট (গজ)",
  "গ্রে ঘর",
  "প্রোগ্রাম (সিরিয়াল)",
  "সংরক্ষণের সময়",
  "এন্ট্রি আইডি",
];

async function greyGoogleFetch(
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

export async function ensureGreyTabAndHeaders(
  accessToken: string,
  spreadsheetId: string
): Promise<void> {
  const metaRes = await greyGoogleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties(sheetId,title)`,
    accessToken
  );
  if (!metaRes.ok) {
    throw new Error("Google Sheet তথ্য পড়া যায়নি।");
  }
  const meta = (await metaRes.json()) as {
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  };

  const exists = (meta.sheets || []).some(
    (s) => s.properties?.title === GREY_TAB
  );

  if (!exists) {
    const createTabRes = await greyGoogleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      accessToken,
      {
        method: "POST",
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: {
                  title: GREY_TAB,
                  gridProperties: { frozenRowCount: 1 },
                },
              },
            },
          ],
        }),
      }
    );
    if (!createTabRes.ok) {
      throw new Error(`Google Sheet-এ "${GREY_TAB}" ট্যাব তৈরি করা যায়নি।`);
    }
  }

  const headerCheck = await greyGoogleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${GREY_TAB}!A1:K1`
    )}`,
    accessToken
  );
  if (headerCheck.ok) {
    const data = (await headerCheck.json()) as { values?: string[][] };
    if (!data.values || data.values.length === 0) {
      await greyGoogleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          `${GREY_TAB}!A1:K1`
        )}?valueInputOption=USER_ENTERED`,
        accessToken,
        {
          method: "PUT",
          body: JSON.stringify({ values: [GREY_HEADERS] }),
        }
      );
    }
  }
}

export async function appendGreyPageToSheet(
  accessToken: string,
  spreadsheetId: string,
  page: GreyRegisterPage
): Promise<number> {
  await ensureGreyTabAndHeaders(accessToken, spreadsheetId);
  const savedAt = new Date().toISOString();

  const rows: Array<Array<string | number>> = page.rows
    .filter(
      (r) => r.serialNumber.trim() || r.partyName.trim() || r.lotYards > 0
    )
    .map((r) => [
      normalizeGreyDate(r.date),
      parseSerialList(r.serialNumber).join(", ") || formatCleanSerial(r.serialNumber),
      r.partyName.trim(),
      toEnglishDigits(r.construction || "").trim(),
      r.quality.trim(),
      toEnglishDigits(r.bahar || "").trim(),
      Number.isFinite(r.lotYards) ? r.lotYards : 0,
      r.greyParty.trim(),
      parseSerialList(r.program).join(", "),
      savedAt,
      page.id,
    ]);

  if (rows.length === 0) return 0;

  const appendRes = await greyGoogleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${GREY_TAB}!A:K`
    )}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({ values: rows }),
    }
  );

  if (!appendRes.ok) {
    const errText = await appendRes.text();
    throw new Error(`গ্রে এন্ট্রি Google Sheet-এ সেভ করা যায়নি: ${errText}`);
  }

  return rows.length;
}

export async function fetchGreyRowsFromSheet(
  accessToken: string,
  spreadsheetId: string
): Promise<GreyEntryRow[]> {
  await ensureGreyTabAndHeaders(accessToken, spreadsheetId);

  const res = await greyGoogleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${GREY_TAB}!A2:K`
    )}`,
    accessToken
  );
  if (!res.ok) {
    throw new Error("গ্রে এন্ট্রি তালিকা Google Sheet থেকে আনা যায়নি।");
  }

  const data = (await res.json()) as { values?: string[][] };
  const rawRows = data.values || [];

  let lastDate = "";
  return rawRows
    .map((cells, idx): GreyEntryRow => {
      const dateVal = normalizeGreyDate(cells[0] || "");
      if (dateVal) lastDate = dateVal;
      return {
        id: createGreyId(`sheet_${idx + 2}`),
        rowIndex: idx + 2,
        date: dateVal || lastDate,
        serialNumber:
          parseSerialList(cells[1] || "").join(", ") ||
          formatCleanSerial(cells[1] || ""),
        partyName: (cells[2] || "").trim(),
        construction: toEnglishDigits(cells[3] || "").trim(),
        quality: (cells[4] || "").trim(),
        bahar: toEnglishDigits(cells[5] || "").trim(),
        lotYards: parseFlexNumber(cells[6] || "") ?? 0,
        greyParty: (cells[7] || "").trim(),
        program: parseSerialList(cells[8] || "").join(", "),
        savedAt: cells[9] || "",
        entryId: cells[10] || "",
      };
    })
    .filter((r) => r.serialNumber || r.partyName || r.lotYards > 0);
}

export async function overwriteGreyRowsInSheet(
  accessToken: string,
  spreadsheetId: string,
  rows: GreyEntryRow[]
): Promise<number> {
  await ensureGreyTabAndHeaders(accessToken, spreadsheetId);

  await greyGoogleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${GREY_TAB}!A2:K`
    )}:clear`,
    accessToken,
    { method: "POST" }
  );

  const nowIso = new Date().toISOString();
  const matrix: Array<Array<string | number>> = rows
    .filter(
      (r) => r.serialNumber.trim() || r.partyName.trim() || r.lotYards > 0
    )
    .map((r) => [
      normalizeGreyDate(r.date),
      parseSerialList(r.serialNumber).join(", ") || formatCleanSerial(r.serialNumber),
      r.partyName.trim(),
      toEnglishDigits(r.construction || "").trim(),
      r.quality.trim(),
      toEnglishDigits(r.bahar || "").trim(),
      Number.isFinite(r.lotYards) ? r.lotYards : 0,
      r.greyParty.trim(),
      parseSerialList(r.program).join(", "),
      r.savedAt || nowIso,
      r.entryId || "manual",
    ]);

  if (matrix.length === 0) return 0;

  const res = await greyGoogleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${GREY_TAB}!A2:K${matrix.length + 1}`
    )}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: "PUT",
      body: JSON.stringify({ values: matrix }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`গ্রে এন্ট্রি আপডেট করা যায়নি: ${errText}`);
  }

  return matrix.length;
}

export async function saveProgramForSerialInGreySheet(
  accessToken: string,
  spreadsheetId: string,
  serialNumber: string,
  programValue: string
): Promise<{ rows: GreyEntryRow[]; updatedCount: number }> {
  const existingRows = await fetchGreyRowsFromSheet(accessToken, spreadsheetId);
  const targetSerials = parseSerialList(serialNumber);
  const cleanProgram = parseSerialList(programValue).join(", ");

  if (targetSerials.length === 0) {
    return { rows: existingRows, updatedCount: 0 };
  }

  const targetSet = new Set(targetSerials);
  let updatedCount = 0;

  const updatedRows = existingRows.map((row) => {
    const rowSerials = parseSerialList(row.serialNumber);
    const matchesTarget = rowSerials.some((s) => targetSet.has(s));
    const previouslyLinked =
      row.program &&
      parseSerialList(row.program).some((p) => targetSet.has(p));

    if (matchesTarget || (!cleanProgram && previouslyLinked)) {
      updatedCount += 1;
      return { ...row, program: cleanProgram };
    }
    return row;
  });

  if (updatedCount === 0) {
    throw new Error(
      `গ্রে এন্ট্রি শিটে সিরিয়াল "${targetSerials.join(", ")}" খুঁজে পাওয়া যায়নি। আগে গ্রে এন্ট্রি থেকে এই সিরিয়ালের লট সেভ করুন।`
    );
  }

  await overwriteGreyRowsInSheet(accessToken, spreadsheetId, updatedRows);
  const refreshed = await fetchGreyRowsFromSheet(accessToken, spreadsheetId);
  return { rows: refreshed, updatedCount };
}
