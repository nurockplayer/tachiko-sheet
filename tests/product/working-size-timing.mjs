// Diagnostic trace for the real, unmodified Work WASM in the G1 browser journey.
import assert from "node:assert/strict";
import { once } from "node:events";

function installWorkerMarks() {
  let request;
  const key = data => `${data.id}:${data.request?.type ?? data.kind}`;
  self.addEventListener("message", ({ data }) => {
    request = key(data);
    performance.mark(`g1:worker-in:${request}`);
  });
  const post = self.postMessage.bind(self);
  self.postMessage = (data, ...args) => {
    performance.mark(`g1:worker-out:${request}`);
    return post(data, ...args);
  };
  const instantiate = WebAssembly.instantiateStreaming;
  WebAssembly.instantiateStreaming = async (...args) => {
    const result = await instantiate(...args);
    const exports = { ...result.instance.exports };
    for (const [name, run] of Object.entries(exports)) {
      if (!(name.endsWith("_run") || /(?:project_open|portable_ro_open)/.test(name))) continue;
      exports[name] = (...params) => {
        performance.mark(`g1:wasm-in:${request}`);
        try { return run(...params); }
        finally { performance.mark(`g1:wasm-out:${request}`); }
      };
    }
    return { module: result.module, instance: { exports } };
  };
}

export async function installG1Timing(context) {
  await context.route("**/__g1_worker.js", route => route.fulfill({ contentType: "text/javascript",
    body: 'import "/__g1_worker_marks.js"; import "/core-kit/experimental-client.worker.js";' }));
  await context.route("**/__g1_worker_marks.js", route => route.fulfill({ contentType: "text/javascript",
    body: `(${installWorkerMarks})();` }));
  await context.addInitScript(() => {
    const Original = window.Worker;
    window.Worker = class extends Original {
      constructor(url, options) {
        const isWork = String(url).includes("/core-kit/experimental-client.worker.js");
        super(isWork ? "/__g1_worker.js" : url, options);
        if (!isWork) return;
        this.requests = new Map();
        this.addEventListener("message", ({ data }) => {
          performance.mark(`g1:reply:${this.requests.get(data.id)}`);
          this.requests.delete(data.id);
        });
      }
      postMessage(data, ...args) {
        if (this.requests) {
          const request = `${data.id}:${data.request?.type ?? data.kind}`;
          this.requests.set(data.id, request);
          performance.mark(`g1:send:${request}`);
        }
        return super.postMessage(data, ...args);
      }
    };
  });
}

const browserEvents = new Set(["UpdateLayoutTree", "Layout", "PrePaint", "Paint", "Layerize"]);
const formulaFrame = /formula_engine|evaluate_remaining_formulas|evaluate_formula/;
const thread = event => `${event.pid}:${event.tid}`;
const ms = us => Math.round(us / 100) / 10;

export async function startG1Timing(context) {
  const cdp = await context.browser().newBrowserCDPSession();
  const marks = [], browser = [], tasks = [], profiles = new Map();
  cdp.on("Tracing.dataCollected", ({ value }) => {
    for (const event of value) {
      if (event.name.startsWith("g1:")) marks.push(event);
      else if (browserEvents.has(event.name) && event.ph === "X") browser.push(event);
      else if (event.name === "RunTask" && event.ph === "X" && Number.isFinite(event.tts) && Number.isFinite(event.tdur)) tasks.push(event);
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
    categories: "blink.user_timing,devtools.timeline,toplevel,disabled-by-default-v8.cpu_profiler",
    transferMode: "ReportEvents",
  });

  return async labels => {
    const complete = once(cdp, "Tracing.tracingComplete");
    await cdp.send("Tracing.end");
    await complete;
    await cdp.detach();
    marks.sort((a, b) => a.ts - b.ts);
    for (const label of labels) {
      console.log(`SPLIT ${label} ${JSON.stringify(summarize(label, marks, browser, tasks, profiles))}`);
    }
  };
}

function union(intervals) {
  let total = 0, end = 0;
  for (const [a, b] of intervals.sort(([a], [b]) => a - b)) {
    total += Math.max(0, b - Math.max(a, end));
    end = Math.max(end, b);
  }
  return total;
}

function summarize(label, marks, browser, tasks, profiles) {
  const start = marks.find(mark => mark.name === `g1:${label}:start`);
  const end = marks.find(mark => mark.name === `g1:${label}:visible`);
  assert.ok(start && end && end.ts > start.ts, `missing action marks for ${label}`);
  const main = thread(start);
  const within = marks.filter(mark => mark.ts >= start.ts && mark.ts <= end.ts);
  const paired = (a, b) => within.filter(mark => mark.name.startsWith(a)).flatMap(mark => {
    const suffix = mark.name.slice(a.length);
    const stop = within.find(item => item.name === b + suffix && item.ts >= mark.ts && thread(item) === thread(mark));
    return stop ? [{ suffix, from: mark.ts, to: stop.ts, thread: thread(mark) }] : [];
  });
  const rtt = paired("g1:send:", "g1:reply:");
  const work = paired("g1:worker-in:", "g1:worker-out:");
  const wasm = paired("g1:wasm-in:", "g1:wasm-out:");
  const requests = {};
  for (const request of rtt) {
    const kind = request.suffix.split(":")[1];
    const row = requests[kind] ??= { count: 0, rttMs: 0, workerMs: 0, wasmMs: 0 };
    row.count++;
    row.rttMs += request.to - request.from;
    const worker = work.find(item => item.suffix === request.suffix);
    const kernel = wasm.find(item => item.suffix === request.suffix);
    assert.ok(worker, `Worker marks missing for ${request.suffix}`);
    row.workerMs += worker.to - worker.from;
    row.wasmMs += kernel ? kernel.to - kernel.from : 0;
  }
  for (const row of Object.values(requests)) {
    for (const key of ["rttMs", "workerMs", "wasmMs"]) row[key] = ms(row[key]);
  }
  assert.ok(wasm.length && rtt.length, `missing Work timings for ${label}`);

  const phases = {};
  for (const phase of ["hydrate", "refresh", "patch"]) {
    const span = paired(`g1:sheet-${phase}:start`, `g1:sheet-${phase}:end`)[0];
    if (!span) continue;
    const waits = rtt.filter(item => item.from >= span.from && item.to <= span.to);
    phases[phase] = {
      elapsedMs: ms(span.to - span.from),
      excludingWorkRoundTripsMs: ms(span.to - span.from - union(waits.map(item => [item.from, item.to]))),
    };
  }

  const sampled = sampleWork(wasm, profiles);
  const react = within.filter(mark => mark.name.startsWith("g1:react:"));
  assert.ok(react.length, `React profiler did not fire for ${label}`);
  const renders = react.map(mark => {
    const [, , duration, span] = mark.name.split(":");
    return { from: Math.max(start.ts, mark.ts - Number(span) * 1000), to: mark.ts, duration: Number(duration) };
  });
  const reactWorkOverlap = renders.flatMap(render => rtt.map(item => [Math.max(render.from, item.from), Math.min(render.to, item.to)]))
    .filter(([a, b]) => b > a);
  const rendererTasks = tasks.filter(event => thread(event) === main && event.ts < end.ts && event.ts + event.dur > start.ts);
  // Whole task CPU has exact thread ticks. Exclude boundary-straddling tasks
  // and report the count so the resulting CPU sum is a lower bound.
  const wholeTasks = rendererTasks.filter(event => event.ts >= start.ts && event.ts + event.dur <= end.ts);
  const rendererCpu = ms(union(wholeTasks.map(event => [event.tts, event.tts + event.tdur])));
  const rendererSamples = sampleWork([{ thread: main, suffix: "0:renderer", from: start.ts, to: end.ts },
    ...renders.map(render => ({ ...render, thread: main, suffix: "0:react" }))], profiles);
  const layout = browser.filter(event => thread(event) === main && event.ts < end.ts && event.ts + event.dur > start.ts)
    .map(event => [Math.max(start.ts, event.ts), Math.min(end.ts, event.ts + event.dur)]);
  return {
    visibleMs: ms(end.ts - start.ts), requests, phases, sampled,
    reactRenderMs: ms(renders.reduce((sum, render) => sum + render.duration * 1000, 0)),
    reactSpanMs: ms(union(renders.map(render => [render.from, render.to]))),
    reactSpanOverlappingRttMs: ms(union(reactWorkOverlap)),
    rendererTaskCpuMs: rendererTasks.length ? rendererCpu : null,
    rendererBoundaryTasks: rendererTasks.length - wholeTasks.length,
    rendererSampledJsMs: rendererSamples.renderer?.sampledMs ?? null,
    reactSpanSampledJsMs: rendererSamples.react?.sampledMs ?? 0,
    reactCommits: react.length, browserLayoutPaintMs: ms(union(layout)),
  };
}

function sampleWork(wasm, profiles) {
  const byKind = {};
  for (const profile of profiles.values()) {
    const spans = wasm.filter(span => span.thread === profile.thread);
    if (!spans.length) continue;
    let time = profile.start;
    const stackNames = new Map();
    for (const [samples, deltas] of profile.chunks) {
      for (const [i, id] of samples.entries()) {
        const delta = deltas[i];
        time += delta;
        const active = spans.filter(item => item.from <= time && time <= item.to);
        if (!active.length) continue;
        let stack = stackNames.get(id);
        if (!stack) {
          stack = [];
          for (let node = profile.nodes.get(id); node; node = profile.nodes.get(node.parent)) {
            stack.push(node.callFrame.functionName);
          }
          stackNames.set(id, stack);
        }
        if (!stack.length || ["(idle)", "(program)"].includes(stack[0])) continue;
        const attributed = new Set();
        for (const span of active) {
          const kind = span.suffix.split(":")[1];
          if (attributed.has(kind)) continue;
          attributed.add(kind);
          const row = byKind[kind] ??= { total: 0, formula: 0, leaves: {} };
          const overlap = Math.min(delta, time - span.from);
          row.total += overlap;
          if (stack.some(name => formulaFrame.test(name))) row.formula += overlap;
          row.leaves[stack[0]] = (row.leaves[stack[0]] ?? 0) + overlap;
        }
      }
    }
  }
  return Object.fromEntries(Object.entries(byKind).map(([kind, row]) => [kind, {
    sampledMs: ms(row.total), formulaStackMs: ms(row.formula),
    topLeaves: Object.entries(row.leaves).sort((a, b) => b[1] - a[1]).slice(0, 3)
      .map(([name, total]) => [name, ms(total)]),
  }]));
}
