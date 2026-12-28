import React, { useEffect, useState } from "react";
import type { DigitMode } from "../types/ledger";
import { formatPlainNumber, parseFlexNumber } from "../utils/bengaliNumbers";

interface FlexNumberInputProps {
  value: number | null;
  digitMode: DigitMode;
  allowNull?: boolean;
  placeholder?: string;
  className?: string;
  ariaLabel: string;
  onChange: (next: number | null) => void;
  onBlurCommit?: (next: number | null) => void;
}

export const FlexNumberInput: React.FC<FlexNumberInputProps> = ({
  value,
  digitMode,
  allowNull = false,
  placeholder = "—",
  className = "",
  ariaLabel,
  onChange,
  onBlurCommit,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    if (!editing) {
      setDraft(value !== null ? formatPlainNumber(value, digitMode) : "");
    }
  }, [value, digitMode, editing]);

  const commit = (raw: string) => {
    const parsed = parseFlexNumber(raw);
    if (parsed === null) {
      if (allowNull) {
        onChange(null);
      } else {
        setDraft(value !== null ? formatPlainNumber(value, digitMode) : "0");
      }
      return;
    }
    onChange(parsed);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={editing ? draft : value !== null ? formatPlainNumber(value, digitMode) : ""}
      placeholder={placeholder}
      onFocus={(e) => {
        setEditing(true);
        const initial = value !== null ? formatPlainNumber(value, digitMode) : "";
        setDraft(initial);
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={(e) => {
        const nextRaw = e.target.value;
        setDraft(nextRaw);
        const parsed = parseFlexNumber(nextRaw);
        if (parsed !== null) {
          onChange(parsed);
        } else if (allowNull && nextRaw.trim() === "") {
          onChange(null);
        }
      }}
      onBlur={() => {
        setEditing(false);
        const parsed = parseFlexNumber(draft);
        commit(draft);
        if (onBlurCommit) {
          onBlurCommit(parsed !== null ? parsed : allowNull ? null : value);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          setEditing(false);
          setDraft(value !== null ? formatPlainNumber(value, digitMode) : "");
        }
      }}
      className={`font-mono tabular-nums transition-colors focus:outline-none focus:ring-2 focus:ring-teal-600/30 rounded px-1.5 py-0.5 ${className}`}
    />
  );
};
