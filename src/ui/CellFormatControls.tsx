import type { CellStyleChange } from "../../public/core-kit/runtime/protocol.js";

export function CellFormatControls({ fillColour, cellStylingUnavailable, columnChangesBlocked, formatSelection }: {
  fillColour: string;
  cellStylingUnavailable: boolean;
  columnChangesBlocked: boolean;
  formatSelection: (change: CellStyleChange) => void;
}) {
  const title = cellStylingUnavailable ? "This table doesn't support cell formatting" : undefined;
  const disabled = cellStylingUnavailable || columnChangesBlocked;
  return <>
    <button type="button" className="ts-button" aria-label="Bold" title={title} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={() => formatSelection({ kind: "toggle_bold" })}><b>B</b></button>
    <button type="button" className="ts-button" aria-label="Italic" title={title} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={() => formatSelection({ kind: "toggle_italic" })}><i>I</i></button>
    <label>Fill <input aria-label="Fill colour" type="color" value={fillColour.toLowerCase()} title={title} disabled={disabled} onChange={event => formatSelection({ kind: "fill", color: event.currentTarget.value.toUpperCase() })} /></label>
    <button type="button" className="ts-button" title={title} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={() => formatSelection({ kind: "fill", color: fillColour.toUpperCase() })}>Apply fill</button>
    <button type="button" className="ts-button" title={title} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={() => formatSelection({ kind: "fill", color: null })}>No fill</button>
    <button type="button" className="ts-button" title={title} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={() => formatSelection({ kind: "border", target: "all", value: true })}>All borders</button>
    <button type="button" className="ts-button" title={title} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={() => formatSelection({ kind: "border", target: "all", value: false })}>No borders</button>
  </>;
}
