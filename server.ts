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

interface ModelConfig {
  id: "gemini-4-hydrogen" | "gemini-helium" | "gemini-3.5-flash-lite";
  thinkingLevel: "high" | "medium";
}

// Prioritized multimodal models supporting Interactions API + JSON schema
const MODEL_POOL: ModelConfig[] = [
  { id: "gemini-4-hydrogen", thinkingLevel: "high" },
  { id: "gemini-helium", thinkingLevel: "high" },
  { id: "gemini-3.5-flash-lite", thinkingLevel: "medium" },
];

const MODEL_COOLDOWN_MS = 90 * 1000; // 90s cooldown for overloaded (503) models
const KEY_COOLDOWN_MS = 60 * 1000; // 60s cooldown for rate-limited (429) keys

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
  return { status: 500, message: msg };
}

function buildOrderedModels(now: number): ModelConfig[] {
  const preferred = MODEL_POOL.find((m) => m.id === preferredModelId) || MODEL_POOL[0];
  const others = MODEL_POOL.filter((m) => m.id !== preferred.id);
  const all = [preferred, ...others];

  // Prioritize models NOT currently in cooldown; keep cooled-down models as last resort
  const active = all.filter((m) => (modelCooldownUntil.get(m.id) || 0) <= now);
  const cooled = all.filter((m) => (modelCooldownUntil.get(m.id) || 0) > now);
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
    date: {
      type: "string",
      description: "The date written at the top of the ledger page in English digits (0-9), e.g. 23-12-26.",
    },
    handwritingProfile: {
      type: "string",
      description:
        "Brief 1-sentence Bengali note describing how the person writes on this page (stroke style, matra habits, ligature shapes).",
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
            description: "Brief Bengali observation of how this party name/note is handwritten (letter shapes/strokes).",
          },
          serialNumber: {
            type: "string",
            description: "Numeric serial number written below the party name in English digits ONLY and WITHOUT any 'L' or 'L-' prefix (e.g. '690', '749', '729'). Empty string if missing.",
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
                  description: "Brief Bengali observation of how this color word is handwritten on paper.",
                },
                rows: {
                  type: "array",
                  description: "Individual bundle rows belonging to this color.",
                  items: {
                    type: "object",
                    properties: {
                      meter: {
                        type: ["number", "null"],
                        description: "Middle column value (মিটার), NOT summed into yards.",
                      },
                      cutPiece: {
                        type: ["number", "null"],
                        description: "Cut piece count from কাট পিছ column if written, else null.",
                      },
                      yards: {
                        type: "number",
                        description: "Rightmost column value (গজ / Yards) which must be summed.",
                      },
                      uncertain: {
                        type: "boolean",
                        description: "True if the handwriting for this row is ambiguous or crossed out.",
                      },
                    },
                    required: ["yards", "uncertain"],
                  },
                },
              },
              required: ["colorName", "rows"],
            },
          },
        },
        required: ["partyName", "itemNote", "serialNumber", "quality", "colors"],
      },
    },
  },
  required: ["date", "parties"],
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

  const styleLines = (glossary?.handwritingStyleNotes || [])
    .filter((s) => s && s.trim())
    .slice(-15)
    .map((s) => `- ${s.trim()}`)
    .join("\n");

  const correctionLines = (glossary?.corrections || [])
    .filter((c) => c.from && c.to)
    .slice(-50)
    .map((c) => {
      const clue = c.handwritingNote?.trim()
        ? ` | হাতের লেখার ধরন (stroke clue): ${c.handwritingNote.trim()}`
        : "";
      return `- [${c.category || "word"}] If handwritten strokes look like "${c.from}", check carefully whether the writer actually wrote "${c.to}"${clue}.`;
    })
    .join("\n");

  return `You are an expert OCR and Bengali handwriting specialist for Bangladeshi/Bengali textile dyeing & finishing ledger books (কাপড়ের খাতা).

WRITER HANDWRITING MEMORY (READ THIS FIRST — THIS SPECIFIC WRITER'S STYLE):
${styleLines ? `${styleLines}\n` : "- Fast handwritten Bengali strokes where matra/fola can be short or open.\n"}${correctionLines ? `\nLearned handwriting stroke patterns from past corrections in this khata (compare actual pen strokes carefully):\n${correctionLines}\n` : ""}
CRITICAL HANDWRITING RECOGNITION & MISTAKE DETECTION RULES:
1. Corrections are about UNDERSTANDING THIS WRITER'S HANDWRITING (হাতের লেখা কেমন করে লেখা হয়েছে), NOT blind guessing.
2. Examine the actual pen strokes, open loops, matra, vowel marks (কার/ফলা), and letter shapes in the image. When an ambiguous handwritten word matches a known writer stroke pattern above (even with slight variation), recognize the true Bengali word ("${correctionLines ? "e.g. from the learned patterns above" : "e.g. মিম, ওড়না, লাক্স"}").
3. Two-pass Bengali digit & arithmetic verification:
   - Careful Bengali handwritten digits: ০=0, ১=1, ২=2, ৩=3, ৪=4, ৫=5, ৬=6, ৭=7, ৮=8, ৯=9 (watch out for ৩ vs ৬, ৭ vs ২, ৫ vs ৯, ৪ vs ৮, ১ vs ৭).
   - STRICT OUTPUT DIGIT RULE: Return ALL numbers (date, serialNumber, quality, meter, cutPiece, yards) strictly in English digits (0-9) ONLY, never Bengali digits.
   - STRICT SERIAL NUMBER RULE: Never include "L" or "L-" in serialNumber (output only the number, e.g. "690", "749", "729").
   - Cross-check every row: typically গজ (yards) = মিটার (meter) - কাট পিছ (cutPiece) (or গজ = মিটার when কাট পিছ is empty). If your read values do NOT satisfy this relationship, RE-EXAMINE the handwritten digits in that row carefully before finalizing; if still genuinely ambiguous or crossed out, set "uncertain": true!

Ledger column layout from left to right:
1. পার্টির নাম (Party Name):
   - Main party name is written first (e.g. ${parties}).
   - Sometimes a small fabric/item note is written in the corner right next to or slightly below the party name (most commonly "ওড়না", or "থ্রি-পিস", etc.). Extract that separately into "itemNote" (do NOT merge it into partyName or mistake it for "নতুন").
   - Below the party name sits the Serial Number (সিরিয়াল নাম্বার). Output ONLY the digits without "L-" (e.g. 690, 749, 729), or "" if not written.
2. কোয়ালিটি (Quality, e.g. ${qualities}).
3. কালার (Color):
   - Common colors in this business include: ${colors}.
   - Pay special attention to "লাক্স" (Lux — often has a quick stroke that looks like লাল, look closely for ক্স/ক্স-কার), "মাষ্টার", "মিষ্টি", "কালো", "বিস্কুট".
   - When color cells below are blank, those rows belong to the same color above until a new color or a new party starts.
4. মিটার (Meter — the middle column). Read it for reference, NOT to be summed as yards.
5. কাট পিছ (Cut piece, optional).
6. রিজেক্ট (Reject, optional).
7. গজ (Yards — the rightmost column). THIS is the primary numeric quantity to extract into "yards".

Known vocabulary from this user's ledger book:
- Frequent Parties: ${parties}
- Frequent Colors: ${colors}
- Frequent Corner Notes (itemNote): ${notes}
- Frequent Qualities: ${qualities}

- Ignore faint bleed-through writing from the reverse side of the paper.`;
}

function buildAnalyzePromptText(glossary?: GlossaryInput): string {
  const recentRules = (glossary?.corrections || [])
    .filter((c) => c.from && c.to)
    .slice(-15)
    .map(
      (c) =>
        `"${c.from}"→"${c.to}"${c.handwritingNote ? ` (${c.handwritingNote})` : ""}`
    );

  const parties = (glossary?.knownParties || []).slice(0, 20).join(", ");
  const colors = (glossary?.knownColors || []).slice(0, 20).join(", ");
  const notes = (glossary?.knownNotes || []).slice(0, 10).join(", ");

  return `এই হাতে লেখা বাংলা কাপড়ের খাতার পৃষ্ঠাটি খুব মনোযোগ দিয়ে পড়ো।
এই খাতার মনে রাখা পরিচিত শব্দ:
- পার্টি: ${parties || "সুজিত, মিনার, মিম"}
- কালার: ${colors || "মাষ্টার, মিষ্টি, কালো, লাক্স, বিস্কুট"}
- বিবরণ/নোট: ${notes || "ওড়না"}
${recentRules.length ? `- আগে শেখা হাতের লেখার ভুল-সঠিক ধরন (ছবির কলমের টান মিলিয়ে দেখো): ${recentRules.join(" | ")}\n` : ""}
প্রতিটি সারি দুবার যাচাই করো: (১) হাতের লেখার অক্ষর ও টান পরিচিত শব্দের সাথে মিলিয়ে সঠিক পার্টি, বিবরণ ও কালার বের করো, (২) মিটার, কাট পিছ ও ডানদিকের গজ সংখ্যার হিসাব (মিটার - কাট পিছ = গজ) মিলিয়ে ভুল অঙ্ক ধরো—সন্দেহ থাকলে uncertain: true দাও, (৩) তারিখ, সিরিয়াল, কোয়ালিটি ও সব সংখ্যা অবশ্যই ইংরেজি ডিজিটে (0-9) দেবে এবং সিরিয়াল নাম্বারে কখনোই "L" বা "L-" রাখবে না (শুধু সংখ্যা দেবে, যেমন 690, 749)। সব তথ্য JSON আকারে দাও।`;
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

  let lastStatus = 500;
  let lastErrorMessage = "ছবি বিশ্লেষণ করতে সমস্যা হয়েছে।";
  const triedPairs = new Set<string>();

  // Iterate active/healthy model first across all available keys, then fallback to next model across keys
  for (const modelConfig of orderedModels) {
    for (const kIdx of orderedKeyIndices) {
      const apiKey = apiKeys[kIdx];
      const keyFp = getKeyFingerprint(apiKey);
      const pairKey = `${keyFp}::${modelConfig.id}`;
      if (triedPairs.has(pairKey)) continue;
      triedPairs.add(pairKey);

      try {
        const client = getClientForKey(apiKey);
        const interaction = await client.interactions.create({
          model: modelConfig.id,
          system_instruction: params.systemInstruction,
          generation_config: {
            thinking_level: modelConfig.thinkingLevel,
          },
          input: [
            {
              type: "image",
              mime_type: params.mimeType,
              data: params.base64Data,
            },
            {
              type: "text",
              text: params.promptText,
            },
          ],
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: params.schema,
          },
          store: false,
        });

        const rawText = interaction.output_text?.trim();
        if (!rawText) {
          lastStatus = 502;
          lastErrorMessage = "ছবি থেকে তথ্য পড়া যায়নি।";
          continue;
        }

        const parsed = JSON.parse(rawText);

        // Promote this healthy, active model & key so subsequent requests start here immediately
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
          `[AI Pool] Attempt failed (model=${modelConfig.id}, keyIndex=${kIdx + 1}/${apiKeys.length}, status=${status}): ${message}`
        );

        if (status === 400 || status === 403) {
          invalidKeyIds.add(keyFp);
          continue;
        }
        if (status === 429) {
          keyCooldownUntil.set(keyFp, Date.now() + KEY_COOLDOWN_MS);
          continue;
        }
        if (status === 503 || status === 404) {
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
        "সবগুলো API কী-এর অনুরোধের সীমা এই মুহূর্তে পূর্ণ হয়েছে। ১ মিনিট পর আবার চেষ্টা করুন অথবা নতুন API কী যোগ করুন।",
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
      promptText: buildAnalyzePromptText(glossary),
      mimeType: img.mimeType,
      base64Data: img.base64Data,
      schema: LEDGER_SCHEMA,
    });

    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json(result.data);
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

    const img = extractImageFromBody(body);
    if (img.error || !img.base64Data) {
      return res.status(img.error?.status || 400).json({
        error: img.error?.message || "ছবি পাওয়া যায়নি।",
      });
    }

    const result = await runVisionWithPool({
      systemInstruction:
        "You are a Bengali handwriting analyst. Inspect the handwritten ledger photo carefully and explain in clear, concise Bengali WHY the writer's handwriting for the corrected word looked like the misread word (describe actual pen strokes, open loops, matra, kar/fola, ligatures).",
      promptText: `এই খাতার ছবিতে (${category}) হাতের লেখাটি আগে "${misreadText}" হিসেবে পড়া হয়েছিল, কিন্তু ব্যবহারকারী ঠিক করে দিয়েছেন যে আসল লেখাটি হলো "${correctedText}"।
${existingStyleNotes.length ? `আগে জানা এই লেখকের হাতের লেখার ধরন:\n- ${existingStyleNotes.join("\n- ")}\n` : ""}
ছবিতে "${correctedText}"-এর হাতের লেখাটি ভালো করে দেখো এবং সংক্ষেপে ১ বাক্যে স্পষ্টভাবে লিখে দাও লেখকের হাতের লেখায় কোন অক্ষরের টান/বাঁক/যুক্তাক্ষর কেমন হওয়ায় এটি "${misreadText}"-এর মতো দেখাচ্ছিল। পাশাপাশি ভবিষ্যতে এই ধরনের অক্ষর চেনার জন্য সাধারণ ১টি লেখার বৈশিষ্ট্য থাকলে সেটিও উল্লেখ করো।`,
      mimeType: img.mimeType,
      base64Data: img.base64Data,
      schema: LEARN_HANDWRITING_SCHEMA,
    });

    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json(result.data);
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
          date: {
            type: "string",
            description:
              "Date from leftmost column in English digits DD-MM-YY (e.g. 30-11-26, 01-12-26). Carry forward the date downward for blank date rows until a new date appears.",
          },
          serialNumber: {
            type: "string",
            description:
              "Serial number from the 2nd column on the left page in English digits ONLY without 'L-' (e.g. '706', '707', '708').",
          },
          partyName: {
            type: "string",
            description:
              "Party name from the 4th column on the left page (e.g. লিউজা, পাকিজা, কটন ফেয়ার, রবিন টেক্সটাইল, ড্রীম ফেব্রিক্স). Note: SKIP the 3rd challan/number column completely.",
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
          bahar: {
            type: "string",
            description:
              "Cloth width (বহর) from the narrow leftmost column on the right page in English digits (e.g. '41', '47', '44', '37', '36.5', '42'). Leave empty string '' if that cell is blank—do NOT fill down from above.",
          },
          lotYards: {
            type: "number",
            description:
              "Grey Lot yardage number (লট) from the 3rd column on the right page (large numbers like 10395, 34430, 14870, 8082). Note: SKIP the 2nd piece-count column (55, 164, 62, 47, 59, etc.) right before Lot.",
          },
          greyParty: {
            type: "string",
            description:
              "Grey supplier/mill name (গ্রে ঘর) from the 4th column on the right page (e.g. মাহিয়া টেক্সটাইল, বুলবুল ট্রেডিং, সাইমা ট্রেডার্স, কোয়ালিটি ফেব্রিক্স, ভাই-ভাই টেক্সটাইল). If ditto marks ('\"', ',,', dots) appear, repeat the greyParty name from the row above. IGNORE the last 3 rightmost columns.",
          },
        },
        required: [
          "date",
          "serialNumber",
          "partyName",
          "construction",
          "quality",
          "bahar",
          "lotYards",
          "greyParty",
        ],
      },
    },
  },
  required: ["rows"],
};

function buildGreySystemInstruction(): string {
  return `You are an expert OCR and Bengali handwriting specialist for Bangladeshi textile dyeing & finishing **Grey Register books (গ্রে রেজিস্টার খাতা)** spanning left and right facing pages.

EXACT COLUMN MAPPING FROM LEFT PAGE TO RIGHT PAGE (FOLLOW STRICTLY):
LEFT PAGE:
1. Col 1 — তারিখ (Date): Written at the far left corner (e.g. ৩০.১১.২৬ -> "30-11-26", ০১.১২.২৬ -> "01-12-26"). When rows below have blank dates, FILL FORWARD the same date downward until a new date appears! Output in English digits DD-MM-YY.
2. Col 2 — সিরিয়াল নাম্বার (Serial Number): Next to date (e.g. ৭০৬ -> "706", ৭০৭ -> "707", ৭০৮ -> "708"). Output ONLY English digits (0-9), NEVER include "L" or "L-".
3. Col 3 — [SKIP THIS COLUMN]: Ignore challan/bill reference numbers with checkmarks (like ৩৩৩২, ১২, ৫৬০, ৭৬৭).
4. Col 4 — পার্টির নাম (Party Name): e.g. লিউজা, পাকিজা, কটন ফেয়ার, রবিন টেক্সটাইল, ড্রীম ফেব্রিক্স, অগ্রদূত বস্ত্রালয়, নূর টেক্সটাইল, তানভির ফেব্রিক্স, ফয়সাল টেক্সটাইল, আলিফ টেক্সটাইল, মিম ফ্যাশন, হোসেনা.
5. Col 5 — [SKIP THIS COLUMN]: Ignore the small narrow mark/note column immediately after party name.
6. Col 6 — কনস্ট্রাকশন (Construction): Standard constructions in this factory are: "50×50", "60×80", "50×80", "40×40", "80×80" (and occasionally "60×60" or "60×70"). Always read handwritten Bengali digits carefully (৫০×৫০ -> "50×50", ৬০×৮০ -> "60×80", ৫০×৮০ -> "50×80", ৪০×৪০ -> "40×40", ৮০×৮০ -> "80×80", ৬০×৬০ -> "60×60", ৬০×৭০ -> "60×70") and output in English digits using "×". Do NOT misread ৮০ (80) as ৩০ or ৬০ as ৯০.
7. Col 7 — কোয়ালিটি (Quality): Written only on some rows (e.g. সালোয়ার, ওড়না, পপলিন, ভয়েল, বডি). Keep exact value if written on that row; if blank on that row, return "" (DO NOT copy down from above).

RIGHT PAGE (aligned row-by-row with the left page):
8. Col 1 (narrow edge column) — বহর (Bahar / Width): Numbers written only on some rows (e.g. ৪১ -> "41", ৪৭ -> "47", ৪৪ -> "44", ৩৭ -> "37", ৩৬½ -> "36.5", ৪২ -> "42"). Convert to English digits; if blank on that row, return "" (DO NOT copy down from above).
9. Col 2 — [SKIP THIS COLUMN]: Ignore the small piece/than numbers (like ৫৫, ১৬৪, ৬২, ৪৭, ৫৯, ৯২, ৮৭, ৯৩, ২০০).
10. Col 3 — লট (Lot Yardage): Large numbers (e.g. ১০৩৯৫ -> 10395, ৩৪৪৩০ -> 34430, ১৪৮৭০ -> 14870, ৮০৮২ -> 8082, ১৪৪২৬ -> 14426). Convert Bengali digits ০-৯ accurately to English numeric value.
11. Col 4 — গ্রে ঘর (Grey Mill / Supplier): e.g. মাহিয়া টেক্সটাইল, বুলবুল ট্রেডিং, সাইমা ট্রেডার্স, কোয়ালিটি ফেব্রিক্স, ভাই-ভাই টেক্সটাইল, জে.এস.কে টেক্সটাইল, সুলতান টেক্সটাইল, অরিন টেক্সটাইল, মাহিরা টেক্সটাইল, টি.আর.এম.এস, বটহার টেক্সটাইল, মামুন টেক্সটাইল, গ্রান্ড ভূঁইয়া. When ditto marks ("", ,, or dots) appear, repeat the previous row's greyParty!
12. Last 3 rightmost columns — [SKIP ALL 3]: Ignore rate/bill/paid/signature columns (বটহার, Paid, মনির, সালাম, xx, etc.).

CRITICAL DIGIT RULES:
- Convert ALL handwritten Bengali digits (০=0, ১=1, ২=2, ৩=3, ৪=4, ৫=5, ৬=6, ৭=7, ৮=8, ৯=9) strictly into English digits (0-9).
- Double check every handwritten digit in Serial, Construction, and Lot columns carefully (watch out for ৩ vs ৬, ৭ vs ২, ৫ vs ৯, ৪ vs ৮).`;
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
        "এই দুই পৃষ্ঠার গ্রে রেজিস্টার খাতার প্রতিটি সারি বাম থেকে ডান পর্যন্ত নির্ধারিত কলাম অনুযায়ী পড়ো। তারিখ ফাঁকা থাকলে উপরের তারিখ নিচে নামিয়ে পূরণ করো, কোয়ালিটি ও বহর শুধু লেখা থাকলে দাও নইলে ফাঁকা রাখো, বাদ দেওয়া ৩টি কলাম (চালান নম্বর, পার্টি-পরবর্তী ছোট ঘর, লটের আগের সংখ্যা ঘর এবং ডানের শেষ ৩ ঘর) সম্পূর্ণ বাদ দাও, গ্রে ঘরে ডট/কমা থাকলে উপরের নাম বসাও, এবং সব সংখ্যা ইংরেজি ডিজিটে (0-9) ও L ছাড়া দাও।",
      mimeType: img.mimeType,
      base64Data: img.base64Data,
      schema: GREY_SCHEMA,
    });

    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json(result.data);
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
