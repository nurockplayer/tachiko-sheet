import { useRef, type ReactNode } from "react";
import type { FidelityFinding } from "../../public/core-kit/runtime/interop-protocol.js";
import { findingCount, findingMessage, importWarningText, isInertExcelMetadata, isKeptFormulaValue, worksheetLossText } from "./interop-copy.js";
import "./import-findings.css";

const INFORMATIONAL_FINDINGS = new Set<string>(["native_equivalent", "preserved_readable"]);

const WARNINGS_LABEL = "Import preview changes and warnings";
/** About how many characters fit one line of the review at desktop width. */
const LINE_CHARACTERS = 76;
/** Up to this many further warnings are only announced; the jump is for lists worth skipping to. */
const SHORT_REMAINDER = 10;

/**
 * Warnings to show before the data without pushing it below the fold at
 * 1200x700: all of them when they fit, otherwise worksheet content that is
 * lost, as far as it fits beside the count of the rest.
 */
function warningsBeforeData(warnings: readonly FidelityFinding[], summaryChoice: boolean): FidelityFinding[] {
  const lines = (text: string) => Math.ceil(text.length / LINE_CHARACTERS);
  const total = warnings.reduce((sum, finding) => sum + lines(importWarningText(finding)), 0);
  if (total <= (summaryChoice ? 2 : 3) && findingCount(warnings) === warnings.length) return [...warnings];
  let free = 2 - (summaryChoice ? 1 : 0) - (warnings.some(isKeptFormulaValue) ? 1 : 0);
  return warnings.filter((finding) => {
    const loss = worksheetLossText(finding);
    if (!loss || lines(loss) > free) return false;
    free -= lines(loss);
    return true;
  });
}

/**
 * The import review's findings around the data and column types (`children`):
 * problems that prevent import come first, then short losses and a count of
 * the warnings listed after the data. Notes with nothing to act on wait in a
 * disclosure.
 */
export function ImportFindings({ ledger, summaryChoice, children }: {
  ledger: readonly FidelityFinding[];
  summaryChoice: ReactNode;
  children: ReactNode;
}) {
  const warningsHeadingRef = useRef<HTMLHeadingElement>(null);
  const blocking: FidelityFinding[] = [];
  const warnings: FidelityFinding[] = [];
  const notes: FidelityFinding[] = [];
  for (const finding of ledger) {
    if (finding.blocking) blocking.push(finding);
    else if (INFORMATIONAL_FINDINGS.has(finding.category) || isInertExcelMetadata(finding)) notes.push(finding);
    else warnings.push(finding);
  }
  const first = warningsBeforeData(warnings, Boolean(summaryChoice));
  const rest = warnings.filter((finding) => !first.includes(finding));
  const restTotal = findingCount(rest);
  const restCount = restTotal.toLocaleString("en-US");
  const keptValues = findingCount(rest.filter(isKeptFormulaValue));
  const warningList = (label: string, findings: readonly FidelityFinding[]) => <ul className="ts-ledger" aria-label={label}>
    {findings.map((finding, index) => <li key={`${finding.code}-${index}`}>{importWarningText(finding)}</li>)}
  </ul>;
  return <>
    {blocking.length ? <div>
      <h3 className="ts-import-findings-title">Fix before importing</h3>
      {warningList("Problems that prevent import", blocking)}
    </div> : null}
    {summaryChoice}
    {warnings.length ? <div className="ts-import-review">
      {first.length ? warningList(WARNINGS_LABEL, first) : null}
      {keptValues ? <p className="ts-hint">{keptValues === 1 ? "1 formula" : `${keptValues.toLocaleString("en-US")} formulas`} kept Excel’s last value and won’t recalculate. Downloads write the value, not the formula. Saving to the original Excel file is checked separately.</p> : null}
      {first.length && rest.length && restTotal <= SHORT_REMAINDER ? <p className="ts-hint">{restCount} more {restTotal === 1 ? "change or warning is" : "changes and warnings are"} listed after the data.</p> : rest.length ? <button type="button" className="ts-button" onClick={() => {
        warningsHeadingRef.current?.focus({ preventScroll: true });
        warningsHeadingRef.current?.scrollIntoView({ block: "start" });
      }}>Review {restCount} {first.length ? "more " : ""}{restTotal === 1 ? "warning" : "warnings"}</button> : null}
    </div> : blocking.length ? null : <p className="ts-hint ts-dialog-success">Nothing in this file needs your attention before import.</p>}
    {children}
    {rest.length ? <div>
      <h3 ref={warningsHeadingRef} className="ts-import-findings-title" tabIndex={-1}>{first.length ? "More changes" : "Changes"} and warnings ({restCount})</h3>
      {warningList(first.length ? "More import changes and warnings" : WARNINGS_LABEL, rest)}
    </div> : null}
    {notes.length ? <details className="ts-import-notes"><summary>Import details ({findingCount(notes)})</summary><ul className="ts-ledger" aria-label="Import details">{notes.map((finding, index) => <li key={`${finding.code}-${index}`}>{finding.location}: {findingMessage(finding.message, finding.code, finding.location)}</li>)}</ul></details> : null}
  </>;
}
