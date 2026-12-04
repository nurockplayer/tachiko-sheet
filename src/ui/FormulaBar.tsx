import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

import { FORMULA_BAR_PLACEHOLDER, formulaBarDraftValue, formulaRefusalIsTruncated, formulaRefusalText, type FormulaBarDraft, type FormulaBarState } from "./formula-bar.js";
import { isComposingEvent } from "./composition-event.js";

export interface FormulaBarProps {
  /** Exactly one focused cell instance, or an empty state with its reason. */
  state: FormulaBarState;
  /** A draft bound to this exact revision and cell; anything older is ignored. */
  draft: FormulaBarDraft | null;
  formulaTextUnavailable?: boolean;
  /** A commit is in flight; never accept another submission. */
  pending: boolean;
  /** Work's refusal message, shown verbatim below the bar. */
  error: { message: string; position?: number } | null;
  /** Work's notes about the last translated formula, shown until the next edit. */
  translationNote?: string | null;
  /** A cell editor or formula draft owns the text; the Name Box is disabled. */
  goToLocked?: boolean;
  autoSum?: { disabled: boolean; run(): void };
  /** Returns false for text that names no cell, which keeps it in the box. */
  onGoTo?(text: string): boolean;
  onGoToCancel?(): void;
  onChange?(value: string): void;
  onKeyDown?(event: ReactKeyboardEvent<HTMLInputElement>): void;
  inputRef?(node: HTMLInputElement | null): void;
}

/** Dense spreadsheet chrome: `fx`, the focused cell name, then the source. */
export function FormulaBar(props: FormulaBarProps) {
  const id = useId();
  const reasonId = `${id}-reason`;
  const errorId = `${id}-error`;
  const detailsId = `${id}-details`;
  const errorRef = useRef<HTMLParagraphElement>(null);
  const state = props.state;
  const value = formulaBarDraftValue(state, props.draft);
  const reasonText = [state.reason ?? state.note, props.translationNote].filter(Boolean).join(" · ");
  // A refusal keeps to the fixed 18px line, so a long message is cut off with
  // an ellipsis. `title` and the Details disclosure expose the whole text
  // without adding a line that would move the grid. The open disclosure is
  // keyed by the text, so a different refusal never inherits it.
  const errorText = props.error ? formulaRefusalText(props.error) : "";
  const [openErrorText, setOpenErrorText] = useState<string | null>(null);
  const [errorTruncated, setErrorTruncated] = useState(false);
  // Text the user typed into the Name Box; null means it shows the active cell.
  const [typed, setTyped] = useState<string | null>(null);
  const detailsOpen = props.error !== null && openErrorText === errorText;

  useEffect(() => {
    const node = errorRef.current;
    if (!node) {
      setErrorTruncated(false);
      return;
    }
    const measure = () => setErrorTruncated(formulaRefusalIsTruncated(node));
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [errorText]);

  // A refusal that ends closes its disclosure, so the same text arriving
  // later starts closed rather than reopening on its own.
  useEffect(() => {
    if (!props.error) setOpenErrorText(null);
  }, [props.error]);

  return (
    <div className={`ts-formula-bar${state.editable ? "" : " ts-formula-bar--readonly"}`} data-testid="formula-bar">
      <div className="ts-formula-bar-row">
        <span className="ts-formula-fx" aria-hidden="true">fx</span>
        <input
          className="ts-name-box"
          type="text"
          aria-label="Name Box"
          title={state.label}
          spellCheck={false}
          autoComplete="off"
          disabled={props.goToLocked || !state.label}
          data-testid="name-box"
          value={typed ?? state.address}
          onChange={(event) => setTyped(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (isComposingEvent(event)) return;
            if (event.key === "Enter") {
              event.preventDefault();
              event.stopPropagation();
              if (props.onGoTo?.(event.currentTarget.value)) setTyped(null);
            } else if (event.key === "Escape") {
              setTyped(null);
              props.onGoToCancel?.();
            }
          }}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={() => setTyped(null)}
        />
        <input
          ref={props.inputRef}
          className="ts-formula-input"
          type="text"
          aria-label={state.label ? `Formula for ${state.label}` : "Formula"}
          aria-describedby={[reasonText ? reasonId : null, props.error ? errorId : null].filter(Boolean).join(" ") || undefined}
          placeholder={props.formulaTextUnavailable ? "Formula text is unavailable in A1 notation." : FORMULA_BAR_PLACEHOLDER}
          value={value}
          readOnly={!state.editable}
          disabled={props.pending}
          autoComplete="off"
          spellCheck={false}
          data-testid="formula-bar-input"
          onChange={props.onChange ? (event) => props.onChange!(event.currentTarget.value) : undefined}
          onKeyDown={props.onKeyDown}
        />
        {props.autoSum ? <button type="button" className="ts-button" aria-label="AutoSum" title="AutoSum"
          aria-keyshortcuts="Alt+= Meta+Shift+T" disabled={props.autoSum.disabled}
          onMouseDown={event => event.preventDefault()} onClick={props.autoSum.run}>Σ</button> : null}
      </div>
      {/* The reason line is always present, even when empty: the bar sits in
          normal flow above the grid, and a line that appeared or disappeared
          with focus moved every row under the pointer between the two clicks
          of a double-click. One reserved line keeps the grid still. A refusal
          shares that line instead of adding one, so the bar keeps its height
          while the message is shown and the grid never moves. */}
      <div className="ts-formula-bar-notes">
        <p className="ts-hint ts-formula-bar-reason" id={reasonId} data-testid="formula-bar-reason" aria-live="polite" title={reasonText} aria-label={reasonText || undefined}
          style={{ height: 18, maxHeight: 18, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {reasonText}
        </p>
        {props.error ? (
          <>
            <p ref={errorRef} className="ts-dialog-error ts-row-error ts-formula-bar-error" id={errorId} role="alert" aria-live="assertive" aria-atomic="true" title={errorText}>
              {props.error.message}
              {props.error.position !== undefined
                ? <span className="ts-formula-bar-position"> (position {props.error.position})</span>
                : null}
            </p>
            {errorTruncated ? <button
              type="button"
              className="ts-formula-bar-details"
              aria-expanded={detailsOpen}
              aria-controls={detailsId}
              onClick={() => setOpenErrorText(detailsOpen ? null : errorText)}
            >Details</button> : null}
            <div className="ts-formula-bar-error-details" id={detailsId} hidden={!detailsOpen || !errorTruncated} tabIndex={0}>{errorText}</div>
          </>
        ) : null}
      </div>
    </div>
  );
}
