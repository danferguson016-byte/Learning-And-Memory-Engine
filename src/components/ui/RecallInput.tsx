import React, { useMemo } from "react";

export interface RecallInputProps {
  value: string;
  onChange: (value: string) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  placeholder?: string;
  disabled?: boolean;
  multiline?: boolean;
  rows?: number;
  autoFocus?: boolean;
  inputRef?: React.Ref<HTMLInputElement | HTMLTextAreaElement>;
  className?: string;
  ariaLabel?: string;
}

/**
 * Psychometric RecallInput:
 * - Non-form <div> wrapper
 * - Randomized `name` per mount to defeat Chrome/Safari autofill dropdowns
 * - autoComplete/autoCorrect/autoCapitalize/spellCheck disabled, Grammarly disabled
 * - Paste strictly blocked
 */
export const RecallInput: React.FC<RecallInputProps> = ({
  value,
  onChange,
  onKeyDown,
  placeholder = "Type your response here...",
  disabled = false,
  multiline = false,
  rows = 3,
  autoFocus = false,
  inputRef,
  className = "",
  ariaLabel = "Recall response input",
}) => {
  const randomName = useMemo(
    () => `rc_${Math.random().toString(36).slice(2, 9)}`,
    []
  );

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const baseClasses =
    "w-full rounded-lg border border-[var(--sm-border)] bg-[var(--sm-card)] px-4 py-3 text-base text-[var(--sm-ink)] placeholder:text-[var(--sm-ink-secondary)]/60 focus:border-[var(--sm-forest)] focus:outline-none disabled:opacity-60 transition-colors";

  return (
    <div className="w-full" role="group" aria-label={ariaLabel}>
      {multiline ? (
        <textarea
          ref={inputRef as React.Ref<HTMLTextAreaElement>}
          name={randomName}
          value={value}
          rows={rows}
          disabled={disabled}
          autoFocus={autoFocus}
          placeholder={placeholder}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          data-gramm="false"
          data-gramm_editor="false"
          data-enable-grammarly="false"
          onPaste={handlePaste}
          onDrop={handleDrop}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          className={`${baseClasses} resize-none leading-relaxed ${className}`}
        />
      ) : (
        <input
          ref={inputRef as React.Ref<HTMLInputElement>}
          type="text"
          name={randomName}
          value={value}
          disabled={disabled}
          autoFocus={autoFocus}
          placeholder={placeholder}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          data-gramm="false"
          data-gramm_editor="false"
          data-enable-grammarly="false"
          onPaste={handlePaste}
          onDrop={handleDrop}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          className={`${baseClasses} ${className}`}
        />
      )}
    </div>
  );
};
