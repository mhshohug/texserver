import React from "react";
import { Plus, Trash2, AlertTriangle } from "lucide-react";
import type { DigitMode, LedgerParty } from "../types/ledger";
import {
  countPartyBundles,
  formatNumber,
  formatPlainNumber,
  getColorSwatchHex,
  getEffectiveColorPartyName,
  getEffectiveColorSerial,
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
    field: "partyName" | "itemNote" | "serialNumber" | "quality"
  ) => void;
  onLearnRowField?: (
    partyId: string,
    colorId: string,
    rowId: string,
    field: "meter" | "cutPiece" | "yards",
    value: number | null
  ) => void;
  onDeleteParty: (partyId: string) => void;
  onAddColor: (partyId: string) => void;
  onUpdateColorName: (partyId: string, colorId: string, colorName: string) => void;
  onUpdateColorMeta: (
    partyId: string,
    colorId: string,
    field: "partyName" | "serialNumber",
    value: string
  ) => void;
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
  onLearnRowField,
  onDeleteParty,
  onAddColor,
  onUpdateColorName,
  onUpdateColorMeta,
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
      {/* Party Header — Clean non-overlapping mobile & desktop layout */}
      <div className="px-4 sm:px-5 py-4 space-y-3">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex-1 min-w-0 grid grid-cols-12 gap-2 sm:flex sm:items-center sm:gap-2">
            <div className="col-span-7 flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                {formatPlainNumber(partyIndex + 1, digitMode)}.
              </span>
              <input
                type="text"
                value={party.partyName}
                aria-label="পার্টির নাম"
                placeholder="পার্টির নাম"
                onChange={(e) => onUpdatePartyField(party.id, "partyName", e.target.value)}
                onBlur={() => onLearnPartyField(party.id, "partyName")}
                className="w-full sm:w-40 min-w-0 min-h-[40px] sm:min-h-0 text-base sm:text-lg font-bold text-slate-900 font-display bg-slate-50/70 sm:bg-transparent border border-slate-200 sm:border-0 sm:border-b sm:border-transparent hover:border-slate-300 focus:border-teal-600 focus:bg-white focus:outline-none rounded-lg sm:rounded-none px-2.5 sm:px-1 py-1"
              />
            </div>

            <span className="hidden sm:inline text-slate-300 text-xs" aria-hidden="true">
              /
            </span>

            <div className="col-span-5 min-w-0">
              <input
                type="text"
                value={party.itemNote || ""}
                aria-label="কাপড়ের ধরন বা নোট (যেমন: ওড়না)"
                placeholder="বিবরণ (ওড়না)"
                onChange={(e) => onUpdatePartyField(party.id, "itemNote", e.target.value)}
                onBlur={() => onLearnPartyField(party.id, "itemNote")}
                className="w-full sm:w-32 min-w-0 min-h-[40px] sm:min-h-0 text-sm font-medium text-teal-800 bg-slate-50/70 sm:bg-transparent border border-slate-200 sm:border-0 sm:border-b sm:border-transparent hover:border-slate-300 focus:border-teal-600 focus:bg-white focus:outline-none rounded-lg sm:rounded-none px-2.5 sm:px-1 py-1 placeholder:text-slate-400 placeholder:font-normal placeholder:text-xs"
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="hidden sm:block text-right">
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
              className="no-print min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors cursor-pointer -mr-1.5"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Serial, Quality & Counts — Structured grid on mobile, inline row on desktop */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2 sm:gap-x-3 text-xs text-slate-600">
          <label className="flex items-center gap-1.5 bg-slate-50 sm:bg-transparent border border-slate-200/80 sm:border-0 rounded-lg px-2.5 sm:px-0 py-1 sm:py-0 min-w-0">
            <span className="text-slate-400 shrink-0">সিরিয়াল:</span>
            <input
              type="text"
              value={party.serialNumber}
              aria-label="সিরিয়াল নাম্বার"
              placeholder="690"
              onChange={(e) => onUpdatePartyField(party.id, "serialNumber", e.target.value)}
              onBlur={() => onLearnPartyField(party.id, "serialNumber")}
              className="w-full sm:w-20 min-w-0 min-h-[28px] sm:min-h-0 font-mono font-semibold text-slate-800 bg-transparent sm:border-b sm:border-transparent hover:border-slate-300 focus:border-teal-600 focus:outline-none"
            />
            {party.serialAutoFilled && party.serialNumber && (
              <span className="text-[10px] font-medium text-teal-700 shrink-0 whitespace-nowrap">
                (আগের থেকে)
              </span>
            )}
          </label>

          <label className="flex items-center gap-1.5 bg-slate-50 sm:bg-transparent border border-slate-200/80 sm:border-0 rounded-lg px-2.5 sm:px-0 py-1 sm:py-0 min-w-0">
            <span className="text-slate-400 shrink-0">কোয়ালিটি:</span>
            <input
              type="text"
              value={party.quality}
              aria-label="কাপড়ের কোয়ালিটি"
              placeholder="50×50"
              onChange={(e) => onUpdatePartyField(party.id, "quality", e.target.value)}
              onBlur={() => onLearnPartyField(party.id, "quality")}
              className="w-full sm:w-20 min-w-0 min-h-[28px] sm:min-h-0 font-mono font-semibold text-slate-800 bg-transparent sm:border-b sm:border-transparent hover:border-slate-300 focus:border-teal-600 focus:outline-none"
            />
          </label>

          <div className="col-span-2 flex items-center justify-between sm:justify-start gap-2 pt-1 sm:pt-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>{formatPlainNumber(party.colors.length, digitMode)} কালার</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>{formatPlainNumber(partyBundles, digitMode)} বান্ডিল</span>
            </div>

            <div className="sm:hidden text-right">
              <span className="text-xs text-slate-500 mr-1">মোট:</span>
              <span className="text-base font-bold text-teal-800 font-mono tabular-nums">
                {formatNumber(partyTotal, digitMode)} গজ
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Color-wise Instant Breakdown Strip */}
      <div className="px-4 sm:px-5 py-3 bg-slate-50/80 border-y border-slate-200 space-y-2">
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

            const effParty = getEffectiveColorPartyName(party, color);
            const effSerial = getEffectiveColorSerial(party, color);

            return (
              <div
                key={color.id}
                className="flex items-start justify-between gap-2 text-sm py-0.5"
              >
                <div className="flex items-baseline gap-2 min-w-0 flex-1">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0 self-center"
                    style={{ backgroundColor: getColorSwatchHex(color.colorName) }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-slate-800 mr-1.5">
                      {color.colorName}
                    </span>
                    {(effParty || effSerial) && (
                      <span className="text-[11px] text-slate-500 mr-1.5 whitespace-nowrap">
                        ({effParty}
                        {effParty && effSerial ? " · " : ""}
                        {effSerial && (
                          <span className="font-mono">{effSerial}</span>
                        )}
                        )
                      </span>
                    )}
                    <span className="text-slate-400 mr-1">:</span>
                    <span className="text-xs text-slate-500 font-mono tabular-nums break-words">
                      {formula}
                      <span className="font-semibold text-slate-900">
                        {formatNumber(colorTotal, digitMode)} গজ
                      </span>
                    </span>
                  </div>
                </div>
                <div className="text-xs text-slate-500 shrink-0 tabular-nums whitespace-nowrap pt-0.5">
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
          const effParty = getEffectiveColorPartyName(party, color);
          const effSerial = getEffectiveColorSerial(party, color);
          return (
            <div key={color.id} className="py-3">
              <div className="px-4 sm:px-5 pb-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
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
                      className="min-h-[38px] sm:min-h-0 text-sm font-semibold text-slate-900 bg-slate-50/70 sm:bg-transparent border border-slate-200 sm:border-0 sm:border-b sm:border-transparent hover:border-slate-300 focus:border-teal-600 focus:bg-white focus:outline-none rounded-lg sm:rounded-none px-2 sm:px-1 w-24 sm:w-32 min-w-0"
                    />
                    <span className="text-xs font-mono tabular-nums font-semibold text-teal-800 whitespace-nowrap">
                      {formatNumber(colorTotal, digitMode)} গজ
                    </span>
                  </div>

                  <div className="no-print flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onAddRow(party.id, color.id)}
                      className="min-h-[38px] sm:min-h-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50/70 sm:bg-transparent hover:bg-teal-50 border border-teal-200/70 sm:border-0 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>সারি যোগ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteColor(party.id, color.id)}
                      title="কালার মুছুন"
                      aria-label={`${color.colorName} কালার মুছুন`}
                      className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 flex items-center justify-center p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Per-color Party & Serial Number (auto-filled from party, editable independently) */}
                <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 text-xs text-slate-600">
                  <label className="flex items-center gap-1.5 bg-slate-50 sm:bg-transparent border border-slate-200/80 sm:border-0 rounded-lg px-2 sm:px-0 py-1 sm:py-0 min-w-0">
                    <span className="text-slate-400 shrink-0">পার্টি:</span>
                    <input
                      type="text"
                      value={effParty}
                      aria-label={`${color.colorName} কালারের পার্টির নাম`}
                      placeholder="পার্টির নাম"
                      onChange={(e) =>
                        onUpdateColorMeta(party.id, color.id, "partyName", e.target.value)
                      }
                      className="w-full sm:w-28 min-w-0 min-h-[26px] sm:min-h-0 font-semibold text-slate-800 bg-transparent sm:border-b sm:border-slate-200 hover:border-slate-300 focus:border-teal-600 focus:outline-none px-0.5"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 bg-slate-50 sm:bg-transparent border border-slate-200/80 sm:border-0 rounded-lg px-2 sm:px-0 py-1 sm:py-0 min-w-0">
                    <span className="text-slate-400 shrink-0">সিরিয়াল:</span>
                    <input
                      type="text"
                      value={effSerial}
                      aria-label={`${color.colorName} কালারের সিরিয়াল নাম্বার`}
                      placeholder="647"
                      onChange={(e) =>
                        onUpdateColorMeta(party.id, color.id, "serialNumber", e.target.value)
                      }
                      className="w-full sm:w-20 min-w-0 min-h-[26px] sm:min-h-0 font-mono font-semibold text-slate-800 bg-transparent sm:border-b sm:border-slate-200 hover:border-slate-300 focus:border-teal-600 focus:outline-none px-0.5"
                    />
                  </label>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[336px] text-sm border-collapse">
                  <thead>
                    <tr className="border-y border-slate-100 bg-slate-50/50 text-[11px] sm:text-xs text-slate-500">
                      <th className="py-2 pl-3.5 sm:pl-5 pr-1.5 text-left font-medium whitespace-nowrap w-11">
                        #
                      </th>
                      <th className="py-2 px-1.5 sm:px-2 text-right font-medium whitespace-nowrap">
                        মিটার (বাদ)
                      </th>
                      <th className="py-2 px-1.5 sm:px-2 text-right font-medium whitespace-nowrap">
                        কাট পিছ
                      </th>
                      <th className="py-2 px-1.5 sm:px-2 text-right font-semibold text-slate-700 whitespace-nowrap">
                        গজ (হিসাব)
                      </th>
                      <th className="no-print py-2 pl-1 pr-3 sm:pr-5 w-10 text-right font-medium">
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
                        <td className="py-1.5 pl-3.5 sm:pl-5 pr-1.5 text-xs text-slate-400 font-mono tabular-nums whitespace-nowrap">
                          {formatPlainNumber(rowIdx + 1, digitMode)}
                          {row.uncertain && (
                            <AlertTriangle
                              className="inline-block w-3.5 h-3.5 text-amber-600 ml-1"
                              aria-label="হাতের লেখা যাচাই করুন"
                            />
                          )}
                        </td>
                        <td className="py-1.5 px-1.5 sm:px-2 text-right">
                          <FlexNumberInput
                            value={row.meter}
                            digitMode={digitMode}
                            allowNull
                            placeholder="—"
                            ariaLabel="মিটার (বাদ)"
                            onChange={(val) =>
                              onUpdateRow(party.id, color.id, row.id, "meter", val)
                            }
                            onBlurCommit={(val) =>
                              onLearnRowField?.(party.id, color.id, row.id, "meter", val)
                            }
                            className="w-16 sm:w-20 min-h-[38px] sm:min-h-0 text-right text-xs text-slate-400 line-through decoration-slate-300 bg-transparent hover:bg-slate-100/70"
                          />
                        </td>
                        <td className="py-1.5 px-1.5 sm:px-2 text-right">
                          <FlexNumberInput
                            value={row.cutPiece}
                            digitMode={digitMode}
                            allowNull
                            placeholder="—"
                            ariaLabel="কাট পিছ"
                            onChange={(val) =>
                              onUpdateRow(party.id, color.id, row.id, "cutPiece", val)
                            }
                            onBlurCommit={(val) =>
                              onLearnRowField?.(party.id, color.id, row.id, "cutPiece", val)
                            }
                            className="w-12 sm:w-16 min-h-[38px] sm:min-h-0 text-right text-xs text-amber-700 bg-transparent hover:bg-slate-100/70"
                          />
                        </td>
                        <td className="py-1.5 px-1.5 sm:px-2 text-right">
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
                            onBlurCommit={(val) =>
                              onLearnRowField?.(
                                party.id,
                                color.id,
                                row.id,
                                "yards",
                                val ?? 0
                              )
                            }
                            className="w-20 sm:w-24 min-h-[40px] sm:min-h-0 text-right font-semibold text-slate-900 bg-slate-50/80 hover:bg-teal-50/70 border border-slate-200/80"
                          />
                        </td>
                        <td className="no-print py-1.5 pl-1 pr-2.5 sm:pr-5 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteRow(party.id, color.id, row.id)}
                            title="সারি মুছুন"
                            aria-label="সারি মুছুন"
                            className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center p-1.5 text-slate-300 hover:text-red-600 rounded-lg transition-colors cursor-pointer"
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
