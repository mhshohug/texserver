import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "firebase/auth";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  LogOut,
  Plus,
} from "lucide-react";
import { TopBar, type AppView } from "./components/TopBar";
import { MobileBottomNav } from "./components/MobileBottomNav";
import { SummaryStrip } from "./components/SummaryStrip";
import { ImageViewerPane } from "./components/ImageViewerPane";
import { PartyCard } from "./components/PartyCard";
import { UploadModal } from "./components/UploadModal";
import { SavedLedgersView } from "./components/SavedLedgersView";
import { ConnectGoogleScreen } from "./components/ConnectGoogleScreen";
import { ConfirmSheetModal } from "./components/ConfirmSheetModal";
import { ConfirmActionModal } from "./components/ConfirmActionModal";
import { SheetSearchView } from "./components/SheetSearchView";
import { GlossaryView } from "./components/GlossaryView";
import { GreyEntryView } from "./components/GreyEntryView";
import type {
  GreyEntryRow,
  GreyRegisterPage,
  ProgramAssignment,
} from "./types/grey";
import {
  appendGreyPageToSheet,
  fetchGreyRowsFromSheet,
  fetchProgramAssignmentsFromSheet,
  overwriteGreyRowsInSheet,
  saveProgramAssignmentToSheet,
  updateGreyRowPhotoInSheet,
} from "./services/greySheets";
import { uploadGreyPhotoToDrive } from "./services/driveImages";
import {
  DEFAULT_GLOSSARY,
  SAMPLE_LEDGER_PAGE,
  createId,
  normalizeAnalyzedLedger,
} from "./data/sampleLedger";
import type {
  AnalyzedLedgerResponse,
  DigitMode,
  GlossaryCategory,
  LearningGlossary,
  LedgerPage,
  LedgerParty,
  SheetLedgerRecord,
} from "./types/ledger";
import {
  buildCsvContent,
  buildSummaryText,
  formatCleanSerial,
  formatNumber,
  formatPlainNumber,
  getColorSwatchHex,
  getEffectiveColorPartyName,
  getEffectiveColorSerial,
  normalizeDateDigits,
  resolveCarriedSerial,
  sumColorYards,
  sumPageYards,
  sumPartyYards,
  toEnglishDigits,
} from "./utils/bengaliNumbers";
import {
  clearCachedToken,
  googleSignIn,
  initAuth,
  logout,
  mapFirebaseAuthError,
  reconnectGoogleSheet,
} from "./services/googleAuth";
import {
  InsufficientScopeError,
  SPREADSHEET_TITLE,
  UnauthorizedWorkspaceError,
  appendLedgerPageToSheet,
  deleteSheetRowsByIndices,
  deleteSheetRowsByPageId,
  fetchGlossaryFromSheet,
  fetchLedgerRecordsFromSheet,
  findOrCreateLedgerSpreadsheet,
  syncCorrectionsToSheet,
  upgradeLedgerSheetRows,
} from "./services/googleSheets";

const STORAGE_KEY = "khata_hisab_pages_v2";
const ACTIVE_ID_KEY = "khata_hisab_active_id_v1";
const GLOSSARY_KEY = "khata_hisab_glossary_v1";

function getUserSheetStorageKey(uid: string): string {
  return `khata_hisab_sheet_id_${uid}`;
}

function cleanStoredPage(page: LedgerPage): LedgerPage {
  return {
    ...page,
    title: toEnglishDigits(page.title || ""),
    date: normalizeDateDigits(page.date || ""),
    parties: (page.parties || []).map((party) => ({
      ...party,
      serialNumber: formatCleanSerial(party.serialNumber),
      quality: toEnglishDigits(party.quality || ""),
    })),
  };
}

function loadInitialPages(): LedgerPage[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LedgerPage[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(cleanStoredPage);
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return [SAMPLE_LEDGER_PAGE];
}

function loadInitialGlossary(): LearningGlossary {
  try {
    const raw = localStorage.getItem(GLOSSARY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LearningGlossary;
      if (parsed && Array.isArray(parsed.corrections)) {
        return parsed;
      }
    }
  } catch {
    // Ignore
  }
  return DEFAULT_GLOSSARY;
}

function collectPendingCorrections(
  page: LedgerPage,
  glossary: LearningGlossary
): LearningGlossary {
  const nextParties = new Set(glossary.knownParties);
  const nextColors = new Set(glossary.knownColors);
  const nextNotes = new Set(glossary.knownNotes);
  const nextQualities = new Set(glossary.knownQualities);
  const nextCorrections = [...glossary.corrections];

  const nextStyleNotes = new Set(glossary.handwritingStyleNotes || []);
  if (page.handwritingProfile?.trim()) {
    nextStyleNotes.add(page.handwritingProfile.trim());
  }

  const addCorrection = (
    category: GlossaryCategory,
    fromVal: string | undefined,
    toVal: string | undefined,
    hintVal?: string
  ) => {
    const fromClean = (fromVal || "").trim();
    const toClean = (toVal || "").trim();
    if (!fromClean || !toClean || fromClean === toClean) return;
    const existingIdx = nextCorrections.findIndex(
      (c) =>
        c.category === category && c.from === fromClean && c.to === toClean
    );
    if (existingIdx === -1) {
      nextCorrections.push({
        id: createId("corr"),
        category,
        from: fromClean,
        to: toClean,
        handwritingNote: hintVal?.trim() || undefined,
        updatedAt: new Date().toISOString(),
      });
    } else if (hintVal?.trim() && !nextCorrections[existingIdx].handwritingNote) {
      nextCorrections[existingIdx] = {
        ...nextCorrections[existingIdx],
        handwritingNote: hintVal.trim(),
      };
    }
  };

  for (const party of page.parties) {
    if (party.partyName.trim()) nextParties.add(party.partyName.trim());
    if (party.itemNote?.trim()) nextNotes.add(party.itemNote.trim());
    if (party.quality.trim()) nextQualities.add(party.quality.trim());

    addCorrection("party", party.aiOriginalParty, party.partyName, party.aiHandwritingHint);
    addCorrection("note", party.aiOriginalNote, party.itemNote, party.aiHandwritingHint);

    for (const color of party.colors) {
      if (color.colorName.trim()) nextColors.add(color.colorName.trim());
      addCorrection("color", color.aiOriginalColor, color.colorName, color.aiHandwritingHint);
    }
  }

  return {
    knownParties: Array.from(nextParties),
    knownColors: Array.from(nextColors),
    knownNotes: Array.from(nextNotes),
    knownQualities: Array.from(nextQualities),
    handwritingStyleNotes: Array.from(nextStyleNotes),
    corrections: nextCorrections,
  };
}

function normalizeKhataToken(value: string | undefined): string {
  return (value || "")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[:：।,.\-]+$/g, "")
    .trim();
}

function applyLearnedCorrections(
  page: LedgerPage,
  glossary: LearningGlossary
): LedgerPage {
  const findReplacement = (
    category: GlossaryCategory,
    raw: string | undefined
  ): string => {
    const trimmed = normalizeKhataToken(raw);
    if (!trimmed) return "";
    const match = glossary.corrections.find(
      (c) => c.category === category && normalizeKhataToken(c.from) === trimmed
    );
    return match ? match.to : trimmed;
  };

  return {
    ...page,
    parties: page.parties.map((p) => {
      let rawParty = (p.partyName || "").trim();
      let rawNote = (p.itemNote || "").trim();

      // Separate accidental merged corner note like "মিম (ওড়না)" or "মিম (নতুন)"
      const parenMatch = rawParty.match(/^(.+?)\s*[（(]([^()（）]+)[）)]\s*$/);
      if (parenMatch) {
        rawParty = parenMatch[1].trim();
        if (!rawNote) {
          rawNote = parenMatch[2].trim();
        }
      }

      return {
        ...p,
        partyName: findReplacement("party", rawParty) || rawParty,
        itemNote: findReplacement("note", rawNote),
        quality: findReplacement("quality", p.quality) || p.quality,
        colors: p.colors.map((c) => ({
          ...c,
          colorName: findReplacement("color", c.colorName) || c.colorName,
        })),
      };
    }),
  };
}

function countNewCorrections(
  page: LedgerPage,
  glossary: LearningGlossary
): number {
  const updated = collectPendingCorrections(page, glossary);
  return Math.max(0, updated.corrections.length - glossary.corrections.length);
}

function applyCarryForwardSerialsToPage(
  page: LedgerPage,
  sheetRecords: SheetLedgerRecord[],
  allPages: LedgerPage[]
): LedgerPage {
  const serialHistory: Array<{ partyName: string; date: string; serialNumber: string }> = [
    ...sheetRecords
      .filter((r) => r.serialNumber && !r.serialAutoFilled)
      .map((r) => ({
        partyName: r.partyName,
        date: r.date,
        serialNumber: r.serialNumber,
      })),
    ...allPages.flatMap((p) =>
      p.id === page.id
        ? []
        : p.parties
            .filter((pt) => pt.serialNumber && !pt.serialAutoFilled)
            .map((pt) => ({
              partyName: pt.partyName,
              date: p.date,
              serialNumber: pt.serialNumber,
            }))
    ),
  ];

  let changed = false;
  const nextParties = page.parties.map((party) => {
    const cleanExisting = formatCleanSerial(party.serialNumber);
    if (cleanExisting && !party.serialAutoFilled) {
      if (cleanExisting !== party.serialNumber) {
        changed = true;
        return { ...party, serialNumber: cleanExisting };
      }
      return party;
    }

    const carried = resolveCarriedSerial(party.partyName, page.date, serialHistory);
    if (carried && carried !== party.serialNumber) {
      changed = true;
      return {
        ...party,
        serialNumber: carried,
        serialAutoFilled: true,
      };
    }
    return party;
  });

  return changed ? { ...page, parties: nextParties } : page;
}

type PendingAction =
  | {
      type: "delete_records";
      records: SheetLedgerRecord[];
      summaryLabel: string;
    }
  | {
      type: "delete_page";
      pageId: string;
      pageTitle: string;
    }
  | {
      type: "sync_glossary";
      glossaryToSave: LearningGlossary;
    }
  | {
      type: "upgrade_sheet";
    };

export default function App() {
  // Google Auth state
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [existingEmail, setExistingEmail] = useState<string | null>(null);
  const [forceConsentNextLogin, setForceConsentNextLogin] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Google Sheets state
  const [spreadsheetId, setSpreadsheetId] = useState<string | null>(null);
  const [spreadsheetUrl, setSpreadsheetUrl] = useState<string | null>(null);
  const [sheetRecords, setSheetRecords] = useState<SheetLedgerRecord[]>([]);
  const [isLoadingSheet, setIsLoadingSheet] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [isSavingToSheet, setIsSavingToSheet] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [isProcessingAction, setIsProcessingAction] = useState(false);

  // Local Ledger & AI Learning Glossary state
  const [pages, setPages] = useState<LedgerPage[]>(loadInitialPages);
  const [activePageId, setActivePageId] = useState<string>(() => {
    try {
      const savedId = localStorage.getItem(ACTIVE_ID_KEY);
      if (savedId) return savedId;
    } catch {
      // Ignore
    }
    return SAMPLE_LEDGER_PAGE.id;
  });
  const [glossary, setGlossary] = useState<LearningGlossary>(loadInitialGlossary);
  const [learnedNotice, setLearnedNotice] = useState<string | null>(null);
  const learnedTimerRef = useRef<number | null>(null);

  const digitMode: DigitMode = "en";

  const [activeView, setActiveView] = useState<AppView>("workspace");
  const [mobilePane, setMobilePane] = useState<"ledger" | "photo">("ledger");
  const [searchQuery, setSearchQuery] = useState("");
  const [copied, setCopied] = useState(false);
  const [jsonCopied, setJsonCopied] = useState(false);
  const [isTrainingBrain, setIsTrainingBrain] = useState(false);
  const [brainTrainedPageId, setBrainTrainedPageId] = useState<string | null>(null);
  const [memoryVersion, setMemoryVersion] = useState(0);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  // Separate Grey Entry state (zero interference with existing হিসাব বোর্ড)
  const [savedGreyRows, setSavedGreyRows] = useState<GreyEntryRow[]>([]);
  const [programAssignments, setProgramAssignments] = useState<ProgramAssignment[]>([]);
  const [greyDraftPage, setGreyDraftPage] = useState<GreyRegisterPage | null>(() => {
    try {
      const raw = localStorage.getItem("khata_hisab_grey_draft_v1");
      return raw ? (JSON.parse(raw) as GreyRegisterPage) : null;
    } catch {
      return null;
    }
  });
  const [isLoadingGreySheet, setIsLoadingGreySheet] = useState(false);
  const [greySheetError, setGreySheetError] = useState<string | null>(null);
  const [greySuccessMsg, setGreySuccessMsg] = useState<string | null>(null);

  const activePage = useMemo(
    () => pages.find((p) => p.id === activePageId) ?? pages[0],
    [pages, activePageId]
  );

  const showLearnedNotice = useCallback((message: string) => {
    setLearnedNotice(message);
    if (learnedTimerRef.current) {
      window.clearTimeout(learnedTimerRef.current);
    }
    learnedTimerRef.current = window.setTimeout(() => {
      setLearnedNotice(null);
    }, 3500);
  }, []);

  const handleWorkspaceError = useCallback((err: unknown): string => {
    if (err instanceof InsufficientScopeError) {
      clearCachedToken();
      setToken(null);
      setForceConsentNextLogin(true);
      setSheetError("Google Sheet ব্যবহারের অনুমতি আবার নিশ্চিত করুন। উপরে “Sheet সংযুক্ত করুন” বাটনে ট্যাপ করুন।");
      return err.message;
    }
    if (err instanceof UnauthorizedWorkspaceError) {
      clearCachedToken();
      setToken(null);
      return "Google Sheet সংযোগের মেয়াদ শেষ হয়েছে। আবার সংযুক্ত করতে “Sheet সংযুক্ত করুন” বাটনে ট্যাপ করুন।";
    }
    return err instanceof Error
      ? err.message
      : "Google Sheets-এর সাথে সংযোগে সমস্যা হয়েছে।";
  }, []);

  const loadWorkspaceData = useCallback(
    async (
      accessToken: string,
      userUid: string,
      knownSheetId?: string | null
    ) => {
      setIsLoadingSheet(true);
      setSheetError(null);
      try {
        let activeSheetId = knownSheetId || null;

        if (!activeSheetId) {
          let savedSheetId: string | null = null;
          try {
            savedSheetId = localStorage.getItem(getUserSheetStorageKey(userUid));
          } catch {
            savedSheetId = null;
          }

          const sheet = await findOrCreateLedgerSpreadsheet(
            accessToken,
            savedSheetId
          );
          activeSheetId = sheet.spreadsheetId;
          setSpreadsheetId(sheet.spreadsheetId);
          setSpreadsheetUrl(sheet.spreadsheetUrl);
          try {
            localStorage.setItem(
              getUserSheetStorageKey(userUid),
              sheet.spreadsheetId
            );
          } catch {
            // Ignore
          }
        }

        const [recordsRes, glossaryRes, greyRes, progRes] =
          await Promise.allSettled([
            fetchLedgerRecordsFromSheet(accessToken, activeSheetId),
            fetchGlossaryFromSheet(accessToken, activeSheetId),
            fetchGreyRowsFromSheet(accessToken, activeSheetId),
            fetchProgramAssignmentsFromSheet(accessToken, activeSheetId),
          ]);

        if (recordsRes.status === "rejected") {
          throw recordsRes.reason;
        }
        const records = recordsRes.value;
        const remoteGlossary =
          glossaryRes.status === "fulfilled" ? glossaryRes.value : null;

        setSheetRecords(records);
        setPages((prev) =>
          prev.map((p) => applyCarryForwardSerialsToPage(p, records, prev))
        );

        if (greyRes.status === "fulfilled") {
          setSavedGreyRows(greyRes.value);
        }
        if (progRes.status === "fulfilled") {
          setProgramAssignments(progRes.value);
        }

        if (remoteGlossary) {
          setGlossary((prev) => {
            const mergedCorr = [...prev.corrections];
            for (const rc of remoteGlossary.corrections || []) {
              const existingIdx = mergedCorr.findIndex(
                (c) =>
                  c.category === rc.category &&
                  c.from === rc.from &&
                  c.to === rc.to
              );
              if (existingIdx === -1) {
                mergedCorr.push(rc);
              } else if (rc.handwritingNote && !mergedCorr[existingIdx].handwritingNote) {
                mergedCorr[existingIdx] = {
                  ...mergedCorr[existingIdx],
                  handwritingNote: rc.handwritingNote,
                };
              }
            }
            return {
              knownParties: Array.from(
                new Set([
                  ...prev.knownParties,
                  ...(remoteGlossary.knownParties || []),
                ])
              ),
              knownColors: Array.from(
                new Set([
                  ...prev.knownColors,
                  ...(remoteGlossary.knownColors || []),
                ])
              ),
              knownNotes: Array.from(
                new Set([
                  ...prev.knownNotes,
                  ...(remoteGlossary.knownNotes || []),
                ])
              ),
              knownQualities: Array.from(
                new Set([
                  ...prev.knownQualities,
                  ...(remoteGlossary.knownQualities || []),
                ])
              ),
              handwritingStyleNotes: Array.from(
                new Set([
                  ...(prev.handwritingStyleNotes || []),
                  ...(remoteGlossary.handwritingStyleNotes || []),
                ])
              ),
              corrections: mergedCorr,
            };
          });
        }
      } catch (err) {
        setSheetError(handleWorkspaceError(err));
      } finally {
        setIsLoadingSheet(false);
      }
    },
    [handleWorkspaceError]
  );

  useEffect(() => {
    const unsubscribe = initAuth((signedInUser, accessToken) => {
      if (signedInUser) {
        setUser(signedInUser);
        setExistingEmail(signedInUser.email);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);

        try {
          const savedSheetId = localStorage.getItem(
            getUserSheetStorageKey(signedInUser.uid)
          );
          if (savedSheetId) {
            setSpreadsheetId(savedSheetId);
            setSpreadsheetUrl(
              `https://docs.google.com/spreadsheets/d/${savedSheetId}/edit`
            );
          }
        } catch {
          // Ignore storage read error
        }

        if (accessToken) {
          void loadWorkspaceData(accessToken, signedInUser.uid);
        }
      } else {
        setUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    });
    return unsubscribe;
  }, [loadWorkspaceData]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn(forceConsentNextLogin);
      if (result) {
        setForceConsentNextLogin(false);
        setUser(result.user);
        setExistingEmail(result.user.email);
        setToken(result.accessToken);
        setSpreadsheetId(null);
        setSpreadsheetUrl(null);
        setNeedsAuth(false);
        void loadWorkspaceData(result.accessToken, result.user.uid);
      }
    } catch (err) {
      setAuthNotice(mapFirebaseAuthError(err));
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleReconnectSheet = async (): Promise<string | null> => {
    setIsLoggingIn(true);
    setSheetError(null);
    try {
      const res = await reconnectGoogleSheet(
        user?.email ?? existingEmail,
        forceConsentNextLogin
      );
      setForceConsentNextLogin(false);
      setUser(res.user);
      setExistingEmail(res.user.email);
      setToken(res.accessToken);
      void loadWorkspaceData(res.accessToken, res.user.uid);
      return res.accessToken;
    } catch (err) {
      setSheetError(mapFirebaseAuthError(err));
      return null;
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setExistingEmail(null);
    setToken(null);
    setSpreadsheetId(null);
    setSpreadsheetUrl(null);
    setNeedsAuth(true);
    setSheetRecords([]);
    setSaveSuccessMsg(null);
    setSheetError(null);
  };

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(pages));
    } catch {
      try {
        const compact = pages.map((p) =>
          p.id === activePageId || p.imageUrl?.startsWith("/")
            ? p
            : { ...p, imageUrl: null }
        );
        localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
      } catch {
        // Ignore
      }
    }
  }, [pages, activePageId]);

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_ID_KEY, activePage.id);
    } catch {
      // Ignore
    }
  }, [activePage.id]);

  useEffect(() => {
    try {
      localStorage.setItem(GLOSSARY_KEY, JSON.stringify(glossary));
    } catch {
      // Ignore
    }
  }, [glossary]);

  useEffect(() => {
    try {
      if (greyDraftPage) {
        localStorage.setItem(
          "khata_hisab_grey_draft_v1",
          JSON.stringify(greyDraftPage)
        );
      } else {
        localStorage.removeItem("khata_hisab_grey_draft_v1");
      }
    } catch {
      // Ignore quota errors
    }
  }, [greyDraftPage]);

  const updateActivePage = (updater: (page: LedgerPage) => LedgerPage) => {
    setPages((prev) =>
      prev.map((p) => (p.id === activePage.id ? updater(p) : p))
    );
  };

  const compactRefCacheRef = useRef<Map<string, string>>(new Map());

  const getCompactReferenceImage = useCallback(
    async (imageUrl: string): Promise<string | undefined> => {
      if (!imageUrl || !imageUrl.startsWith("data:image/")) return undefined;
      const cacheKey = `${imageUrl.length}_${imageUrl.slice(0, 64)}`;
      const cached = compactRefCacheRef.current.get(cacheKey);
      if (cached) return cached;

      return new Promise((resolve) => {
        const img = new Image();
        img.onerror = () => resolve(undefined);
        img.onload = () => {
          const maxDim = 960;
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
            resolve(undefined);
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const compact = canvas.toDataURL("image/jpeg", 0.72);
          compactRefCacheRef.current.set(cacheKey, compact);
          resolve(compact);
        };
        img.src = imageUrl;
      });
    },
    []
  );

  const analyzeHandwritingCorrection = useCallback(
    async (
      imageUrl: string | null,
      ruleId: string,
      category: string,
      misreadText: string,
      correctedText: string,
      existingStyleNotes: string[] = []
    ) => {
      if (!imageUrl || !misreadText || !correctedText) return;
      try {
        const referenceImageBase64 = await getCompactReferenceImage(imageUrl);
        const payload = imageUrl.startsWith("/assets/aistudio/")
          ? {
              sampleAssetPath: imageUrl,
              category,
              misreadText,
              correctedText,
              existingStyleNotes,
            }
          : {
              imageBase64: imageUrl,
              referenceImageBase64,
              category,
              misreadText,
              correctedText,
              existingStyleNotes,
            };

        const res = await fetch("/api/learn-handwriting", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok) return;

        const data = (await res.json()) as {
          handwritingNote?: string;
          styleObservation?: string;
        };

        const note = data.handwritingNote?.trim();
        const style = data.styleObservation?.trim();
        if (!note && !style) return;

        if (category === "party" || category === "color" || category === "note" || category === "quality") {
          setGlossary((prev) => ({
            ...prev,
            handwritingStyleNotes:
              style && !(prev.handwritingStyleNotes || []).includes(style)
                ? [...(prev.handwritingStyleNotes || []), style].slice(-20)
                : prev.handwritingStyleNotes,
            corrections: prev.corrections.map((c) =>
              c.id === ruleId ||
              (c.category === category &&
                c.from === misreadText &&
                c.to === correctedText)
                ? { ...c, handwritingNote: note || c.handwritingNote }
                : c
            ),
          }));
        } else if (style) {
          setGlossary((prev) => ({
            ...prev,
            handwritingStyleNotes: !(prev.handwritingStyleNotes || []).includes(style)
              ? [...(prev.handwritingStyleNotes || []), style].slice(-20)
              : prev.handwritingStyleNotes,
          }));
        }

        if (note) {
          showLearnedNotice(`AI শিখেছে (“${misreadText}” → “${correctedText}”): ${note}`);
        }
      } catch {
        // Ignore background handwriting analysis errors silently
      }
    },
    [getCompactReferenceImage, showLearnedNotice]
  );

  const handleLearnPartyField = (
    partyId: string,
    field: "partyName" | "itemNote" | "serialNumber" | "quality"
  ) => {
    const party = activePage.parties.find((p) => p.id === partyId);
    if (!party) return;

    const value = (party[field] || "").trim();
    if (!value) return;

    if (field === "partyName") {
      const orig = (party.aiOriginalParty || "").trim();
      const isCorrection = Boolean(orig && orig !== value);
      const isNewWord = !glossary.knownParties.includes(value);

      if (!isCorrection && !isNewWord) return;

      const existingIdx = glossary.corrections.findIndex(
        (c) => c.category === "party" && c.from === orig
      );
      if (
        isCorrection &&
        existingIdx !== -1 &&
        glossary.corrections[existingIdx].to === value &&
        !isNewWord
      ) {
        return;
      }

      const ruleId =
        existingIdx !== -1 ? glossary.corrections[existingIdx].id : createId("corr");

      const nextCorrections = [...glossary.corrections];
      if (isCorrection) {
        if (existingIdx !== -1) {
          nextCorrections[existingIdx] = {
            ...nextCorrections[existingIdx],
            to: value,
            handwritingNote:
              nextCorrections[existingIdx].handwritingNote ||
              party.aiHandwritingHint?.trim() ||
              undefined,
            updatedAt: new Date().toISOString(),
          };
        } else {
          nextCorrections.push({
            id: ruleId,
            category: "party",
            from: orig,
            to: value,
            handwritingNote: party.aiHandwritingHint?.trim() || undefined,
            updatedAt: new Date().toISOString(),
          });
        }
      }

      const nextGlossary: LearningGlossary = {
        ...glossary,
        knownParties: isNewWord
          ? [...glossary.knownParties, value]
          : glossary.knownParties,
        corrections: nextCorrections,
      };
      setGlossary(nextGlossary);

      showLearnedNotice(
        isCorrection
          ? `AI মনে রেখেছে: হাতের লেখা “${orig}” → “${value}” (লেখার ধরন বোঝা হচ্ছে...)`
          : `নতুন পার্টির নাম “${value}” শব্দকোষে যুক্ত হয়েছে`
      );

      if (isCorrection && activePage.imageUrl) {
        void analyzeHandwritingCorrection(
          activePage.imageUrl,
          ruleId,
          "party",
          orig,
          value,
          glossary.handwritingStyleNotes || []
        );
      }
    } else if (field === "itemNote") {
      const orig = (party.aiOriginalNote || "").trim();
      const isCorrection = Boolean(orig && orig !== value);
      const isNewWord = !glossary.knownNotes.includes(value);

      if (!isCorrection && !isNewWord) return;

      const existingIdx = glossary.corrections.findIndex(
        (c) => c.category === "note" && c.from === orig
      );
      if (
        isCorrection &&
        existingIdx !== -1 &&
        glossary.corrections[existingIdx].to === value &&
        !isNewWord
      ) {
        return;
      }

      const ruleId =
        existingIdx !== -1 ? glossary.corrections[existingIdx].id : createId("corr");

      const nextCorrections = [...glossary.corrections];
      if (isCorrection) {
        if (existingIdx !== -1) {
          nextCorrections[existingIdx] = {
            ...nextCorrections[existingIdx],
            to: value,
            handwritingNote:
              nextCorrections[existingIdx].handwritingNote ||
              party.aiHandwritingHint?.trim() ||
              undefined,
            updatedAt: new Date().toISOString(),
          };
        } else {
          nextCorrections.push({
            id: ruleId,
            category: "note",
            from: orig,
            to: value,
            handwritingNote: party.aiHandwritingHint?.trim() || undefined,
            updatedAt: new Date().toISOString(),
          });
        }
      }

      const nextGlossary: LearningGlossary = {
        ...glossary,
        knownNotes: isNewWord
          ? [...glossary.knownNotes, value]
          : glossary.knownNotes,
        corrections: nextCorrections,
      };
      setGlossary(nextGlossary);

      showLearnedNotice(
        isCorrection
          ? `AI মনে রেখেছে: বিবরণ “${orig}” → “${value}” (লেখার ধরন বোঝা হচ্ছে...)`
          : `নতুন বিবরণ “${value}” শব্দকোষে যুক্ত হয়েছে`
      );

      if (isCorrection && activePage.imageUrl) {
        void analyzeHandwritingCorrection(
          activePage.imageUrl,
          ruleId,
          "note",
          orig,
          value,
          glossary.handwritingStyleNotes || []
        );
      }
    } else if (field === "serialNumber") {
      const orig = (party.aiOriginalSerial || "").trim();
      if (!orig || orig === value) return;

      updateActivePage((p) => ({
        ...p,
        parties: p.parties.map((pt) =>
          pt.id === partyId ? { ...pt, aiOriginalSerial: value } : pt
        ),
      }));

      showLearnedNotice(`AI সংখ্যা শিখেছে: সিরিয়াল “${orig}” → “${value}”`);

      if (activePage.imageUrl) {
        void analyzeHandwritingCorrection(
          activePage.imageUrl,
          createId("num"),
          "serial",
          orig,
          value,
          glossary.handwritingStyleNotes || []
        );
      }
    } else if (field === "quality") {
      const orig = (party.aiOriginalQuality || "").trim();
      const isCorrection = Boolean(orig && orig !== value);
      const isNewWord = !glossary.knownQualities.includes(value);
      if (!isCorrection && !isNewWord) return;

      const ruleId = createId("corr");
      if (isCorrection) {
        updateActivePage((p) => ({
          ...p,
          parties: p.parties.map((pt) =>
            pt.id === partyId ? { ...pt, aiOriginalQuality: value } : pt
          ),
        }));
      }

      const nextGlossary: LearningGlossary = {
        ...glossary,
        knownQualities: isNewWord
          ? [...glossary.knownQualities, value]
          : glossary.knownQualities,
        corrections: isCorrection
          ? [
              ...glossary.corrections,
              {
                id: ruleId,
                category: "quality",
                from: orig,
                to: value,
                updatedAt: new Date().toISOString(),
              },
            ]
          : glossary.corrections,
      };
      setGlossary(nextGlossary);
      showLearnedNotice(
        isCorrection
          ? `AI মনে রেখেছে: কোয়ালিটি “${orig}” → “${value}”`
          : `কোয়ালিটি “${value}” শব্দকোষে যুক্ত হয়েছে`
      );
      if (isCorrection && activePage.imageUrl) {
        void analyzeHandwritingCorrection(
          activePage.imageUrl,
          ruleId,
          "quality",
          orig,
          value,
          glossary.handwritingStyleNotes || []
        );
      }
    }
  };

  const handleLearnRowField = (
    partyId: string,
    colorId: string,
    rowId: string,
    field: "meter" | "cutPiece" | "yards",
    committedValue: number | null
  ) => {
    const party = activePage.parties.find((p) => p.id === partyId);
    const color = party?.colors.find((c) => c.id === colorId);
    const row = color?.rows.find((r) => r.id === rowId);
    if (!row) return;

    const origField =
      field === "meter"
        ? "aiOriginalMeter"
        : field === "cutPiece"
        ? "aiOriginalCutPiece"
        : "aiOriginalYards";
    const origVal = row[origField];
    if (origVal === undefined || origVal === null) return;
    if (committedValue === null || committedValue === undefined) return;
    if (origVal === committedValue) return;

    const fromText = String(origVal);
    const toText = String(committedValue);

    updateActivePage((p) => ({
      ...p,
      parties: p.parties.map((pt) =>
        pt.id === partyId
          ? {
              ...pt,
              colors: pt.colors.map((c) =>
                c.id === colorId
                  ? {
                      ...c,
                      rows: c.rows.map((r) =>
                        r.id === rowId ? { ...r, [origField]: committedValue } : r
                      ),
                    }
                  : c
              ),
            }
          : pt
      ),
    }));

    const labelBn =
      field === "meter" ? "মিটার" : field === "cutPiece" ? "কাট পিছ" : "গজ";
    showLearnedNotice(`AI সংখ্যা শিখেছে: ${labelBn} “${fromText}” → “${toText}”`);

    if (activePage.imageUrl) {
      void analyzeHandwritingCorrection(
        activePage.imageUrl,
        createId("num"),
        field,
        fromText,
        toText,
        glossary.handwritingStyleNotes || []
      );
    }
  };

  const handleLearnColorName = (partyId: string, colorId: string) => {
    const party = activePage.parties.find((p) => p.id === partyId);
    const color = party?.colors.find((c) => c.id === colorId);
    if (!color) return;

    const value = color.colorName.trim();
    if (!value) return;

    const orig = (color.aiOriginalColor || "").trim();
    const isCorrection = Boolean(orig && orig !== value);
    const isNewWord = !glossary.knownColors.includes(value);

    if (!isCorrection && !isNewWord) return;

    const existingIdx = glossary.corrections.findIndex(
      (c) => c.category === "color" && c.from === orig
    );
    if (
      isCorrection &&
      existingIdx !== -1 &&
      glossary.corrections[existingIdx].to === value &&
      !isNewWord
    ) {
      return;
    }

    const ruleId =
      existingIdx !== -1 ? glossary.corrections[existingIdx].id : createId("corr");

    const nextCorrections = [...glossary.corrections];
    if (isCorrection) {
      if (existingIdx !== -1) {
        nextCorrections[existingIdx] = {
          ...nextCorrections[existingIdx],
          to: value,
          handwritingNote:
            nextCorrections[existingIdx].handwritingNote ||
            color.aiHandwritingHint?.trim() ||
            undefined,
          updatedAt: new Date().toISOString(),
        };
      } else {
        nextCorrections.push({
          id: ruleId,
          category: "color",
          from: orig,
          to: value,
          handwritingNote: color.aiHandwritingHint?.trim() || undefined,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    const nextGlossary: LearningGlossary = {
      ...glossary,
      knownColors: isNewWord
        ? [...glossary.knownColors, value]
        : glossary.knownColors,
      corrections: nextCorrections,
    };
    setGlossary(nextGlossary);

    showLearnedNotice(
      isCorrection
        ? `AI মনে রেখেছে: কালার “${orig}” → “${value}” (লেখার ধরন বোঝা হচ্ছে...)`
        : `নতুন কালার “${value}” শব্দকোষে যুক্ত হয়েছে`
    );

    if (isCorrection && activePage.imageUrl) {
      void analyzeHandwritingCorrection(
        activePage.imageUrl,
        ruleId,
        "color",
        orig,
        value,
        glossary.handwritingStyleNotes || []
      );
    }
  };

  const handleChangeDate = (nextDate: string) => {
    updateActivePage((p) => ({ ...p, date: toEnglishDigits(nextDate) }));
  };

  const handleAddParty = () => {
    const newParty: LedgerParty = {
      id: createId("party"),
      partyName: "নতুন পার্টি",
      itemNote: "",
      serialNumber: "",
      quality: "",
      colors: [
        {
          id: createId("color"),
          colorName: "নতুন কালার",
          rows: [{ id: createId("row"), meter: null, cutPiece: null, yards: 0 }],
        },
      ],
    };
    updateActivePage((p) => ({
      ...p,
      parties: [...p.parties, newParty],
    }));
  };

  const handleUpdatePartyField = (
    partyId: string,
    field: "partyName" | "itemNote" | "serialNumber" | "quality",
    value: string
  ) => {
    updateActivePage((p) => ({
      ...p,
      parties: p.parties.map((party) => {
        if (party.id !== partyId) return party;
        if (field === "serialNumber") {
          return {
            ...party,
            serialNumber: formatCleanSerial(value),
            serialAutoFilled: false,
          };
        }
        if (field === "quality") {
          return {
            ...party,
            quality: toEnglishDigits(value),
          };
        }
        return { ...party, [field]: value };
      }),
    }));
  };

  const handleDeleteParty = (partyId: string) => {
    updateActivePage((p) => ({
      ...p,
      parties: p.parties.filter((party) => party.id !== partyId),
    }));
  };

  const handleAddColor = (partyId: string) => {
    updateActivePage((p) => ({
      ...p,
      parties: p.parties.map((party) =>
        party.id === partyId
          ? {
              ...party,
              colors: [
                ...party.colors,
                {
                  id: createId("color"),
                  colorName: "নতুন কালার",
                  rows: [
                    {
                      id: createId("row"),
                      meter: null,
                      cutPiece: null,
                      yards: 0,
                    },
                  ],
                },
              ],
            }
          : party
      ),
    }));
  };

  const handleUpdateColorName = (
    partyId: string,
    colorId: string,
    colorName: string
  ) => {
    updateActivePage((p) => ({
      ...p,
      parties: p.parties.map((party) =>
        party.id === partyId
          ? {
              ...party,
              colors: party.colors.map((c) =>
                c.id === colorId ? { ...c, colorName } : c
              ),
            }
          : party
      ),
    }));
  };

  const handleUpdateColorMeta = (
    partyId: string,
    colorId: string,
    field: "partyName" | "serialNumber",
    value: string
  ) => {
    const nextVal =
      field === "serialNumber" ? formatCleanSerial(value) : value;
    updateActivePage((p) => ({
      ...p,
      parties: p.parties.map((party) =>
        party.id === partyId
          ? {
              ...party,
              colors: party.colors.map((c) =>
                c.id === colorId ? { ...c, [field]: nextVal } : c
              ),
            }
          : party
      ),
    }));
  };

  const handleDeleteColor = (partyId: string, colorId: string) => {
    updateActivePage((p) => ({
      ...p,
      parties: p.parties.map((party) =>
        party.id === partyId
          ? {
              ...party,
              colors: party.colors.filter((c) => c.id !== colorId),
            }
          : party
      ),
    }));
  };

  const handleAddRow = (partyId: string, colorId: string) => {
    updateActivePage((p) => ({
      ...p,
      parties: p.parties.map((party) =>
        party.id === partyId
          ? {
              ...party,
              colors: party.colors.map((c) =>
                c.id === colorId
                  ? {
                      ...c,
                      rows: [
                        ...c.rows,
                        {
                          id: createId("row"),
                          meter: null,
                          cutPiece: null,
                          yards: 0,
                        },
                      ],
                    }
                  : c
              ),
            }
          : party
      ),
    }));
  };

  const handleUpdateRow = (
    partyId: string,
    colorId: string,
    rowId: string,
    field: "meter" | "cutPiece" | "yards" | "uncertain",
    value: number | null | boolean
  ) => {
    updateActivePage((p) => ({
      ...p,
      parties: p.parties.map((party) =>
        party.id === partyId
          ? {
              ...party,
              colors: party.colors.map((c) =>
                c.id === colorId
                  ? {
                      ...c,
                      rows: c.rows.map((r) =>
                        r.id === rowId ? { ...r, [field]: value } : r
                      ),
                    }
                  : c
              ),
            }
          : party
      ),
    }));
  };

  const handleDeleteRow = (
    partyId: string,
    colorId: string,
    rowId: string
  ) => {
    updateActivePage((p) => ({
      ...p,
      parties: p.parties.map((party) =>
        party.id === partyId
          ? {
              ...party,
              colors: party.colors.map((c) =>
                c.id === colorId
                  ? { ...c, rows: c.rows.filter((r) => r.id !== rowId) }
                  : c
              ),
            }
          : party
      ),
    }));
  };

  const buildLedgerTrainingJson = useCallback((page: LedgerPage) => {
    const corrections: Array<{
      field: string;
      party: string;
      color?: string;
      aiRead: string | number | null;
      corrected: string | number | null;
    }> = [];

    const parties = page.parties.map((p) => {
      if (
        p.aiOriginalParty !== undefined &&
        p.aiOriginalParty.trim() !== p.partyName.trim()
      ) {
        corrections.push({
          field: "partyName",
          party: p.partyName,
          aiRead: p.aiOriginalParty,
          corrected: p.partyName,
        });
      }
      if (
        p.aiOriginalSerial !== undefined &&
        p.aiOriginalSerial.trim() !== p.serialNumber.trim()
      ) {
        corrections.push({
          field: "serialNumber",
          party: p.partyName,
          aiRead: p.aiOriginalSerial,
          corrected: p.serialNumber,
        });
      }
      if (
        p.aiOriginalQuality !== undefined &&
        p.aiOriginalQuality.trim() !== p.quality.trim()
      ) {
        corrections.push({
          field: "quality",
          party: p.partyName,
          aiRead: p.aiOriginalQuality,
          corrected: p.quality,
        });
      }
      const noteVal = p.itemNote || "";
      if (
        p.aiOriginalNote !== undefined &&
        p.aiOriginalNote.trim() !== noteVal.trim()
      ) {
        corrections.push({
          field: "itemNote",
          party: p.partyName,
          aiRead: p.aiOriginalNote,
          corrected: noteVal,
        });
      }

      const colors = p.colors.map((c) => {
        if (
          c.aiOriginalColor !== undefined &&
          c.aiOriginalColor.trim() !== c.colorName.trim()
        ) {
          corrections.push({
            field: "colorName",
            party: p.partyName,
            color: c.colorName,
            aiRead: c.aiOriginalColor,
            corrected: c.colorName,
          });
        }

        const rows = c.rows.map((r) => {
          if (r.aiOriginalMeter !== undefined && r.aiOriginalMeter !== r.meter) {
            corrections.push({
              field: "meter",
              party: p.partyName,
              color: c.colorName,
              aiRead: r.aiOriginalMeter,
              corrected: r.meter,
            });
          }
          if (
            r.aiOriginalCutPiece !== undefined &&
            r.aiOriginalCutPiece !== r.cutPiece
          ) {
            corrections.push({
              field: "cutPiece",
              party: p.partyName,
              color: c.colorName,
              aiRead: r.aiOriginalCutPiece,
              corrected: r.cutPiece,
            });
          }
          if (r.aiOriginalYards !== undefined && r.aiOriginalYards !== r.yards) {
            corrections.push({
              field: "yards",
              party: p.partyName,
              color: c.colorName,
              aiRead: r.aiOriginalYards,
              corrected: r.yards,
            });
          }
          return {
            meter: r.meter,
            cutPiece: r.cutPiece,
            yards: r.yards,
          };
        });

        return {
          colorName: c.colorName,
          ...(c.partyName !== undefined ? { partyName: c.partyName } : {}),
          ...(c.serialNumber !== undefined
            ? { serialNumber: c.serialNumber }
            : {}),
          rows,
        };
      });

      return {
        partyName: p.partyName,
        itemNote: p.itemNote,
        serialNumber: p.serialNumber,
        quality: p.quality,
        colors,
      };
    });

    return {
      date: page.date,
      title: page.title,
      ...(corrections.length > 0 ? { corrections } : {}),
      parties,
    };
  }, []);

  const handleCopyPageJson = async () => {
    const jsonText = JSON.stringify(buildLedgerTrainingJson(activePage), null, 2);
    try {
      await navigator.clipboard.writeText(jsonText);
      setJsonCopied(true);
      setTimeout(() => setJsonCopied(false), 2200);
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = jsonText;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        setJsonCopied(true);
        setTimeout(() => setJsonCopied(false), 2200);
      } catch {
        setJsonCopied(false);
      }
    }
  };

  const handleTrainCurrentPageToAi = async () => {
    if (isTrainingBrain || activePage.parties.length === 0) return;
    setIsTrainingBrain(true);
    setScanError(null);
    setSaveSuccessMsg(null);
    try {
      const payloadJson = buildLedgerTrainingJson(activePage);
      const groundTruthText = JSON.stringify(payloadJson, null, 2);
      const partySummary = activePage.parties
        .map((p) => p.partyName.trim())
        .filter(Boolean)
        .slice(0, 2)
        .join(", ");
      const label = [activePage.date || "তারিখবিহীন", partySummary || activePage.title]
        .filter(Boolean)
        .join(" · ");

      let compactOriginalBase64: string | undefined;
      let originalImageBase64: string | undefined;
      if (activePage.imageUrl && activePage.imageUrl.startsWith("data:image/")) {
        originalImageBase64 = activePage.imageUrl;
        compactOriginalBase64 = await getCompactReferenceImage(activePage.imageUrl);
      }

      const res = await fetch("/api/train-ai-brain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label,
          originalImageBase64,
          compactOriginalBase64,
          groundTruthText,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        extractedRules?: string[];
        styleNote?: string;
        aiAnalyzed?: boolean;
        savedWithImage?: boolean;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "AI ব্রেইনে সেভ করা যায়নি।");
      }

      if (data.styleNote) {
        handleAddStyleNote(data.styleNote);
      }
      if (Array.isArray(data.extractedRules)) {
        data.extractedRules.slice(0, 5).forEach((rule) => handleAddStyleNote(rule));
      }

      setBrainTrainedPageId(activePage.id);
      setMemoryVersion((v) => v + 1);
      const ruleCount = Array.isArray(data.extractedRules)
        ? data.extractedRules.length
        : 0;
      const imgStatus = data.savedWithImage ? "ছবিসহ " : "";
      setSaveSuccessMsg(
        `${imgStatus}AI ব্রেইনে সেভ ও শেখানো হয়েছে (${formatPlainNumber(ruleCount, digitMode)}টি নিয়ম)। শব্দকোষ ট্যাবে ছবিসহ সব বিস্তারিত দেখতে পাবেন।`
      );
    } catch (err: unknown) {
      setScanError(
        err instanceof Error ? err.message : "AI ব্রেইনে পাঠানো যায়নি।"
      );
    } finally {
      setIsTrainingBrain(false);
    }
  };

  const handleCopySummary = async () => {
    const text = buildSummaryText(activePage, digitMode);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadCsv = () => {
    const csv = buildCsvContent(activePage);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `khata-hisab-${activePage.date || "ledger"}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleAnalyzeUploadedImage = async (
    dataUrl: string,
    fileName: string
  ) => {
    setIsScanning(true);
    setScanError(null);
    setSaveSuccessMsg(null);
    try {
      const response = await fetch("/api/analyze-ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: dataUrl, glossary }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "ছবি পড়তে সমস্যা হয়েছে।");
      }
      const cleanName = fileName.replace(/\.[^.]+$/, "");
      const cleanAnalyzedDate = normalizeDateDigits(result.date || "");
      const rawPage = normalizeAnalyzedLedger(
        result as AnalyzedLedgerResponse,
        dataUrl,
        cleanAnalyzedDate ? `খাতা · ${cleanAnalyzedDate}` : cleanName || "নতুন খাতা"
      );
      const newPage = applyCarryForwardSerialsToPage(
        applyLearnedCorrections(rawPage, glossary),
        sheetRecords,
        pages
      );
      if (rawPage.handwritingProfile?.trim()) {
        const profile = rawPage.handwritingProfile.trim();
        setGlossary((prev) => ({
          ...prev,
          handwritingStyleNotes: (prev.handwritingStyleNotes || []).includes(profile)
            ? prev.handwritingStyleNotes
            : [...(prev.handwritingStyleNotes || []), profile].slice(-20),
        }));
      }
      setPages((prev) => [newPage, ...prev]);
      setActivePageId(newPage.id);
      setActiveView("workspace");
      setMobilePane("ledger");
      setUploadOpen(false);
    } catch (err: unknown) {
      setScanError(
        err instanceof Error ? err.message : "ছবি বিশ্লেষণ করতে সমস্যা হয়েছে।"
      );
    } finally {
      setIsScanning(false);
    }
  };

  const handleRescanActivePage = async () => {
    if (!activePage.imageUrl) return;
    setIsScanning(true);
    setScanError(null);
    setSaveSuccessMsg(null);
    try {
      const payload = activePage.imageUrl.startsWith("/assets/aistudio/")
        ? { sampleAssetPath: activePage.imageUrl, glossary }
        : { imageBase64: activePage.imageUrl, glossary };

      const response = await fetch("/api/analyze-ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "ছবি পড়তে সমস্যা হয়েছে।");
      }
      const rawNormalized = normalizeAnalyzedLedger(
        result as AnalyzedLedgerResponse,
        activePage.imageUrl,
        activePage.title
      );
      const normalized = applyCarryForwardSerialsToPage(
        applyLearnedCorrections(rawNormalized, glossary),
        sheetRecords,
        pages
      );
      if (rawNormalized.handwritingProfile?.trim()) {
        const profile = rawNormalized.handwritingProfile.trim();
        setGlossary((prev) => ({
          ...prev,
          handwritingStyleNotes: (prev.handwritingStyleNotes || []).includes(profile)
            ? prev.handwritingStyleNotes
            : [...(prev.handwritingStyleNotes || []), profile].slice(-20),
        }));
      }
      updateActivePage((p) => ({
        ...p,
        date: normalized.date || p.date,
        handwritingProfile: normalized.handwritingProfile || p.handwritingProfile,
        parties: normalized.parties,
      }));
    } catch (err: unknown) {
      setScanError(
        err instanceof Error ? err.message : "পুনরায় স্ক্যান করা যায়নি।"
      );
    } finally {
      setIsScanning(false);
    }
  };

  const ensureSheetReady = async (): Promise<{
    accessToken: string;
    sheetId: string;
    sheetUrl: string;
  }> => {
    if (!user) {
      throw new UnauthorizedWorkspaceError();
    }

    let activeToken = token;
    let activeUid = user.uid;

    if (!activeToken) {
      const res = await reconnectGoogleSheet(user.email, forceConsentNextLogin);
      setForceConsentNextLogin(false);
      setUser(res.user);
      setExistingEmail(res.user.email);
      setToken(res.accessToken);
      activeToken = res.accessToken;
      activeUid = res.user.uid;
    }

    let savedSheetId = spreadsheetId;
    if (!savedSheetId) {
      try {
        savedSheetId = localStorage.getItem(getUserSheetStorageKey(activeUid));
      } catch {
        savedSheetId = null;
      }
    }
    const sheet = await findOrCreateLedgerSpreadsheet(activeToken, savedSheetId);
    setSpreadsheetId(sheet.spreadsheetId);
    setSpreadsheetUrl(sheet.spreadsheetUrl);
    try {
      localStorage.setItem(getUserSheetStorageKey(activeUid), sheet.spreadsheetId);
    } catch {
      // Ignore
    }
    return {
      accessToken: activeToken,
      sheetId: sheet.spreadsheetId,
      sheetUrl: sheet.spreadsheetUrl,
    };
  };

  const handleConfirmSaveToSheet = async () => {
    if (!user) {
      setConfirmSaveOpen(false);
      setNeedsAuth(true);
      return;
    }

    setIsSavingToSheet(true);
    setSheetError(null);
    setSaveSuccessMsg(null);

    try {
      const { accessToken, sheetId } = await ensureSheetReady();

      const updatedGlossary = collectPendingCorrections(activePage, glossary);
      setGlossary(updatedGlossary);

      const addedCount = await appendLedgerPageToSheet(
        accessToken,
        sheetId,
        activePage
      );
      await syncCorrectionsToSheet(accessToken, sheetId, updatedGlossary);

      const refreshed = await fetchLedgerRecordsFromSheet(accessToken, sheetId);
      setSheetRecords(refreshed);

      const savedIso = new Date().toISOString();
      updateActivePage((p) => ({
        ...p,
        savedToSheetAt: savedIso,
        parties: p.parties.map((party) => ({
          ...party,
          aiOriginalParty: party.partyName,
          aiOriginalNote: party.itemNote,
          colors: party.colors.map((c) => ({
            ...c,
            aiOriginalColor: c.colorName,
          })),
        })),
      }));

      setConfirmSaveOpen(false);
      setSaveSuccessMsg(
        `সফলভাবে ${formatPlainNumber(addedCount, digitMode)}টি কালারের হিসাব Google Sheet-এ সেভ হয়েছে।`
      );
    } catch (err) {
      setConfirmSaveOpen(false);
      setSheetError(handleWorkspaceError(err));
    } finally {
      setIsSavingToSheet(false);
    }
  };

  const handleRequestSyncGlossaryOnly = () => {
    const merged = collectPendingCorrections(activePage, glossary);
    setGlossary(merged);
    setPendingAction({
      type: "sync_glossary",
      glossaryToSave: merged,
    });
  };

  const handleRequestDeleteRecords = (
    recordsToDelete: SheetLedgerRecord[],
    summaryLabel: string
  ) => {
    setPendingAction({
      type: "delete_records",
      records: recordsToDelete,
      summaryLabel,
    });
  };

  const handleRequestDeleteCurrentPageFromSheet = () => {
    setPendingAction({
      type: "delete_page",
      pageId: activePage.id,
      pageTitle: activePage.title,
    });
  };

  const handleRequestUpgradeSheet = () => {
    setPendingAction({ type: "upgrade_sheet" });
  };

  const handleExecutePendingAction = async () => {
    if (!pendingAction) return;
    setIsProcessingAction(true);
    setSheetError(null);
    setSaveSuccessMsg(null);

    try {
      const { accessToken, sheetId } = await ensureSheetReady();

      if (pendingAction.type === "sync_glossary") {
        await syncCorrectionsToSheet(
          accessToken,
          sheetId,
          pendingAction.glossaryToSave
        );
        setSaveSuccessMsg(
          `শুধুমাত্র শব্দকোষ (${formatPlainNumber(
            pendingAction.glossaryToSave.corrections.length,
            digitMode
          )}টি সংশোধন ও ${formatPlainNumber(
            pendingAction.glossaryToSave.knownParties.length +
              pendingAction.glossaryToSave.knownColors.length,
            digitMode
          )}টি পরিচিত শব্দ) Google Sheet-এ সেভ হয়েছে।`
        );
      } else if (pendingAction.type === "upgrade_sheet") {
        const { updatedCount, carriedSerialCount } = await upgradeLedgerSheetRows(
          accessToken,
          sheetId
        );
        const refreshed = await fetchLedgerRecordsFromSheet(accessToken, sheetId);
        setSheetRecords(refreshed);
        setPages((prev) =>
          prev.map((p) =>
            applyCarryForwardSerialsToPage(cleanStoredPage(p), refreshed, prev)
          )
        );
        setSaveSuccessMsg(
          `Google Sheet-এর ${formatPlainNumber(updatedCount, digitMode)}টি সারি আপডেট হয়েছে (ইংরেজি সংখ্যা, L-মুক্ত সিরিয়াল, অটো-যোগ ফর্মুলা ও ${formatPlainNumber(carriedSerialCount, digitMode)}টি সিরিয়াল আগের তারিখ থেকে পূরণ)।`
        );
      } else if (pendingAction.type === "delete_records") {
        const deleted = await deleteSheetRowsByIndices(
          accessToken,
          sheetId,
          pendingAction.records.map((r) => r.rowIndex)
        );
        const refreshed = await fetchLedgerRecordsFromSheet(accessToken, sheetId);
        setSheetRecords(refreshed);
        setSaveSuccessMsg(
          `Google Sheet থেকে ${formatPlainNumber(deleted, digitMode)}টি সারি স্থায়ীভাবে মুছে ফেলা হয়েছে।`
        );
      } else if (pendingAction.type === "delete_page") {
        const deleted = await deleteSheetRowsByPageId(
          accessToken,
          sheetId,
          pendingAction.pageId
        );
        const refreshed = await fetchLedgerRecordsFromSheet(accessToken, sheetId);
        setSheetRecords(refreshed);
        updateActivePage((p) => ({ ...p, savedToSheetAt: undefined }));
        setSaveSuccessMsg(
          deleted > 0
            ? `এই খাতার ${formatPlainNumber(deleted, digitMode)}টি সারি Google Sheet থেকে মুছে ফেলা হয়েছে।`
            : "Google Sheet-এ এই খাতার কোনো সারি পাওয়া যায়নি।"
        );
      }

      setPendingAction(null);
    } catch (err) {
      setPendingAction(null);
      setSheetError(handleWorkspaceError(err));
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleRefreshSheet = async () => {
    if (!user) {
      setNeedsAuth(true);
      return;
    }
    if (!token) {
      await handleReconnectSheet();
      return;
    }
    await loadWorkspaceData(token, user.uid, spreadsheetId);
  };

  const handleAddGlossaryRule = (
    category: GlossaryCategory,
    from: string,
    to: string,
    handwritingNote?: string
  ) => {
    const existingIdx = glossary.corrections.findIndex(
      (c) => c.category === category && c.from.trim() === from.trim()
    );
    const ruleId =
      existingIdx !== -1 ? glossary.corrections[existingIdx].id : createId("corr");

    const nextCorrections = [...glossary.corrections];
    if (existingIdx !== -1) {
      nextCorrections[existingIdx] = {
        ...nextCorrections[existingIdx],
        to,
        handwritingNote:
          handwritingNote || nextCorrections[existingIdx].handwritingNote,
        updatedAt: new Date().toISOString(),
      };
    } else {
      nextCorrections.push({
        id: ruleId,
        category,
        from,
        to,
        handwritingNote: handwritingNote || undefined,
        updatedAt: new Date().toISOString(),
      });
    }

    const updated: LearningGlossary = {
      ...glossary,
      knownParties:
        category === "party" && !glossary.knownParties.includes(to)
          ? [...glossary.knownParties, to]
          : glossary.knownParties,
      knownColors:
        category === "color" && !glossary.knownColors.includes(to)
          ? [...glossary.knownColors, to]
          : glossary.knownColors,
      knownNotes:
        category === "note" && !glossary.knownNotes.includes(to)
          ? [...glossary.knownNotes, to]
          : glossary.knownNotes,
      knownQualities:
        category === "quality" && !glossary.knownQualities.includes(to)
          ? [...glossary.knownQualities, to]
          : glossary.knownQualities,
      corrections: nextCorrections,
    };
    setGlossary(updated);
    showLearnedNotice(`শব্দকোষে যুক্ত হয়েছে: “${from}” → “${to}”`);

    if (!handwritingNote && activePage.imageUrl) {
      void analyzeHandwritingCorrection(
        activePage.imageUrl,
        ruleId,
        category,
        from,
        to,
        glossary.handwritingStyleNotes || []
      );
    }
  };

  const handleAddStyleNote = (note: string) => {
    const cleaned = note.trim();
    if (!cleaned) return;
    setGlossary((prev) => ({
      ...prev,
      handwritingStyleNotes: (prev.handwritingStyleNotes || []).includes(cleaned)
        ? prev.handwritingStyleNotes
        : [...(prev.handwritingStyleNotes || []), cleaned],
    }));
    showLearnedNotice("হাতের লেখার ধরন শব্দকোষে যুক্ত হয়েছে");
  };

  const handleRemoveStyleNote = (note: string) => {
    setGlossary((prev) => ({
      ...prev,
      handwritingStyleNotes: (prev.handwritingStyleNotes || []).filter(
        (n) => n !== note
      ),
    }));
  };

  const handleDeleteGlossaryRule = (ruleId: string) => {
    setGlossary((prev) => ({
      ...prev,
      corrections: prev.corrections.filter((r) => r.id !== ruleId),
    }));
  };

  const handleAddKnownWord = (category: GlossaryCategory, word: string) => {
    setGlossary((prev) => {
      const addUnique = (arr: string[]) =>
        arr.includes(word) ? arr : [...arr, word];
      return {
        ...prev,
        knownParties:
          category === "party" ? addUnique(prev.knownParties) : prev.knownParties,
        knownColors:
          category === "color" ? addUnique(prev.knownColors) : prev.knownColors,
        knownNotes:
          category === "note" ? addUnique(prev.knownNotes) : prev.knownNotes,
        knownQualities:
          category === "quality"
            ? addUnique(prev.knownQualities)
            : prev.knownQualities,
      };
    });
    showLearnedNotice(`“${word}” শব্দভাণ্ডারে যোগ করা হয়েছে`);
  };

  const handleRemoveKnownWord = (category: GlossaryCategory, word: string) => {
    setGlossary((prev) => ({
      ...prev,
      knownParties:
        category === "party"
          ? prev.knownParties.filter((w) => w !== word)
          : prev.knownParties,
      knownColors:
        category === "color"
          ? prev.knownColors.filter((w) => w !== word)
          : prev.knownColors,
      knownNotes:
        category === "note"
          ? prev.knownNotes.filter((w) => w !== word)
          : prev.knownNotes,
      knownQualities:
        category === "quality"
          ? prev.knownQualities.filter((w) => w !== word)
          : prev.knownQualities,
    }));
  };

  const handleCreateBlankPage = () => {
    const blank: LedgerPage = {
      id: createId("page"),
      title: `নতুন হিসাব · ${pages.length + 1}`,
      date: "",
      imageUrl: null,
      createdAt: new Date().toISOString(),
      parties: [
        {
          id: createId("party"),
          partyName: "পার্টির নাম",
          itemNote: "",
          serialNumber: "",
          quality: "",
          colors: [
            {
              id: createId("color"),
              colorName: "কালার",
              rows: [{ id: createId("row"), meter: null, cutPiece: null, yards: 0 }],
            },
          ],
        },
      ],
    };
    setPages((prev) => [blank, ...prev]);
    setActivePageId(blank.id);
    setActiveView("workspace");
  };

  const handleDeletePage = (pageId: string) => {
    setPages((prev) => {
      const filtered = prev.filter((p) => p.id !== pageId);
      if (filtered.length === 0) return [SAMPLE_LEDGER_PAGE];
      if (activePageId === pageId) {
        setActivePageId(filtered[0].id);
      }
      return filtered;
    });
  };

  const handleResetSample = () => {
    setPages((prev) => {
      const withoutSample = prev.filter((p) => p.id !== SAMPLE_LEDGER_PAGE.id);
      return [SAMPLE_LEDGER_PAGE, ...withoutSample];
    });
    setActivePageId(SAMPLE_LEDGER_PAGE.id);
    setActiveView("workspace");
  };

  const filteredParties = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activePage.parties;
    return activePage.parties.filter((party) => {
      if (party.partyName.toLowerCase().includes(q)) return true;
      if (party.itemNote?.toLowerCase().includes(q)) return true;
      if (party.serialNumber.toLowerCase().includes(q)) return true;
      if (party.quality.toLowerCase().includes(q)) return true;
      return party.colors.some((c) => c.colorName.toLowerCase().includes(q));
    });
  }, [activePage.parties, searchQuery]);

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-7 h-7 text-teal-700 animate-spin" aria-hidden="true" />
        <p className="text-sm text-slate-600">অ্যাকাউন্ট যাচাই করা হচ্ছে...</p>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <ConnectGoogleScreen
        onSignIn={handleLogin}
        isSigningIn={isLoggingIn}
        notice={authNotice}
        existingEmail={existingEmail}
      />
    );
  }

  const pendingCorrectionCount = countNewCorrections(activePage, glossary);

  const actionModalProps = (() => {
    if (!pendingAction) return null;
    if (pendingAction.type === "upgrade_sheet") {
      return {
        variant: "primary" as const,
        title: "১-ক্লিকে পুরো Google Sheet আপডেট করুন",
        description:
          "Google Sheet-এর পুরনো সব সারির সিরিয়াল থেকে “L-” বাদ যাবে, সব সংখ্যা ইংরেজিতে (0-9) রূপান্তর হবে, ফাঁকা সিরিয়াল আগের তারিখ থেকে পূরণ হবে এবং বান্ডিল এডিট করলে মোট গজ ও বান্ডিল সংখ্যা অটোমেটিক যোগ হওয়ার লাইভ ফর্মুলা বসে যাবে।",
        details: [
          {
            label: "মোট সারি",
            value: `${formatPlainNumber(sheetRecords.length, digitMode)} টি`,
          },
        ],
        confirmLabel: "এখনই শিট আপডেট করুন",
      };
    }
    if (pendingAction.type === "sync_glossary") {
      return {
        variant: "primary" as const,
        title: "শুধু শব্দকোষ Google Sheet-এ সেভ করুন",
        description:
          "হিসাবের কোনো সারি আপলোড না করে শুধুমাত্র আপনার শেখানো বাংলা নাম, কালার ও সংশোধন নিয়ম Google Sheet-এর “শব্দকোষ” ট্যাবে সংরক্ষণ করা হবে।",
        details: [
          {
            label: "ভুল → সঠিক নিয়ম",
            value: `${formatPlainNumber(pendingAction.glossaryToSave.corrections.length, digitMode)} টি`,
          },
          {
            label: "জানা পার্টি ও কালার",
            value: `${formatPlainNumber(
              pendingAction.glossaryToSave.knownParties.length +
                pendingAction.glossaryToSave.knownColors.length,
              digitMode
            )} টি`,
          },
        ],
        confirmLabel: "শব্দকোষ সেভ করুন",
      };
    }
    if (pendingAction.type === "delete_records") {
      return {
        variant: "danger" as const,
        title: "Google Sheet থেকে মুছে ফেলা নিশ্চিত করুন",
        description:
          "নিচের হিসাবটি সরাসরি আপনার Google Sheet থেকে স্থায়ীভাবে মুছে ফেলা হবে। এটি পরে ফিরিয়ে আনা যাবে না।",
        details: [
          { label: "এন্ট্রি", value: pendingAction.summaryLabel },
          {
            label: "মুছে যাবে",
            value: `${formatPlainNumber(pendingAction.records.length, digitMode)} টি সারি`,
          },
        ],
        confirmLabel: "হ্যাঁ, শিট থেকে মুছে ফেলুন",
      };
    }
    return {
      variant: "danger" as const,
      title: "আপলোড করা খাতা শিট থেকে মুছুন",
      description:
        "এই খাতার সব হিসাব আপনার Google Sheet-এর “হিসাব” ট্যাব থেকে স্থায়ীভাবে মুছে ফেলা হবে।",
      details: [{ label: "খাতা", value: pendingAction.pageTitle }],
      confirmLabel: "হ্যাঁ, শিট থেকে মুছে ফেলুন",
    };
  })();

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 overflow-x-hidden">
      <TopBar
        activeView={activeView}
        onChangeView={setActiveView}
        onOpenUpload={() => {
          setScanError(null);
          setUploadOpen(true);
        }}
      />

      <main className="flex-1 w-full min-w-0 max-w-[1440px] mx-auto px-3.5 sm:px-6 py-4 sm:py-5 pb-24 md:pb-8 space-y-5">
        {/* Account & Google Sheet Connection Strip — Clean mobile card + desktop row */}
        <div className="no-print bg-white sm:bg-transparent border border-slate-200 sm:border-0 sm:border-b sm:rounded-none rounded-xl px-3.5 py-2.5 sm:px-0 sm:py-0 sm:pb-3 text-xs text-slate-600 space-y-2 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:gap-3">
          <div className="flex items-center justify-between gap-2 min-w-0 sm:justify-start">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  token ? "bg-emerald-500" : "bg-amber-500"
                }`}
                aria-hidden="true"
              />
              <span className="font-semibold text-slate-800 truncate">
                {user?.email || user?.displayName || "Google অ্যাকাউন্ট"}
              </span>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="sm:hidden min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg shrink-0 cursor-pointer"
            >
              <LogOut className="w-3 h-3" aria-hidden="true" />
              <span>সাইন আউট</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 sm:gap-3">
            <div className="flex items-center gap-2 min-w-0">
              {spreadsheetUrl ? (
                <a
                  href={spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-teal-800 hover:underline font-medium truncate"
                >
                  <span className="truncate">{SPREADSHEET_TITLE}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                </a>
              ) : (
                <span className="truncate text-slate-600">
                  {isLoadingSheet ? "Google Sheet সংযুক্ত হচ্ছে..." : SPREADSHEET_TITLE}
                </span>
              )}

              {!token && (
                <button
                  type="button"
                  onClick={handleReconnectSheet}
                  disabled={isLoggingIn}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <span>{isLoggingIn ? "সংযুক্ত হচ্ছে..." : "Sheet সংযুক্ত করুন"}</span>
                </button>
              )}
            </div>

            <div className="hidden sm:flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setActiveView("glossary")}
                className="inline-flex items-center gap-1 text-slate-600 hover:text-teal-800 cursor-pointer"
              >
                <BookOpen className="w-3 h-3" aria-hidden="true" />
                <span>শব্দকোষ ({formatPlainNumber(glossary.corrections.length, digitMode)})</span>
              </button>

              <span aria-hidden="true" className="text-slate-300">·</span>

              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>অন্য মেইল / সাইন আউট</span>
              </button>
            </div>
          </div>
        </div>

        {(scanError || sheetError) && !uploadOpen && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-center justify-between gap-3 text-xs text-red-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{scanError || sheetError}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setScanError(null);
                setSheetError(null);
              }}
              className="text-red-700 hover:underline font-medium shrink-0 cursor-pointer"
            >
              বন্ধ করুন
            </button>
          </div>
        )}

        {saveSuccessMsg && (
          <div className="no-print p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-900">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden="true" />
              <span>{saveSuccessMsg}</span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setActiveView("sheets")}
                className="font-semibold text-emerald-800 hover:underline cursor-pointer"
              >
                গুগল শিট সার্চে দেখুন
              </button>
              <button
                type="button"
                onClick={() => setSaveSuccessMsg(null)}
                className="text-emerald-700 hover:underline cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        )}

        {activeView === "grey" ? (
          <GreyEntryView
            accessToken={token}
            spreadsheetUrl={spreadsheetUrl}
            savedGreyRows={savedGreyRows}
            draftPage={greyDraftPage}
            isLoadingGreySheet={isLoadingGreySheet}
            greySheetError={greySheetError}
            greySuccessMsg={greySuccessMsg}
            onUpdateDraftPage={setGreyDraftPage}
            onReconnectDrive={handleReconnectSheet}
            onClearMessages={() => {
              setGreySheetError(null);
              setGreySuccessMsg(null);
            }}
            onRefreshGreySheet={async () => {
              if (!user) {
                setNeedsAuth(true);
                return;
              }
              setIsLoadingGreySheet(true);
              setGreySheetError(null);
              try {
                const { accessToken, sheetId } = await ensureSheetReady();
                const [freshLedger, freshGrey, freshPrograms] = await Promise.all([
                  fetchLedgerRecordsFromSheet(accessToken, sheetId),
                  fetchGreyRowsFromSheet(accessToken, sheetId),
                  fetchProgramAssignmentsFromSheet(accessToken, sheetId),
                ]);
                setSheetRecords(freshLedger);
                setSavedGreyRows(freshGrey);
                setProgramAssignments(freshPrograms);
              } catch (err) {
                setGreySheetError(handleWorkspaceError(err));
              } finally {
                setIsLoadingGreySheet(false);
              }
            }}
            onUploadRowPhoto={async (row, file, mode, photoKind = "program") => {
              if (!user) {
                setNeedsAuth(true);
                throw new Error("ছবি আপলোড করতে আগে Google অ্যাকাউন্টে সাইন ইন করুন।");
              }
              try {
                const { accessToken, sheetId } = await ensureSheetReady();
                const isGreyPhoto = photoKind === "grey";
                const driveUrl = await uploadGreyPhotoToDrive(
                  accessToken,
                  file,
                  `${row.partyName || "grey"}-${row.serialNumber || "lot"}-${isGreyPhoto ? "grey" : "program"}`
                );
                if (mode === "sheet" && row.rowIndex) {
                  await updateGreyRowPhotoInSheet(
                    accessToken,
                    sheetId,
                    row.rowIndex,
                    driveUrl,
                    isGreyPhoto ? "M" : "L"
                  );
                  setSavedGreyRows((prev) =>
                    prev.map((r) =>
                      r.rowIndex === row.rowIndex
                        ? isGreyPhoto
                          ? { ...r, sheetImageUrl: driveUrl }
                          : { ...r, photoUrl: driveUrl }
                        : r
                    )
                  );
                  setGreySuccessMsg(
                    isGreyPhoto
                      ? "গ্রে-এর ছবি Google Drive ও শিটে সেভ হয়েছে।"
                      : "প্রোগ্রামের ছবি Google Drive ও শিটে সেভ হয়েছে।"
                  );
                }
                return driveUrl;
              } catch (err) {
                throw new Error(handleWorkspaceError(err));
              }
            }}
            onSaveDraftToSheet={async (draft) => {
              if (!user) {
                setNeedsAuth(true);
                return;
              }
              setGreySheetError(null);
              setGreySuccessMsg(null);
              try {
                const { accessToken, sheetId } = await ensureSheetReady();
                let uploadedSheetImageUrl: string | undefined =
                  draft.imageUrl &&
                  (draft.imageUrl.startsWith("http://") ||
                    draft.imageUrl.startsWith("https://"))
                    ? draft.imageUrl
                    : undefined;
                if (draft.imageUrl && draft.imageUrl.startsWith("data:")) {
                  try {
                    uploadedSheetImageUrl = await uploadGreyPhotoToDrive(
                      accessToken,
                      draft.imageUrl,
                      draft.title || "grey-sheet"
                    );
                  } catch {
                    // Do not block saving the grey table rows if page image upload fails
                    uploadedSheetImageUrl = undefined;
                  }
                }
                const preparedRows = await Promise.all(
                  draft.rows.map(async (r) => {
                    let rowPhotoUrl = r.photoUrl;
                    if (rowPhotoUrl && rowPhotoUrl.startsWith("data:")) {
                      rowPhotoUrl = await uploadGreyPhotoToDrive(
                        accessToken,
                        rowPhotoUrl,
                        `${r.partyName || "grey"}-${r.serialNumber || "program"}`
                      );
                    }
                    return {
                      ...r,
                      photoUrl: rowPhotoUrl,
                      sheetImageUrl: r.sheetImageUrl || uploadedSheetImageUrl,
                    };
                  })
                );
                const added = await appendGreyPageToSheet(accessToken, sheetId, {
                  ...draft,
                  rows: preparedRows,
                });
                const refreshed = await fetchGreyRowsFromSheet(accessToken, sheetId);
                setSavedGreyRows(refreshed);
                setGreyDraftPage(null);
                setGreySuccessMsg(
                  `সফলভাবে ${added}টি গ্রে এন্ট্রি Google Sheet-এর “গ্রে এন্ট্রি” ট্যাবে সেভ হয়েছে।`
                );
              } catch (err) {
                setGreySheetError(handleWorkspaceError(err));
              }
            }}
            onSaveEditedSheetRows={async (editedRows) => {
              if (!user) {
                setNeedsAuth(true);
                return;
              }
              setGreySheetError(null);
              setGreySuccessMsg(null);
              try {
                const { accessToken, sheetId } = await ensureSheetReady();
                const preparedRows = await Promise.all(
                  editedRows.map(async (r) => {
                    if (r.photoUrl && r.photoUrl.startsWith("data:")) {
                      const driveUrl = await uploadGreyPhotoToDrive(
                        accessToken,
                        r.photoUrl,
                        `${r.partyName || "grey"}-${r.serialNumber || "program"}`
                      );
                      return { ...r, photoUrl: driveUrl };
                    }
                    return r;
                  })
                );
                const count = await overwriteGreyRowsInSheet(
                  accessToken,
                  sheetId,
                  preparedRows
                );
                const refreshed = await fetchGreyRowsFromSheet(accessToken, sheetId);
                setSavedGreyRows(refreshed);
                setGreySuccessMsg(
                  `গ্রে এন্ট্রি শিটের ${count}টি সারি সফলভাবে আপডেট হয়েছে।`
                );
              } catch (err) {
                setGreySheetError(handleWorkspaceError(err));
              }
            }}
          />
        ) : activeView === "sheets" ? (
          <SheetSearchView
            records={sheetRecords}
            savedGreyRows={savedGreyRows}
            programAssignments={programAssignments}
            accessToken={token}
            spreadsheetUrl={spreadsheetUrl}
            isLoading={isLoadingSheet}
            error={sheetError}
            digitMode={digitMode}
            onRefresh={handleRefreshSheet}
            onRequestUpgradeSheet={handleRequestUpgradeSheet}
            onRequestDeleteRecords={handleRequestDeleteRecords}
            onReconnectDrive={handleReconnectSheet}
            onSaveEntryProgram={async (assignment) => {
              if (!user) {
                setNeedsAuth(true);
                throw new Error("প্রোগ্রাম সেভ করতে আগে Google অ্যাকাউন্টে সাইন ইন করুন।");
              }
              try {
                const { accessToken, sheetId } = await ensureSheetReady();
                const nextAssignments = await saveProgramAssignmentToSheet(
                  accessToken,
                  sheetId,
                  assignment
                );
                setProgramAssignments(nextAssignments);
              } catch (err) {
                throw new Error(handleWorkspaceError(err));
              }
            }}
            onUploadGreyRowPhoto={async (row, file) => {
              if (!user) {
                setNeedsAuth(true);
                throw new Error("ছবি আপলোড করতে আগে Google অ্যাকাউন্টে সাইন ইন করুন।");
              }
              try {
                const { accessToken, sheetId } = await ensureSheetReady();
                const driveUrl = await uploadGreyPhotoToDrive(
                  accessToken,
                  file,
                  `${row.partyName || "grey"}-${row.serialNumber || "program"}`
                );
                if (row.rowIndex) {
                  await updateGreyRowPhotoInSheet(
                    accessToken,
                    sheetId,
                    row.rowIndex,
                    driveUrl
                  );
                }
                setSavedGreyRows((prev) =>
                  prev.map((r) =>
                    r.id === row.id || (row.rowIndex && r.rowIndex === row.rowIndex)
                      ? { ...r, photoUrl: driveUrl }
                      : r
                  )
                );
              } catch (err) {
                throw new Error(handleWorkspaceError(err));
              }
            }}
          />
        ) : activeView === "glossary" ? (
          <GlossaryView
            glossary={glossary}
            digitMode={digitMode}
            memoryVersion={memoryVersion}
            onAddCorrectionRule={handleAddGlossaryRule}
            onDeleteCorrectionRule={handleDeleteGlossaryRule}
            onAddKnownWord={handleAddKnownWord}
            onRemoveKnownWord={handleRemoveKnownWord}
            onAddStyleNote={handleAddStyleNote}
            onRemoveStyleNote={handleRemoveStyleNote}
            onSyncGlossaryOnly={handleRequestSyncGlossaryOnly}
          />
        ) : activeView === "saved" ? (
          <SavedLedgersView
            pages={pages}
            activePageId={activePage.id}
            digitMode={digitMode}
            onSelectPage={(id) => {
              setActivePageId(id);
              setActiveView("workspace");
            }}
            onDeletePage={handleDeletePage}
            onCreateBlankPage={handleCreateBlankPage}
            onResetSample={handleResetSample}
          />
        ) : activeView === "photo" ? (
          <div className="max-w-4xl mx-auto">
            <ImageViewerPane
              imageUrl={activePage.imageUrl}
              title={activePage.title}
              isScanning={isScanning}
              onRescan={handleRescanActivePage}
              onOpenUpload={() => {
                setScanError(null);
                setUploadOpen(true);
              }}
              fullHeight
            />
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 font-display tracking-tight">
                  {activePage.title}
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                  নাম, বিবরণ বা কালার ঠিক করলে AI তা শিখে রাখে — চাইলে শিট ছাড়াই শুধু শব্দকোষ সেভ করতে পারেন
                </p>
              </div>
            </div>

            <SummaryStrip
              page={activePage}
              digitMode={digitMode}
              searchQuery={searchQuery}
              copied={copied}
              jsonCopied={jsonCopied}
              isTrainingBrain={isTrainingBrain}
              brainTrained={brainTrainedPageId === activePage.id}
              learnedNotice={learnedNotice}
              onChangeSearch={setSearchQuery}
              onChangeDate={handleChangeDate}
              onCopySummary={handleCopySummary}
              onCopyJson={handleCopyPageJson}
              onTrainAiBrain={() => void handleTrainCurrentPageToAi()}
              onDownloadCsv={handleDownloadCsv}
              onPrint={() => window.print()}
              onAddParty={handleAddParty}
              onSaveToSheet={() => setConfirmSaveOpen(true)}
              onSaveGlossaryOnly={handleRequestSyncGlossaryOnly}
              onDeletePageFromSheet={handleRequestDeleteCurrentPageFromSheet}
            />

            {/* Mobile-only quick switcher between Editable Ledger & Ledger Photo */}
            <div className="no-print lg:hidden grid grid-cols-2 p-1 bg-slate-200/70 rounded-xl">
              <button
                type="button"
                onClick={() => setMobilePane("ledger")}
                className={`min-h-[42px] text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  mobilePane === "ledger"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600"
                }`}
              >
                হিসাব ও এডিট ({formatPlainNumber(activePage.parties.length, digitMode)})
              </button>
              <button
                type="button"
                onClick={() => setMobilePane("photo")}
                className={`min-h-[42px] text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  mobilePane === "photo"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600"
                }`}
              >
                মূল খাতার ছবি
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div
                className={`no-print lg:col-span-5 lg:sticky lg:top-20 ${
                  mobilePane === "photo" ? "block" : "hidden lg:block"
                }`}
              >
                <ImageViewerPane
                  imageUrl={activePage.imageUrl}
                  title={activePage.title}
                  isScanning={isScanning}
                  onRescan={handleRescanActivePage}
                  onOpenUpload={() => {
                    setScanError(null);
                    setUploadOpen(true);
                  }}
                />
              </div>

              <div
                className={`lg:col-span-7 space-y-5 ${
                  mobilePane === "ledger" ? "block" : "hidden lg:block"
                }`}
              >
                {filteredParties.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
                    <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
                      <FileSpreadsheet className="w-5 h-5" />
                    </div>
                    <p className="text-sm font-medium text-slate-800">
                      {searchQuery
                        ? "খোঁজার সাথে মেলে এমন কোনো পার্টি বা কালার পাওয়া যায়নি।"
                        : "এই খাতায় এখনো কোনো পার্টি যোগ করা হয়নি।"}
                    </p>
                    <button
                      type="button"
                      onClick={
                        searchQuery ? () => setSearchQuery("") : handleAddParty
                      }
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>
                        {searchQuery ? "সব পার্টি দেখুন" : "প্রথম পার্টি যোগ করুন"}
                      </span>
                    </button>
                  </div>
                ) : (
                  filteredParties.map((party, idx) => (
                    <PartyCard
                      key={party.id}
                      party={party}
                      partyIndex={idx}
                      digitMode={digitMode}
                      onUpdatePartyField={handleUpdatePartyField}
                      onLearnPartyField={handleLearnPartyField}
                      onLearnRowField={handleLearnRowField}
                      onDeleteParty={handleDeleteParty}
                      onAddColor={handleAddColor}
                      onUpdateColorName={handleUpdateColorName}
                      onUpdateColorMeta={handleUpdateColorMeta}
                      onLearnColorName={handleLearnColorName}
                      onDeleteColor={handleDeleteColor}
                      onAddRow={handleAddRow}
                      onUpdateRow={handleUpdateRow}
                      onDeleteRow={handleDeleteRow}
                    />
                  ))
                )}

                {activePage.parties.length > 0 && (
                  <section
                    aria-label="সকল পার্টি ও কালারের চূড়ান্ত সারসংক্ষেপ"
                    className="bg-white border border-slate-200 rounded-2xl sm:rounded-xl overflow-hidden"
                  >
                    <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-bold text-slate-900 font-display">
                        চূড়ান্ত হিসাব সারসংক্ষেপ (পার্টি ও কালার অনুযায়ী)
                      </h2>
                      <span className="text-xs font-mono tabular-nums font-semibold text-teal-800 whitespace-nowrap">
                        মোট {formatNumber(sumPageYards(activePage), digitMode)} গজ
                      </span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[480px] text-sm border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 text-xs text-slate-500 bg-white">
                            <th className="py-2.5 pl-4 sm:pl-5 pr-2 text-left font-medium">
                              পার্টি ও সিরিয়াল
                            </th>
                            <th className="py-2.5 px-2 text-left font-medium">
                              কোয়ালিটি
                            </th>
                            <th className="py-2.5 px-2 text-left font-medium">
                              কালার
                            </th>
                            <th className="py-2.5 px-2 text-right font-medium">
                              বান্ডিল
                            </th>
                            <th className="py-2.5 pl-2 pr-4 sm:pr-5 text-right font-semibold text-slate-700">
                              মোট গজ
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {activePage.parties.flatMap((party) => {
                            const partySum = sumPartyYards(party);
                            return party.colors.map((color, cIdx) => {
                              const effParty = getEffectiveColorPartyName(party, color);
                              const effSerial = getEffectiveColorSerial(party, color);
                              return (
                              <tr
                                key={`${party.id}_${color.id}`}
                                className="hover:bg-slate-50/70"
                              >
                                <td className="py-2 pl-4 sm:pl-5 pr-2 text-slate-900">
                                  <div className="flex flex-wrap items-center gap-1">
                                    <input
                                      type="text"
                                      value={effParty}
                                      aria-label={`${color.colorName} কালারের পার্টির নাম`}
                                      placeholder="পার্টির নাম"
                                      onChange={(e) =>
                                        handleUpdateColorMeta(
                                          party.id,
                                          color.id,
                                          "partyName",
                                          e.target.value
                                        )
                                      }
                                      className="w-20 sm:w-24 min-w-0 font-semibold text-slate-900 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-teal-600 focus:bg-white focus:outline-none px-0.5 py-0.5 text-sm"
                                    />
                                    {cIdx === 0 && party.itemNote && (
                                      <span className="text-xs text-teal-800 whitespace-nowrap">
                                        ({party.itemNote})
                                      </span>
                                    )}
                                    <span className="text-slate-300 text-xs" aria-hidden="true">
                                      ·
                                    </span>
                                    <input
                                      type="text"
                                      value={effSerial}
                                      aria-label={`${color.colorName} কালারের সিরিয়াল নাম্বার`}
                                      placeholder="সিরিয়াল"
                                      onChange={(e) =>
                                        handleUpdateColorMeta(
                                          party.id,
                                          color.id,
                                          "serialNumber",
                                          e.target.value
                                        )
                                      }
                                      className="w-14 sm:w-16 min-w-0 font-mono text-xs font-semibold text-slate-600 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-teal-600 focus:bg-white focus:outline-none px-0.5 py-0.5"
                                    />
                                  </div>
                                </td>
                                <td className="py-2.5 px-2 text-xs font-mono text-slate-600">
                                  {cIdx === 0 ? party.quality || "—" : ""}
                                </td>
                                <td className="py-2.5 px-2">
                                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                                    <span
                                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                                      style={{
                                        backgroundColor: getColorSwatchHex(
                                          color.colorName
                                        ),
                                      }}
                                      aria-hidden="true"
                                    />
                                    <span>{color.colorName}</span>
                                  </span>
                                </td>
                                <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600">
                                  {formatPlainNumber(color.rows.length, digitMode)}
                                </td>
                                <td className="py-2.5 pl-2 pr-4 sm:pr-5 text-right font-mono tabular-nums font-semibold text-slate-900">
                                  {formatNumber(sumColorYards(color), digitMode)}
                                  {party.colors.length > 1 &&
                                    cIdx === party.colors.length - 1 && (
                                      <span className="block text-[11px] font-normal text-teal-800">
                                        পার্টি মোট: {formatNumber(partySum, digitMode)}
                                      </span>
                                    )}
                                </td>
                              </tr>
                              );
                            });
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      <MobileBottomNav activeView={activeView} onChangeView={setActiveView} />

      <UploadModal
        isOpen={uploadOpen}
        isUploading={isScanning}
        error={scanError}
        onClose={() => {
          if (!isScanning) setUploadOpen(false);
        }}
        onAnalyzeImage={handleAnalyzeUploadedImage}
      />

      <ConfirmSheetModal
        isOpen={confirmSaveOpen}
        isSaving={isSavingToSheet}
        page={activePage}
        digitMode={digitMode}
        newCorrectionCount={pendingCorrectionCount}
        onCancel={() => {
          if (!isSavingToSheet) setConfirmSaveOpen(false);
        }}
        onConfirm={handleConfirmSaveToSheet}
      />

      {actionModalProps && (
        <ConfirmActionModal
          isOpen={Boolean(pendingAction)}
          isProcessing={isProcessingAction}
          variant={actionModalProps.variant}
          title={actionModalProps.title}
          description={actionModalProps.description}
          details={actionModalProps.details}
          confirmLabel={actionModalProps.confirmLabel}
          onCancel={() => {
            if (!isProcessingAction) setPendingAction(null);
          }}
          onConfirm={handleExecutePendingAction}
        />
      )}
    </div>
  );
}
