import React from "react";
import { Upload } from "lucide-react";

export type AppView = "workspace" | "grey" | "sheets" | "glossary" | "photo" | "saved";

interface TopBarProps {
  activeView: AppView;
  onChangeView: (view: AppView) => void;
  onOpenUpload: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onChangeView,
  onOpenUpload,
}) => {
  const navItems: Array<{ id: AppView; label: string }> = [
    { id: "workspace", label: "হিসাব বোর্ড" },
    { id: "grey", label: "গ্রে এন্ট্রি" },
    { id: "sheets", label: "গুগল শিট সার্চ" },
    { id: "glossary", label: "শব্দকোষ ও AI" },
    { id: "photo", label: "খাতার ছবি" },
    { id: "saved", label: "সংরক্ষিত খাতা" },
  ];

  return (
    <header className="no-print relative md:sticky md:top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-4 md:gap-8">
        <button
          type="button"
          onClick={() => onChangeView("workspace")}
          className="text-lg md:text-xl font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded"
        >
          খাতা হিসাব
        </button>

        <nav
          aria-label="প্রধান নেভিগেশন"
          className="hidden md:flex items-center gap-6 overflow-x-auto"
        >
          {navItems.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeView(item.id)}
                className={`text-sm font-medium py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded-t ${
                  isActive
                    ? "border-teal-700 text-teal-800"
                    : "border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onOpenUpload}
            className="min-h-[40px] md:min-h-0 inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
          >
            <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>নতুন ছবি আপলোড</span>
          </button>
        </div>
      </div>
    </header>
  );
};
