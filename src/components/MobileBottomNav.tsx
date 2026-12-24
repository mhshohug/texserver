import React from "react";
import { Calculator, Layers, Search, BookOpen, FolderOpen } from "lucide-react";
import type { AppView } from "./TopBar";

interface MobileBottomNavProps {
  activeView: AppView;
  onChangeView: (view: AppView) => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeView,
  onChangeView,
}) => {
  const items: Array<{
    id: AppView;
    label: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { id: "workspace", label: "হিসাব", icon: Calculator },
    { id: "grey", label: "গ্রে এন্ট্রি", icon: Layers },
    { id: "sheets", label: "শিট সার্চ", icon: Search },
    { id: "glossary", label: "শব্দকোষ", icon: BookOpen },
    { id: "saved", label: "সংরক্ষিত", icon: FolderOpen },
  ];

  return (
    <nav
      aria-label="মোবাইল নেভিগেশন"
      className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const isActive =
          activeView === item.id ||
          (activeView === "photo" && item.id === "workspace");
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChangeView(item.id)}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
              isActive ? "text-teal-800 font-semibold" : "text-slate-500"
            }`}
          >
            <Icon className="w-5 h-5" aria-hidden="true" />
            <span className="text-[11px] leading-none">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
};
