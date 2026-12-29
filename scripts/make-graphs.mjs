// Generates docs/benchmark.png and docs/how-it-works.png from the final run data.
// Run: node scripts/make-graphs.mjs
import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(ROOT, "plugin", "package.json"));
const sharp = require("sharp");
const OUT = path.join(ROOT, "docs");
mkdirSync(OUT, { recursive: true });

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const FONT = "Segoe UI, Arial, Helvetica, sans-serif";
const BG = "#0d1117";
const PANEL = "#161b22";
const BORDER = "#30363d";
const TEXT = "#e6edf3";
const MUTED = "#8b949e";
const BLUE = "#58a6ff";
const GREEN = "#3fb950";
const ORANGE = "#d29922";

function bar(x, y, w, h, fill, rx = 4) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"/>`;
}

// ---------- Graph 1: benchmark accuracy + token cost ----------
function benchmarkSvg() {
  const W = 1200, H = 760;
  const parts = [];
  parts.push(`<rect width="${W}" height="${H}" fill="${BG}"/>`);
  parts.push(`<text x="48" y="62" font-family="${FONT}" font-size="32" font-weight="700" fill="${TEXT}">opencode-image-tiles benchmark</text>`);
  parts.push(`<text x="48" y="92" font-family="${FONT}" font-size="16" fill="${MUTED}">DeepSeek V4.1 Flash (opencode-go/deepseek-v4.1-flash) · 16 images · 2000x1200 · 10 px random codes · seed 2026</text>`);

  // Panel 1: accuracy
  const px = 48, py = 122, pw = 520, ph = 560;
  parts.push(`<rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="12" fill="${PANEL}" stroke="${BORDER}"/>`);
  parts.push(`<text x="${px + 24}" y="${py + 38}" font-family="${FONT}" font-size="20" font-weight="700" fill="${TEXT}">Read the 4-character code correctly</text>`);
  parts.push(`<text x="${px + 24}" y="${py + 62}" font-family="${FONT}" font-size="14" fill="${MUTED}">bars = accuracy, whiskers = 95% Wilson CI, n = 16 per mode</text>`);

  const base = { label: "Baseline", sub: "full image as-is", ok: 3, n: 16, ci: [0.066, 0.430], color: MUTED };
  const tiled = { label: "Tiled (2x2)", sub: "4 tiles + label", ok: 9, n: 16, ci: [0.332, 0.769], color: GREEN };
  const plotBottom = py + 430, plotTop = py + 120, plotH = plotBottom - plotTop;
  const bars = [base, tiled];
  bars.forEach((b, i) => {
    const cx = px + 150 + i * 230;
    const bw = 110;
    const acc = b.ok / b.n;
    const bh = acc * plotH;
    const y = plotBottom - bh;
    // grid line at 50%/100%
    parts.push(`<line x1="${px + 30}" x2="${px + pw - 30}" y1="${plotBottom}" y2="${plotBottom}" stroke="${BORDER}" stroke-width="1.5"/>`);
    const y50 = plotBottom - 0.5 * plotH;
    parts.push(`<line x1="${px + 30}" x2="${px + pw - 30}" y1="${y50}" y2="${y50}" stroke="${BORDER}" stroke-dasharray="4 6"/>`);
    parts.push(`<text x="${px + 34}" y="${y50 - 6}" font-family="${FONT}" font-size="12" fill="${MUTED}">50%</text>`);
    const y100 = plotBottom - plotH;
    parts.push(`<text x="${px + 34}" y="${y100 + 14}" font-family="${FONT}" font-size="12" fill="${MUTED}">100%</text>`);
    parts.push(bar(cx - bw / 2, y, bw, bh, b.color, 6));
    // CI whisker
    const yTop = plotBottom - b.ci[1] * plotH;
    const yBot = plotBottom - b.ci[0] * plotH;
    parts.push(`<line x1="${cx}" x2="${cx}" y1="${yTop}" y2="${yBot}" stroke="${TEXT}" stroke-width="2"/>`);
    parts.push(`<line x1="${cx - 12}" x2="${cx + 12}" y1="${yTop}" y2="${yTop}" stroke="${TEXT}" stroke-width="2"/>`);
    parts.push(`<line x1="${cx - 12}" x2="${cx + 12}" y1="${yBot}" y2="${yBot}" stroke="${TEXT}" stroke-width="2"/>`);
    parts.push(`<text x="${cx}" y="${y - 14}" text-anchor="middle" font-family="${FONT}" font-size="30" font-weight="700" fill="${TEXT}">${(acc * 100).toFixed(1)}%</text>`);
    parts.push(`<text x="${cx}" y="${plotBottom + 34}" text-anchor="middle" font-family="${FONT}" font-size="20" font-weight="700" fill="${TEXT}">${b.label}</text>`);
    parts.push(`<text x="${cx}" y="${plotBottom + 56}" text-anchor="middle" font-family="${FONT}" font-size="14" fill="${MUTED}">${b.ok}/${b.n} · ${b.sub}</text>`);
  });
  parts.push(`<rect x="${px + 28}" y="${py + ph - 112}" width="${pw - 56}" height="84" rx="8" fill="#0d1117" stroke="${BORDER}"/>`);
  parts.push(`<text x="${px + 46}" y="${py + ph - 80}" font-family="${FONT}" font-size="17" font-weight="700" fill="${GREEN}">+37.5 pp vs baseline</text>`);
  parts.push(`<text x="${px + 46}" y="${py + ph - 56}" font-family="${FONT}" font-size="14" fill="${TEXT}">95% bootstrap CI [6.3, 68.8] pp · McNemar exact p = 0.0703</text>`);
  parts.push(`<text x="${px + 46}" y="${py + ph - 36}" font-family="${FONT}" font-size="14" fill="${MUTED}">fixed 7 images, broke 1 · small n, one trial</text>`);

  // Panel 2: token cost
  const qx = 592, qy = 122, qw = 560, qh = 560;
  parts.push(`<rect x="${qx}" y="${qy}" width="${qw}" height="${qh}" rx="12" fill="${PANEL}" stroke="${BORDER}"/>`);
  parts.push(`<text x="${qx + 24}" y="${qy + 38}" font-family="${FONT}" font-size="20" font-weight="700" fill="${TEXT}">Input image tokens (DeepSeek V4.1 rule)</text>`);
  parts.push(`<text x="${qx + 24}" y="${qy + 62}" font-family="${FONT}" font-size="14" fill="${MUTED}">grey = baseline one image · green = 4 tiles (+ ~70 label tokens)</text>`);
  const rows = [
    { name: "1920x1080", base: 968, tiles: 1408, mp: "1.65 -> 2.29 MP" },
    { name: "2000x1200", base: 986, tiles: 1568, mp: "1.69 -> 2.65 MP" },
    { name: "2560x1440", base: 968, tiles: 2384, mp: "1.63 -> 4.06 MP" },
    { name: "3840x2160", base: 968, tiles: 3872, mp: "1.65 -> 9.14 MP" },
  ];
  const maxTok = 4000;
  const chartLeft = qx + 130, chartW = qw - 180, rowH = 86, top = qy + 104;
  rows.forEach((r, i) => {
    const y = top + i * rowH;
    parts.push(`<text x="${qx + 24}" y="${y + 22}" font-family="${FONT}" font-size="16" font-weight="700" fill="${TEXT}">${r.name}</text>`);
    parts.push(`<text x="${qx + 24}" y="${y + 42}" font-family="${FONT}" font-size="12" fill="${MUTED}">${r.mp}</text>`);
    const wb = (r.base / maxTok) * chartW;
    const wt = (r.tiles / maxTok) * chartW;
    parts.push(bar(chartLeft, y + 4, wb, 18, MUTED, 3));
    parts.push(bar(chartLeft, y + 28, wt, 18, GREEN, 3));
    parts.push(`<text x="${chartLeft + wb + 8}" y="${y + 18}" font-family="${FONT}" font-size="13" fill="${TEXT}">${r.base}</text>`);
    parts.push(`<text x="${chartLeft + wt + 8}" y="${y + 42}" font-family="${FONT}" font-size="13" font-weight="700" fill="${TEXT}">${r.tiles} (+${r.tiles - r.base})</text>`);
  });
  parts.push(`<text x="${qx + 24}" y="${qy + qh - 40}" font-family="${FONT}" font-size="13" fill="${MUTED}">Small images (&lt; 1.5 MP) are skipped: 0 extra tokens. Tokens from deepseek-recipe token_spec.rs.</text>`);

  parts.push(`<text x="${W - 48}" y="${H - 24}" text-anchor="end" font-family="${FONT}" font-size="13" fill="${MUTED}">github.com/Cxsty/opencode-image-tiles</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
}

// ---------- Graph 2: how it works ----------
function howSvg(thumbB64) {
  const W = 1200, H = 704;
  const p = [];
  p.push(`<rect width="${W}" height="${H}" fill="${BG}"/>`);
  p.push(`<text x="48" y="58" font-family="${FONT}" font-size="30" font-weight="700" fill="${TEXT}">What DeepSeek sees: one resized image vs 4 native tiles</text>`);
  p.push(`<text x="48" y="86" font-family="${FONT}" font-size="16" fill="${MUTED}">Example: 2000x1200 screenshot with 10 px text. DeepSeek V4.1 caps every image at 1024 image tokens.</text>`);

  // Source thumbnail with grid overlay
  const sx = 48, sy = 140, sw = 420, sh = 252;
  p.push(`<image href="data:image/png;base64,${thumbB64}" x="${sx}" y="${sy}" width="${sw}" height="${sh}" preserveAspectRatio="none"/>`);
  p.push(`<rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" fill="none" stroke="${BORDER}" stroke-width="2"/>`);
  p.push(`<line x1="${sx + sw / 2}" y1="${sy}" x2="${sx + sw / 2}" y2="${sy + sh}" stroke="${ORANGE}" stroke-width="3" stroke-dasharray="10 6"/>`);
  p.push(`<line x1="${sx}" y1="${sy + sh / 2}" x2="${sx + sw}" y2="${sy + sh / 2}" stroke="${ORANGE}" stroke-width="3" stroke-dasharray="10 6"/>`);
  [["1", sx + 12, sy + 24], ["2", sx + sw / 2 + 12, sy + 24], ["3", sx + 12, sy + sh / 2 + 24], ["4", sx + sw / 2 + 12, sy + sh / 2 + 24]].forEach(([n, x, y]) => {
    p.push(`<circle cx="${x + 8}" cy="${y - 6}" r="15" fill="${ORANGE}"/>`);
    p.push(`<text x="${x + 8}" y="${y}" text-anchor="middle" font-family="${FONT}" font-size="17" font-weight="700" fill="${BG}">${n}</text>`);
  });
  p.push(`<text x="${sx}" y="${sy + sh + 34}" font-family="${FONT}" font-size="18" font-weight="700" fill="${TEXT}">Original 2000x1200 PNG</text>`);
  p.push(`<text x="${sx}" y="${sy + sh + 58}" font-family="${FONT}" font-size="14" fill="${MUTED}">10 px text, 2.40 MP. Plugin cuts it at the orange lines</text>`);

  // Arrows
  const ax = sx + sw + 36;
  p.push(`<path d="M ${ax} ${sy + 60} C ${ax + 50} ${sy + 60}, ${ax + 40} ${sy + 120}, ${ax + 86} ${sy + 120}" fill="none" stroke="${MUTED}" stroke-width="3" marker-end="url(#m1)"/>`);
  p.push(`<path d="M ${ax} ${sy + 190} C ${ax + 50} ${sy + 190}, ${ax + 40} ${sy + 300}, ${ax + 86} ${sy + 300}" fill="none" stroke="${GREEN}" stroke-width="3" marker-end="url(#m2)"/>`);
  p.push(`<defs>
    <marker id="m1" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${MUTED}"/></marker>
    <marker id="m2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${GREEN}"/></marker>
  </defs>`);

  // Baseline box
  const bx = 600, bw = 552;
  p.push(`<rect x="${bx}" y="${sy + 20}" width="${bw}" height="190" rx="12" fill="${PANEL}" stroke="${BORDER}"/>`);
  p.push(`<text x="${bx + 22}" y="${sy + 54}" font-family="${FONT}" font-size="16" font-weight="700" fill="${MUTED}">WITHOUT PLUGIN</text>`);
  p.push(`<text x="${bx + 22}" y="${sy + 88}" font-family="${FONT}" font-size="22" font-weight="700" fill="${TEXT}">Whole image, resized to 1680x1008</text>`);
  p.push(`<text x="${bx + 22}" y="${sy + 122}" font-family="${FONT}" font-size="16" fill="${TEXT}">986 image tokens · 1.69 MP reach the model</text>`);
  p.push(`<text x="${bx + 22}" y="${sy + 150}" font-family="${FONT}" font-size="16" fill="${MUTED}">10 px code turns into ~8.9 px. Hard to read.</text>`);
  p.push(`<text x="${bx + 22}" y="${sy + 184}" font-family="${FONT}" font-size="16" font-weight="700" fill="${ORANGE}">Benchmark: 3/16 correct (18.8%)</text>`);

  // Tiled box
  p.push(`<rect x="${bx}" y="${sy + 230}" width="${bw}" height="218" rx="12" fill="${PANEL}" stroke="${GREEN}" stroke-width="1.5"/>`);
  p.push(`<text x="${bx + 22}" y="${sy + 264}" font-family="${FONT}" font-size="16" font-weight="700" fill="${GREEN}">WITH PLUGIN</text>`);
  p.push(`<text x="${bx + 22}" y="${sy + 298}" font-family="${FONT}" font-size="22" font-weight="700" fill="${TEXT}">4 tiles, each 1050x630, kept native</text>`);
  p.push(`<text x="${bx + 22}" y="${sy + 332}" font-family="${FONT}" font-size="16" fill="${TEXT}">4 x 392 = 1568 image tokens · 2.65 MP reach the model</text>`);
  p.push(`<text x="${bx + 22}" y="${sy + 360}" font-family="${FONT}" font-size="16" fill="${MUTED}">+ ~70 label tokens · 10 px code stays 10 px.</text>`);
  p.push(`<text x="${bx + 22}" y="${sy + 394}" font-family="${FONT}" font-size="16" font-weight="700" fill="${GREEN}">Benchmark: 9/16 correct (56.3%)</text>`);
  p.push(`<text x="${bx + 22}" y="${sy + 424}" font-family="${FONT}" font-size="13" fill="${MUTED}">Tiles overlap 5% so objects on a seam stay whole.</text>`);

  // Footer formula strip
  p.push(`<rect x="48" y="604" width="1104" height="76" rx="10" fill="${PANEL}" stroke="${BORDER}"/>`);
  p.push(`<text x="72" y="638" font-family="${FONT}" font-size="16" font-weight="700" fill="${TEXT}">Other sizes: 1920x1080 +440 tokens (1.38x pixels) · 2560x1440 +1416 (2.5x) · 3840x2160 +2904 (5.5x)</text>`);
  p.push(`<text x="72" y="664" font-family="${FONT}" font-size="14" fill="${MUTED}">Only large images (&gt; 1.5 MP) are touched. Small images pass through unchanged at zero token cost.</text>`);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${p.join("")}</svg>`;
}

const bench = benchmarkSvg();
await sharp(Buffer.from(bench)).png().toFile(path.join(OUT, "benchmark.png"));
console.log("wrote docs/benchmark.png");

const imgPath = path.join(ROOT, "bench", "results", "final-16img-font10", "images", "img01.png");
const thumb = await sharp(imgPath).resize(420, 252, { fit: "fill" }).png({ compressionLevel: 9 }).toBuffer();
const how = howSvg(thumb.toString("base64"));
await sharp(Buffer.from(how)).png().toFile(path.join(OUT, "how-it-works.png"));
console.log("wrote docs/how-it-works.png");
