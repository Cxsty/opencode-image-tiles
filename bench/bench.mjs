// Benchmark: baseline (image sent whole) vs tiled (opencode-image-tiles plugin).
// Usage:
//   node bench/bench.mjs --model opencode-go/deepseek-v4.1-flash --images 8 --trials 1
// Options:
//   --images N        number of generated test images (default 8)
//   --trials N        independent runs per image per mode (default 1)
//   --width W --height H --font PX   test image geometry (default 2000x1200, font 18)
//   --out DIR         results directory (default bench/results/<timestamp>)
//   --model provider/model
//   --concurrency N   parallel opencode runs (default 2)
// For each image+mode it launches a fresh `opencode run --standalone --archived`
// with a private config that enables/disables this plugin, parses the final answer
// text, and compares it with the ground-truth code in the red box.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PLUGIN_DIR = path.join(ROOT, "plugin");
const sharp = createRequire(path.join(PLUGIN_DIR, "package.json"))("sharp");

function arg(name, def) {
  const i = process.argv.indexOf("--" + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}
const MODEL = arg("model", "opencode-go/deepseek-v4.1-flash");
const N_IMAGES = Number(arg("images", "8"));
const TRIALS = Number(arg("trials", "1"));
const W = Number(arg("width", "2000"));
const H = Number(arg("height", "1200"));
const FONT = Number(arg("font", "18"));
const CONCURRENCY = Number(arg("concurrency", "2"));
const OUT = path.resolve(arg("out", path.join(ROOT, "bench", "results", String(Date.now()))));
const SEED = Number(arg("seed", "12345"));

// deterministic RNG
let seed = SEED >>> 0;
function rnd() {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function randCode(len = 4) {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < len; i++) s += abc[Math.floor(rnd() * abc.length)];
  return s;
}

async function makeImage(file, target) {
  const cols = 6;
  const rows = 4;
  const cw = W / cols;
  const ch = H / rows;
  let body = "";
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const code = randCode();
      const x = Math.round(c * cw + 14 + rnd() * 8);
      const y = Math.round(r * ch + ch * 0.62 + rnd() * 8);
      const isTarget = r === rows - 1 && c === cols - 1;
      if (isTarget) {
        body += `<rect x="${c * cw + 6}" y="${r * ch + ch * 0.25}" width="${cw - 12}" height="${ch * 0.55}" fill="none" stroke="#d00000" stroke-width="4"/>`;
      }
      body += `<text x="${x}" y="${y}" font-family="Consolas, monospace" font-size="${FONT}" fill="${isTarget ? "#b00000" : "#333333"}">${isTarget ? target : code}</text>`;
    }
  }
  const grid = [];
  for (let c = 1; c < cols; c++) grid.push(`<line x1="${c * cw}" y1="0" x2="${c * cw}" y2="${H}" stroke="#dddddd" stroke-width="1"/>`);
  for (let r = 1; r < rows; r++) grid.push(`<line x1="0" y1="${r * ch}" x2="${W}" y2="${r * ch}" stroke="#dddddd" stroke-width="1"/>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#ffffff"/>${grid.join("")}${body}</svg>`;
  await sharp(Buffer.from(svg)).png().toFile(file);
}

const PROMPT =
  "Read the image. There is a 4-character code inside the red-bordered box in the bottom-right corner. Reply with ONLY that code, nothing else.";

function cleanAnswer(text) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\x1b\[[0-9;]*m/g, "").trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (line.startsWith(">") || /^Error\b/.test(line)) continue;
    if (/^[A-Za-z0-9]{4}$/.test(line)) return line.toUpperCase();
    const m = line.match(/\b(?=[A-Za-z0-9]{4}\b)(?=.*[0-9])[A-Za-z0-9]{4}\b/g);
    if (m && m.length) return m[m.length - 1].toUpperCase();
  }
  return "";
}

function runOnce({ image, mode, hookLog }) {
  const options = mode === "tiled" ? { enabled: true, models: ["deepseek"], grid: 2, debug: true, debugLog: hookLog } : { enabled: false };
  const cfg = JSON.stringify({ plugins: [{ package: PLUGIN_DIR, options }] });
  const env = { ...process.env, OPENCODE_CONFIG_CONTENT: cfg, OPENCODE_IMAGE_TILES_LOG: hookLog };
  if (mode === "tiled") env.OPENCODE_IMAGE_TILES_DEBUG = "1";
  else delete env.OPENCODE_IMAGE_TILES_DEBUG;
  const q = (s) => `"${String(s).replace(/"/g, '\\"')}"`;
  const cmd = ["opencode", "run", "--standalone", "--archived", "-m", q(MODEL), "-f", q(image), q(PROMPT)].join(" ");
  const t0 = Date.now();
  const r = spawnSync(cmd, { shell: true, encoding: "utf8", env, cwd: OUT, timeout: 180000, maxBuffer: 32 * 1024 * 1024 });
  return Promise.resolve({ code: r.status, out: String(r.stdout || ""), err: String(r.stderr || ""), ms: Date.now() - t0 });
}

async function mapLimit(items, limit, fn) {
  const ret = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      ret[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return ret;
}

function binomTwoSided(b, c) {
  // exact McNemar: two-sided binomial test of b vs b+c with p=0.5
  const n = b + c;
  if (n === 0) return 1;
  const k = Math.min(b, c);
  let logFact = 0;
  const lf = (x) => {
    let s = 0;
    for (let i = 2; i <= x; i++) s += Math.log(i);
    return s;
  };
  let p = 0;
  for (let i = 0; i <= k; i++) p += Math.exp(lf(n) - lf(i) - lf(n - i) - n * Math.log(2));
  return Math.min(1, 2 * p);
}

function bootstrapCI(diffs, iters = 10000) {
  const n = diffs.length;
  if (!n) return [0, 0];
  const means = [];
  let s2 = 999;
  const r = () => {
    s2 = (s2 * 1664525 + 1013904223) >>> 0;
    return s2 / 4294967296;
  };
  for (let i = 0; i < iters; i++) {
    let sum = 0;
    for (let j = 0; j < n; j++) sum += diffs[Math.floor(r() * n)];
    means.push(sum / n);
  }
  means.sort((a, b) => a - b);
  return [means[Math.floor(iters * 0.025)], means[Math.floor(iters * 0.975)]];
}

async function main() {
  mkdirSync(path.join(OUT, "images"), { recursive: true });
  mkdirSync(path.join(OUT, "logs"), { recursive: true });
  const items = [];
  for (let i = 0; i < N_IMAGES; i++) {
    const img = path.join(OUT, "images", `img${String(i + 1).padStart(2, "0")}.png`);
    const target = randCode();
    await makeImage(img, target);
    items.push({ index: i, image: img, target });
  }
  const jobs = [];
  for (const it of items) {
    for (const mode of ["baseline", "tiled"]) {
      for (let trial = 0; trial < TRIALS; trial++) jobs.push({ it, mode, trial });
    }
  }
  console.log(`Running ${jobs.length} opencode calls (model ${MODEL}, ${N_IMAGES} images, ${TRIALS} trials, ${W}x${H} font ${FONT}) ...`);
  const results = await mapLimit(jobs, CONCURRENCY, async (job) => {
    const hookLog = path.join(OUT, "logs", `hook-img${job.it.index + 1}-${job.mode}-t${job.trial}.log`);
    const r = await runOnce({ image: job.it.image, mode: job.mode, hookLog });
    const text = r.out + "\n" + r.err;
    const answer = cleanAnswer(text);
    const ok = answer === job.it.target;
    console.log(`img${job.it.index + 1} ${job.mode} t${job.trial}: target=${job.it.target} answer=${answer || "(none)"} ${ok ? "PASS" : "fail"} ${r.ms}ms`);
    return { ...job.it, mode: job.mode, trial: job.trial, answer, ok, ms: r.ms, exit: r.code, hookLog };
  });
  const base = results.filter((r) => r.mode === "baseline");
  const tiled = results.filter((r) => r.mode === "tiled");
  const accBase = base.filter((r) => r.ok).length / Math.max(1, base.length);
  const accTiled = tiled.filter((r) => r.ok).length / Math.max(1, tiled.length);
  // paired on (image, trial)
  const pairs = [];
  for (const b of base) {
    const t = tiled.find((x) => x.index === b.index && x.trial === b.trial);
    if (t) pairs.push({ index: b.index, trial: b.trial, base: b.ok, tiled: t.ok, delta: (t.ok ? 1 : 0) - (b.ok ? 1 : 0) });
  }
  const bOnly = pairs.filter((p) => p.base && !p.tiled).length; // tiled broke it
  const tOnly = pairs.filter((p) => !p.base && p.tiled).length; // tiling fixed it
  const ci = bootstrapCI(pairs.map((p) => p.delta));
  const p = binomTwoSided(bOnly, tOnly);
  const summary = {
    generatedAt: new Date().toISOString(),
    model: MODEL,
    config: { images: N_IMAGES, trials: TRIALS, width: W, height: H, font: FONT, seed: SEED },
    baseline: { correct: base.filter((r) => r.ok).length, n: base.length, accuracy: accBase },
    tiled: { correct: tiled.filter((r) => r.ok).length, n: tiled.length, accuracy: accTiled },
    delta: { accuracy: accTiled - accBase, ci95: ci, mcnemar: { tiledFixed: tOnly, tiledBroke: bOnly, p } },
    results,
  };
  writeFileSync(path.join(OUT, "results.json"), JSON.stringify(summary, null, 2));
  const md = `# opencode-image-tiles benchmark\n\nModel: ${MODEL}\nImages: ${N_IMAGES}, trials: ${TRIALS}, size ${W}x${H}, code font ${FONT}px\n\n| mode | correct | n | accuracy |\n|---|---|---|---|\n| baseline | ${summary.baseline.correct} | ${base.length} | ${(accBase * 100).toFixed(1)}% |\n| tiled (2x2) | ${summary.tiled.correct} | ${tiled.length} | ${(accTiled * 100).toFixed(1)}% |\n\nDelta accuracy (tiled - baseline): ${((accTiled - accBase) * 100).toFixed(1)} pp, 95% bootstrap CI [${(ci[0] * 100).toFixed(1)}, ${(ci[1] * 100).toFixed(1)}] pp.\nMcNemar exact p = ${p.toFixed(4)} (tiled fixed ${tOnly}, tiled broke ${bOnly}).\n\nPer-call results in results.json, hook logs in logs/.\n`;
  writeFileSync(path.join(OUT, "report.md"), md);
  console.log("\n" + md + "\nResults dir: " + OUT);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
