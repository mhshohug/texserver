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
      description: "The date written at the top of the ledger page, e.g. ২৩-১২-২৬.",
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
            description: "Serial number written below the party name, e.g. L-৬৯০, L-৭৪৯, L-৭২৯.",
          },
          quality: {
            type: "string",
            description: "Fabric quality from the second column (কোয়ালিটি), e.g. ৫০×৫০ or ৬০×৮০.",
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
    : "৫০×৫০, ৬০×৮০, ৪০×৪০";

  const styleLines = (glossary?.handwritingStyleNotes || [])
    .filter((s) => s && s.trim())
    .slice(-15)
    .map((s) => `- ${s.trim()}`)
    .join("\n");

  const correctionLines = (glossary?.corrections || [])
    .filter((c) => c.from && c.to)
    .slice(-40)
    .map((c) => {
      const clue = c.handwritingNote?.trim()
        ? ` | হাতের লেখার ধরন (stroke clue): ${c.handwritingNote.trim()}`
        : "";
      return `- [${c.category || "word"}] Written strokes in this khata can look like "${c.from}", when the writer actually wrote "${c.to}"${clue}.`;
    })
    .join("\n");

  return `You are an expert OCR and Bengali handwriting specialist for Bangladeshi/Bengali textile dyeing & finishing ledger books (কাপড়ের খাতা).

CRITICAL HANDWRITING RECOGNITION PRINCIPLE:
- Corrections are about UNDERSTANDING THIS WRITER'S HANDWRITING (হাতের লেখা কেমন করে লেখা হয়েছে), NOT blind text replacement.
- Look directly at the pen strokes, loops, matra, vowel marks (কার/ফলা), and letter shapes in the image.
- Use the writer's learned handwriting style notes and stroke clues below to recognize how THIS specific person writes Bengali letters (even when the stroke slightly varies from previous examples), while still respecting genuine differences if a different word is clearly written.

Ledger column layout from left to right:
1. পার্টির নাম (Party Name):
   - Main party name is written first (e.g. সুজিত, মিনার, মিম).
   - Sometimes a small fabric/item note is written in the corner right next to or slightly below the party name (most commonly "ওড়না", or "থ্রি-পিস", etc.). Extract that separately into "itemNote" (do NOT merge it into partyName or mistake it for "নতুন").
   - Below the party name sits the Serial Number (সিরিয়াল নাম্বার, e.g. L-৬৯০, L-৭৪৯, L-৭২৯).
2. কোয়ালিটি (Quality, e.g. ${qualities}).
3. কালার (Color):
   - Read Bengali textile dye color names carefully! Common colors in this business include: ${colors}.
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

${styleLines ? `Remembered handwriting style of this writer (হাতের লেখার সাধারণ বৈশিষ্ট্য):\n${styleLines}\n` : ""}
${correctionLines ? `Learned handwriting stroke patterns from past corrections in this khata (compare actual pen strokes carefully):\n${correctionLines}\n` : ""}
Numeric & alignment rules:
- Convert Bengali handwritten digits (০=0, ১=1, ২=2, ৩=3, ৪=4, ৫=5, ৬=6, ৭=7, ৮=8, ৯=9) carefully into numbers.
- Helpful cross-check: When কাট পিছ (cutPiece) is present, typically গজ (yards) = মিটার (meter) - কাট পিছ (cutPiece) (for example: 165 - 5 = 160, 424 - 4 = 420, 350 - 2 = 348, 362 - 4 = 358). When কাট পিছ is empty, মিটার and গজ are usually identical. Use both columns together to confirm messy digits, while always prioritizing the rightmost গজ column value.
- Ignore faint bleed-through writing from the reverse side of the paper.`;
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
      promptText:
        "এই হাতে লেখা বাংলা কাপড়ের খাতার পৃষ্ঠাটি খুব মনোযোগ দিয়ে পড়ো। লেখকের হাতের লেখার ধরন ও টান বুঝে পার্টির নাম, কর্নারে ছোট নোট (যেমন ওড়না), সিরিয়াল নাম্বার, কোয়ালিটি, কালার (যেমন মাষ্টার, মিষ্টি, কালো, লাক্স, বিস্কুট) এবং ডানদিকের 'গজ' কলামের প্রতিটি সংখ্যা JSON আকারে বের করে দাও।",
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
      promptText: `এই খাতার ছবিতে (${category}) হাতের লেখাটি আগে "${misreadText}" হিসেবে পড়া হয়েছিল, কিন্তু ব্যবহারকারী ঠিক করে দিয়েছেন যে আসল লেখাটি হলো "${correctedText}"। ছবিতে "${correctedText}"-এর হাতের লেখাটি ভালো করে দেখো এবং সংক্ষেপে ১ বাক্যে লিখে দাও লেখকের হাতের লেখায় অক্ষর বা টান কেমন হওয়ায় এটি "${misreadText}"-এর মতো দেখাচ্ছিল (যেমন কোন অক্ষর খোলা/বাঁকা বা যুক্তাক্ষর ছোট)। পাশাপাশি এই খাতার হাতের লেখার সাধারণ ১টি বৈশিষ্ট্য থাকলে সেটিও উল্লেখ করো।`,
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
