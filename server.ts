import express from "express";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: "25mb" }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

const LEDGER_SCHEMA = {
  type: "object",
  properties: {
    date: {
      type: "string",
      description: "The date written at the top of the ledger page, e.g. ২৩-১২-২৬.",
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

interface GlossaryInput {
  knownParties?: string[];
  knownColors?: string[];
  knownNotes?: string[];
  knownQualities?: string[];
  corrections?: Array<{
    category?: string;
    from?: string;
    to?: string;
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

  const correctionLines = (glossary?.corrections || [])
    .filter((c) => c.from && c.to)
    .slice(-30)
    .map((c) => `- Handwriting often looks like "${c.from}" but the real Bengali word in this khata is "${c.to}" (${c.category || "word"}).`)
    .join("\n");

  return `You are an expert OCR and Bengali handwriting specialist for Bangladeshi/Bengali textile dyeing & finishing ledger books (কাপড়ের খাতা).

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

${correctionLines ? `Learned handwriting corrections from this specific user's khata (ALWAYS prioritize these when matching ambiguous strokes):\n${correctionLines}\n` : ""}
Numeric & alignment rules:
- Convert Bengali handwritten digits (০=0, ১=1, ২=2, ৩=3, ৪=4, ৫=5, ৬=6, ৭=7, ৮=8, ৯=9) carefully into numbers.
- Helpful cross-check: When কাট পিছ (cutPiece) is present, typically গজ (yards) = মিটার (meter) - কাট পিছ (cutPiece) (for example: 165 - 5 = 160, 424 - 4 = 420, 350 - 2 = 348, 362 - 4 = 358). When কাট পিছ is empty, মিটার and গজ are usually identical. Use both columns together to confirm messy digits, while always prioritizing the rightmost গজ column value.
- Ignore faint bleed-through writing from the reverse side of the paper.`;
}

app.post("/api/analyze-ledger", async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: "GEMINI_API_KEY কনফিগার করা নেই। Settings > Secrets প্যানেলে API কী সেট করুন।",
      });
    }

    let base64Data: string | undefined;
    let mimeType = "image/jpeg";

    const { imageBase64, mimeType: reqMimeType, sampleAssetPath, glossary } = req.body ?? {};

    if (typeof sampleAssetPath === "string" && sampleAssetPath.startsWith("/assets/aistudio/")) {
      const safeRelPath = path.normalize(sampleAssetPath).replace(/^(\.\.[/\\])+/, "");
      const fullPath = path.resolve(process.cwd(), "public", safeRelPath.replace(/^\/+/, ""));
      const allowedDir = path.resolve(process.cwd(), "public", "assets", "aistudio");
      if (!fullPath.startsWith(allowedDir) || !fs.existsSync(fullPath)) {
        return res.status(400).json({ error: "নমুনা ছবিটি খুঁজে পাওয়া যায়নি।" });
      }
      base64Data = fs.readFileSync(fullPath).toString("base64");
      mimeType = fullPath.endsWith(".png") ? "image/png" : "image/jpeg";
    } else if (typeof imageBase64 === "string" && imageBase64.length > 0) {
      const dataUrlMatch = imageBase64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (dataUrlMatch) {
        mimeType = dataUrlMatch[1];
        base64Data = dataUrlMatch[2];
      } else {
        base64Data = imageBase64;
        if (typeof reqMimeType === "string" && reqMimeType.startsWith("image/")) {
          mimeType = reqMimeType;
        }
      }
    } else {
      return res.status(400).json({ error: "অনুগ্রহ করে একটি বৈধ খাতার ছবি দিন।" });
    }

    const interaction = await ai.interactions.create({
      model: "gemini-4-hydrogen",
      system_instruction: buildSystemInstruction(glossary),
      generation_config: {
        thinking_level: "high",
      },
      input: [
        {
          type: "image",
          mime_type: mimeType,
          data: base64Data,
        },
        {
          type: "text",
          text: "এই হাতে লেখা বাংলা কাপড়ের খাতার পৃষ্ঠাটি খুব মনোযোগ দিয়ে পড়ো। পার্টির নাম, কর্নারে ছোট নোট (যেমন ওড়না), সিরিয়াল নাম্বার, কোয়ালিটি, কালার (যেমন মাষ্টার, মিষ্টি, কালো, লাক্স, বিস্কুট) এবং ডানদিকের 'গজ' কলামের প্রতিটি সংখ্যা JSON আকারে বের করে দাও।",
        },
      ],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: LEDGER_SCHEMA,
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      return res.status(502).json({
        error: "ছবি থেকে তথ্য পড়া যায়নি। অনুগ্রহ করে আরও স্পষ্ট ছবি আপলোড করুন।",
      });
    }

    const parsed = JSON.parse(rawText);
    return res.json(parsed);
  } catch (err: unknown) {
    console.error("Ledger analysis error:", err);
    const message = err instanceof Error ? err.message : "ছবি বিশ্লেষণ করতে সমস্যা হয়েছে।";
    if (message.includes("403") || message.includes("PERMISSION_DENIED") || message.includes("API_KEY_INVALID")) {
      return res.status(403).json({
        error: "API কী সঠিক নয় বা অনুমোদিত নয়। অনুগ্রহ করে Settings > Secrets প্যানেল পরীক্ষা করুন।",
      });
    }
    if (message.includes("429") || message.includes("RESOURCE_EXHAUSTED")) {
      return res.status(429).json({
        error: "এই মুহূর্তে অনুরোধের সীমা পূর্ণ হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।",
      });
    }
    return res.status(500).json({
      error: `খাতার ছবি পড়তে সমস্যা হয়েছে: ${message}`,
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
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
