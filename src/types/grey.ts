export interface GreyEntryRow {
  id: string;
  rowIndex?: number;
  date: string;
  serialNumber: string;
  partyName: string;
  construction: string;
  quality: string;
  bahar: string;
  lotYards: number;
  greyParty: string;
  program: string;
  photoUrl?: string;
  sheetImageUrl?: string;
  savedAt?: string;
  entryId?: string;
}

export interface GreyRegisterPage {
  id: string;
  title: string;
  imageUrl: string | null;
  createdAt: string;
  savedToSheetAt?: string;
  rows: GreyEntryRow[];
}

export interface AnalyzedGreyResponse {
  rows: Array<{
    date?: string;
    serialNumber?: string;
    partyName?: string;
    construction?: string;
    quality?: string;
    bahar?: string;
    lotYards?: number;
    greyParty?: string;
  }>;
}

export interface ProgramAssignment {
  entryKey: string;
  date: string;
  partyName: string;
  serialNumber: string;
  programSerials: string;
  updatedAt?: string;
}
