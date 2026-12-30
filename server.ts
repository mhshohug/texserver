import express from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: "25mb" }));

interface MemoryCorrectionEntry {
  category: string;
  from: string;
  to: string;
  handwritingNote?: string;
  count: number;
  updatedAt: string;
}

interface MemoryReferencePage {
  id: string;
  imageHash: string;
  mimeType: string;
  base64Data: string;
  correctionsSummary: string[];
  updatedAt: string;
}

interface MemoryTrainingPair {
  id: string;
  label: string;
  mimeType: string;
  base64Data: string;
  groundTruthText: string;
  extractedRules: string[];
  createdAt: string;
}

interface SharedHandwritingMemory {
  digitSwaps: Record<string, number>;
  digitGuideRules: string[];
  corrections: MemoryCorrectionEntry[];
  styleNotes: string[];
  referencePages: MemoryReferencePage[];
  trainingPairs: MemoryTrainingPair[];
}

const MEMORY_DIR = path.resolve(process.cwd(), "data");
const MEMORY_FILE = path.join(MEMORY_DIR, "handwriting-memory.json");

function createEmptyMemory(): SharedHandwritingMemory {
  return {
    digitSwaps: {},
    digitGuideRules: [],
    corrections: [],
    styleNotes: [],
    referencePages: [],
    trainingPairs: [],
  };
}

function loadHandwritingMemory(): SharedHandwritingMemory {
  try {
    if (!fs.existsSync(MEMORY_FILE)) return createEmptyMemory();
    const raw = fs.readFileSync(MEMORY_FILE, "utf-8");
    const parsed = JSON.parse(raw) as Partial<SharedHandwritingMemory>;
    return {
      digitSwaps:
        parsed.digitSwaps && typeof parsed.digitSwaps === "object"
          ? parsed.digitSwaps
          : {},
      digitGuideRules: Array.isArray(parsed.digitGuideRules)
        ? parsed.digitGuideRules.slice(-60)
        : [],
      corrections: Array.isArray(parsed.corrections) ? parsed.corrections : [],
      styleNotes: Array.isArray(parsed.styleNotes) ? parsed.styleNotes : [],
      referencePages: Array.isArray(parsed.referencePages)
        ? parsed.referencePages.slice(-2)
        : [],
      trainingPairs: Array.isArray(parsed.trainingPairs)
        ? parsed.trainingPairs.slice(-6)
        : [],
    };
  } catch {
    return createEmptyMemory();
  }
}

let sharedMemory: SharedHandwritingMemory = loadHandwritingMemory();

function saveHandwritingMemory(): void {
  try {
    if (!fs.existsSync(MEMORY_DIR)) {
      fs.mkdirSync(MEMORY_DIR, { recursive: true });
    }
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(sharedMemory), "utf-8");
  } catch (err) {
    console.warn("[HandwritingMemory] Failed to persist memory:", err);
  }
}

function extractDigitSwaps(fromVal: string, toVal: string): void {
  const fromDigits = normalizeDigitsServer(fromVal).replace(/[^0-9]/g, "");
  const toDigits = normalizeDigitsServer(toVal).replace(/[^0-9]/g, "");
  if (!fromDigits || !toDigits) return;
  if (fromDigits === toDigits) return;
  // Exact positional digit confusion tracking when lengths match (e.g. 845 -> 445 logs 8->4)
  if (fromDigits.length === toDigits.length && fromDigits.length <= 12) {
    for (let i = 0; i < fromDigits.length; i++) {
      if (fromDigits[i] !== toDigits[i]) {
        const key = `${fromDigits[i]}->${toDigits[i]}`;
        sharedMemory.digitSwaps[key] = (sharedMemory.digitSwaps[key] || 0) + 1;
      }
    }
  }
}

function recordMemoryCorrection(params: {
  category: string;
  from: string;
  to: string;
  handwritingNote?: string;
  styleObservation?: string;
  referenceImage?: { mimeType: string; base64Data: string };
}): void {
  const fromClean = params.from.trim();
  const toClean = params.to.trim();
  if (!fromClean || !toClean || fromClean === toClean) return;

  const nowIso = new Date().toISOString();
  extractDigitSwaps(fromClean, toClean);

  const existingIdx = sharedMemory.corrections.findIndex(
    (c) => c.category === params.category && c.from === fromClean
  );
  if (existingIdx !== -1) {
    const existing = sharedMemory.corrections[existingIdx];
    sharedMemory.corrections[existingIdx] = {
      ...existing,
      to: toClean,
      handwritingNote: params.handwritingNote?.trim() || existing.handwritingNote,
      count: (existing.count || 1) + (existing.to === toClean ? 0 : 1),
      updatedAt: nowIso,
    };
  } else {
    sharedMemory.corrections.push({
      category: params.category,
      from: fromClean,
      to: toClean,
      handwritingNote: params.handwritingNote?.trim() || undefined,
      count: 1,
      updatedAt: nowIso,
    });
    if (sharedMemory.corrections.length > 150) {
      sharedMemory.corrections = sharedMemory.corrections.slice(-150);
    }
  }

  if (params.styleObservation?.trim()) {
    const style = params.styleObservation.trim();
    if (!sharedMemory.styleNotes.includes(style)) {
      sharedMemory.styleNotes.push(style);
      if (sharedMemory.styleNotes.length > 30) {
        sharedMemory.styleNotes = sharedMemory.styleNotes.slice(-30);
      }
    }
  }

  // Keep up to 2 compact reference khata photos so every API key gets real visual few-shot examples
  if (params.referenceImage?.base64Data && params.referenceImage.base64Data.length < 700_000) {
    const hash = crypto
      .createHash("sha256")
      .update(params.referenceImage.base64Data.slice(0, 4096) + params.referenceImage.base64Data.length)
      .digest("hex")
      .slice(0, 12);
    const summaryItem = `[${params.category}] "${fromClean}" -> "${toClean}"${
      params.handwritingNote?.trim() ? ` (${params.handwritingNote.trim()})` : ""
    }`;

    const refIdx = sharedMemory.referencePages.findIndex((p) => p.imageHash === hash);
    if (refIdx !== -1) {
      const ref = sharedMemory.referencePages[refIdx];
      const existingSummaryIdx = ref.correctionsSummary.findIndex((s) =>
        s.startsWith(`[${params.category}] "${fromClean}" ->`)
      );
      if (existingSummaryIdx !== -1) {
        ref.correctionsSummary[existingSummaryIdx] = summaryItem;
      } else {
        ref.correctionsSummary.push(summaryItem);
        if (ref.correctionsSummary.length > 15) {
          ref.correctionsSummary = ref.correctionsSummary.slice(-15);
        }
      }
      ref.updatedAt = nowIso;
    } else {
      sharedMemory.referencePages.push({
        id: `ref_${Date.now()}`,
        imageHash: hash,
        mimeType: params.referenceImage.mimeType || "image/jpeg",
        base64Data: params.referenceImage.base64Data,
        correctionsSummary: [summaryItem],
        updatedAt: nowIso,
      });
      if (sharedMemory.referencePages.length > 2) {
        sharedMemory.referencePages = sharedMemory.referencePages.slice(-2);
      }
    }
  }

  saveHandwritingMemory();
}

function buildSharedDigitAndMemoryBlock(): string {
  const swapEntries = Object.entries(sharedMemory.digitSwaps)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12);
  const swapLines = swapEntries
    .map(([pair, count]) => {
      const [fromD, toD] = pair.split("->");
      return `- Misread "${fromD}" was ACTUALLY "${toD}" (corrected ${count}× by owner — double-check this ink shape!)`;
    })
    .join("\n");

  const digitCorrections = sharedMemory.corrections
    .filter((c) =>
      ["yards", "meter", "cutPiece", "serial", "lotYards", "bahar", "construction", "date"].includes(
        c.category
      )
    )
    .slice(-25)
    .map((c) => {
      const clue = c.handwritingNote?.trim() ? ` | stroke clue: ${c.handwritingNote.trim()}` : "";
      return `- [${c.category}] "${c.from}" -> "${c.to}"${clue}`;
    })
    .join("\n");

  const wordCorrections = sharedMemory.corrections
    .filter(
      (c) =>
        !["yards", "meter", "cutPiece", "serial", "lotYards", "bahar", "construction", "date"].includes(
          c.category
        )
    )
    .slice(-30)
    .map((c) => {
      const clue = c.handwritingNote?.trim() ? ` | stroke clue: ${c.handwritingNote.trim()}` : "";
      return `- [${c.category}] "${c.from}" -> "${c.to}"${clue}`;
    })
    .join("\n");

  const parts: string[] = [];
  const guideRules = (sharedMemory.digitGuideRules || []).slice(-35);
  if (guideRules.length > 0) {
    parts.push(
      `OWNER-TAUGHT AI BRAIN RULES (HIGHEST PRIORITY — LEARNED FROM VERIFIED PHOTO PAIRS & GROUND-TRUTH JSON):\n${guideRules
        .map((r) => `- ${r}`)
        .join("\n")}`
    );
  }
  if (swapLines) {
    parts.push(
      `VERIFIED RECURRING DIGIT MISTAKES OF THIS WRITER (SHARED ACROSS ALL API KEYS):\n${swapLines}`
    );
  }
  if (digitCorrections) {
    parts.push(
      `RECENT VERIFIED DIGIT/NUMBER CORRECTIONS:\n${digitCorrections}`
    );
  }
  if (wordCorrections) {
    parts.push(
      `RECENT VERIFIED WORD CORRECTIONS (compare ink shapes first, do NOT replace blindly):\n${wordCorrections}`
    );
  }
  return parts.join("\n\n");
}

function addUniqueStrings(target: string[], incoming: string[], maxLen: number): string[] {
  const next = [...target];
  for (const item of incoming) {
    const clean = String(item || "").trim();
    if (clean && !next.includes(clean)) {
      next.push(clean);
    }
  }
  return next.length > maxLen ? next.slice(-maxLen) : next;
}

const TRAIN_BRAIN_SCHEMA = {
  type: "object",
  properties: {
    digitRules: {
      type: "array",
      description:
        "Specific, actionable rules in Bengali describing EXACTLY how this writer draws Bengali digits (০-৯) compared to the ground truth (e.g. which digit looks like another).",
      items: { type: "string" },
    },
    wordRules: {
      type: "array",
      description:
        "Specific rules in Bengali describing how this writer forms Bengali letters, matra, kar-signs, or conjuncts.",
      items: { type: "string" },
    },
    styleNote: {
      type: "string",
      description: "1 concise Bengali summary sentence of this writer's overall handwriting habit.",
    },
    corrections: {
      type: "array",
      description: "Concrete pairs extracted from comparing the image(s) and ground truth.",
      items: {
        type: "object",
        properties: {
          category: { type: "string" },
          from: { type: "string" },
          to: { type: "string" },
          note: { type: "string" },
        },
        required: ["category", "from", "to"],
      },
    },
  },
  required: ["digitRules", "wordRules", "styleNote"],
};

interface ModelConfig {
  id: "gemini-4-hydrogen" | "gemini-helium" | "gemini-3.5-flash-lite";
  thinkingLevel: "high" | "medium" | "low";
}

// Prioritized multimodal models supporting Interactions API + JSON schema
// Accuracy-first: always run strongest model with HIGH thinking first; never permanently downgrade on transient errors
const MODEL_POOL: ModelConfig[] = [
  { id: "gemini-4-hydrogen", thinkingLevel: "high" },
  { id: "gemini-helium", thinkingLevel: "high" },
  { id: "gemini-3.5-flash-lite", thinkingLevel: "high" },
];

const MODEL_COOLDOWN_MS = 45 * 1000; // 45s temporary cooldown so server recovers quickly to gemini-4-hydrogen
const KEY_COOLDOWN_MS = 60 * 1000; // 60s cooldown for rate-limited (429) keys
const ATTEMPT_TIMEOUT_MS = 90 * 1000; // 90s per attempt for deep HIGH thinking accuracy on dense Bengali pages
const TOTAL_SCAN_BUDGET_MS = 210 * 1000; // 210s max total ceiling across retries (never 10-20 min)

const aiClientCache = new Map<string, GoogleGenAI>();
const modelCooldownUntil = new Map<string, number>();
const keyCooldownUntil = new Map<string, number>();
const invalidKeyIds = new Set<string>();

let preferredModelId: ModelConfig["id"] = MODEL_POOL[0].id;
let preferredKeyIndex = 0;

function getKeyFingerprint(key: string): string {
  return crypto.createHash("sha256").update(key).digest("hex").slice(0, 12);
}

function collectApiKeys(): string[] {
  const orderedCandidates: string[] = [];

  if (process.env.GEMINI_API_KEY) {
    orderedCandidates.push(process.env.GEMINI_API_KEY);
  }

  // Collect numbered env keys in numeric order: GEMINI_API_KEY_1 .. GEMINI_API_KEY_50
  const numberedEnvEntries = Object.entries(process.env)
    .filter(([name, val]) => /^GEMINI_(?:API|BACKUP)_KEY_\d+$/i.test(name) && Boolean(val))
    .sort(([a], [b]) => {
      const numA = Number(a.match(/\d+$/)?.[0] || 0);
      const numB = Number(b.match(/\d+$/)?.[0] || 0);
      return numA - numB;
    });

  for (const [, val] of numberedEnvEntries) {
    if (val) orderedCandidates.push(val);
  }

  // Also support comma/newline/semicolon-separated GEMINI_API_KEYS
  if (process.env.GEMINI_API_KEYS) {
    const splitKeys = process.env.GEMINI_API_KEYS.split(/[\s,;]+/).filter(Boolean);
    orderedCandidates.push(...splitKeys);
  }

  // Include any extra custom GEMINI_API_KEY_* vars not purely numeric
  for (const [name, val] of Object.entries(process.env)) {
    if (
      /^GEMINI_(?:API|BACKUP)_KEY_.+$/i.test(name) &&
      !/^GEMINI_(?:API|BACKUP)_KEY_\d+$/i.test(name) &&
      val
    ) {
      orderedCandidates.push(val);
    }
  }

  const seen = new Set<string>();
  const uniqueKeys: string[] = [];
  for (const raw of orderedCandidates) {
    const cleaned = raw.trim().replace(/^["']|["']$/g, "");
    if (!cleaned || cleaned === "MY_GEMINI_API_KEY" || seen.has(cleaned)) {
      continue;
    }
    seen.add(cleaned);
    uniqueKeys.push(cleaned);
  }
  return uniqueKeys;
}

function getClientForKey(apiKey: string): GoogleGenAI {
  let client = aiClientCache.get(apiKey);
  if (!client) {
    client = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
    aiClientCache.set(apiKey, client);
  }
  return client;
}

function getErrorStatusAndMessage(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err || "");
  const statusFromObj =
    typeof err === "object" && err !== null && "status" in err
      ? Number((err as { status?: unknown }).status)
      : NaN;

  if (!Number.isNaN(statusFromObj) && statusFromObj > 0) {
    return { status: statusFromObj, message: msg };
  }
  if (msg.includes("503") || /UNAVAILABLE|high demand|overloaded/i.test(msg)) {
    return { status: 503, message: msg };
  }
  if (msg.includes("429") || /RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(msg)) {
    return { status: 429, message: msg };
  }
  if (msg.includes("403") || /PERMISSION_DENIED/i.test(msg)) {
    return { status: 403, message: msg };
  }
  if (msg.includes("400") && /API_KEY_INVALID|API key not valid/i.test(msg)) {
    return { status: 400, message: msg };
  }
  if (msg.includes("404") || /NOT_FOUND/i.test(msg)) {
    return { status: 404, message: msg };
  }
  if (msg.includes("504") || /ETIMEDOUT|TIMEOUT|timed out|deadline/i.test(msg)) {
    return { status: 504, message: msg };
  }
  return { status: 500, message: msg };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Request timed out after ${Math.round(ms / 1000)}s`) as Error & {
        status?: number;
      };
      err.status = 504;
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function buildOrderedModels(now: number): ModelConfig[] {
  // Always respect strict accuracy priority order (gemini-4-hydrogen -> gemini-helium -> gemini-3.5-flash-lite).
  // Temporarily cooled-down models move to the back until their 45s cooldown expires, then return to the front automatically.
  const active = MODEL_POOL.filter((m) => (modelCooldownUntil.get(m.id) || 0) <= now);
  const cooled = MODEL_POOL.filter((m) => (modelCooldownUntil.get(m.id) || 0) > now);
  return [...active, ...cooled];
}

function buildOrderedKeyIndices(keys: string[], now: number): number[] {
  const total = keys.length;
  const start = ((preferredKeyIndex % total) + total) % total;
  const rotated: number[] = [];
  for (let offset = 0; offset < total; offset++) {
    rotated.push((start + offset) % total);
  }

  const valid = rotated.filter((idx) => !invalidKeyIds.has(getKeyFingerprint(keys[idx])));
  const active = valid.filter((idx) => (keyCooldownUntil.get(getKeyFingerprint(keys[idx])) || 0) <= now);
  const cooled = valid.filter((idx) => (keyCooldownUntil.get(getKeyFingerprint(keys[idx])) || 0) > now);

  // If every single key was marked invalid previously (e.g. key was replaced or restarted), retry all
  if (valid.length === 0) return rotated;
  return [...active, ...cooled];
}

const LEDGER_SCHEMA = {
  type: "object",
  properties: {
    dateRaw: {
      type: "string",
      description:
        "Exact handwritten date glyphs as written on the page (keep Bengali digits ০-৯ if written in Bengali), e.g. '২৩-১২-২৬' or '23-12-26'.",
    },
    date: {
      type: "string",
      description: "The same date converted strictly to English digits (0-9), e.g. 23-12-26.",
    },
    handwritingProfile: {
      type: "string",
      description:
        "Very short (max 10 words) Bengali note on the writer's handwriting habit (stroke/matra style). Leave empty if ordinary.",
    },
    parties: {
      type: "array",
      description: "Ordered list of parties on the ledger page.",
      items: {
        type: "object",
        properties: {
          partyName: {
            type: "string",
            description: "Main name of the party from the first column (পার্টির নাম), e.g. সুজিত, মিনার, মিম.",
          },
          itemNote: {
            type: "string",
            description: "Optional small side-note written beside/below the party name, such as ওড়না, থ্রি-পিস, শাড়ি, etc. Leave empty string if none.",
          },
          handwritingHint: {
            type: "string",
            description: "Ultra-short (3-5 words) Bengali clue only if strokes are tricky; otherwise empty string ''.",
          },
          serialNumberRaw: {
            type: "string",
            description:
              "Exact handwritten serial glyphs written below the party name (keep Bengali digits ০-৯ if written in Bengali, e.g. '৬৯০' or '749'). Empty string if missing.",
          },
          serialNumber: {
            type: "string",
            description: "Numeric serial number converted strictly to English digits (0-9) ONLY and WITHOUT any 'L' or 'L-' prefix (e.g. '690', '749', '729'). Empty string if missing.",
          },
          qualityRaw: {
            type: "string",
            description:
              "Exact handwritten quality glyphs from the second column (e.g. '৫০×৫০', '৬০×৮০'). Empty string if missing.",
          },
          quality: {
            type: "string",
            description: "Fabric quality from the second column (কোয়ালিটি) in English digits (0-9), e.g. 50×50 or 60×80.",
          },
          colors: {
            type: "array",
            description: "Color groups under this party.",
            items: {
              type: "object",
              properties: {
                colorName: {
                  type: "string",
                  description: "Color name from the third column (কালার), e.g. মাষ্টার, মিষ্টি, কালো, লাক্স, বিস্কুট.",
                },
                handwritingHint: {
                  type: "string",
                  description: "Ultra-short (3-5 words) Bengali clue only if strokes are tricky; otherwise empty string ''.",
                },
                rows: {
                  type: "array",
                  description: "Individual bundle rows belonging to this color.",
                  items: {
                    type: "object",
                    properties: {
                      meterRaw: {
                        type: ["string", "null"],
                        description:
                          "FIRST copy exact handwritten ink glyphs of মিটার column (keep Bengali digits ০-৯ as drawn on paper, e.g. '৩৪৫'). Null if blank.",
                      },
                      meter: {
                        type: ["number", "null"],
                        description: "Middle column value (মিটার) converted to English number, NOT summed into yards.",
                      },
                      cutPieceRaw: {
                        type: ["string", "null"],
                        description:
                          "FIRST copy exact handwritten ink glyphs of কাট পিছ column (keep Bengali digits ০-৯ as drawn on paper, e.g. '৬'). Null if blank.",
                      },
                      cutPiece: {
                        type: ["number", "null"],
                        description: "Cut piece count from কাট পিছ column converted to English number if written, else null.",
                      },
                      yardsRaw: {
                        type: "string",
                        description:
                          "FIRST copy exact handwritten ink glyphs of গজ column (keep Bengali digits ০-৯ as drawn on paper, e.g. '৩৩৯', '৪২৫'). Never skip straight to English digits.",
                      },
                      yards: {
                        type: "number",
                        description: "Rightmost column value (গজ / Yards) converted strictly from yardsRaw using ০=0,১=1,২=2,৩=3,৪=4,৫=5,৬=6,৭=7,৮=8,৯=9.",
                      },
                      uncertain: {
                        type: "boolean",
                        description: "True if the handwriting for this row is ambiguous or crossed out.",
                      },
                    },
                    required: ["meterRaw", "cutPieceRaw", "yardsRaw", "yards", "uncertain"],
                  },
                },
              },
              required: ["colorName", "rows"],
            },
          },
        },
        required: [
          "partyName",
          "itemNote",
          "serialNumberRaw",
          "serialNumber",
          "qualityRaw",
          "quality",
          "colors",
        ],
      },
    },
  },
  required: ["dateRaw", "date", "parties"],
};

const LEARN_HANDWRITING_SCHEMA = {
  type: "object",
  properties: {
    handwritingNote: {
      type: "string",
      description:
        "1 concise Bengali sentence explaining visually how the user wrote the corrected word in this khata photo (which Bengali letter shapes, matra, kar, or strokes made it look like the misread word).",
    },
    styleObservation: {
      type: "string",
      description:
        "Optional 1 short Bengali observation about the writer's general handwriting habit visible on this page.",
    },
  },
  required: ["handwritingNote"],
};

interface GlossaryInput {
  knownParties?: string[];
  knownColors?: string[];
  knownNotes?: string[];
  knownQualities?: string[];
  handwritingStyleNotes?: string[];
  corrections?: Array<{
    category?: string;
    from?: string;
    to?: string;
    handwritingNote?: string;
  }>;
}

const BENGALI_TO_EN_DIGITS: Record<string, string> = {
  "০": "0",
  "১": "1",
  "২": "2",
  "৩": "3",
  "৪": "4",
  "৫": "5",
  "৬": "6",
  "৭": "7",
  "৮": "8",
  "৯": "9",
};

function normalizeDigitsServer(value: unknown): string {
  return String(value ?? "").replace(/[০-৯]/g, (ch) => BENGALI_TO_EN_DIGITS[ch] ?? ch);
}

function normalizeSerialServer(value: unknown): string {
  return normalizeDigitsServer(value)
    .replace(/\b(?:এল|l)[\s\-–_:：.]*/gi, "")
    .trim();
}

function hasBengaliDigits(value: unknown): boolean {
  return typeof value === "string" && /[০-৯]/.test(value);
}

function parseRawNumberServer(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  let cleaned = normalizeDigitsServer(raw)
    .replace(/½/g, ".5")
    .replace(/1\s*\/\s*2/g, ".5")
    .replace(/¼/g, ".25")
    .replace(/¾/g, ".75")
    .replace(/[,،\s]/g, "")
    .trim();
  if (!cleaned) return null;
  // Normalize mixed trailing fraction like "36.5." or stray dot
  cleaned = cleaned.replace(/\.+$/, "");
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function resolveNumericField(raw: unknown, fallback: unknown, allowNull: boolean): number | null {
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    if (typeof fallback === "number" && Number.isFinite(fallback)) return fallback;
    return allowNull ? null : 0;
  }
  const parsedRaw = parseRawNumberServer(raw);
  if (parsedRaw !== null && (hasBengaliDigits(raw) || typeof fallback !== "number" || !Number.isFinite(fallback))) {
    return parsedRaw;
  }
  if (parsedRaw !== null) {
    return parsedRaw;
  }
  if (typeof fallback === "number" && Number.isFinite(fallback)) return fallback;
  return allowNull ? null : 0;
}

function resolveStringFromRaw(raw: unknown, fallback: unknown): string {
  const rawStr = typeof raw === "string" ? raw.trim() : "";
  const fbStr = typeof fallback === "string" ? fallback.trim() : String(fallback ?? "").trim();
  if (rawStr && (hasBengaliDigits(rawStr) || !fbStr)) {
    return normalizeDigitsServer(rawStr).trim();
  }
  return normalizeDigitsServer(fbStr || rawStr).trim();
}

function sanitizeLedgerPayload(data: unknown): unknown {
  if (!data || typeof data !== "object") return data;
  const obj = data as Record<string, unknown>;
  const { dateRaw, ...restTop } = obj;
  const parties = Array.isArray(obj.parties) ? obj.parties : [];
  return {
    ...restTop,
    date: resolveStringFromRaw(dateRaw, obj.date),
    parties: parties.map((rawParty) => {
      if (!rawParty || typeof rawParty !== "object") return rawParty;
      const party = rawParty as Record<string, unknown>;
      const { serialNumberRaw, qualityRaw, ...restParty } = party;
      const colors = Array.isArray(party.colors) ? party.colors : [];
      return {
        ...restParty,
        serialNumber: normalizeSerialServer(
          resolveStringFromRaw(serialNumberRaw, party.serialNumber)
        ),
        quality: resolveStringFromRaw(qualityRaw, party.quality),
        colors: colors.map((rawColor) => {
          if (!rawColor || typeof rawColor !== "object") return rawColor;
          const color = rawColor as Record<string, unknown>;
          const rows = Array.isArray(color.rows) ? color.rows : [];
          return {
            ...color,
            rows: rows.map((rawRow) => {
              if (!rawRow || typeof rawRow !== "object") return rawRow;
              const row = rawRow as Record<string, unknown>;
              const { meterRaw, cutPieceRaw, yardsRaw, ...restRow } = row;
              const meterVal = resolveNumericField(meterRaw, row.meter, true);
              const cutVal = resolveNumericField(cutPieceRaw, row.cutPiece, true);
              const yardsVal = resolveNumericField(yardsRaw, row.yards, false) ?? 0;
              return {
                ...restRow,
                meter: meterVal,
                cutPiece: cutVal,
                yards: yardsVal,
              };
            }),
          };
        }),
      };
    }),
  };
}

function sanitizeGreyPayload(data: unknown): unknown {
  if (!data || typeof data !== "object") return data;
  const obj = data as Record<string, unknown>;
  const rows = Array.isArray(obj.rows) ? obj.rows : [];
  return {
    ...obj,
    rows: rows.map((rawRow) => {
      if (!rawRow || typeof rawRow !== "object") return rawRow;
      const row = rawRow as Record<string, unknown>;
      const { dateRaw, serialRaw, constructionRaw, baharRaw, lotRaw, ...restRow } = row;
      return {
        ...restRow,
        date: resolveStringFromRaw(dateRaw, row.date),
        serialNumber: normalizeSerialServer(
          resolveStringFromRaw(serialRaw, row.serialNumber)
        ),
        construction: resolveStringFromRaw(constructionRaw, row.construction)
          .replace(/[xX*/]/g, "×")
          .trim(),
        bahar: resolveStringFromRaw(baharRaw, row.bahar).replace(/½/g, ".5").trim(),
        lotYards: resolveNumericField(lotRaw, row.lotYards, false) ?? 0,
      };
    }),
  };
}

const BENGALI_HANDWRITING_DIGIT_GUIDE = `BENGALI HANDWRITTEN DIGIT, SCRIPT & LETTER ACCURACY GUIDE (100% CAREFUL HUMAN-LEVEL READING):
- STEP 1 — DETECT SCRIPT FIRST: Look at the surrounding digits in the same column/row to see whether a number is written in Bengali digits (০-৯) or English digits (0-9). Do NOT force Bengali conversion on clearly English digits (e.g., English "60×80", "80×80", "23-12-26", "184").
- STEP 2 — TWO-STEP DIGIT PROTOCOL: For every numeric field, FIRST copy the EXACT handwritten ink glyphs as drawn into its *Raw field (keeping Bengali ০-৯ if written in Bengali, or English 0-9 if written in English), and THEN convert to English digits (0-9) using:
  ০ = 0 | ১ = 1 | ২ = 2 | ৩ = 3 | ৪ = 4 | ৫ = 5 | ৬ = 6 | ৭ = 7 | ৮ = 8 | ৯ = 9.
- EXACT HANDWRITTEN BENGALI DIGIT SHAPES:
  * ০ (0): Small closed circle/oval.
  * ১ (1): Small curved hook at top sweeping down-right.
  * ২ (2): Curved top sweeping down-left then across bottom-right (similar to English "2" with bottom loop).
  * ৩ (3): Small round circle/eye at top-left curving smoothly downward and back up-right like a bowl. Do NOT confuse ৩ (3) with ৬ (6) or ২ (2).
  * ৪ (4): In Bengali script, handwritten "৪" looks like an ENGLISH FIGURE "8" (two stacked closed loops). When the number is in Bengali script, a figure-8 shape is ৪ (4), NOT 8!
  * ৫ (5): Curved top-left arch turning into a rounded bottom loop with a right hook/tail. Verify carefully against ৬ and ৯ and ০!
  * ৬ (6): Upright stroke descending on the left curving outward into an open/wide bottom-right tail (NO closed top circle like ৩).
  * ৭ (7): Closed round circle on TOP with a single downward stroke (often looks literally like an English "9"). In Bengali script, a top circle + straight/tilted down-stroke is ৭ (7), NOT 9!
  * ৮ (8): Straight/slightly curved LEFT vertical stem with a right-side curved belly/hook (resembles a handwritten "b" or half-heart on the right — NOT a figure-8!).
  * ৯ (9): Curved top arch flowing down into a tilted loop and descending tail on the right/bottom.
- HIGH-CONFUSION PAIRS (zoom carefully on ink before finalizing every digit):
  * Bengali ৪ (4) vs English 8 | Bengali ৭ (7) vs English 9
  * ১ (1) vs ৭ (7) vs ৯ (9) | ২ (2) vs ৩ (3) vs ৬ (6) | ৫ (5) vs ৬ (6) vs ৯ (9) | ০ (0) vs ৫ (5)
- BENGALI LETTER & WORD ACCURACY:
  * Read every Bengali word strictly from the actual pen ink (do NOT rush or blindly overwrite with a guessed word from memory).
  * Check EVERY vowel sign / কার (া, ি, ী, ু, ূ, ৃ, ে, ৈ, ো, ৌ), চন্দ্রবিন্দু (ঁ), অনুস্বার (ং), বিসর্গ (ঃ), মাত্রা (headline bar), and বিন্দু/ফোঁটা (ড় vs ড, য় vs য, র vs ব).
  * Carefully distinguish similar Bengali consonants: ব/র/ক/ধ/ঘ, ম/ন/ল/ত/ণ, প/য/য়/ফ, ড/ড়/ট/ঠ/ঢ, শ/ষ/স/হ/খ, চ/ছ/জ/ঝ, গ/প, থ/ধ.
  * Carefully inspect conjuncts & ফলা: ক্স, ষ্ট/স্ট, শ্ট, প্ত, ন্ত, ন্দ, প্র, ক্র, ট্র, গ্র, ড্র, ল্ট, ্র, ্য, ্ব, ্ন, ্ম.
- Fractions: ½ or ১/২ = .5, ¼ = .25, ¾ = .75. Crossed-out/corrected cells: read ONLY the final rewritten ink and ignore bleed-through from the back side of the page.
- STRICT OUTPUT: In non-Raw numeric fields, return English digits (0-9) ONLY, never Bengali digits, and NEVER add "L" or "L-" to serialNumber.`;

function buildSystemInstruction(glossary?: GlossaryInput): string {
  const parties = glossary?.knownParties?.length
    ? glossary.knownParties.join(", ")
    : "সুজিত, মিনার, মিম";
  const colors = glossary?.knownColors?.length
    ? glossary.knownColors.join(", ")
    : "মাষ্টার, মিষ্টি, কালো, লাক্স, বিস্কুট, সাদা, সবুজ, নীল, লাল, মেরুন, জাম, কফি, টিয়া";
  const notes = glossary?.knownNotes?.length
    ? glossary.knownNotes.join(", ")
    : "ওড়না, থ্রি-পিস, শাড়ি";
  const qualities = glossary?.knownQualities?.length
    ? glossary.knownQualities.join(", ")
    : "50×50, 60×80, 40×40";

  const styleSet = new Set<string>([
    ...(sharedMemory.styleNotes || []).filter((s) => s && s.trim()),
    ...(glossary?.handwritingStyleNotes || []).filter((s) => s && s.trim()),
  ]);
  const styleLines = Array.from(styleSet)
    .slice(-20)
    .map((s) => `- ${s.trim()}`)
    .join("\n");

  const seenCorrKeys = new Set<string>();
  const mergedCorrLines: string[] = [];
  for (const c of [...(glossary?.corrections || [])].slice(-50)) {
    if (!c.from || !c.to) continue;
    const key = `${c.category || "word"}::${c.from}`;
    if (seenCorrKeys.has(key)) continue;
    seenCorrKeys.add(key);
    const clue = c.handwritingNote?.trim()
      ? ` | stroke clue: ${c.handwritingNote.trim()}`
      : "";
    mergedCorrLines.push(`- [${c.category || "word"}] "${c.from}" -> "${c.to}"${clue}`);
  }
  const sharedMemoryBlock = buildSharedDigitAndMemoryBlock();

  return `You are an expert OCR and Bengali handwriting specialist for Bangladeshi textile dyeing & finishing ledger books (কাপড়ের খাতা).

${BENGALI_HANDWRITING_DIGIT_GUIDE}

WRITER HANDWRITING MEMORY (THIS SPECIFIC WRITER'S STYLE — SHARED ACROSS ALL API KEYS):
${styleLines ? `${styleLines}\n` : "- Fast cursive Bengali strokes where matra/fola may be short or open.\n"}${sharedMemoryBlock ? `${sharedMemoryBlock}\n` : ""}${mergedCorrLines.length ? `Glossary pen-stroke corrections (compare actual ink shapes first, do NOT substitute blindly):\n${mergedCorrLines.join("\n")}\n` : ""}
KNOWN VOCABULARY:
- Parties: ${parties}
- Colors: ${colors} (Pay special attention to "লাক্স" vs "লাল", "মাষ্টার/মাস্টার", "মিষ্টি", "বিস্কুট", "কালো", "নেভী/নেভি", "স্কাই", "টিয়া", "পেস্তা", "রাণী", "জাম", "কফি", "মেরুন", "অ্যাশ", "সিলভার", "গোল্ডেন", "বাদামী", "গোলাপী", "বেগুনী", "ফিরোজা", "ম্যাজেন্টা".)
- Corner Notes (itemNote): ${notes}
- Qualities: ${qualities}

LEDGER COLUMNS (LEFT TO RIGHT):
1. পার্টির নাম (partyName) + optional small side/corner fabric note (itemNote, e.g. ওড়না — keep separate, never merge into partyName) + serialNumber written below (digits only, NO "L-").
2. কোয়ালিটি (quality, English digits, e.g. 50×50, 60×80).
3. কালার (colorName; blank cells inherit the color above until a new color or party starts; ditto marks ", ″, ঐ repeat above).
4. মিটার (meter — reference column, NOT summed into yards).
5. কাট পিছ (cutPiece — optional).
6. রিজেক্ট (ignore).
7. গজ (yards — primary quantity to sum).

VERIFY EVERY SINGLE WORD & ROW BEFORE OUTPUT (ACCURACY > SPEED):
- Take your time and inspect every Bengali word letter-by-letter (matra, kar-signs, dots, conjuncts). Never misread a party name or color name just to match a guess.
- Check arithmetic on every row: typically yards = meter - cutPiece (or yards = meter when cutPiece is empty). If digits violate this, re-examine the actual ink of meter, cutPiece, and yards digit-by-digit before finalizing!
- If a handwritten subtotal/total is visible under a color or party block, sum your extracted yards and verify against it to catch any single misread digit.
- If a cell is genuinely smudged, crossed-out, or ambiguous after re-reading, set "uncertain": true instead of guessing silently.
- Keep handwritingProfile and handwritingHint concise and factual (empty string when handwriting is clear).`;
}

function buildAnalyzePromptText(): string {
  return `এই হাতে লেখা বাংলা কাপড়ের খাতার পাতাটি অত্যন্ত সতর্কতা ও নির্ভুলতার সাথে মানুষের মতো পড়ে JSON দাও। প্রতিটি সংখ্যার জন্য আগে *Raw ঘরে কাগজে লেখা আসল বাংলা অঙ্ক (০-৯) হুবহু কপি করো (বিশেষ করে বাংলা ৪ দেখতে ইংরেজি 8-এর মতো, বাংলা ৭ দেখতে ইংরেজি 9-এর মতো, এবং বাংলা ৮-এর বামে সোজা দাগ থাকে)। এরপর মিটার - কাট পিছ = গজ হিসাব মিলিয়ে প্রতিটি সংখ্যা যাচাই করো; সন্দেহ থাকলে uncertain: true দাও। সাধারণ সংখ্যা ঘরগুলোতে ইংরেজি ডিজিট (0-9) এবং সিরিয়ালে L/L- ছাড়া দেবে।`;
}

function extractImageFromBody(body: Record<string, unknown>): {
  base64Data?: string;
  mimeType: string;
  error?: { status: number; message: string };
} {
  const { imageBase64, mimeType: reqMimeType, sampleAssetPath } = body ?? {};
  let mimeType = "image/jpeg";

  if (typeof sampleAssetPath === "string" && sampleAssetPath.startsWith("/assets/aistudio/")) {
    const safeRelPath = path.normalize(sampleAssetPath).replace(/^(\.\.[/\\])+/, "");
    const fullPath = path.resolve(process.cwd(), "public", safeRelPath.replace(/^\/+/, ""));
    const allowedDir = path.resolve(process.cwd(), "public", "assets", "aistudio");
    if (!fullPath.startsWith(allowedDir) || !fs.existsSync(fullPath)) {
      return { mimeType, error: { status: 400, message: "নমুনা ছবিটি খুঁজে পাওয়া যায়নি।" } };
    }
    return {
      base64Data: fs.readFileSync(fullPath).toString("base64"),
      mimeType: fullPath.endsWith(".png") ? "image/png" : "image/jpeg",
    };
  }

  if (typeof imageBase64 === "string" && imageBase64.length > 0) {
    const dataUrlMatch = imageBase64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (dataUrlMatch) {
      return { mimeType: dataUrlMatch[1], base64Data: dataUrlMatch[2] };
    }
    if (typeof reqMimeType === "string" && reqMimeType.startsWith("image/")) {
      mimeType = reqMimeType;
    }
    return { mimeType, base64Data: imageBase64 };
  }

  return { mimeType, error: { status: 400, message: "অনুগ্রহ করে একটি বৈধ খাতার ছবি দিন।" } };
}

async function runVisionWithPool(params: {
  systemInstruction: string;
  promptText: string;
  mimeType: string;
  base64Data: string;
  schema: Record<string, unknown>;
  thinkingLevelOverride?: "low" | "medium" | "high";
  referencePages?: MemoryReferencePage[];
  trainingPairs?: MemoryTrainingPair[];
  extraImages?: Array<{ label: string; mimeType: string; base64Data: string }>;
}): Promise<{ ok: true; data: unknown } | { ok: false; status: number; error: string }> {
  const apiKeys = collectApiKeys();
  if (apiKeys.length === 0) {
    return {
      ok: false,
      status: 500,
      error:
        "কোনো GEMINI_API_KEY কনফিগার করা নেই। Render বা Settings > Environment-এ GEMINI_API_KEY সেট করুন।",
    };
  }

  const now = Date.now();
  const orderedModels = buildOrderedModels(now);
  const orderedKeyIndices = buildOrderedKeyIndices(apiKeys, now);

  const startedAt = Date.now();
  const maxAttempts = Math.min(Math.max(6, apiKeys.length * 2), 12);
  let attempts = 0;

  let lastStatus = 500;
  let lastErrorMessage = "ছবি বিশ্লেষণ করতে সমস্যা হয়েছে।";
  const triedPairs = new Set<string>();

  // Build multimodal input with up to 2 fenced visual examples (explicit trainingPairs prioritized first)
  const contentBlocks: Array<
    | { type: "image"; mime_type: string; data: string }
    | { type: "text"; text: string }
  > = [];

  let attachedCount = 0;
  if (params.trainingPairs && params.trainingPairs.length > 0) {
    const withImages = params.trainingPairs.filter((tp) => Boolean(tp.base64Data && tp.mimeType));
    const latestPairs = withImages.slice(-2);
    for (let i = 0; i < latestPairs.length && attachedCount < 2; i++) {
      const tp = latestPairs[i];
      const gtSnippet = tp.groundTruthText
        ? tp.groundTruthText.slice(0, 1200)
        : tp.extractedRules.join(" ; ");
      contentBlocks.push({
        type: "text",
        text: `[OWNER-VERIFIED TRAINING EXAMPLE #${attachedCount + 1} (${tp.label || "khata"}) — DO NOT EXTRACT ROWS FROM THIS IMAGE! Study ONLY how this writer draws Bengali digits (০-৯) and letters. Verified Ground Truth / Rules: ${gtSnippet}]`,
      });
      contentBlocks.push({
        type: "image",
        mime_type: tp.mimeType,
        data: tp.base64Data,
      });
      attachedCount += 1;
    }
  }

  if (params.referencePages && params.referencePages.length > 0 && attachedCount < 2) {
    for (let i = params.referencePages.length - 1; i >= 0 && attachedCount < 2; i--) {
      const ref = params.referencePages[i];
      contentBlocks.push({
        type: "text",
        text: `[REFERENCE EXAMPLE #${attachedCount + 1} — DO NOT EXTRACT ROWS FROM THIS IMAGE! Use ONLY to calibrate how THIS writer writes Bengali digits (০-৯) and letters. Verified owner corrections on this page: ${ref.correctionsSummary.join(" ; ")}]`,
      });
      contentBlocks.push({
        type: "image",
        mime_type: ref.mimeType,
        data: ref.base64Data,
      });
      attachedCount += 1;
    }
  }

  if (attachedCount > 0) {
    contentBlocks.push({
      type: "text",
      text: "[TARGET PAGE TO EXTRACT NOW — Extract ALL rows, words, and numbers STRICTLY from this next high-resolution image only!]",
    });
  }

  if (params.extraImages && params.extraImages.length > 0) {
    contentBlocks.push({
      type: "text",
      text: "[IMAGE 1 — ACTUAL ORIGINAL KHATA PHOTO]",
    });
    contentBlocks.push({
      type: "image",
      mime_type: params.mimeType,
      data: params.base64Data,
    });
    params.extraImages.forEach((ex, idx) => {
      contentBlocks.push({
        type: "text",
        text: `[IMAGE ${idx + 2} — ${ex.label}]`,
      });
      contentBlocks.push({
        type: "image",
        mime_type: ex.mimeType,
        data: ex.base64Data,
      });
    });
  } else {
    contentBlocks.push({
      type: "image",
      mime_type: params.mimeType,
      data: params.base64Data,
    });
  }

  contentBlocks.push({
    type: "text",
    text: params.promptText,
  });

  // Iterate fastest healthy model first across available keys, respecting strict per-attempt and total budgets
  outerLoop: for (const modelConfig of orderedModels) {
    for (const kIdx of orderedKeyIndices) {
      const elapsed = Date.now() - startedAt;
      const remainingBudget = TOTAL_SCAN_BUDGET_MS - elapsed;
      if (attempts >= maxAttempts || remainingBudget < 5000) {
        if (remainingBudget < 5000 && lastStatus === 500) {
          lastStatus = 504;
        }
        break outerLoop;
      }

      const apiKey = apiKeys[kIdx];
      const keyFp = getKeyFingerprint(apiKey);
      const pairKey = `${keyFp}::${modelConfig.id}`;
      if (triedPairs.has(pairKey)) continue;
      triedPairs.add(pairKey);
      attempts += 1;

      const attemptLimit = Math.min(ATTEMPT_TIMEOUT_MS, remainingBudget);

      try {
        const client = getClientForKey(apiKey);
        const interaction = await withTimeout(
          client.interactions.create({
            model: modelConfig.id,
            system_instruction: params.systemInstruction,
            generation_config: {
              thinking_level: params.thinkingLevelOverride ?? modelConfig.thinkingLevel,
            },
            input: contentBlocks,
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: params.schema,
            },
            store: false,
          }),
          attemptLimit
        );

        const rawText = interaction.output_text?.trim();
        if (!rawText) {
          lastStatus = 502;
          lastErrorMessage = "ছবি থেকে তথ্য পড়া যায়নি।";
          continue;
        }

        const parsed = JSON.parse(rawText);

        // Record last healthy model for status display, but NEVER permanently downgrade MODEL_POOL priority
        preferredModelId = modelConfig.id;
        preferredKeyIndex = kIdx;
        modelCooldownUntil.delete(modelConfig.id);
        keyCooldownUntil.delete(keyFp);
        invalidKeyIds.delete(keyFp);

        return { ok: true, data: parsed };
      } catch (attemptErr: unknown) {
        const { status, message } = getErrorStatusAndMessage(attemptErr);
        lastStatus = status;
        lastErrorMessage = message;

        console.warn(
          `[AI Pool] Attempt ${attempts}/${maxAttempts} failed (model=${modelConfig.id}, keyIndex=${kIdx + 1}/${apiKeys.length}, status=${status}, elapsed=${Math.round((Date.now() - startedAt) / 1000)}s): ${message}`
        );

        if (status === 400 || status === 403) {
          invalidKeyIds.add(keyFp);
          continue;
        }
        if (status === 429) {
          keyCooldownUntil.set(keyFp, Date.now() + KEY_COOLDOWN_MS);
          continue;
        }
        // Cool down overloaded, missing, or timed-out model immediately instead of hanging across every key
        if (status === 503 || status === 404 || status === 504) {
          modelCooldownUntil.set(modelConfig.id, Date.now() + MODEL_COOLDOWN_MS);
          break;
        }
      }
    }
  }

  if (lastStatus === 403 || lastStatus === 400) {
    return {
      ok: false,
      status: 403,
      error:
        "সংযুক্ত কোনো Gemini API কী অনুমোদিত নয় বা মেয়াদোত্তীর্ণ হয়েছে। Render-এর Environment Variables পরীক্ষা করুন।",
    };
  }
  if (lastStatus === 429) {
    return {
      ok: false,
      status: 429,
      error:
        "সবগুলো API কী-এর অনুরোধের সীমা এই মুহূর্তে পূর্ণ হয়েছে। ১ মিনিট পর আবার চেষ্টা করুন অথবা নতুন প্রজেক্টের API কী যোগ করুন।",
    };
  }
  if (lastStatus === 504) {
    return {
      ok: false,
      status: 504,
      error:
        "AI সার্ভার থেকে দ্রুত উত্তর আসেনি (টাইমআউট)। কয়েক সেকেন্ড পর আবার চেষ্টা করুন বা ছবিটি একটু পরিষ্কার/ছোট করে দিন।",
    };
  }
  if (lastStatus === 503) {
    return {
      ok: false,
      status: 503,
      error:
        "সবগুলো AI মডেলেই এই মুহূর্তে অতিরিক্ত চাপ রয়েছে। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।",
    };
  }

  return {
    ok: false,
    status: 500,
    error: `খাতার ছবি পড়তে সমস্যা হয়েছে: ${lastErrorMessage}`,
  };
}

app.get("/api/ai-status", (_req, res) => {
  const keys = collectApiKeys();
  const now = Date.now();
  const activeKeyCount = keys.filter(
    (k) =>
      !invalidKeyIds.has(getKeyFingerprint(k)) &&
      (keyCooldownUntil.get(getKeyFingerprint(k)) || 0) <= now
  ).length;

  res.json({
    configuredKeyCount: keys.length,
    activeKeyCount,
    activeModel: preferredModelId,
    models: MODEL_POOL.map((m) => m.id),
  });
});

function buildMemorySummaryPayload() {
  return {
    correctionCount: sharedMemory.corrections.length,
    styleNoteCount: sharedMemory.styleNotes.length,
    digitGuideRuleCount: sharedMemory.digitGuideRules.length,
    referencePageCount: sharedMemory.referencePages.length,
    trainingPairCount: sharedMemory.trainingPairs.length,
    digitGuideRules: sharedMemory.digitGuideRules.slice(-20),
    topDigitSwaps: Object.entries(sharedMemory.digitSwaps)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([pair, count]) => ({ pair, count })),
    trainingPairs: sharedMemory.trainingPairs
      .slice()
      .reverse()
      .map((tp) => ({
        id: tp.id,
        label: tp.label,
        imageDataUrl:
          tp.base64Data && tp.mimeType
            ? `data:${tp.mimeType};base64,${tp.base64Data}`
            : "",
        groundTruthPreview: tp.groundTruthText.slice(0, 240),
        groundTruthText: tp.groundTruthText.slice(0, 3000),
        extractedRules: tp.extractedRules,
        createdAt: tp.createdAt,
      })),
  };
}

function parseDataUrlImage(input: unknown): { mimeType: string; base64Data: string } | null {
  if (typeof input !== "string" || !input.trim()) return null;
  const m = input.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return null;
  return { mimeType: m[1], base64Data: m[2] };
}

app.get("/api/handwriting-memory", (_req, res) => {
  res.json(buildMemorySummaryPayload());
});

app.get("/api/handwriting-memory/export", (_req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="khata-ai-brain-${new Date().toISOString().slice(0, 10)}.json"`
  );
  res.send(JSON.stringify(sharedMemory));
});

app.delete("/api/handwriting-memory/pair/:id", (req, res) => {
  const id = String(req.params.id || "").trim();
  sharedMemory.trainingPairs = sharedMemory.trainingPairs.filter((p) => p.id !== id);
  saveHandwritingMemory();
  res.json(buildMemorySummaryPayload());
});

app.post("/api/handwriting-memory/import", (req, res) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawData = body.brainData;
    const rawText = typeof body.rawText === "string" ? body.rawText.trim() : "";

    if (rawData && typeof rawData === "object") {
      const obj = rawData as Partial<SharedHandwritingMemory>;
      if (obj.digitSwaps && typeof obj.digitSwaps === "object") {
        for (const [k, v] of Object.entries(obj.digitSwaps)) {
          if (typeof v === "number" && Number.isFinite(v) && v > 0) {
            sharedMemory.digitSwaps[k] = (sharedMemory.digitSwaps[k] || 0) + Math.round(v);
          }
        }
      }
      if (Array.isArray(obj.digitGuideRules)) {
        sharedMemory.digitGuideRules = addUniqueStrings(
          sharedMemory.digitGuideRules,
          obj.digitGuideRules.map(String),
          60
        );
      }
      if (Array.isArray(obj.styleNotes)) {
        sharedMemory.styleNotes = addUniqueStrings(
          sharedMemory.styleNotes,
          obj.styleNotes.map(String),
          30
        );
      }
      if (Array.isArray(obj.corrections)) {
        for (const c of obj.corrections.slice(-100)) {
          if (c && typeof c === "object" && c.from && c.to) {
            recordMemoryCorrection({
              category: String(c.category || "word"),
              from: String(c.from),
              to: String(c.to),
              handwritingNote: c.handwritingNote ? String(c.handwritingNote) : undefined,
            });
          }
        }
      }
      if (Array.isArray(obj.trainingPairs)) {
        for (const tp of obj.trainingPairs.slice(-6)) {
          if (tp && typeof tp === "object" && (tp.base64Data || tp.groundTruthText)) {
            if (!sharedMemory.trainingPairs.some((x) => x.id === tp.id)) {
              sharedMemory.trainingPairs.push({
                id: String(tp.id || `tp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
                label: String(tp.label || "Imported example"),
                mimeType: String(tp.mimeType || ""),
                base64Data: String(tp.base64Data || ""),
                groundTruthText: String(tp.groundTruthText || "").slice(0, 5000),
                extractedRules: Array.isArray(tp.extractedRules)
                  ? tp.extractedRules.map(String).slice(0, 12)
                  : [],
                createdAt: String(tp.createdAt || new Date().toISOString()),
              });
            }
          }
        }
        if (sharedMemory.trainingPairs.length > 6) {
          sharedMemory.trainingPairs = sharedMemory.trainingPairs.slice(-6);
        }
      }
      saveHandwritingMemory();
      return res.json({
        ok: true,
        summary: buildMemorySummaryPayload(),
        styleNotes: sharedMemory.styleNotes,
        digitGuideRules: sharedMemory.digitGuideRules,
      });
    }

    if (rawText) {
      const label = typeof body.label === "string" && body.label.trim() ? body.label.trim() : "JSON/Text নোট";
      sharedMemory.digitGuideRules = addUniqueStrings(
        sharedMemory.digitGuideRules,
        [`[${label}] ${rawText.slice(0, 500)}`],
        60
      );
      saveHandwritingMemory();
      return res.json({
        ok: true,
        summary: buildMemorySummaryPayload(),
        styleNotes: sharedMemory.styleNotes,
        digitGuideRules: sharedMemory.digitGuideRules,
      });
    }

    return res.status(400).json({ error: "কোনো বৈধ JSON বা মেমোরি ডেটা পাওয়া যায়নি।" });
  } catch (err) {
    console.error("Memory import error:", err);
    return res.status(400).json({ error: "ফাইলটি পড়া যায়নি। সঠিক JSON ফাইল দিন।" });
  }
});

app.post("/api/train-ai-brain", async (req, res) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const label = String(body.label || "").trim() || `ট্রেনিং ${new Date().toLocaleDateString("en-GB")}`;
    const groundTruthText = String(body.groundTruthText || "").trim().slice(0, 5000);

    const origImg = parseDataUrlImage(body.originalImageBase64);
    const refCompactImg = parseDataUrlImage(body.compactOriginalBase64) || origImg;
    const markedImg = parseDataUrlImage(body.markedImageBase64);

    if (!origImg && !groundTruthText) {
      return res.status(400).json({
        error: "অনুগ্রহ করে ১ নম্বর ছবি অথবা সঠিক লেখা/JSON—অন্তত যেকোনো একটি দিন।",
      });
    }
    if (origImg && !markedImg && !groundTruthText) {
      return res.status(400).json({
        error: "২ নম্বর ঠিক করা ছবি অথবা সঠিক লেখা/JSON—অন্তত যেকোনো একটি দিন।",
      });
    }

    const extraImages: Array<{ label: string; mimeType: string; base64Data: string }> = [];
    if (markedImg) {
      extraImages.push({
        label: "USER-CORRECTED / ANNOTATED IMAGE showing the exact real digits and words corresponding to IMAGE 1",
        mimeType: markedImg.mimeType,
        base64Data: markedImg.base64Data,
      });
    }

    let extractedRules: string[] = [];
    let styleNote = "";
    let aiAnalyzed = false;

    if (origImg) {
      const promptText = `তুমি এই লেখকের ব্যক্তিগত বাংলা হাতের লেখা বিশ্লেষক।
- ছবি ১ (IMAGE 1) হলো আসল হাতে লেখা খাতার ছবি।
${markedImg ? "- ছবি ২ (IMAGE 2) হলো ব্যবহারকারীর ঠিক করে দেওয়া / মার্ক করা ছবি যেখানে আসল সংখ্যা ও লেখা স্পষ্ট করা আছে।\n" : ""}${groundTruthText ? `- ব্যবহারকারীর দেওয়া আসল সঠিক লেখা / JSON / সংশোধনের তালিকা (aiRead হলো আগে AI যে ভুল পড়েছিল, corrected হলো আসল সঠিক উত্তর):\n"""\n${groundTruthText}\n"""\n` : ""}
ছবি ১-এর প্রতিটি বাংলা সংখ্যা (০-৯) ও বাংলা অক্ষর খুব সূক্ষ্মভাবে দেখে ব্যবহারকারীর দেওয়া সঠিক উত্তরের সাথে মেলাও।
১) কোন সংখ্যা (বিশেষ করে ০-৯: যেমন ৪, ৭, ৮, ৩, ৬, ১, ২, ৫, ৯) দেখতে কেমন এবং কীভাবে লিখলে অন্য সংখ্যার সাথে গুলিয়ে যায় তার নির্দিষ্ট, কার্যকর নিয়ম digitRules-এ লেখো।
২) বাংলা বর্ণ, কার-চিহ্ন, মাত্রা বা যুক্তাক্ষরের নির্দিষ্ট নিয়ম wordRules-এ লেখো।
৩) ভুল→সঠিক জোড়া থাকলে corrections-এ লেখো।
৪) সংক্ষেপে ১ বাক্যে লেখকের সার্বিক লেখার ধরন styleNote-এ লেখো।`;

      const result = await runVisionWithPool({
        systemInstruction:
          "You are an expert Bengali handwriting teacher extracting reusable digit (০-৯) and Bengali letter recognition rules by comparing an original khata photo against the owner's verified ground truth (annotated photo and/or text/JSON). Write concise, concrete Bengali rules.",
        promptText,
        mimeType: origImg.mimeType,
        base64Data: origImg.base64Data,
        extraImages,
        schema: TRAIN_BRAIN_SCHEMA,
        thinkingLevelOverride: "high",
      });
      aiAnalyzed = result.ok;

      if (result.ok && result.data && typeof result.data === "object") {
        const parsed = result.data as {
          digitRules?: string[];
          wordRules?: string[];
          styleNote?: string;
          corrections?: Array<{ category?: string; from?: string; to?: string; note?: string }>;
        };
        const dRules = Array.isArray(parsed.digitRules)
          ? parsed.digitRules.map((s) => String(s || "").trim()).filter(Boolean)
          : [];
        const wRules = Array.isArray(parsed.wordRules)
          ? parsed.wordRules.map((s) => String(s || "").trim()).filter(Boolean)
          : [];
        extractedRules = [...dRules, ...wRules].slice(0, 12);
        styleNote = typeof parsed.styleNote === "string" ? parsed.styleNote.trim() : "";

        if (extractedRules.length > 0) {
          sharedMemory.digitGuideRules = addUniqueStrings(
            sharedMemory.digitGuideRules,
            extractedRules,
            60
          );
        }
        if (styleNote) {
          sharedMemory.styleNotes = addUniqueStrings(
            sharedMemory.styleNotes,
            [styleNote],
            30
          );
        }
        if (Array.isArray(parsed.corrections)) {
          for (const c of parsed.corrections) {
            if (c?.from && c?.to) {
              recordMemoryCorrection({
                category: String(c.category || "digit"),
                from: String(c.from),
                to: String(c.to),
                handwritingNote: c.note ? String(c.note) : undefined,
              });
            }
          }
        }
      } else if (groundTruthText) {
        extractedRules = [`[${label}] ${groundTruthText.slice(0, 300)}`];
        sharedMemory.digitGuideRules = addUniqueStrings(
          sharedMemory.digitGuideRules,
          extractedRules,
          60
        );
      }
    } else if (groundTruthText) {
      extractedRules = [`[${label}] ${groundTruthText.slice(0, 300)}`];
      sharedMemory.digitGuideRules = addUniqueStrings(
        sharedMemory.digitGuideRules,
        extractedRules,
        60
      );
    }

    // Store compact original image pair (never exceeds 700 KB) for gallery view & visual few-shot calibration across ALL API keys
    const canStoreImage = Boolean(refCompactImg && refCompactImg.base64Data.length < 700_000);
    const pair: MemoryTrainingPair = {
      id: `tp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label,
      mimeType: canStoreImage && refCompactImg ? refCompactImg.mimeType : "",
      base64Data: canStoreImage && refCompactImg ? refCompactImg.base64Data : "",
      groundTruthText: groundTruthText || extractedRules.join(" ; "),
      extractedRules,
      createdAt: new Date().toISOString(),
    };
    sharedMemory.trainingPairs.push(pair);
    if (sharedMemory.trainingPairs.length > 6) {
      sharedMemory.trainingPairs = sharedMemory.trainingPairs.slice(-6);
    }

    saveHandwritingMemory();

    return res.json({
      ok: true,
      extractedRules,
      styleNote,
      aiAnalyzed,
      savedWithImage: canStoreImage,
      summary: buildMemorySummaryPayload(),
    });
  } catch (err: unknown) {
    console.error("Train AI brain error:", err);
    return res.status(500).json({ error: "AI ট্রেনিং সেভ করতে সমস্যা হয়েছে।" });
  }
});

app.post("/api/analyze-ledger", async (req, res) => {
  try {
    const img = extractImageFromBody((req.body ?? {}) as Record<string, unknown>);
    if (img.error || !img.base64Data) {
      return res.status(img.error?.status || 400).json({
        error: img.error?.message || "অনুগ্রহ করে একটি বৈধ খাতার ছবি দিন।",
      });
    }

    const { glossary } = (req.body ?? {}) as { glossary?: GlossaryInput };
    const result = await runVisionWithPool({
      systemInstruction: buildSystemInstruction(glossary),
      promptText: buildAnalyzePromptText(),
      mimeType: img.mimeType,
      base64Data: img.base64Data,
      schema: LEDGER_SCHEMA,
      trainingPairs: sharedMemory.trainingPairs,
      referencePages: sharedMemory.referencePages,
    });

    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json(sanitizeLedgerPayload(result.data));
  } catch (err: unknown) {
    console.error("Ledger analysis error:", err);
    const message = err instanceof Error ? err.message : "ছবি বিশ্লেষণ করতে সমস্যা হয়েছে।";
    return res.status(500).json({
      error: `খাতার ছবি পড়তে সমস্যা হয়েছে: ${message}`,
    });
  }
});

app.post("/api/learn-handwriting", async (req, res) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const misreadText = String(body.misreadText || "").trim();
    const correctedText = String(body.correctedText || "").trim();
    const category = String(body.category || "word").trim();
    const existingStyleNotes = Array.isArray(body.existingStyleNotes)
      ? body.existingStyleNotes.map((s) => String(s || "").trim()).filter(Boolean).slice(-10)
      : [];

    if (!misreadText || !correctedText) {
      return res.status(400).json({ error: "ভুল ও সঠিক শব্দ প্রয়োজন।" });
    }

    // Parse optional compact reference photo for visual few-shot memory across all API keys
    let referenceImage: { mimeType: string; base64Data: string } | undefined;
    const rawRef = body.referenceImageBase64;
    if (typeof rawRef === "string" && rawRef.length > 0) {
      const m = rawRef.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (m) {
        referenceImage = { mimeType: m[1], base64Data: m[2] };
      }
    }

    // Immediately record the correction + digit swaps + reference photo into shared server memory
    // so even if the AI vision explanation call is rate-limited, EVERY future scan across ALL API keys learns it!
    recordMemoryCorrection({
      category,
      from: misreadText,
      to: correctedText,
      referenceImage,
    });

    const img = extractImageFromBody(body);
    if (img.error || !img.base64Data) {
      return res.json({
        handwritingNote: "",
        styleObservation: "",
        savedToSharedMemory: true,
        correctionCount: sharedMemory.corrections.length,
      });
    }

    const isNumericCategory = [
      "yards",
      "meter",
      "cutPiece",
      "serial",
      "lotYards",
      "bahar",
      "construction",
      "date",
    ].includes(category);

    const result = await runVisionWithPool({
      systemInstruction:
        "You are a Bengali handwriting analyst specializing in handwritten Bengali digits (০-৯) and cursive Bengali words. Inspect the khata photo carefully and explain in 1 concise Bengali sentence WHY the writer's pen strokes for the corrected digit/word looked like the misread value so future OCR reads never repeat this mistake.",
      promptText: `এই খাতার ছবিতে (${category}) ${isNumericCategory ? "সংখ্যাটি" : "হাতের লেখাটি"} আগে "${misreadText}" হিসেবে পড়া হয়েছিল, কিন্তু ব্যবহারকারী ঠিক করে দিয়েছেন যে আসল লেখাটি হলো "${correctedText}"।
${existingStyleNotes.length ? `আগে জানা এই লেখকের হাতের লেখার ধরন:\n- ${existingStyleNotes.join("\n- ")}\n` : ""}
ছবিতে "${correctedText}"-এর হাতের লেখাটি ভালো করে দেখো এবং সংক্ষেপে ১ বাক্যে স্পষ্টভাবে লিখে দাও লেখকের হাতের লেখায় কোন ${isNumericCategory ? "অঙ্কের টান/গোল অংশ/বাঁক (যেমন বাংলা ৪ বনাম ৮, ৭ বনাম ৯, ৩ বনাম ৬)" : "অক্ষরের টান/বাঁক/যুক্তাক্ষর"} কেমন হওয়ায় এটি "${misreadText}"-এর মতো দেখাচ্ছিল। পাশাপাশি ভবিষ্যতে এই লেখকের হাতের লেখা আরও নির্ভুলভাবে চেনার জন্য সাধারণ ১টি বৈশিষ্ট্য থাকলে সেটিও লেখো।`,
      mimeType: img.mimeType,
      base64Data: img.base64Data,
      schema: LEARN_HANDWRITING_SCHEMA,
      thinkingLevelOverride: "medium",
    });

    if (!result.ok) {
      // Raw correction & digit swap are already persisted in sharedMemory
      return res.json({
        handwritingNote: "",
        styleObservation: "",
        savedToSharedMemory: true,
        correctionCount: sharedMemory.corrections.length,
      });
    }

    const data = result.data as { handwritingNote?: string; styleObservation?: string };
    recordMemoryCorrection({
      category,
      from: misreadText,
      to: correctedText,
      handwritingNote: data.handwritingNote,
      styleObservation: data.styleObservation,
      referenceImage,
    });

    return res.json({
      ...data,
      savedToSharedMemory: true,
      correctionCount: sharedMemory.corrections.length,
    });
  } catch (err: unknown) {
    console.error("Handwriting learn error:", err);
    return res.status(500).json({ error: "হাতের লেখার ধরন বিশ্লেষণ করা যায়নি।" });
  }
});

const GREY_SCHEMA = {
  type: "object",
  properties: {
    rows: {
      type: "array",
      description:
        "Ordered rows from top to bottom across the double-page Grey Register book.",
      items: {
        type: "object",
        properties: {
          dateRaw: {
            type: "string",
            description:
              "FIRST copy exact handwritten date glyphs from leftmost column (keep Bengali digits ০-৯ if written in Bengali, e.g. '৩০.১১.২৬'). Carry forward downward for blank date rows.",
          },
          date: {
            type: "string",
            description:
              "Date from leftmost column converted strictly to English digits DD-MM-YY (e.g. 30-11-26, 01-12-26). Carry forward the date downward for blank date rows until a new date appears.",
          },
          serialRaw: {
            type: "string",
            description:
              "FIRST copy exact handwritten serial glyphs from the 2nd column on the left page (keep Bengali digits ০-৯, e.g. '৭০৬').",
          },
          serialNumber: {
            type: "string",
            description:
              "Serial number from the 2nd column on the left page converted strictly to English digits (0-9) ONLY without 'L-' (e.g. '706', '707', '708').",
          },
          partyName: {
            type: "string",
            description:
              "Party name from the 4th column on the left page (e.g. লিউজা, পাকিজা, কটন ফেয়ার, রবিন টেক্সটাইল, ড্রীম ফেব্রিক্স). Note: SKIP the 3rd challan/number column completely.",
          },
          constructionRaw: {
            type: "string",
            description:
              "FIRST copy exact handwritten construction glyphs from the 6th column on the left page (keep Bengali digits ০-৯, e.g. '৫০×৫০', '৬০×৮০').",
          },
          construction: {
            type: "string",
            description:
              "Fabric construction from the 6th column on the left page in English digits. Common values are '50×50', '60×80', '50×80', '40×40', '80×80', '60×60', '60×70'. SKIP the small narrow mark column between partyName and construction.",
          },
          quality: {
            type: "string",
            description:
              "Fabric quality written in the 7th column on the left page (e.g. সালোয়ার, ওড়না, পপলিন, ভয়েল, বডি). Leave empty string '' if that cell is blank—do NOT fill down from above.",
          },
          baharRaw: {
            type: "string",
            description:
              "FIRST copy exact handwritten cloth width glyphs from the narrow leftmost column on the right page (keep Bengali digits ০-৯, e.g. '৪১', '৩৬½'). Empty string '' if blank.",
          },
          bahar: {
            type: "string",
            description:
              "Cloth width (বহর) from the narrow leftmost column on the right page in English digits (e.g. '41', '47', '44', '37', '36.5', '42'). Leave empty string '' if that cell is blank—do NOT fill down from above.",
          },
          lotRaw: {
            type: "string",
            description:
              "FIRST copy exact handwritten Lot yardage glyphs from the 3rd column on the right page (keep Bengali digits ০-৯ as drawn, e.g. '১০৩৯৫', '৩৪৪৩০'). SKIP the 2nd piece-count column.",
          },
          lotYards: {
            type: "number",
            description:
              "Grey Lot yardage number (লট) converted strictly from lotRaw using ০=0,১=1,২=2,৩=3,৪=4,৫=5,৬=6,৭=7,৮=8,৯=9.",
          },
          greyParty: {
            type: "string",
            description:
              "Grey supplier/mill name (গ্রে ঘর) from the 4th column on the right page (e.g. মাহিয়া টেক্সটাইল, বুলবুল ট্রেডিং, সাইমা ট্রেডার্স, কোয়ালিটি ফেব্রিক্স, ভাই-ভাই টেক্সটাইল). If ditto marks ('\"', ',,', dots) appear, repeat the greyParty name from the row above. IGNORE the last 3 rightmost columns.",
          },
        },
        required: [
          "dateRaw",
          "date",
          "serialRaw",
          "serialNumber",
          "partyName",
          "constructionRaw",
          "construction",
          "quality",
          "baharRaw",
          "bahar",
          "lotRaw",
          "lotYards",
          "greyParty",
        ],
      },
    },
  },
  required: ["rows"],
};

function buildGreySystemInstruction(): string {
  const sharedMemoryBlock = buildSharedDigitAndMemoryBlock();
  const styleLines = (sharedMemory.styleNotes || [])
    .slice(-15)
    .map((s) => `- ${s.trim()}`)
    .join("\n");

  return `You are an expert OCR and Bengali handwriting specialist for Bangladeshi textile dyeing & finishing **Grey Register books (গ্রে রেজিস্টার খাতা)** spanning left and right facing pages.

${BENGALI_HANDWRITING_DIGIT_GUIDE}

${styleLines || sharedMemoryBlock ? `WRITER HANDWRITING MEMORY (SHARED ACROSS ALL API KEYS):\n${styleLines ? `${styleLines}\n` : ""}${sharedMemoryBlock}\n\n` : ""}EXACT COLUMN MAPPING FROM LEFT PAGE TO RIGHT PAGE (FOLLOW STRICTLY):
LEFT PAGE:
1. Col 1 — তারিখ (Date): Written at the far left corner (e.g. ৩০.১১.২৬ -> "30-11-26", ০১.১২.২৬ -> "01-12-26"). When rows below have blank dates, FILL FORWARD the same date downward until a new date appears! Output in English digits DD-MM-YY.
2. Col 2 — সিরিয়াল নাম্বার (Serial Number): Next to date (e.g. ৭০৬ -> "706", ৭০৭ -> "707", ৭০৮ -> "708"). Output ONLY English digits (0-9), NEVER include "L" or "L-". Verify sequence continuity across adjacent rows (e.g., if rows read 760, 761, 782, 763 re-check row 3 — likely 762 with Bengali ৬/৮ misread; still obey actual ink if truly jumping).
3. Col 3 — [SKIP THIS COLUMN]: Ignore challan/bill reference numbers with checkmarks (like ৩৩৩২, ১২, ৫৬০, ৭৬৭).
4. Col 4 — পার্টির নাম (Party Name): e.g. লিউজা, পাকিজা, কটন ফেয়ার, রবিন টেক্সটাইল, ড্রীম ফেব্রিক্স, অগ্রদূত বস্ত্রালয়, নূর টেক্সটাইল, তানভির ফেব্রিক্স, ফয়সাল টেক্সটাইল, আলিফ টেক্সটাইল, মিম ফ্যাশন, হোসেনা.
5. Col 5 — [SKIP THIS COLUMN]: Ignore the small narrow mark/note column immediately after party name.
6. Col 6 — কনস্ট্রাকশন (Construction): Standard constructions in this factory are: "50×50", "60×80", "50×80", "40×40", "80×80" (and occasionally "60×60" or "60×70"). Always read handwritten Bengali digits carefully (৫০×৫০ -> "50×50", ৬০×৮০ -> "60×80", ৫০×৮০ -> "50×80", ৪০×৪০ -> "40×40", ৮০×৮০ -> "80×80", ৬০×৬০ -> "60×60", ৬০×৭০ -> "60×70") and output in English digits using "×". Do NOT misread ৮০ (80) as ৩০ or ৪০ or ৬০ as ৯০.
7. Col 7 — কোয়ালিটি (Quality): Written only on some rows (e.g. সালোয়ার, ওড়না, পপলিন, ভয়েল, বডি). Keep exact value if written on that row; if blank on that row, return "" (DO NOT copy down from above).

RIGHT PAGE (aligned row-by-row with the left page):
8. Col 1 (narrow edge column) — বহর (Bahar / Width): Common cloth widths are 36–60 (e.g. ৪১ -> "41", ৪৭ -> "47", ৪৪ -> "44", ৩৭ -> "37", ৩৬½ -> "36.5", ৪২ -> "42"). Convert to English digits; if blank on that row, return "" (DO NOT copy down from above).
9. Col 2 — [SKIP THIS COLUMN]: Ignore the small piece/than numbers (like ৫৫, ১৬৪, ৬২, ৪৭, ৫৯, ৯২, ৮৭, ৯৩, ২০০).
10. Col 3 — লট (Lot Yardage): Large numbers (typically 1000–50000+, e.g. ১০৩৯৫ -> 10395, ৩৪৪৩০ -> 34430, ১৪৮৭০ -> 14870, ৮০৮২ -> 8082, ১৪৪২৬ -> 14426). Convert Bengali digits ০-৯ accurately — never pull the skipped piece-count column into lotYards!
11. Col 4 — গ্রে ঘর (Grey Mill / Supplier): e.g. মাহিয়া টেক্সটাইল, বুলবুল ট্রেডিং, সাইমা ট্রেডার্স, কোয়ালিটি ফেব্রিক্স, ভাই-ভাই টেক্সটাইল, জে.এস.কে টেক্সটাইল, সুলতান টেক্সটাইল, অরিন টেক্সটাইল, মাহিরা টেক্সটাইল, টি.আর.এম.এস, বটহার টেক্সটাইল, মামুন টেক্সটাইল, গ্রান্ড ভূঁইয়া. When ditto marks ("", ,, or dots) appear, repeat the previous row's greyParty!
12. Last 3 rightmost columns — [SKIP ALL 3]: Ignore rate/bill/paid/signature columns (বটহার, Paid, মনির, সালাম, xx, etc.).`;
}

app.post("/api/analyze-grey", async (req, res) => {
  try {
    const img = extractImageFromBody((req.body ?? {}) as Record<string, unknown>);
    if (img.error || !img.base64Data) {
      return res.status(img.error?.status || 400).json({
        error: img.error?.message || "অনুগ্রহ করে একটি বৈধ গ্রে রেজিস্টার ছবি দিন।",
      });
    }

    const result = await runVisionWithPool({
      systemInstruction: buildGreySystemInstruction(),
      promptText:
        "এই দুই পৃষ্ঠার গ্রে রেজিস্টার খাতার প্রতিটি সারি অত্যন্ত সতর্কতা ও নির্ভুলতার সাথে মানুষের মতো বাম থেকে ডান পর্যন্ত নির্ধারিত কলাম অনুযায়ী পড়ো। প্রতিটি সংখ্যার আগে *Raw ঘরে কাগজের আসল বাংলা অঙ্ক (০-৯) হুবহু কপি করো (বাংলা ৪ = ইংরেজি 8-এর মতো, বাংলা ৭ = ইংরেজি 9-এর মতো, বাংলা ৮-এর বামে সোজা দাগ থাকে)। সিরিয়াল ক্রম মিলিয়ে যাচাই করো, তারিখ নিচে নামিয়ে পূরণ করো, কোয়ালিটি ও বহর ফাঁকা থাকলে ফাঁকা রাখো, বাদ দেওয়া কলাম সম্পূর্ণ বাদ দাও, গ্রে ঘরে ডট/কমা থাকলে উপরের নাম বসাও, এবং সাধারণ সংখ্যা ঘরে ইংরেজি ডিজিট (0-9) ও L ছাড়া দাও।",
      mimeType: img.mimeType,
      base64Data: img.base64Data,
      schema: GREY_SCHEMA,
    });

    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json(sanitizeGreyPayload(result.data));
  } catch (err: unknown) {
    console.error("Grey analysis error:", err);
    const message =
      err instanceof Error ? err.message : "গ্রে খাতার ছবি বিশ্লেষণ করতে সমস্যা হয়েছে।";
    return res.status(500).json({
      error: `গ্রে খাতার ছবি পড়তে সমস্যা হয়েছে: ${message}`,
    });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.resolve(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    const keys = collectApiKeys();
    console.log(
      `Server running on http://0.0.0.0:${PORT} (Gemini API keys configured: ${keys.length}, models: ${MODEL_POOL.map((m) => m.id).join(" -> ")})`
    );
  });
}

startServer();
