import React from "react";
import { Plus, Trash2, AlertTriangle } from "lucide-react";
import type { DigitMode, LedgerParty } from "../types/ledger";
import {
  countPartyBundles,
  formatNumber,
  formatPlainNumber,
  getColorSwatchHex,
  sumColorYards,
  sumPartyYards,
} from "../utils/bengaliNumbers";
import { FlexNumberInput } from "./FlexNumberInput";

interface PartyCardProps {
  party: LedgerParty;
  partyIndex: number;
  digitMode: DigitMode;
  onUpdatePartyField: (
    partyId: string,
    field: "partyName" | "itemNote" | "serialNumber" | "quality",
    value: string
  ) => void;
  onLearnPartyField: (
    partyId: string,
    field: "partyName" | "itemNote" | "quality"
  ) => void;
  onDeleteParty: (partyId: string) => void;
  onAddColor: (partyId: string) => void;
  onUpdateColorName: (partyId: string, colorId: string, colorName: string) => void;
  onLearnColorName: (partyId: string, colorId: string) => void;
  onDeleteColor: (partyId: string, colorId: string) => void;
  onAddRow: (partyId: string, colorId: string) => void;
  onUpdateRow: (
    partyId: string,
    colorId: string,
    rowId: string,
    field: "meter" | "cutPiece" | "yards" | "uncertain",
    value: number | null | boolean
  ) => void;
  onDeleteRow: (partyId: string, colorId: string, rowId: string) => void;
}

export const PartyCard: React.FC<PartyCardProps> = ({
  party,
  partyIndex,
  digitMode,
  onUpdatePartyField,
  onLearnPartyField,
  onDeleteParty,
  onAddColor,
  onUpdateColorName,
  onLearnColorName,
  onDeleteColor,
  onAddRow,
  onUpdateRow,
  onDeleteRow,
}) => {
  const partyTotal = sumPartyYards(party);
  const partyBundles = countPartyBundles(party);

  return (
    <article className="bg-white border border-slate-200 rounded-2xl sm:rounded-xl overflow-hidden">
      <div className="px-4 sm:px-5 py-4 flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2 flex-1 min-w-[220px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {formatPlainNumber(partyIndex + 1, digitMode)}.
            </span>
            <input
              type="text"
              value={party.partyName}
              aria-label="পার্টির নাম"
              placeholder="পার্টির নাম"
              onChange={(e) => onUpdatePartyField(party.id, "partyName", e.target.value)}
              onBlur={() => onLearnPartyField(party.id, "partyName")}
              className="min-h-[40px] sm:min-h-0 text-lg font-bold text-slate-900 font-display bg-transparent border-b border-slate-200 sm:border-transparent hover:border-slate-300 focus:border-teal-600 focus:outline-none px-1 -mx-1 py-1 w-36 sm:w-44"
            />
            <span className="text-slate-300 text-xs" aria-hidden="true">/</span>
            <input
              type="text"
              value={party.itemNote || ""}
              aria-label="কাপড়ের ধরন বা নোট (যেমন: ওড়না)"
              placeholder="বিবরণ (যেমন: ওড়না)"
              onChange={(e) => onUpdatePartyField(party.id, "itemNote", e.target.value)}
              onBlur={() => onLearnPartyField(party.id, "itemNote")}
              className="min-h-[40px] sm:min-h-0 text-sm font-medium text-teal-800 bg-transparent border-b border-slate-200 sm:border-transparent hover:border-slate-300 focus:border-teal-600 focus:outline-none px-1 py-1 w-32 placeholder:text-slate-400 placeholder:font-normal placeholder:text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1">
              <span className="text-slate-400">সিরিয়াল:</span>
              <input
                type="text"
                value={party.serialNumber}
                aria-label="সিরিয়াল নাম্বার"
                placeholder="L-৬৯০"
                onChange={(e) => onUpdatePartyField(party.id, "serialNumber", e.target.value)}
                className="min-h-[36px] sm:min-h-0 font-mono font-medium text-slate-800 bg-transparent border-b border-slate-200 sm:border-transparent hover:border-slate-300 focus:border-teal-600 focus:outline-none w-20 px-0.5"
              />
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="inline-flex items-center gap-1">
              <span className="text-slate-400">কোয়ালিটি:</span>
              <input
                type="text"
                value={party.quality}
                aria-label="কাপড়ের কোয়ালিটি"
                placeholder="৫০×৫০"
                onChange={(e) => onUpdatePartyField(party.id, "quality", e.target.value)}
                onBlur={() => onLearnPartyField(party.id, "quality")}
                className="min-h-[36px] sm:min-h-0 font-mono font-medium text-slate-800 bg-transparent border-b border-slate-200 sm:border-transparent hover:border-slate-300 focus:border-teal-600 focus:outline-none w-20 px-0.5"
              />
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>{formatPlainNumber(party.colors.length, digitMode)} কালার</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>{formatPlainNumber(partyBundles, digitMode)} বান্ডিল</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="text-right">
            <p className="text-xs text-slate-500">পার্টির মোট গজ</p>
            <p className="text-xl font-bold text-teal-800 font-mono tabular-nums">
              {formatNumber(partyTotal, digitMode)}{" "}
              <span className="text-xs font-sans font-medium text-slate-600">গজ</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => onDeleteParty(party.id)}
            title="পার্টি মুছুন"
            aria-label={`${party.partyName} পার্টি মুছুন`}
            className="no-print min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors cursor-pointer -mr-2"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Color-wise Instant Breakdown Strip */}
      <div className="px-4 sm:px-5 py-3 bg-slate-50/80 border-y border-slate-200 space-y-1.5">
        {party.colors.length === 0 ? (
          <p className="text-xs text-slate-500">কোনো কালার যোগ করা হয়নি।</p>
        ) : (
          party.colors.map((color) => {
            const colorTotal = sumColorYards(color);
            const parts = color.rows.map((r) => formatPlainNumber(r.yards, digitMode));
            const formula =
              parts.length > 1
                ? `${parts.join(" + ")} = `
                : parts.length === 1
                ? `${parts[0]} = `
                : "";

            return (
              <div
                key={color.id}
                className="flex flex-wrap items-baseline justify-between gap-2 text-sm py-0.5"
              >
                <div className="flex items-baseline gap-2 min-w-0 flex-1">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0 self-center"
                    style={{ backgroundColor: getColorSwatchHex(color.colorName) }}
                    aria-hidden="true"
                  />
                  <span className="font-semibold text-slate-800 shrink-0">
                    {color.colorName}:
                  </span>
                  <span className="text-xs text-slate-500 font-mono tabular-nums break-words">
                    {formula}
                    <span className="font-semibold text-slate-800">
                      {formatNumber(colorTotal, digitMode)} গজ
                    </span>
                  </span>
                </div>
                <div className="text-xs text-slate-500 shrink-0 tabular-nums">
                  {formatPlainNumber(color.rows.length, digitMode)} বান্ডিল
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Detailed Editable Table per Color Group */}
      <div className="divide-y divide-slate-200">
        {party.colors.map((color) => {
          const colorTotal = sumColorYards(color);
          return (
            <div key={color.id} className="py-3">
              <div className="px-4 sm:px-5 pb-2 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-3 h-3 rounded-xs shrink-0"
                    style={{ backgroundColor: getColorSwatchHex(color.colorName) }}
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={color.colorName}
                    aria-label="কালারের নাম"
                    placeholder="কালারের নাম"
                    onChange={(e) => onUpdateColorName(party.id, color.id, e.target.value)}
                    onBlur={() => onLearnColorName(party.id, color.id)}
                    className="min-h-[40px] sm:min-h-0 text-sm font-semibold text-slate-900 bg-transparent border-b border-slate-200 sm:border-transparent hover:border-slate-300 focus:border-teal-600 focus:outline-none px-1 -mx-1 w-28 sm:w-32"
                  />
                  <span className="text-xs text-slate-400">·</span>
                  <span className="text-xs font-mono tabular-nums font-semibold text-teal-800 whitespace-nowrap">
                    মোট {formatNumber(colorTotal, digitMode)} গজ
                  </span>
                </div>

                <div className="no-print flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onAddRow(party.id, color.id)}
                    className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-teal-800 hover:bg-teal-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>সারি যোগ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteColor(party.id, color.id)}
                    title="কালার মুছুন"
                    aria-label={`${color.colorName} কালার মুছুন`}
                    className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-y border-slate-100 bg-slate-50/50 text-xs text-slate-500">
                      <th className="py-2 pl-4 sm:pl-5 pr-2 text-left font-medium w-12">
                        বান্ডিল
                      </th>
                      <th className="py-2 px-2 text-right font-medium">
                        মিটার (বাদ)
                      </th>
                      <th className="py-2 px-2 text-right font-medium">
                        কাট পিছ
                      </th>
                      <th className="py-2 px-2 text-right font-semibold text-slate-700">
                        গজ (হিসাব)
                      </th>
                      <th className="no-print py-2 pl-2 pr-3 sm:pr-5 w-11 text-right font-medium">
                        <span className="sr-only">মুছুন</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {color.rows.map((row, rowIdx) => (
                      <tr
                        key={row.id}
                        className={`hover:bg-slate-50/80 transition-colors ${
                          row.uncertain ? "bg-amber-50/50" : ""
                        }`}
                      >
                        <td className="py-1.5 pl-4 sm:pl-5 pr-2 text-xs text-slate-400 font-mono tabular-nums">
                          {formatPlainNumber(rowIdx + 1, digitMode)}
                          {row.uncertain && (
                            <AlertTriangle
                              className="inline-block w-3.5 h-3.5 text-amber-600 ml-1"
                              aria-label="হাতের লেখা যাচাই করুন"
                            />
                          )}
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <FlexNumberInput
                            value={row.meter}
                            digitMode={digitMode}
                            allowNull
                            placeholder="—"
                            ariaLabel="মিটার (বাদ)"
                            onChange={(val) =>
                              onUpdateRow(party.id, color.id, row.id, "meter", val)
                            }
                            className="w-16 sm:w-20 min-h-[38px] sm:min-h-0 text-right text-xs text-slate-400 line-through decoration-slate-300 bg-transparent hover:bg-slate-100/70"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <FlexNumberInput
                            value={row.cutPiece}
                            digitMode={digitMode}
                            allowNull
                            placeholder="—"
                            ariaLabel="কাট পিছ"
                            onChange={(val) =>
                              onUpdateRow(party.id, color.id, row.id, "cutPiece", val)
                            }
                            className="w-14 sm:w-16 min-h-[38px] sm:min-h-0 text-right text-xs text-amber-700 bg-transparent hover:bg-slate-100/70"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <FlexNumberInput
                            value={row.yards}
                            digitMode={digitMode}
                            allowNull={false}
                            ariaLabel="গজ"
                            onChange={(val) => {
                              onUpdateRow(
                                party.id,
                                color.id,
                                row.id,
                                "yards",
                                val ?? 0
                              );
                              if (row.uncertain) {
                                onUpdateRow(
                                  party.id,
                                  color.id,
                                  row.id,
                                  "uncertain",
                                  false
                                );
                              }
                            }}
                            className="w-20 sm:w-24 min-h-[40px] sm:min-h-0 text-right font-semibold text-slate-900 bg-slate-50/70 hover:bg-teal-50/70 border border-slate-200/80"
                          />
                        </td>
                        <td className="no-print py-1.5 pl-1 pr-3 sm:pr-5 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteRow(party.id, color.id, row.id)}
                            title="সারি মুছুন"
                            aria-label="সারি মুছুন"
                            className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center p-1.5 text-slate-300 hover:text-red-600 rounded-lg transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </div>

      <div className="no-print px-4 sm:px-5 py-2.5 bg-slate-50/50 border-t border-slate-200 flex items-center justify-between">
        <button
          type="button"
          onClick={() => onAddColor(party.id)}
          className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 text-xs font-medium text-teal-800 hover:text-teal-900 py-1.5 px-2 -mx-2 rounded-lg hover:bg-teal-50 transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>এই পার্টিতে নতুন কালার যোগ করুন</span>
        </button>
      </div>
    </article>
  );
};
