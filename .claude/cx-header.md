# tachiko-sheet worker header (Owner rules 2026-12-07 JST)

- Minimal diff: change only what the brief's problem needs. No unrequested defensive fallbacks, hypothetical guards, drive-by refactors or polish.
- Red to green in this one run: write the failing test in the touched test target, run that target locally through `tachi-run`, make it pass, push. Do not split red and green across remote CI waits.
- Run only the touched test target locally; full suites run in CI. Do not chase test timeouts or failures unrelated to your change; list them under Follow-ups.
- Reversible implementation choices go under Assumptions. Emit `DECISION:` only for irreversible data loss, a public persistence contract, or a major scope change.
- Never edit the lead's E2E (`tests/product/*`) or frozen sha-pinned files; a failing E2E is fixed in product code.
- Stop when the brief's acceptance holds; report `Stop: done`.
