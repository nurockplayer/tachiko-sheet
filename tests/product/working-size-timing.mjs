import assert from "node:assert/strict";
import { once } from "node:events";

// Observe the pinned Work module from the test harness, without changing the kit.
function markWasmCalls() {
  let request;
  self.addEventListener("message", ({ data }) => {
    request = `${data.id}:${data.request?.type ?? data.kind}`;
  });
  const instantiate = WebAssembly.instantiateStreaming;
  WebAssembly.instantiateStreaming = async (...args) => {
    const result = await instantiate(...args);
    const exports = { ...result.instance.exports };
    for (const [name, run] of Object.entries(exports)) {
      if (!name.endsWith("_run") && !name.endsWith("_open_working_size")) continue;
      exports[name] = (...params) => {
        performance.mark(`g1:wasm-start:${request}`);
        try { return run(...params); }
        finally { performance.mark(`g1:wasm-end:${request}`); }
      };
    }
    return { module: result.module, instance: { exports } };
  };
}

export async function observeWorkWasm(context) {
  await context.route("**/__g1_worker.js", route => route.fulfill({
    contentType: "text/javascript",
    body: 'import "/__g1_wasm_marks.js"; import "/core-kit/experimental-client.worker.js";',
  }));
  await context.route("**/__g1_wasm_marks.js", route => route.fulfill({
    contentType: "text/javascript",
    body: `(${markWasmCalls})();`,
  }));
  await context.addInitScript(() => {
    const Original = window.Worker;
    window.Worker = class extends Original {
      constructor(url, options) {
        super(String(url).includes("/core-kit/experimental-client.worker.js") ? "/__g1_worker.js" : url, options);
      }
    };
  });
}

const thread = event => `${event.pid}:${event.tid}`;
const layout = new Set(["UpdateLayoutTree", "Layout", "PrePaint", "Paint", "Layerize"]);

async function traceBrowser(context, profileRenderer = false) {
  const cdp = await context.browser().newBrowserCDPSession();
  const marks = [], rendering = [], profiles = new Map();
  cdp.on("Tracing.dataCollected", ({ value }) => {
    for (const event of value) {
      if (event.name.startsWith("g1:")) marks.push(event);
      else if (layout.has(event.name) && event.ph === "X") rendering.push(event);
      else if (event.name === "Profile" || event.name === "ProfileChunk") {
        const key = `${event.pid}:${event.id ?? event.id2?.local}`;
        const profile = profiles.get(key) ?? { nodes: new Map(), chunks: [] };
        profiles.set(key, profile);
        const data = event.args.data;
        if (event.name === "Profile") {
          profile.thread = thread(event);
          profile.start = data.startTime ?? event.ts;
        } else {
          for (const node of data.cpuProfile?.nodes ?? []) profile.nodes.set(node.id, node);
          if (data.cpuProfile?.samples) profile.chunks.push([data.cpuProfile.samples, data.timeDeltas]);
        }
      }
    }
  });
  await cdp.send("Tracing.start", {
    categories: "blink.user_timing" + (profileRenderer ? ",devtools.timeline,disabled-by-default-v8.cpu_profiler" : ""),
    transferMode: "ReportEvents",
  });

  return async () => {
    const complete = once(cdp, "Tracing.tracingComplete");
    await cdp.send("Tracing.end");
    await complete;
    await cdp.detach();
    marks.sort((a, b) => a.ts - b.ts);
    return { marks, rendering, profiles };
  };
}

export async function traceOpen(context, label) {
  const finish = await traceBrowser(context);
  return async totalMs => {
    const { marks } = await finish();
    const openingMarks = betweenMarks(marks, label);
    const { durations, kinds } = workSpans(openingMarks);
    const load = durations.filter((_, i) => kinds[i].startsWith("open_"));
    const windows = durations.filter((_, i) => kinds[i] === "query_table_window");
    assert.ok(load.length > 0 && windows.length > 0, `missing Work load or window timing on ${label}: ${kinds.join(", ")}`);
    const loadMs = load.reduce((sum, duration) => sum + duration, 0) / 1000;
    const windowMs = windows.reduce((sum, duration) => sum + duration, 0) / 1000;
    console.log(`SPLIT ${label} load=${loadMs.toFixed(2)} ms windows=${windowMs.toFixed(2)} ms (${windows.length})`);
    const firstWindow = openingMarks.find(mark => mark.name === `g1:${label}:first-window`);
    assert.ok(firstWindow, `missing visible opening window on ${label}`);
    assert.ok(openingMarks.filter(mark => mark.name.startsWith("g1:wasm-start:") && mark.name.endsWith(":query_table_window"))
      .every(mark => mark.ts > firstWindow.ts), `offscreen Work windows started before the first window on ${label}`);
    const firstWindowMs = (firstWindow.ts - openingMarks[0].ts) / 1000;
    return { sheetMs: totalMs - loadMs - windowMs, firstWindowMs, firstWindowSheetMs: firstWindowMs - loadMs };
  };
}

function betweenMarks(marks, label) {
  const start = marks.find(mark => mark.name === `g1:${label}:start`);
  const end = marks.find(mark => mark.name === `g1:${label}:visible`);
  assert.ok(start && end && end.ts > start.ts, `missing browser timing for ${label}`);
  return marks.filter(mark => mark.ts >= start.ts && mark.ts <= end.ts);
}

export async function traceEdits(context, profileRenderer) {
  const finish = await traceBrowser(context, profileRenderer);
  return async samples => {
    const { marks, rendering, profiles } = await finish();
    const edits = samples.map((totalMs, i) => {
      const start = marks.find(mark => mark.name === `g1:edit-${i}:start`);
      const end = marks.find(mark => mark.name === `g1:edit-${i}:visible`);
      assert.ok(start && end && end.ts > start.ts, `missing browser timing for edit ${i + 1}`);
      const within = marks.filter(mark => mark.ts >= start.ts && mark.ts <= end.ts);
      const { durations, kinds } = workSpans(within);
      for (const kind of ["edit_scalar", "query_table_window"]) {
        assert.ok(kinds.includes(kind), `missing Work WASM timing for ${kind} on edit ${i + 1}`);
      }
      const wasmMs = durations.reduce((sum, duration) => sum + duration, 0) / 1000;
      return { i, start, end, totalMs, wasmMs, sheetMs: totalMs - wasmMs };
    });
    const bySheetTime = [...edits].sort((a, b) => a.sheetMs - b.sheetMs);
    const { i, totalMs, wasmMs, sheetMs } = bySheetTime[Math.ceil(edits.length * 0.95) - 1];
    console.log(`SPLIT edit_sheet_p95 edit=${i + 1} total=${totalMs.toFixed(2)} ms wasm=${wasmMs.toFixed(2)} ms`);
    if (profileRenderer) {
      const { start, end } = bySheetTime[Math.ceil(edits.length * 0.95) - 1];
      console.log(`PROFILE edit ${JSON.stringify(rendererBreakdown(start, end, rendering, profiles))}`);
    }
    return sheetMs;
  };
}

function workSpans(marks) {
  const durations = [], kinds = [];
  for (const mark of marks) {
    if (!mark.name.startsWith("g1:wasm-start:")) continue;
    const request = mark.name.slice("g1:wasm-start:".length);
    const end = marks.find(stop => stop.name === `g1:wasm-end:${request}` && stop.ts >= mark.ts && thread(stop) === thread(mark));
    assert.ok(end, `missing Work WASM end for ${request}`);
    durations.push(end.ts - mark.ts);
    kinds.push(request.split(":")[1]);
  }
  return { durations, kinds };
}

function rendererBreakdown(start, end, rendering, profiles) {
  const render = rendering.filter(event => thread(event) === thread(start) && event.ts < end.ts && event.ts + event.dur > start.ts);
  const layoutPaintMs = render.reduce((sum, event) =>
    sum + Math.min(end.ts, event.ts + event.dur) - Math.max(start.ts, event.ts), 0) / 1000;
  const leaves = new Map();
  for (const profile of profiles.values()) {
    if (profile.thread !== thread(start)) continue;
    let time = profile.start;
    for (const [samples, deltas] of profile.chunks) {
      for (const [i, id] of samples.entries()) {
        const delta = deltas[i];
        time += delta;
        if (time < start.ts || time > end.ts) continue;
        const frame = profile.nodes.get(id)?.callFrame;
        if (!frame || ["(idle)", "(program)"].includes(frame.functionName)) continue;
        const location = frame.url ? ` ${new URL(frame.url).pathname}:${frame.lineNumber + 1}:${frame.columnNumber + 1}` : "";
        const label = frame.functionName + location;
        leaves.set(label, (leaves.get(label) ?? 0) + Math.min(delta, time - start.ts) / 1000);
      }
    }
  }
  return {
    browserMs: (end.ts - start.ts) / 1000,
    layoutPaintMs,
    sampledJsMs: [...leaves.values()].reduce((sum, value) => sum + value, 0),
    topLeaves: [...leaves].sort((a, b) => b[1] - a[1]).slice(0, 12),
  };
}
