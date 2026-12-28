import type {
  AnalyzedLedgerResponse,
  LearningGlossary,
  LedgerPage,
} from "../types/ledger";
import { formatCleanSerial, toEnglishDigits } from "../utils/bengaliNumbers";

export function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function normalizeAnalyzedLedger(
  data: AnalyzedLedgerResponse,
  imageUrl: string | null,
  title?: string
): LedgerPage {
  const cleanDate = toEnglishDigits(data.date || "");
  return {
    id: createId("page"),
    title: toEnglishDigits(
      title || (cleanDate ? `খাতা · ${cleanDate}` : "নতুন খাতার হিসাব")
    ),
    date: cleanDate,
    imageUrl,
    isSample: false,
    createdAt: new Date().toISOString(),
    handwritingProfile: data.handwritingProfile || "",
    parties: (data.parties || []).map((p) => ({
      id: createId("party"),
      partyName: p.partyName || "অজানা পার্টি",
      aiOriginalParty: p.partyName || "",
      aiHandwritingHint: p.handwritingHint || "",
      itemNote: p.itemNote || "",
      aiOriginalNote: p.itemNote || "",
      serialNumber: formatCleanSerial(p.serialNumber),
      aiOriginalSerial: formatCleanSerial(p.serialNumber),
      quality: toEnglishDigits(p.quality || ""),
      aiOriginalQuality: toEnglishDigits(p.quality || ""),
      colors: (p.colors || []).map((c) => ({
        id: createId("color"),
        colorName: c.colorName || "অজানা কালার",
        aiOriginalColor: c.colorName || "",
        aiHandwritingHint: c.handwritingHint || "",
        rows: (c.rows || []).map((r) => {
          const meterVal = typeof r.meter === "number" ? r.meter : null;
          const cutVal = typeof r.cutPiece === "number" ? r.cutPiece : null;
          const yardsVal = Number.isFinite(r.yards) ? r.yards : 0;
          const hasArithmeticMismatch =
            meterVal !== null &&
            (cutVal !== null ? meterVal - cutVal !== yardsVal : meterVal !== yardsVal);

          return {
            id: createId("row"),
            meter: meterVal,
            cutPiece: cutVal,
            yards: yardsVal,
            uncertain: Boolean(r.uncertain) || hasArithmeticMismatch,
            aiOriginalMeter: meterVal,
            aiOriginalCutPiece: cutVal,
            aiOriginalYards: yardsVal,
          };
        }),
      })),
    })),
  };
}

export const DEFAULT_GLOSSARY: LearningGlossary = {
  knownParties: ["সুজিত", "মিনার", "মিম"],
  knownColors: ["মাষ্টার", "মিষ্টি", "কালো", "লাক্স", "বিস্কুট"],
  knownNotes: ["ওড়না"],
  knownQualities: ["50×50", "60×80"],
  handwritingStyleNotes: [
    "দ্রুত হাতে লেখায় মাত্রা ও ফলা ছোট থাকে; ম-এর উপরের অংশ খোলা থাকায় ল বা প-এর মতো দেখাতে পারে",
  ],
  corrections: [
    {
      id: "corr_mim",
      category: "party",
      from: "লিপন",
      to: "মিম",
      handwritingNote: "ম-এর গোল অংশ খোলা ও ই-কার বাঁকা টানে লেখায় দেখতে লিপন-এর মতো লাগে",
      updatedAt: "2026-12-23T10:22:48.000Z",
    },
    {
      id: "corr_orna",
      category: "note",
      from: "নতুন",
      to: "ওড়না",
      handwritingNote: "পার্টির নামের পাশে ছোট করে দ্রুত টানে ও-ড়-না লেখা হয়",
      updatedAt: "2026-12-23T10:22:48.000Z",
    },
    {
      id: "corr_lux",
      category: "color",
      from: "লাল",
      to: "লাক্স",
      handwritingNote: "লা-এর পরের ক্স যুক্তাক্ষর ছোট এক টানে লেখায় ল-এর মতো দেখায়",
      updatedAt: "2026-12-23T10:22:48.000Z",
    },
  ],
};

export const SAMPLE_LEDGER_PAGE: LedgerPage = {
  id: "sample_23_12_26",
  title: "নমুনা খাতা · 23-12-26",
  date: "23-12-26",
  imageUrl: "/assets/aistudio/IMG_20261223_102248_7a0d91ab.jpg",
  isSample: true,
  createdAt: "2026-12-23T10:22:48.000Z",
  parties: [
    {
      id: "p_sujit",
      partyName: "সুজিত",
      itemNote: "",
      serialNumber: "690",
      quality: "50×50",
      colors: [
        {
          id: "c_sujit_master",
          colorName: "মাষ্টার",
          rows: [
            { id: "r_1", meter: 165, cutPiece: 5, yards: 160, uncertain: false },
          ],
        },
        {
          id: "c_sujit_misti",
          colorName: "মিষ্টি",
          rows: [
            { id: "r_2", meter: 356, cutPiece: null, yards: 356, uncertain: false },
            { id: "r_3", meter: 424, cutPiece: 4, yards: 420, uncertain: false },
          ],
        },
      ],
    },
    {
      id: "p_minar",
      partyName: "মিনার",
      itemNote: "",
      serialNumber: "749",
      quality: "60×80",
      colors: [
        {
          id: "c_minar_black",
          colorName: "কালো",
          rows: [
            { id: "r_4", meter: 350, cutPiece: null, yards: 350, uncertain: false },
            { id: "r_5", meter: 354, cutPiece: null, yards: 354, uncertain: false },
            { id: "r_6", meter: 392, cutPiece: null, yards: 392, uncertain: false },
            { id: "r_7", meter: 356, cutPiece: null, yards: 356, uncertain: false },
            { id: "r_8", meter: 350, cutPiece: null, yards: 350, uncertain: false },
            { id: "r_9", meter: 352, cutPiece: null, yards: 352, uncertain: false },
            { id: "r_10", meter: 354, cutPiece: null, yards: 354, uncertain: false },
            { id: "r_11", meter: 358, cutPiece: null, yards: 358, uncertain: false },
            { id: "r_12", meter: 350, cutPiece: 2, yards: 348, uncertain: false },
            { id: "r_13", meter: 354, cutPiece: null, yards: 354, uncertain: false },
            { id: "r_14", meter: 200, cutPiece: null, yards: 200, uncertain: false },
          ],
        },
      ],
    },
    {
      id: "p_mim",
      partyName: "মিম",
      itemNote: "ওড়না",
      serialNumber: "729",
      quality: "60×80",
      colors: [
        {
          id: "c_mim_lux",
          colorName: "লাক্স",
          rows: [
            { id: "r_15", meter: 330, cutPiece: null, yards: 330, uncertain: false },
            { id: "r_16", meter: 358, cutPiece: null, yards: 358, uncertain: false },
            { id: "r_17", meter: 338, cutPiece: null, yards: 338, uncertain: false },
            { id: "r_18", meter: 334, cutPiece: null, yards: 334, uncertain: false },
            { id: "r_19", meter: 350, cutPiece: null, yards: 350, uncertain: false },
            { id: "r_20", meter: 362, cutPiece: 4, yards: 358, uncertain: false },
          ],
        },
        {
          id: "c_mim_biscuit",
          colorName: "বিস্কুট",
          rows: [
            { id: "r_21", meter: 334, cutPiece: null, yards: 334, uncertain: false },
            { id: "r_22", meter: 380, cutPiece: null, yards: 380, uncertain: false },
            { id: "r_23", meter: 334, cutPiece: null, yards: 334, uncertain: false },
          ],
        },
      ],
    },
  ],
};
