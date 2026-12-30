import type { DigitMode, LedgerColorGroup, LedgerPage, LedgerParty } from "../types/ledger";

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

export function toBengaliDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function toEnglishDigits(input: string | number): string {
  return String(input).replace(/[০-৯]/g, (d) => {
    const idx = BN_DIGITS.indexOf(d);
    return idx >= 0 ? String(idx) : d;
  });
}

export function formatCleanSerial(input: string | undefined): string {
  const eng = toEnglishDigits(input || "").trim();
  if (!eng) return "";
  // Remove any "L-", "L", "এল-", "এল" prefix and leading separators
  const stripped = eng.replace(/^(?:এল|l)[\s\-–_:：.]*/i, "").trim();
  return stripped === "-" || stripped === "—" ? "" : stripped;
}

export function normalizeDateDigits(input: string | undefined): string {
  return toEnglishDigits(input || "")
    .trim()
    .replace(/[/.]/g, "-");
}

export function parseLedgerDateValue(dateStr: string | undefined): number | null {
  const clean = normalizeDateDigits(dateStr);
  if (!clean) return null;
  const match = clean.match(/^(\d{1,2})-(\d{1,2})-(\d{2,4})$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  let year = Number(match[3]);
  if (year < 100) year += 2000;
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  return year * 10000 + month * 100 + day;
}

export function resolveCarriedSerial(
  partyName: string,
  targetDate: string,
  records: Array<{ partyName: string; date: string; serialNumber: string }>
): string {
  const targetParty = normalizeSearchValue(partyName);
  if (!targetParty) return "";

  const candidates = records
    .map((r) => ({
      party: normalizeSearchValue(r.partyName),
      serial: formatCleanSerial(r.serialNumber),
      dateVal: parseLedgerDateValue(r.date),
    }))
    .filter((r) => r.party === targetParty && r.serial.length > 0);

  if (candidates.length === 0) return "";

  const targetVal = parseLedgerDateValue(targetDate);
  if (targetVal !== null) {
    // Prefer the most recent previous date (date <= targetDate)
    const earlierOrSame = candidates
      .filter((c) => c.dateVal !== null && c.dateVal <= targetVal)
      .sort((a, b) => (b.dateVal ?? 0) - (a.dateVal ?? 0));
    if (earlierOrSame.length > 0) {
      return earlierOrSame[0].serial;
    }

    // Otherwise fall back to the nearest adjacent date for that party
    const withDates = candidates
      .filter((c) => c.dateVal !== null)
      .sort(
        (a, b) =>
          Math.abs((a.dateVal ?? 0) - targetVal) -
          Math.abs((b.dateVal ?? 0) - targetVal)
      );
    if (withDates.length > 0) {
      return withDates[0].serial;
    }
  }

  // Fallback to most recent dated or last recorded serial
  const dated = candidates
    .filter((c) => c.dateVal !== null)
    .sort((a, b) => (b.dateVal ?? 0) - (a.dateVal ?? 0));
  if (dated.length > 0) return dated[0].serial;

  return candidates[candidates.length - 1].serial;
}

export function normalizeSearchValue(input: string): string {
  return toEnglishDigits(input || "")
    .normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\u09DC/g, "\u09A1\u09BC") // ড় -> ড + ়
    .replace(/\u09DD/g, "\u09A2\u09BC") // ঢ় -> ঢ + ়
    .replace(/\u09DF/g, "\u09AF\u09BC") // য় -> য + ়
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
}

export function normalizeSerialCode(input: string): string {
  return formatCleanSerial(input)
    .toLowerCase()
    .replace(/[\s\-_]/g, "");
}

export function parseFlexNumber(input: string): number | null {
  const cleaned = toEnglishDigits(input).replace(/,/g, "").trim();
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

// Always format numbers in English (0-9) as requested
export function formatNumber(value: number, _mode?: DigitMode): string {
  return Number.isInteger(value)
    ? value.toLocaleString("en-IN")
    : value.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

export function formatPlainNumber(value: number, _mode?: DigitMode): string {
  return String(value);
}

export function sumColorYards(color: LedgerColorGroup): number {
  return color.rows.reduce((acc, row) => acc + (Number.isFinite(row.yards) ? row.yards : 0), 0);
}

export function sumColorCutPieces(color: LedgerColorGroup): number {
  return color.rows.reduce((acc, row) => acc + (row.cutPiece ?? 0), 0);
}

export function sumPartyYards(party: LedgerParty): number {
  return party.colors.reduce((acc, color) => acc + sumColorYards(color), 0);
}

export function countPartyBundles(party: LedgerParty): number {
  return party.colors.reduce((acc, color) => acc + color.rows.length, 0);
}

export function sumPageYards(page: LedgerPage): number {
  return page.parties.reduce((acc, party) => acc + sumPartyYards(party), 0);
}

export function sumPageCutPieces(page: LedgerPage): number {
  return page.parties.reduce(
    (acc, party) =>
      acc + party.colors.reduce((cAcc, color) => cAcc + sumColorCutPieces(color), 0),
    0
  );
}

export function countPageBundles(page: LedgerPage): number {
  return page.parties.reduce((acc, party) => acc + countPartyBundles(party), 0);
}

export function getColorSwatchHex(colorName: string): string {
  const normalized = colorName.trim().toLowerCase();
  if (normalized.includes("মাষ্টার") || normalized.includes("মাস্টার") || normalized.includes("master") || normalized.includes("mustard")) {
    return "#CA8A04";
  }
  if (normalized.includes("মিষ্টি") || normalized.includes("misti") || normalized.includes("pink") || normalized.includes("গোলাপি")) {
    return "#DB2777";
  }
  if (normalized.includes("লাক্স") || normalized.includes("lux")) {
    return "#E11D48";
  }
  if (normalized.includes("কালো") || normalized.includes("black") || normalized.includes("kalo")) {
    return "#1E293B";
  }
  if (normalized.includes("লাল") || normalized.includes("red") || normalized.includes("lal")) {
    return "#DC2626";
  }
  if (normalized.includes("বিস্কুট") || normalized.includes("biscuit") || normalized.includes("খয়েরি")) {
    return "#B45309";
  }
  if (normalized.includes("নীল") || normalized.includes("blue") || normalized.includes("নেভি")) {
    return "#2563EB";
  }
  if (normalized.includes("সবুজ") || normalized.includes("green") || normalized.includes("টিয়া")) {
    return "#16A34A";
  }
  if (normalized.includes("সাদা") || normalized.includes("white")) {
    return "#94A3B8";
  }
  if (normalized.includes("হলুদ") || normalized.includes("yellow")) {
    return "#EAB308";
  }
  return "#0D9488";
}

export function getEffectiveColorPartyName(
  party: LedgerParty,
  color: LedgerColorGroup
): string {
  return color.partyName !== undefined ? color.partyName : party.partyName;
}

export function getEffectiveColorSerial(
  party: LedgerParty,
  color: LedgerColorGroup
): string {
  return color.serialNumber !== undefined ? color.serialNumber : party.serialNumber;
}

export function buildSummaryText(page: LedgerPage, mode: DigitMode): string {
  const lines: string[] = [];
  const cleanDate = toEnglishDigits(page.date || "");
  lines.push(`খাতার হিসাব (${cleanDate || "তারিখবিহীন"})`);
  lines.push("────────────────────");

  page.parties.forEach((party, idx) => {
    const partyTotal = sumPartyYards(party);
    const partyLabel = party.itemNote
      ? `${party.partyName} (${party.itemNote})`
      : party.partyName;
    const serial = formatCleanSerial(party.serialNumber);
    const quality = toEnglishDigits(party.quality || "");
    lines.push(
      `${formatPlainNumber(idx + 1, mode)}. পার্টি: ${partyLabel} | সিরিয়াল: ${serial || "-"} | কোয়ালিটি: ${quality || "-"}`
    );
    party.colors.forEach((color) => {
      const colorTotal = sumColorYards(color);
      const bundleValues = color.rows.map((r) => formatPlainNumber(r.yards, mode)).join(" + ");
      const effParty = getEffectiveColorPartyName(party, color).trim();
      const effSerial = formatCleanSerial(getEffectiveColorSerial(party, color));
      const metaLabel = [effParty, effSerial].filter(Boolean).join(" · ");
      lines.push(
        `   • ${color.colorName}${metaLabel ? ` [${metaLabel}]` : ""}: ${bundleValues} = ${formatNumber(colorTotal, mode)} গজ (${formatPlainNumber(color.rows.length, mode)} বান্ডিল)`
      );
    });
    lines.push(`   পার্টির মোট: ${formatNumber(partyTotal, mode)} গজ`);
    lines.push("");
  });

  lines.push("────────────────────");
  lines.push(
    `সর্বমোট ফোল্ডিং: ${formatNumber(sumPageYards(page), mode)} গজ (${formatPlainNumber(countPageBundles(page), mode)} বান্ডিল)`
  );
  const totalCut = sumPageCutPieces(page);
  if (totalCut > 0) {
    lines.push(`মোট কাট পিছ: ${formatNumber(totalCut, mode)} গজ`);
  }
  return lines.join("\n");
}

export function buildCsvContent(page: LedgerPage): string {
  const rows: string[][] = [
    ["তারিখ", "পার্টির নাম", "বিবরণ", "সিরিয়াল নাম্বার", "কোয়ালিটি", "কালার", "মিটার (বাদ)", "কাট পিছ", "গজ"],
  ];

  for (const party of page.parties) {
    for (const color of party.colors) {
      const effParty = getEffectiveColorPartyName(party, color);
      const effSerial = formatCleanSerial(getEffectiveColorSerial(party, color));
      for (const row of color.rows) {
        rows.push([
          toEnglishDigits(page.date || ""),
          effParty,
          party.itemNote || "",
          effSerial,
          toEnglishDigits(party.quality || ""),
          color.colorName,
          row.meter !== null ? String(row.meter) : "",
          row.cutPiece !== null ? String(row.cutPiece) : "",
          String(row.yards),
        ]);
      }
    }
  }

  const escapeCsv = (cell: string) => `"${cell.replace(/"/g, '""')}"`;
  return "\uFEFF" + rows.map((r) => r.map(escapeCsv).join(",")).join("\n");
}
