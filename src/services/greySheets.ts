import type {
  GreyEntryRow,
  GreyRegisterPage,
  ProgramAssignment,
} from "../types/grey";
import {
  formatCleanSerial,
  parseFlexNumber,
  toEnglishDigits,
} from "../utils/bengaliNumbers";
import {
  createGreyId,
  normalizeGreyConstruction,
  normalizeGreyDate,
  parseSerialList,
} from "../utils/greyCalculations";
import {
  InsufficientScopeError,
  UnauthorizedWorkspaceError,
} from "./googleSheets";

export const GREY_TAB = "গ্রে এন্ট্রি";
export const PROGRAM_TAB = "প্রোগ্রাম";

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
  "ছবি",
  "গ্রে পাতার ছবি",
];

const PROGRAM_HEADERS = [
  "এন্ট্রি কী",
  "তারিখ",
  "পার্টি",
  "সিরিয়াল",
  "প্রোগ্রাম (সিরিয়াল)",
  "আপডেটের সময়",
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

async function ensureTabExistsWithHeaders(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  headers: string[],
  colEndLetter: string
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
    (s) => s.properties?.title === tabName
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
                  title: tabName,
                  gridProperties: { frozenRowCount: 1 },
                },
              },
            },
          ],
        }),
      }
    );
    if (!createTabRes.ok) {
      throw new Error(`Google Sheet-এ "${tabName}" ট্যাব তৈরি করা যায়নি।`);
    }
  }

  const headerCheck = await greyGoogleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${tabName}!A1:${colEndLetter}1`
    )}`,
    accessToken
  );
  if (headerCheck.ok) {
    const data = (await headerCheck.json()) as { values?: string[][] };
    const row1 = data.values?.[0] || [];
    if (row1.length < headers.length) {
      await greyGoogleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
          `${tabName}!A1:${colEndLetter}1`
        )}?valueInputOption=USER_ENTERED`,
        accessToken,
        {
          method: "PUT",
          body: JSON.stringify({ values: [headers] }),
        }
      );
    }
  }
}

export async function ensureGreyTabAndHeaders(
  accessToken: string,
  spreadsheetId: string
): Promise<void> {
  await ensureTabExistsWithHeaders(
    accessToken,
    spreadsheetId,
    GREY_TAB,
    GREY_HEADERS,
    "M"
  );
}

function sanitizeSheetPhotoValue(url: string | undefined): string {
  const val = (url || "").trim();
  if (!val || val.startsWith("data:") || val.startsWith("blob:")) return "";
  return val;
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
      normalizeGreyConstruction(r.construction),
      r.quality.trim(),
      toEnglishDigits(r.bahar || "").trim(),
      Number.isFinite(r.lotYards) ? r.lotYards : 0,
      r.greyParty.trim(),
      parseSerialList(r.program).join(", "),
      savedAt,
      page.id,
      sanitizeSheetPhotoValue(r.photoUrl),
      sanitizeSheetPhotoValue(r.sheetImageUrl),
    ]);

  if (rows.length === 0) return 0;

  const appendRes = await greyGoogleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${GREY_TAB}!A:M`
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
      `${GREY_TAB}!A2:M`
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
        construction: normalizeGreyConstruction(cells[3] || ""),
        quality: (cells[4] || "").trim(),
        bahar: toEnglishDigits(cells[5] || "").trim(),
        lotYards: parseFlexNumber(cells[6] || "") ?? 0,
        greyParty: (cells[7] || "").trim(),
        program: parseSerialList(cells[8] || "").join(", "),
        savedAt: cells[9] || "",
        entryId: cells[10] || "",
        photoUrl: (cells[11] || "").trim() || undefined,
        sheetImageUrl: (cells[12] || "").trim() || undefined,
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
      `${GREY_TAB}!A2:M`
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
      normalizeGreyConstruction(r.construction),
      r.quality.trim(),
      toEnglishDigits(r.bahar || "").trim(),
      Number.isFinite(r.lotYards) ? r.lotYards : 0,
      r.greyParty.trim(),
      parseSerialList(r.program).join(", "),
      r.savedAt || nowIso,
      r.entryId || "manual",
      sanitizeSheetPhotoValue(r.photoUrl),
      sanitizeSheetPhotoValue(r.sheetImageUrl),
    ]);

  if (matrix.length === 0) return 0;

  const res = await greyGoogleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${GREY_TAB}!A2:M${matrix.length + 1}`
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

export async function updateGreyRowPhotoInSheet(
  accessToken: string,
  spreadsheetId: string,
  rowIndex: number,
  photoUrl: string
): Promise<void> {
  await ensureGreyTabAndHeaders(accessToken, spreadsheetId);
  const res = await greyGoogleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${GREY_TAB}!L${rowIndex}`
    )}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: "PUT",
      body: JSON.stringify({
        values: [[sanitizeSheetPhotoValue(photoUrl)]],
      }),
    }
  );
  if (!res.ok) {
    throw new Error("ছবির লিংক Google Sheet-এ সেভ করা যায়নি।");
  }
}

export async function fetchProgramAssignmentsFromSheet(
  accessToken: string,
  spreadsheetId: string
): Promise<ProgramAssignment[]> {
  await ensureTabExistsWithHeaders(
    accessToken,
    spreadsheetId,
    PROGRAM_TAB,
    PROGRAM_HEADERS,
    "F"
  );

  const res = await greyGoogleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${PROGRAM_TAB}!A2:F`
    )}`,
    accessToken
  );
  if (!res.ok) {
    return [];
  }

  const data = (await res.json()) as { values?: string[][] };
  return (data.values || [])
    .map((cells): ProgramAssignment => ({
      entryKey: (cells[0] || "").trim(),
      date: normalizeGreyDate(cells[1] || ""),
      partyName: (cells[2] || "").trim(),
      serialNumber: parseSerialList(cells[3] || "").join(", "),
      programSerials: parseSerialList(cells[4] || "").join(", "),
      updatedAt: (cells[5] || "").trim() || undefined,
    }))
    .filter((a) => a.entryKey.length > 0 && a.programSerials.length > 0);
}

export async function saveProgramAssignmentToSheet(
  accessToken: string,
  spreadsheetId: string,
  assignment: ProgramAssignment
): Promise<ProgramAssignment[]> {
  await ensureTabExistsWithHeaders(
    accessToken,
    spreadsheetId,
    PROGRAM_TAB,
    PROGRAM_HEADERS,
    "F"
  );

  const existing = await fetchProgramAssignmentsFromSheet(accessToken, spreadsheetId);
  const cleanProgram = parseSerialList(assignment.programSerials).join(", ");
  const cleanSerial = parseSerialList(assignment.serialNumber).join(", ");
  const nowIso = new Date().toISOString();

  const filtered = existing.filter((item) => item.entryKey !== assignment.entryKey);
  const nextList: ProgramAssignment[] = cleanProgram
    ? [
        ...filtered,
        {
          entryKey: assignment.entryKey,
          date: normalizeGreyDate(assignment.date),
          partyName: assignment.partyName.trim(),
          serialNumber: cleanSerial,
          programSerials: cleanProgram,
          updatedAt: nowIso,
        },
      ]
    : filtered;

  await greyGoogleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${PROGRAM_TAB}!A2:F`
    )}:clear`,
    accessToken,
    { method: "POST" }
  );

  if (nextList.length > 0) {
    const matrix = nextList.map((a) => [
      a.entryKey,
      a.date,
      a.partyName,
      a.serialNumber,
      a.programSerials,
      a.updatedAt || nowIso,
    ]);
    const putRes = await greyGoogleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        `${PROGRAM_TAB}!A2:F${matrix.length + 1}`
      )}?valueInputOption=USER_ENTERED`,
      accessToken,
      {
        method: "PUT",
        body: JSON.stringify({ values: matrix }),
      }
    );
    if (!putRes.ok) {
      throw new Error("প্রোগ্রাম তথ্য Google Sheet-এ সেভ করা যায়নি।");
    }
  }

  return nextList;
}
