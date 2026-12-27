import { useRef, type ReactNode } from "react";
import type { FidelityFinding } from "../../public/core-kit/runtime/interop-protocol.js";
import { findingCount, findingMessage, importWarningText, isInertExcelMetadata } from "./interop-copy.js";

const INFORMATIONAL_FINDINGS = new Set<string>(["native_equivalent", "preserved_readable"]);

/**
 * The import review's findings around the data and column types (`children`):
 * problems that prevent import come first, a short count links to the full
 * warnings after the data, and notes with nothing to act on wait in a disclosure.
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
  const warningCount = findingCount(warnings).toLocaleString("en-US");
  const keptValues = findingCount(warnings.filter((finding) => finding.code === "unsupported_formula_kept_value"));
  return <>
    {blocking.length ? <div>
      <h3 className="ts-import-findings-title">Fix before importing</h3>
      <ul className="ts-ledger" aria-label="Problems that prevent import">{blocking.map((finding, index) => <li key={`${finding.code}-${index}`}>{importWarningText(finding)}</li>)}</ul>
    </div> : null}
    {summaryChoice}
    {warnings.length ? <div className="ts-import-review">
      {keptValues ? <p className="ts-hint">{keptValues === 1 ? "1 formula" : `${keptValues.toLocaleString("en-US")} formulas`} kept Excel’s last value and won’t recalculate. Downloads write the value, not the formula. Saving to the original Excel file is checked separately.</p> : null}
      <button type="button" className="ts-button" onClick={() => {
        warningsHeadingRef.current?.focus({ preventScroll: true });
        warningsHeadingRef.current?.scrollIntoView({ block: "start" });
      }}>Review {warningCount} {warningCount === "1" ? "warning" : "warnings"}</button>
    </div> : blocking.length ? null : <p className="ts-hint ts-dialog-success">Nothing in this file needs your attention before import.</p>}
    {children}
    {warnings.length ? <div>
      <h3 ref={warningsHeadingRef} className="ts-import-findings-title" tabIndex={-1}>Changes and warnings ({warningCount})</h3>
      <ul className="ts-ledger" aria-label="Import preview changes and warnings">{warnings.map((finding, index) => <li key={`${finding.code}-${index}`}>{importWarningText(finding)}</li>)}</ul>
    </div> : null}
    {notes.length ? <details className="ts-import-notes"><summary>Import details ({findingCount(notes)})</summary><ul className="ts-ledger" aria-label="Import details">{notes.map((finding, index) => <li key={`${finding.code}-${index}`}>{finding.location}: {findingMessage(finding.message, finding.code, finding.location)}</li>)}</ul></details> : null}
  </>;
}
