// Generates docs/benchmark.png and docs/how-it-works.png from the final run data.
// Run: node scripts/make-graphs.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(ROOT, "plugin", "package.json"));
const sharp = require("sharp");
const OUT = path.join(ROOT, "docs");
mkdirSync(OUT, { recursive: true });

const FONT = "Segoe UI, Arial, Helvetica, sans-serif";
const BG = "#0d1117";
const PANEL = "#161b22";
const BORDER = "#30363d";
const TEXT = "#e6edf3";
const MUTED = "#8b949e";
const GREEN = "#3fb950";
const ORANGE = "#d29922";

function rect(x, y, w, h, fill, rx = 4) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"/>`;
}
function text(x, y, s, o = {}) {
  const a = [
    `x="${x}"`,
    `y="${y}"`,
    `font-family="${FONT}"`,
    `font-size="${o.size || 14}"`,
    o.weight ? `font-weight="${o.weight}"` : "",
    `fill="${o.fill || TEXT}"`,
    o.anchor ? `text-anchor="${o.anchor}"` : "",
  ].filter(Boolean).join(" ");
  return `<text ${a}>${s}</text>`;
}
function svg(W, H, parts) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
}

// ---------- Graph 1: benchmark accuracy + token cost ----------
function benchmarkSvg() {
  const W = 1200, H = 740;
  const p = [];
  p.push(`<rect width="${W}" height="${H}" fill="${BG}"/>`);
  p.push(text(48, 58, "opencode-image-tiles benchmark", { size: 32, weight: 700 }));
  p.push(text(48, 88, "DeepSeek V4.1 Flash (opencode-go/deepseek-v4.1-flash) · 16 images · 2000x1200 · 10 px random codes · seed 2026", { size: 15, fill: MUTED }));

  // Panel 1: accuracy
  const px = 48, py = 116, pw = 520, ph = 560;
  p.push(`<rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="12" fill="${PANEL}" stroke="${BORDER}"/>`);
  p.push(text(px + 24, py + 38, "Read the 4-character code correctly", { size: 20, weight: 700 }));
  p.push(text(px + 24, py + 62, "bars = accuracy · whiskers = 95% Wilson CI · n = 16 per mode", { size: 14, fill: MUTED }));

  const plotTop = py + 104, plotBottom = py + 376;
  const plotH = plotBottom - plotTop;
  for (const tick of [0, 25, 50, 75, 100]) {
    const y = plotBottom - (tick / 100) * plotH;
    const dash = tick === 50 ? ` stroke-dasharray="4 6"` : "";
    p.push(`<line x1="${px + 72}" x2="${px + pw - 28}" y1="${y}" y2="${y}" stroke="${BORDER}" stroke-width="1"${dash}/>`);
    p.push(text(px + 24, y + 4, `${tick}%`, { size: 12, fill: MUTED }));
  }

  const bars = [
    { label: "Baseline", sub: "full image as-is", ok: 3, n: 16, ci: [0.066, 0.430], color: MUTED, cx: px + 178 },
    { label: "Tiled (2x2)", sub: "4 tiles + label", ok: 9, n: 16, ci: [0.332, 0.769], color: GREEN, cx: px + 382 },
  ];
  const bw = 104;
  for (const b of bars) {
    const acc = b.ok / b.n;
    const bh = acc * plotH;
    const y = plotBottom - bh;
    const yTop = plotBottom - b.ci[1] * plotH;
    const yBot = plotBottom - b.ci[0] * plotH;
    p.push(rect(b.cx - bw / 2, y, bw, bh, b.color, 6));
    p.push(`<line x1="${b.cx}" x2="${b.cx}" y1="${yTop}" y2="${yBot}" stroke="${TEXT}" stroke-width="2"/>`);
    p.push(`<line x1="${b.cx - 11}" x2="${b.cx + 11}" y1="${yTop}" y2="${yTop}" stroke="${TEXT}" stroke-width="2"/>`);
    p.push(`<line x1="${b.cx - 11}" x2="${b.cx + 11}" y1="${yBot}" y2="${yBot}" stroke="${TEXT}" stroke-width="2"/>`);
    p.push(text(b.cx, yTop - 14, `${(acc * 100).toFixed(1)}%`, { size: 28, weight: 700, anchor: "middle" }));
    p.push(text(b.cx, plotBottom + 30, b.label, { size: 19, weight: 700, anchor: "middle" }));
    p.push(text(b.cx, plotBottom + 52, `${b.ok}/${b.n} · ${b.sub}`, { size: 14, fill: MUTED, anchor: "middle" }));
  }

  const sy = py + 456;
  p.push(`<rect x="${px + 24}" y="${sy}" width="${pw - 48}" height="84" rx="8" fill="${BG}" stroke="${BORDER}"/>`);
  p.push(text(px + 42, sy + 30, "+37.5 pp vs baseline", { size: 17, weight: 700, fill: GREEN }));
  p.push(text(px + 42, sy + 54, "95% bootstrap CI [6.3, 68.8] pp · McNemar exact p = 0.0703", { size: 14 }));
  p.push(text(px + 42, sy + 74, "fixed 7 images, broke 1 · small n, one trial", { size: 14, fill: MUTED }));

  // Panel 2: token cost
  const qx = 592, qy = 116, qw = 560, qh = 560;
  p.push(`<rect x="${qx}" y="${qy}" width="${qw}" height="${qh}" rx="12" fill="${PANEL}" stroke="${BORDER}"/>`);
  p.push(text(qx + 24, qy + 38, "Input image tokens (DeepSeek V4.1 rule)", { size: 20, weight: 700 }));
  p.push(text(qx + 24, qy + 62, "grey = baseline one image · green = 4 tiles (+ ~70 label tokens)", { size: 14, fill: MUTED }));

  const rows = [
    { name: "1920x1080", base: 968, tiles: 1408, mp: "1.65 -> 2.29 MP" },
    { name: "2000x1200", base: 986, tiles: 1568, mp: "1.69 -> 2.65 MP" },
    { name: "2560x1440", base: 968, tiles: 2384, mp: "1.63 -> 4.06 MP" },
    { name: "3840x2160", base: 968, tiles: 3872, mp: "1.65 -> 9.14 MP" },
  ];
  const maxTok = 4000;
  const chartLeft = qx + 142, chartW = 286, rowH = 88, top = qy + 112;
  rows.forEach((r, i) => {
    const y = top + i * rowH;
    p.push(text(qx + 24, y + 22, r.name, { size: 16, weight: 700 }));
    p.push(text(qx + 24, y + 42, r.mp, { size: 12, fill: MUTED }));
    const wb = (r.base / maxTok) * chartW;
    const wt = (r.tiles / maxTok) * chartW;
    p.push(rect(chartLeft, y + 2, wb, 17, MUTED, 3));
    p.push(rect(chartLeft, y + 26, wt, 17, GREEN, 3));
    p.push(text(chartLeft + wb + 8, y + 16, `${r.base}`, { size: 13 }));
    p.push(text(chartLeft + wt + 8, y + 40, `${r.tiles} (+${r.tiles - r.base})`, { size: 13, weight: 700 }));
  });
  p.push(text(qx + 24, qy + qh - 36, "Small images (&lt; 1.5 MP) are skipped: 0 extra tokens.", { size: 13, fill: MUTED }));
  p.push(text(qx + 24, qy + qh - 18, "Token counts from deepseek-recipe token_spec.rs.", { size: 13, fill: MUTED }));

  p.push(text(W - 48, H - 20, "github.com/Cxsty/opencode-image-tiles", { size: 13, fill: MUTED, anchor: "end" }));
  return svg(W, H, p);
}

// ---------- Graph 2: how it works ----------
function howSvg(thumbB64) {
  const W = 1200, H = 704;
  const p = [];
  p.push(`<rect width="${W}" height="${H}" fill="${BG}"/>`);
  p.push(text(48, 56, "What DeepSeek sees: one resized image vs 4 native tiles", { size: 30, weight: 700 }));
  p.push(text(48, 84, "Example: 2000x1200 screenshot with 10 px text. DeepSeek V4.1 caps every image at 1024 image tokens.", { size: 15, fill: MUTED }));

  const sx = 48, sy = 136, sw = 420, sh = 252;
  p.push(`<image href="data:image/png;base64,${thumbB64}" x="${sx}" y="${sy}" width="${sw}" height="${sh}" preserveAspectRatio="none"/>`);
  p.push(`<rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" fill="none" stroke="${BORDER}" stroke-width="2"/>`);
  p.push(`<line x1="${sx + sw / 2}" y1="${sy}" x2="${sx + sw / 2}" y2="${sy + sh}" stroke="${ORANGE}" stroke-width="3" stroke-dasharray="10 6"/>`);
  p.push(`<line x1="${sx}" y1="${sy + sh / 2}" x2="${sx + sw}" y2="${sy + sh / 2}" stroke="${ORANGE}" stroke-width="3" stroke-dasharray="10 6"/>`);
  [["1", sx + 26, sy + 32], ["2", sx + sw / 2 + 26, sy + 32], ["3", sx + 26, sy + sh / 2 + 32], ["4", sx + sw / 2 + 26, sy + sh / 2 + 32]].forEach(([n, x, y]) => {
    p.push(`<circle cx="${x}" cy="${y}" r="15" fill="${ORANGE}"/>`);
    p.push(text(x, y + 6, n, { size: 17, weight: 700, fill: BG, anchor: "middle" }));
  });
  p.push(text(sx, sy + sh + 32, "Original 2000x1200 PNG", { size: 18, weight: 700 }));
  p.push(text(sx, sy + sh + 56, "10 px text, 2.40 MP. Plugin cuts it at the orange lines.", { size: 14, fill: MUTED }));

  const bx = 600, bw = 552;
  const ax = sx + sw + 28;
  p.push(`<defs>
    <marker id="m1" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${MUTED}"/></marker>
    <marker id="m2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${GREEN}"/></marker>
  </defs>`);
  p.push(`<path d="M ${ax} ${sy + 60} C ${ax + 44} ${sy + 60}, ${ax + 40} ${sy + 108}, ${bx - 12} ${sy + 108}" fill="none" stroke="${MUTED}" stroke-width="3" marker-end="url(#m1)"/>`);
  p.push(`<path d="M ${ax} ${sy + 200} C ${ax + 44} ${sy + 200}, ${ax + 40} ${sy + 296}, ${bx - 12} ${sy + 296}" fill="none" stroke="${GREEN}" stroke-width="3" marker-end="url(#m2)"/>`);

  p.push(`<rect x="${bx}" y="${sy + 16}" width="${bw}" height="188" rx="12" fill="${PANEL}" stroke="${BORDER}"/>`);
  p.push(text(bx + 22, sy + 48, "WITHOUT PLUGIN", { size: 15, weight: 700, fill: MUTED }));
  p.push(text(bx + 22, sy + 82, "Whole image, resized to 1680x1008", { size: 22, weight: 700 }));
  p.push(text(bx + 22, sy + 114, "986 image tokens · 1.69 MP reach the model", { size: 16 }));
  p.push(text(bx + 22, sy + 142, "10 px code turns into ~8.9 px. Hard to read.", { size: 16, fill: MUTED }));
  p.push(text(bx + 22, sy + 178, "Benchmark: 3/16 correct (18.8%)", { size: 16, weight: 700, fill: ORANGE }));

  p.push(`<rect x="${bx}" y="${sy + 222}" width="${bw}" height="222" rx="12" fill="${PANEL}" stroke="${GREEN}" stroke-width="1.5"/>`);
  p.push(text(bx + 22, sy + 254, "WITH PLUGIN", { size: 15, weight: 700, fill: GREEN }));
  p.push(text(bx + 22, sy + 288, "4 tiles, each 1050x630, kept native", { size: 22, weight: 700 }));
  p.push(text(bx + 22, sy + 320, "4 x 392 = 1568 image tokens · 2.65 MP reach the model", { size: 16 }));
  p.push(text(bx + 22, sy + 348, "+ ~70 label tokens · 10 px code stays 10 px.", { size: 16, fill: MUTED }));
  p.push(text(bx + 22, sy + 384, "Benchmark: 9/16 correct (56.3%)", { size: 16, weight: 700, fill: GREEN }));
  p.push(text(bx + 22, sy + 416, "Tiles overlap 5% so objects on a seam stay whole.", { size: 13, fill: MUTED }));

  p.push(`<rect x="48" y="604" width="1104" height="76" rx="10" fill="${PANEL}" stroke="${BORDER}"/>`);
  p.push(text(72, 636, "Other sizes: 1920x1080 +440 tokens (1.38x pixels) · 2560x1440 +1416 (2.5x) · 3840x2160 +2904 (5.5x)", { size: 16, weight: 700 }));
  p.push(text(72, 662, "Only large images (> 1.5 MP) are touched. Small images pass through unchanged at zero token cost.", { size: 14, fill: MUTED }));
  return svg(W, H, p);
}

await sharp(Buffer.from(benchmarkSvg())).png().toFile(path.join(OUT, "benchmark.png"));
console.log("wrote docs/benchmark.png");

const imgPath = path.join(ROOT, "bench", "results", "final-16img-font10", "images", "img01.png");
const thumb = await sharp(imgPath).resize(420, 252, { fit: "fill" }).png({ compressionLevel: 9 }).toBuffer();
await sharp(Buffer.from(howSvg(thumb.toString("base64")))).png().toFile(path.join(OUT, "how-it-works.png"));
console.log("wrote docs/how-it-works.png");
