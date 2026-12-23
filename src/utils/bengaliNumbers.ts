import type { DigitMode, LedgerColorGroup, LedgerPage, LedgerParty } from "../types/ledger";

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

export function toBengaliDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function toEnglishDigits(input: string): string {
  return input.replace(/[০-৯]/g, (d) => {
    const idx = BN_DIGITS.indexOf(d);
    return idx >= 0 ? String(idx) : d;
  });
}

export function normalizeSearchValue(input: string): string {
  return toEnglishDigits(input).toLowerCase().trim();
}

export function normalizeSerialCode(input: string): string {
  return toEnglishDigits(input)
    .toLowerCase()
    .replace(/[\s\-_]/g, "");
}

export function parseFlexNumber(input: string): number | null {
  const cleaned = toEnglishDigits(input).replace(/,/g, "").trim();
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function formatNumber(value: number, mode: DigitMode): string {
  const formatted = Number.isInteger(value)
    ? value.toLocaleString("en-IN")
    : value.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return mode === "bn" ? toBengaliDigits(formatted) : formatted;
}

export function formatPlainNumber(value: number, mode: DigitMode): string {
  const str = String(value);
  return mode === "bn" ? toBengaliDigits(str) : str;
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

export function buildSummaryText(page: LedgerPage, mode: DigitMode): string {
  const lines: string[] = [];
  lines.push(`খাতার হিসাব (${page.date || "তারিখবিহীন"})`);
  lines.push("────────────────────");

  page.parties.forEach((party, idx) => {
    const partyTotal = sumPartyYards(party);
    const partyLabel = party.itemNote
      ? `${party.partyName} (${party.itemNote})`
      : party.partyName;
    lines.push(
      `${formatPlainNumber(idx + 1, mode)}. পার্টি: ${partyLabel} | সিরিয়াল: ${party.serialNumber || "-"} | কোয়ালিটি: ${party.quality || "-"}`
    );
    party.colors.forEach((color) => {
      const colorTotal = sumColorYards(color);
      const bundleValues = color.rows.map((r) => formatPlainNumber(r.yards, mode)).join(" + ");
      lines.push(
        `   • ${color.colorName}: ${bundleValues} = ${formatNumber(colorTotal, mode)} গজ (${formatPlainNumber(color.rows.length, mode)} বান্ডিল)`
      );
    });
    lines.push(`   পার্টির মোট: ${formatNumber(partyTotal, mode)} গজ`);
    lines.push("");
  });

  lines.push("────────────────────");
  lines.push(
    `সর্বমোট: ${formatNumber(sumPageYards(page), mode)} গজ (${formatPlainNumber(countPageBundles(page), mode)} বান্ডিল)`
  );
  return lines.join("\n");
}

export function buildCsvContent(page: LedgerPage): string {
  const rows: string[][] = [
    ["তারিখ", "পার্টির নাম", "বিবরণ", "সিরিয়াল নাম্বার", "কোয়ালিটি", "কালার", "মিটার (বাদ)", "কাট পিছ", "গজ"],
  ];

  for (const party of page.parties) {
    for (const color of party.colors) {
      for (const row of color.rows) {
        rows.push([
          page.date,
          party.partyName,
          party.itemNote || "",
          party.serialNumber,
          party.quality,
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
