export type DigitMode = "bn" | "en";

export interface LedgerRow {
  id: string;
  meter: number | null;
  cutPiece: number | null;
  yards: number;
  uncertain?: boolean;
}

export interface LedgerColorGroup {
  id: string;
  colorName: string;
  aiOriginalColor?: string;
  rows: LedgerRow[];
}

export interface LedgerParty {
  id: string;
  partyName: string;
  aiOriginalParty?: string;
  itemNote?: string;
  aiOriginalNote?: string;
  serialNumber: string;
  quality: string;
  colors: LedgerColorGroup[];
}

export interface LedgerPage {
  id: string;
  title: string;
  date: string;
  imageUrl: string | null;
  isSample?: boolean;
  savedToSheetAt?: string;
  createdAt: string;
  parties: LedgerParty[];
}

export interface AnalyzedLedgerResponse {
  date: string;
  parties: Array<{
    partyName: string;
    itemNote?: string;
    serialNumber: string;
    quality: string;
    colors: Array<{
      colorName: string;
      rows: Array<{
        meter?: number | null;
        cutPiece?: number | null;
        yards: number;
        uncertain?: boolean;
      }>;
    }>;
  }>;
}

export type GlossaryCategory = "party" | "color" | "note" | "quality";

export interface CorrectionRule {
  id: string;
  category: GlossaryCategory;
  from: string;
  to: string;
  updatedAt: string;
}

export interface LearningGlossary {
  knownParties: string[];
  knownColors: string[];
  knownNotes: string[];
  knownQualities: string[];
  corrections: CorrectionRule[];
}

export interface SheetLedgerRecord {
  rowIndex: number;
  date: string;
  partyName: string;
  itemNote: string;
  serialNumber: string;
  quality: string;
  colorName: string;
  bundles: number[];
  bundleCount: number;
  totalYards: number;
  totalCutPieces: number;
  savedAt: string;
  pageId: string;
}
