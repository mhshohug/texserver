import React, { useState } from "react";
import { BookOpen, CloudUpload, Plus, Trash2, X } from "lucide-react";
import type {
  DigitMode,
  GlossaryCategory,
  LearningGlossary,
} from "../types/ledger";
import { formatPlainNumber } from "../utils/bengaliNumbers";

interface GlossaryViewProps {
  glossary: LearningGlossary;
  digitMode: DigitMode;
  onAddCorrectionRule: (
    category: GlossaryCategory,
    from: string,
    to: string
  ) => void;
  onDeleteCorrectionRule: (ruleId: string) => void;
  onAddKnownWord: (category: GlossaryCategory, word: string) => void;
  onRemoveKnownWord: (category: GlossaryCategory, word: string) => void;
  onSyncGlossaryOnly: () => void;
}

export const GlossaryView: React.FC<GlossaryViewProps> = ({
  glossary,
  digitMode,
  onAddCorrectionRule,
  onDeleteCorrectionRule,
  onAddKnownWord,
  onRemoveKnownWord,
  onSyncGlossaryOnly,
}) => {
  const [ruleCategory, setRuleCategory] = useState<GlossaryCategory>("party");
  const [ruleFrom, setRuleFrom] = useState("");
  const [ruleTo, setRuleTo] = useState("");

  const [wordCategory, setWordCategory] = useState<GlossaryCategory>("party");
  const [newWord, setNewWord] = useState("");

  const handleRuleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleFrom.trim() || !ruleTo.trim()) return;
    onAddCorrectionRule(ruleCategory, ruleFrom.trim(), ruleTo.trim());
    setRuleFrom("");
    setRuleTo("");
  };

  const handleWordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWord.trim()) return;
    onAddKnownWord(wordCategory, newWord.trim());
    setNewWord("");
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 font-display">
            শব্দকোষ ও AI হাতের লেখা শিক্ষা
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            খাতার শিট আপলোড না করেই এখানে পার্টি, কালার ও ভুল-সঠিক নিয়ম সেভ করলে AI প্রতিদিনের ছবি আরও নির্ভুল পড়বে।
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

      {/* Correction Rules Section */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 font-display">
            ভুল → সঠিক সংশোধনের নিয়ম ({formatPlainNumber(glossary.corrections.length, digitMode)})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            হাতের লেখায় কোনো শব্দ দেখতে অন্য শব্দের মতো হলে এখানে নিয়ম যোগ করে রাখুন।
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
            <label className="block text-xs text-slate-500 mb-1">ভুল করে যা পড়ে</label>
            <input
              type="text"
              value={ruleFrom}
              onChange={(e) => setRuleFrom(e.target.value)}
              placeholder="যেমন: লাল"
              className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:border-teal-600"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-xs text-slate-500 mb-1">আসল সঠিক শব্দ</label>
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
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100">
          {glossary.corrections.map((rule) => (
            <div
              key={rule.id}
              className="flex items-center justify-between gap-2 px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm"
            >
              <div className="min-w-0 truncate">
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
              <button
                type="button"
                onClick={() => onDeleteCorrectionRule(rule.id)}
                aria-label="নিয়ম মুছুন"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-red-600 rounded-lg cursor-pointer shrink-0 -mr-1.5"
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
