import React, { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Brain,
  CheckCircle2,
  CloudUpload,
  Download,
  FileJson,
  Image as ImageIcon,
  Loader2,
  PenTool,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type {
  DigitMode,
  GlossaryCategory,
  LearningGlossary,
} from "../types/ledger";
import { formatPlainNumber } from "../utils/bengaliNumbers";

interface MemorySummary {
  correctionCount: number;
  styleNoteCount: number;
  digitGuideRuleCount: number;
  referencePageCount: number;
  trainingPairCount: number;
  digitGuideRules: string[];
  topDigitSwaps: Array<{ pair: string; count: number }>;
  trainingPairs: Array<{
    id: string;
    label: string;
    imageDataUrl?: string;
    groundTruthPreview: string;
    groundTruthText?: string;
    extractedRules: string[];
    createdAt: string;
  }>;
}

async function compressBrainImage(file: File, maxDim: number, quality: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("ছবি পড়া সম্ভব হয়নি।"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("বৈধ ছবি নির্বাচন করুন।"));
      img.onload = () => {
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
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

interface GlossaryViewProps {
  glossary: LearningGlossary;
  digitMode: DigitMode;
  memoryVersion?: number;
  onAddCorrectionRule: (
    category: GlossaryCategory,
    from: string,
    to: string,
    handwritingNote?: string
  ) => void;
  onDeleteCorrectionRule: (ruleId: string) => void;
  onAddKnownWord: (category: GlossaryCategory, word: string) => void;
  onRemoveKnownWord: (category: GlossaryCategory, word: string) => void;
  onAddStyleNote: (note: string) => void;
  onRemoveStyleNote: (note: string) => void;
  onSyncGlossaryOnly: () => void;
}

export const GlossaryView: React.FC<GlossaryViewProps> = ({
  glossary,
  digitMode,
  memoryVersion = 0,
  onAddCorrectionRule,
  onDeleteCorrectionRule,
  onAddKnownWord,
  onRemoveKnownWord,
  onAddStyleNote,
  onRemoveStyleNote,
  onSyncGlossaryOnly,
}) => {
  const [ruleCategory, setRuleCategory] = useState<GlossaryCategory>("party");
  const [ruleFrom, setRuleFrom] = useState("");
  const [ruleTo, setRuleTo] = useState("");
  const [ruleNote, setRuleNote] = useState("");

  const [wordCategory, setWordCategory] = useState<GlossaryCategory>("party");
  const [newWord, setNewWord] = useState("");

  const [newStyleNote, setNewStyleNote] = useState("");

  // AI Brain photo-pair & JSON/text training state
  const [memorySummary, setMemorySummary] = useState<MemorySummary | null>(null);
  const [trainLabel, setTrainLabel] = useState("");
  const [origPhoto, setOrigPhoto] = useState<string | null>(null);
  const [origCompact, setOrigCompact] = useState<string | null>(null);
  const [markedPhoto, setMarkedPhoto] = useState<string | null>(null);
  const [groundTruthText, setGroundTruthText] = useState("");
  const [isTraining, setIsTraining] = useState(false);
  const [trainMessage, setTrainMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [extractedPreview, setExtractedPreview] = useState<string[]>([]);
  const [expandedPairId, setExpandedPairId] = useState<string | null>(null);
  const [previewPairImage, setPreviewPairImage] = useState<{
    label: string;
    imageDataUrl: string;
  } | null>(null);

  const origInputRef = useRef<HTMLInputElement>(null);
  const markedInputRef = useRef<HTMLInputElement>(null);
  const truthFileRef = useRef<HTMLInputElement>(null);
  const importBrainRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void fetch("/api/handwriting-memory")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setMemorySummary(d as MemorySummary);
      })
      .catch(() => {
        // Ignore
      });
  }, [memoryVersion]);

  const handleSelectOrigPhoto = async (file: File) => {
    try {
      setTrainMessage(null);
      const [hiRes, compact] = await Promise.all([
        compressBrainImage(file, 1920, 0.9),
        compressBrainImage(file, 960, 0.72),
      ]);
      setOrigPhoto(hiRes);
      setOrigCompact(compact);
    } catch {
      setTrainMessage({ type: "err", text: "আসল ছবিটি পড়া যায়নি।" });
    }
  };

  const handleSelectMarkedPhoto = async (file: File) => {
    try {
      setTrainMessage(null);
      const img = await compressBrainImage(file, 1920, 0.88);
      setMarkedPhoto(img);
    } catch {
      setTrainMessage({ type: "err", text: "ঠিক করা ছবিটি পড়া যায়নি।" });
    }
  };

  const handleGroundTruthFile = async (file: File) => {
    try {
      const text = await file.text();
      setGroundTruthText((prev) => (prev.trim() ? `${prev.trim()}\n\n${text}` : text));
      setTrainMessage({ type: "ok", text: `“${file.name}” থেকে লেখা যুক্ত হয়েছে।` });
    } catch {
      setTrainMessage({ type: "err", text: "ফাইলটি পড়া যায়নি।" });
    }
  };

  const handleTrainSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!origPhoto) {
      setTrainMessage({ type: "err", text: "আগে ১ নম্বর ছবি (আসল খাতার ছবি) দিন।" });
      return;
    }
    if (!markedPhoto && !groundTruthText.trim()) {
      setTrainMessage({
        type: "err",
        text: "২ নম্বর ঠিক করা ছবি অথবা সঠিক লেখা/JSON—যেকোনো একটি দিন।",
      });
      return;
    }
    setIsTraining(true);
    setTrainMessage(null);
    setExtractedPreview([]);
    try {
      const res = await fetch("/api/train-ai-brain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: trainLabel.trim(),
          originalImageBase64: origPhoto,
          compactOriginalBase64: origCompact,
          markedImageBase64: markedPhoto || undefined,
          groundTruthText: groundTruthText.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "AI ট্রেনিং ব্যর্থ হয়েছে।");
      }
      if (data.summary) setMemorySummary(data.summary as MemorySummary);
      const rules = Array.isArray(data.extractedRules) ? (data.extractedRules as string[]) : [];
      setExtractedPreview(rules);
      if (data.styleNote && typeof data.styleNote === "string") {
        onAddStyleNote(data.styleNote);
      }
      // Also persist up to 5 concrete rules in glossary so they automatically back up to Google Sheet
      rules.slice(0, 5).forEach((r) => onAddStyleNote(r));
      setTrainLabel("");
      setOrigPhoto(null);
      setOrigCompact(null);
      setMarkedPhoto(null);
      setGroundTruthText("");
      setTrainMessage({
        type: "ok",
        text: data.aiAnalyzed
          ? `AI সফলভাবে শিখেছে ও সব API কী-এর শেয়ার্ড মেমোরিতে সেভ হয়েছে (${rules.length}টি নিয়ম)।`
          : "সঠিক তথ্য মেমোরিতে সেভ হয়েছে (AI সাময়িক ব্যস্ত থাকায় বিশ্লেষণ পরে যুক্ত হবে)।",
      });
    } catch (err) {
      setTrainMessage({
        type: "err",
        text: err instanceof Error ? err.message : "AI ট্রেনিং করতে সমস্যা হয়েছে।",
      });
    } finally {
      setIsTraining(false);
    }
  };

  const handleDeleteTrainingPair = async (id: string) => {
    try {
      const res = await fetch(`/api/handwriting-memory/pair/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        const data = (await res.json()) as MemorySummary;
        setMemorySummary(data);
      }
    } catch {
      // Ignore
    }
  };

  const handleExportBrain = async () => {
    try {
      const res = await fetch("/api/handwriting-memory/export");
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `khata-ai-brain-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setTrainMessage({ type: "ok", text: "AI ব্রেইন JSON ফাইল ডাউনলোড হয়েছে।" });
    } catch {
      setTrainMessage({ type: "err", text: "AI ব্রেইন ডাউনলোড করা যায়নি।" });
    }
  };

  const handleImportBrainFile = async (file: File) => {
    try {
      setTrainMessage(null);
      const text = await file.text();
      let payload: Record<string, unknown>;
      try {
        const parsed = JSON.parse(text);
        if (
          parsed &&
          typeof parsed === "object" &&
          ("digitSwaps" in parsed || "digitGuideRules" in parsed || "trainingPairs" in parsed || "corrections" in parsed)
        ) {
          payload = { brainData: parsed };
        } else {
          payload = { rawText: text, label: file.name.replace(/\.[^.]+$/, "") };
        }
      } catch {
        payload = { rawText: text, label: file.name.replace(/\.[^.]+$/, "") };
      }

      const res = await fetch("/api/handwriting-memory/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "ইমপোর্ট করা যায়নি।");
      if (data.summary) setMemorySummary(data.summary as MemorySummary);
      if (Array.isArray(data.styleNotes)) {
        (data.styleNotes as string[]).slice(-5).forEach((s) => onAddStyleNote(s));
      }
      setTrainMessage({
        type: "ok",
        text: `“${file.name}” সফলভাবে AI মেমোরিতে ইমপোর্ট হয়েছে।`,
      });
    } catch (err) {
      setTrainMessage({
        type: "err",
        text: err instanceof Error ? err.message : "ফাইল ইমপোর্ট করতে সমস্যা হয়েছে।",
      });
    }
  };

  const handleRuleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleFrom.trim() || !ruleTo.trim()) return;
    onAddCorrectionRule(
      ruleCategory,
      ruleFrom.trim(),
      ruleTo.trim(),
      ruleNote.trim() || undefined
    );
    setRuleFrom("");
    setRuleTo("");
    setRuleNote("");
  };

  const handleWordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWord.trim()) return;
    onAddKnownWord(wordCategory, newWord.trim());
    setNewWord("");
  };

  const handleStyleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStyleNote.trim()) return;
    onAddStyleNote(newStyleNote.trim());
    setNewStyleNote("");
  };

  const vocabSections: Array<{
    category: GlossaryCategory;
    title: string;
    hint: string;
    items: string[];
  }> = [
    {
      category: "party",
      title: "জানা পার্টির নাম",
      hint: "সুজিত, মিনার, মিম...",
      items: glossary.knownParties,
    },
    {
      category: "color",
      title: "জানা কালারের নাম",
      hint: "মাষ্টার, মিষ্টি, কালো, লাক্স, বিস্কুট...",
      items: glossary.knownColors,
    },
    {
      category: "note",
      title: "জানা বিবরণ / কাপড়ের ধরন",
      hint: "ওড়না, থ্রি-পিস, শাড়ি...",
      items: glossary.knownNotes,
    },
    {
      category: "quality",
      title: "জানা কোয়ালিটি",
      hint: "৫০×৫০, ৬০×৮০...",
      items: glossary.knownQualities,
    },
  ];

  const styleNotes = glossary.handwritingStyleNotes || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 font-display">
            শব্দকোষ ও হাতের লেখা শিক্ষা
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            খাতায় হাতের লেখা কেমন ও কোন অক্ষরের টান দেখতে কী রকম লাগে তা এখানে মনে রাখা হয়, যাতে AI প্রতিটি হাতের লেখা সঠিকভাবে বুঝতে পারে।
          </p>
        </div>

        <button
          type="button"
          onClick={onSyncGlossaryOnly}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm sm:text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl sm:rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <CloudUpload className="w-4 h-4" aria-hidden="true" />
          <span>শুধু শব্দকোষ Google Sheet-এ সেভ করুন</span>
        </button>
      </div>

      {/* AI Brain Photo-Pair & JSON Training Section */}
      <section className="bg-white border border-teal-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Brain className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold text-slate-900 font-display">
                AI ব্রেইন ও ফটো ট্রেনিং (ছবি + সঠিক উত্তর শিখান)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                ১ নম্বর ছবিতে আসল খাতার ছবি, আর ২ নম্বর ছবিতে ঠিক করা/মার্ক করা ছবি বা নিচে সঠিক সংখ্যা/JSON দিন — সব API কী এই শেখা মেমোরি ব্যবহার করে পরের স্ক্যানে আরও নির্ভুল পড়বে।
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleExportBrain()}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>ব্রেইন ব্যাকআপ (JSON)</span>
            </button>
            <button
              type="button"
              onClick={() => importBrainRef.current?.click()}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5" aria-hidden="true" />
              <span>JSON ইমপোর্ট</span>
            </button>
            <input
              ref={importBrainRef}
              type="file"
              accept=".json,.txt,.csv,application/json,text/plain,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleImportBrainFile(f);
                e.target.value = "";
              }}
            />
          </div>
        </div>

        {/* Memory Stats Strip */}
        {memorySummary && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2 bg-teal-50/60 border border-teal-100 rounded-xl text-xs text-teal-950">
            <span>
              ট্রেনিং ছবি: <strong className="font-mono">{memorySummary.trainingPairCount}</strong>
            </span>
            <span>
              সংখ্যা/লেখার নিয়ম: <strong className="font-mono">{memorySummary.digitGuideRuleCount}</strong>
            </span>
            <span>
              মোট সংশোধন: <strong className="font-mono">{memorySummary.correctionCount}</strong>
            </span>
            {memorySummary.topDigitSwaps.length > 0 && (
              <span className="text-teal-900">
                বেশি ভুল হওয়া অঙ্ক:{" "}
                <span className="font-mono font-semibold">
                  {memorySummary.topDigitSwaps
                    .slice(0, 4)
                    .map((s) => `${s.pair.replace("->", "→")}(${s.count})`)
                    .join(", ")}
                </span>
              </span>
            )}
          </div>
        )}

        <form onSubmit={(e) => void handleTrainSubmit(e)} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Photo 1: Original */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                ১. আসল খাতার ছবি *
              </label>
              <button
                type="button"
                onClick={() => origInputRef.current?.click()}
                className={`w-full min-h-[104px] rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-1.5 p-2 transition-colors cursor-pointer ${
                  origPhoto
                    ? "border-teal-400 bg-teal-50/40"
                    : "border-slate-300 hover:border-teal-400 bg-slate-50/60"
                }`}
              >
                {origPhoto ? (
                  <div className="flex items-center gap-2.5 w-full">
                    <img
                      src={origPhoto}
                      alt="আসল খাতার ছবি"
                      className="w-16 h-16 object-cover rounded-lg border border-teal-200 shrink-0"
                    />
                    <span className="text-xs font-semibold text-teal-900 text-left">
                      আসল ছবি যুক্ত হয়েছে (বদলাতে ট্যাপ করুন)
                    </span>
                  </div>
                ) : (
                  <>
                    <Upload className="w-5 h-5 text-slate-400" aria-hidden="true" />
                    <span className="text-xs text-slate-600 font-medium">
                      আসল ছবি আপলোড করুন
                    </span>
                  </>
                )}
              </button>
              <input
                ref={origInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleSelectOrigPhoto(f);
                  e.target.value = "";
                }}
              />
            </div>

            {/* Photo 2: Corrected / Annotated */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                ২. ঠিক করা / মার্ক করা ছবি (ঐচ্ছিক)
              </label>
              <button
                type="button"
                onClick={() => markedInputRef.current?.click()}
                className={`w-full min-h-[104px] rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-1.5 p-2 transition-colors cursor-pointer ${
                  markedPhoto
                    ? "border-teal-400 bg-teal-50/40"
                    : "border-slate-300 hover:border-teal-400 bg-slate-50/60"
                }`}
              >
                {markedPhoto ? (
                  <div className="flex items-center gap-2.5 w-full">
                    <img
                      src={markedPhoto}
                      alt="ঠিক করা ছবি"
                      className="w-16 h-16 object-cover rounded-lg border border-teal-200 shrink-0"
                    />
                    <span className="text-xs font-semibold text-teal-900 text-left">
                      ঠিক করা ছবি যুক্ত হয়েছে (বদলাতে ট্যাপ করুন)
                    </span>
                  </div>
                ) : (
                  <>
                    <ImageIcon className="w-5 h-5 text-slate-400" aria-hidden="true" />
                    <span className="text-xs text-slate-600 font-medium">
                      মার্ক করা / সঠিক ছবি দিন
                    </span>
                  </>
                )}
              </button>
              <input
                ref={markedInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleSelectMarkedPhoto(f);
                  e.target.value = "";
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-5">
              <label className="block text-xs text-slate-600 mb-1">
                নাম / নোট (ঐচ্ছিক)
              </label>
              <input
                type="text"
                value={trainLabel}
                onChange={(e) => setTrainLabel(e.target.value)}
                placeholder="যেমন: সিরিয়াল 633 — ৪ ও ৮ চেনার উদাহরণ"
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-teal-600"
              />
            </div>
            <div className="sm:col-span-7 flex items-end">
              <button
                type="button"
                onClick={() => truthFileRef.current?.click()}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors cursor-pointer"
              >
                <FileJson className="w-4 h-4 text-teal-700" aria-hidden="true" />
                <span>সঠিক JSON / CSV / TXT ফাইল থেকে লেখা লোড করুন</span>
              </button>
              <input
                ref={truthFileRef}
                type="file"
                accept=".json,.txt,.csv,application/json,text/plain,text/csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleGroundTruthFile(f);
                  e.target.value = "";
                }}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-600 mb-1">
              সঠিক লেখা / সংখ্যা / JSON পেস্ট করুন (২য় ছবি না দিলে এটি আবশ্যক)
            </label>
            <textarea
              value={groundTruthText}
              onChange={(e) => setGroundTruthText(e.target.value)}
              rows={3}
              placeholder={`উদাহরণ:\n১ম লাইন: পেস্ট 345 (আগে AI 845 পড়েছিল, বাংলা ৪ দেখতে 8-এর মতো)\n২য় লাইন: কালো 279 (৭ এর গোল বড়)\nঅথবা অন্য জায়গা থেকে স্ক্যান করা JSON পেস্ট করুন...`}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-teal-600 font-mono"
            />
          </div>

          <button
            type="submit"
            disabled={isTraining}
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors cursor-pointer disabled:opacity-60"
          >
            {isTraining ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Brain className="w-4 h-4" aria-hidden="true" />
            )}
            <span>
              {isTraining
                ? "AI বিশ্লেষণ করে শিখছে..."
                : "AI-কে শেখান ও মেমোরিতে সেভ করুন"}
            </span>
          </button>
        </form>

        {trainMessage && (
          <div
            className={`px-3.5 py-2.5 rounded-xl text-xs font-medium flex items-start gap-2 ${
              trainMessage.type === "ok"
                ? "bg-emerald-50 border border-emerald-200 text-emerald-900"
                : "bg-red-50 border border-red-200 text-red-800"
            }`}
          >
            {trainMessage.type === "ok" && (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" aria-hidden="true" />
            )}
            <span>{trainMessage.text}</span>
          </div>
        )}

        {extractedPreview.length > 0 && (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
            <p className="text-xs font-semibold text-slate-800">
              AI নতুন যে নিয়মগুলো শিখেছে:
            </p>
            <ul className="list-disc pl-4 space-y-0.5 text-xs text-slate-700">
              {extractedPreview.map((r, idx) => (
                <li key={idx}>{r}</li>
              ))}
            </ul>
          </div>
        )}

        {memorySummary && memorySummary.trainingPairs.length > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-800">
              সংরক্ষিত ট্রেনিং উদাহরণ ({memorySummary.trainingPairs.length}/6) — ছবিসহ
            </h3>
            <div className="space-y-2.5">
              {memorySummary.trainingPairs.map((tp) => {
                const isExpanded = expandedPairId === tp.id;
                const dateLabel = tp.createdAt
                  ? new Date(tp.createdAt).toLocaleString("en-GB", {
                      day: "2-digit",
                      month: "2-digit",
                      year: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "";
                return (
                  <div
                    key={tp.id}
                    className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2"
                  >
                    <div className="flex items-start gap-3">
                      {tp.imageDataUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewPairImage({
                              label: tp.label,
                              imageDataUrl: tp.imageDataUrl!,
                            })
                          }
                          title="বড় করে ছবি দেখুন"
                          className="w-16 h-20 sm:w-20 sm:h-24 rounded-lg overflow-hidden border border-slate-200 bg-white shrink-0 cursor-pointer hover:ring-2 hover:ring-teal-500/40 transition-all"
                        >
                          <img
                            src={tp.imageDataUrl}
                            alt={tp.label}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ) : (
                        <div className="w-16 h-20 sm:w-20 sm:h-24 rounded-lg border border-dashed border-slate-300 bg-white flex flex-col items-center justify-center text-[10px] text-slate-400 shrink-0 text-center px-1">
                          <FileJson className="w-4 h-4 mb-1" aria-hidden="true" />
                          <span>শুধু JSON</span>
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 break-words">
                              {tp.label}
                            </div>
                            {dateLabel && (
                              <div className="text-[10px] font-mono text-slate-500">
                                {dateLabel}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleDeleteTrainingPair(tp.id)}
                            aria-label="ট্রেনিং উদাহরণ মুছুন"
                            className="min-h-[32px] min-w-[32px] flex items-center justify-center text-slate-400 hover:text-red-600 rounded-lg cursor-pointer shrink-0 -mr-1 -mt-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {tp.extractedRules.length > 0 ? (
                          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-700 leading-relaxed">
                            {(isExpanded
                              ? tp.extractedRules
                              : tp.extractedRules.slice(0, 3)
                            ).map((r, idx) => (
                              <li key={idx} className="break-words">
                                {r}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <div className="text-[11px] text-slate-500 break-words line-clamp-2">
                            {tp.groundTruthPreview}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-3 pt-0.5">
                          {tp.imageDataUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewPairImage({
                                  label: tp.label,
                                  imageDataUrl: tp.imageDataUrl!,
                                })
                              }
                              className="text-[11px] font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
                            >
                              ছবি বড় করে দেখুন
                            </button>
                          )}
                          {(tp.groundTruthText || tp.extractedRules.length > 3) && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedPairId(isExpanded ? null : tp.id)
                              }
                              className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 cursor-pointer"
                            >
                              {isExpanded
                                ? "সংক্ষিপ্ত করুন"
                                : "সব শেখানো তথ্য / JSON দেখুন"}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {isExpanded && tp.groundTruthText && (
                      <pre className="p-2.5 bg-white border border-slate-200 rounded-lg text-[10px] font-mono text-slate-700 whitespace-pre-wrap break-words max-h-60 overflow-y-auto">
                        {tp.groundTruthText}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {previewPairImage && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewPairImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/75 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl border border-slate-200"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-slate-900 truncate">
                {previewPairImage.label}
              </p>
              <button
                type="button"
                onClick={() => setPreviewPairImage(null)}
                aria-label="বন্ধ করুন"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3 bg-slate-100 max-h-[75vh] overflow-auto flex justify-center">
              <img
                src={previewPairImage.imageDataUrl}
                alt={previewPairImage.label}
                className="max-w-full h-auto rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Add Known Words Directly to Vocabulary */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
          <h2 className="text-base font-bold text-slate-900 font-display">
            নতুন শব্দ শব্দভাণ্ডারে যোগ করুন
          </h2>
        </div>

        <form onSubmit={handleWordSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-4">
            <label className="block text-xs text-slate-500 mb-1">ধরন বেছে নিন</label>
            <select
              value={wordCategory}
              onChange={(e) => setWordCategory(e.target.value as GlossaryCategory)}
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-teal-600"
            >
              <option value="party">পার্টির নাম</option>
              <option value="color">কালারের নাম</option>
              <option value="note">বিবরণ (যেমন: ওড়না)</option>
              <option value="quality">কোয়ালিটি (যেমন: ৬০×৮০)</option>
            </select>
          </div>
          <div className="sm:col-span-5">
            <label className="block text-xs text-slate-500 mb-1">সঠিক বাংলা শব্দ লিখুন</label>
            <input
              type="text"
              value={newWord}
              onChange={(e) => setNewWord(e.target.value)}
              placeholder="যেমন: মিম বা লাক্স বা ওড়না"
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-teal-600"
            />
          </div>
          <div className="sm:col-span-3 flex items-end">
            <button
              type="submit"
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>শব্দ যোগ করুন</span>
            </button>
          </div>
        </form>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
          {vocabSections.map((sec) => (
            <div key={sec.category} className="space-y-2">
              <div className="flex items-baseline justify-between">
                <h3 className="text-xs font-semibold text-slate-800">
                  {sec.title} ({formatPlainNumber(sec.items.length, digitMode)})
                </h3>
                <span className="text-[11px] text-slate-400">{sec.hint}</span>
              </div>
              {sec.items.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">এখনো কোনো শব্দ নেই</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {sec.items.map((word) => (
                    <button
                      key={`${sec.category}_${word}`}
                      type="button"
                      onClick={() => onRemoveKnownWord(sec.category, word)}
                      title={`“${word}” সরান`}
                      className="min-h-[40px] inline-flex items-center gap-2 px-3 py-1.5 text-sm bg-slate-50 hover:bg-red-50 text-slate-800 hover:text-red-700 border border-slate-200 hover:border-red-200 rounded-lg transition-colors cursor-pointer"
                    >
                      <span>{word}</span>
                      <X className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* General Handwriting Style Observations */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <PenTool className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-base font-bold text-slate-900 font-display">
              হাতের লেখার সাধারণ ধরন ({formatPlainNumber(styleNotes.length, digitMode)})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              খাতার লেখকের অক্ষর, মাত্রা বা সংখ্যার টান কেমন হয় তা এখানে জমা থাকে।
            </p>
          </div>
        </div>

        <form onSubmit={handleStyleSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-9">
            <input
              type="text"
              value={newStyleNote}
              onChange={(e) => setNewStyleNote(e.target.value)}
              placeholder="যেমন: ৭ ও ১ লিখতে নিচে বাঁকা টান থাকে, বা মাত্রা ছাড়া দ্রুত লেখা"
              aria-label="হাতের লেখার ধরন লিখুন"
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-teal-600"
            />
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-xl transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>ধরন যোগ করুন</span>
            </button>
          </div>
        </form>

        {styleNotes.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100">
            {styleNotes.map((note) => (
              <div
                key={note}
                className="flex items-start justify-between gap-2 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 leading-relaxed"
              >
                <span>{note}</span>
                <button
                  type="button"
                  onClick={() => onRemoveStyleNote(note)}
                  aria-label="হাতের লেখার ধরন মুছুন"
                  className="min-h-[32px] min-w-[32px] flex items-center justify-center text-slate-400 hover:text-red-600 rounded-lg cursor-pointer shrink-0 -mr-1 -mt-0.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Correction Rules Section */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 font-display">
            হাতের লেখা সংশোধনের নিয়ম ({formatPlainNumber(glossary.corrections.length, digitMode)})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            খাতায় ভুল পড়া হলে ঠিক করার সময় AI ছবি দেখে অক্ষরের টান শিখে নেয়; আপনি চাইলে নিজেও হাতের লেখার ধরন লিখে দিতে পারেন।
          </p>
        </div>

        <form onSubmit={handleRuleSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-3">
            <label className="block text-xs text-slate-500 mb-1">ধরন</label>
            <select
              value={ruleCategory}
              onChange={(e) => setRuleCategory(e.target.value as GlossaryCategory)}
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-teal-600"
            >
              <option value="party">পার্টির নাম</option>
              <option value="color">কালারের নাম</option>
              <option value="note">বিবরণ</option>
              <option value="quality">কোয়ালিটি</option>
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="block text-xs text-slate-500 mb-1">হাতের লেখায় যা মনে হয়েছিল</label>
            <input
              type="text"
              value={ruleFrom}
              onChange={(e) => setRuleFrom(e.target.value)}
              placeholder="যেমন: লাল"
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-teal-600"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-xs text-slate-500 mb-1">আসল যা লেখা হয়েছে</label>
            <input
              type="text"
              value={ruleTo}
              onChange={(e) => setRuleTo(e.target.value)}
              placeholder="যেমন: লাক্স"
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-teal-600"
            />
          </div>
          <div className="sm:col-span-3 flex items-end">
            <button
              type="submit"
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>নিয়ম যোগ করুন</span>
            </button>
          </div>
          <div className="sm:col-span-12">
            <label className="block text-xs text-slate-500 mb-1">
              হাতের লেখা দেখতে কেমন / কেন ভুল হয় (ঐচ্ছিক)
            </label>
            <input
              type="text"
              value={ruleNote}
              onChange={(e) => setRuleNote(e.target.value)}
              placeholder="যেমন: ম-এর উপরের অংশ খোলা থাকায় দেখতে ল-এর মতো লাগে"
              className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-teal-600"
            />
          </div>
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100">
          {glossary.corrections.map((rule) => (
            <div
              key={rule.id}
              className="flex items-start justify-between gap-2 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
            >
              <div className="min-w-0 space-y-1">
                <div className="truncate">
                  <span className="text-xs text-slate-400 mr-1.5">
                    {rule.category === "party"
                      ? "পার্টি:"
                      : rule.category === "color"
                      ? "কালার:"
                      : rule.category === "note"
                      ? "বিবরণ:"
                      : "কোয়ালিটি:"}
                  </span>
                  <span className="text-slate-500 line-through">{rule.from}</span>
                  <span className="mx-1.5 text-slate-400">→</span>
                  <span className="font-semibold text-slate-900">{rule.to}</span>
                </div>
                {rule.handwritingNote && (
                  <p className="text-[11px] text-teal-800 leading-snug break-words">
                    হাতের ধরন: {rule.handwritingNote}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDeleteCorrectionRule(rule.id)}
                aria-label="নিয়ম মুছুন"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-red-600 rounded-lg cursor-pointer shrink-0 -mr-1.5 -mt-0.5"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
