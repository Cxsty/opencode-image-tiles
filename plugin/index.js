// opencode-image-tiles
// OpenCode V2 plugin. Before each model request, any large image in the
// message history is split into a 2x2 grid of tiles (4 images). Vision models
// that downscale images (DeepSeek resizes to roughly 1300x1300) then see each
// quadrant at up to full resolution instead of one squashed whole.
import sharp from "sharp";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULTS = {
  enabled: true,
  grid: 2, // 2 => 2x2 = 4 tiles
  overlap: 0.05, // fraction of a tile overlapped into its neighbour
  minPixels: 1500000, // only split images with more pixels than this
  maxSourceImages: 4, // per message, images beyond this stay untouched
  keepOriginal: false, // true => send the original image first, then the tiles
  label: true, // add a short text note explaining the tile layout
  format: "auto", // "auto" | "png" | "jpeg"
  quality: 92,
  models: ["deepseek"], // substring match against "provider/model" or model id; "*" = all
  debug: false,
  debugLog: "",
};

const RASTER = /^image\/(png|jpe?g|webp|gif|bmp|tiff?|avif|heic|heif)$/i;

export function loadConfig(options) {
  let fileCfg = {};
  try {
    fileCfg = JSON.parse(readFileSync(path.join(HERE, "plugin.config.json"), "utf8"));
  } catch {}
  return { ...DEFAULTS, ...fileCfg, ...(options && typeof options === "object" ? options : {}) };
}

function debugLog(cfg, entry) {
  const enabled = cfg.debug || process.env.OPENCODE_IMAGE_TILES_DEBUG === "1";
  if (!enabled) return;
  const file = cfg.debugLog || process.env.OPENCODE_IMAGE_TILES_LOG || "";
  if (!file) return;
  try {
    appendFileSync(file, JSON.stringify({ t: new Date().toISOString(), ...entry }) + "\n");
  } catch {}
}

export function modelRefString(event) {
  const m = event && event.model;
  if (!m) return "";
  if (typeof m === "string") return m;
  const p = m.providerID ?? m.providerId ?? "";
  const id = m.id ?? m.modelID ?? m.modelId ?? "";
  return [p, id].filter(Boolean).join("/");
}

export function matchesModel(cfg, event) {
  const ref = modelRefString(event);
  const patterns = Array.isArray(cfg.models) ? cfg.models : [cfg.models];
  if (patterns.includes("*")) return true;
  const id = ref.split("/").pop() ?? "";
  return patterns.some((p) => p && (ref.includes(p) || id.includes(p)));
}

function normalizeMime(m) {
  if (typeof m !== "string") return "";
  const out = m.toLowerCase().split(";")[0].trim();
  return out === "image/jpg" ? "image/jpeg" : out;
}

function sniffMime(buf) {
  if (!buf || buf.length < 12) return "";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.toString("latin1", 0, 4) === "GIF8") return "image/gif";
  if (buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  if (buf[0] === 0x42 && buf[1] === 0x4d) return "image/bmp";
  if ((buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a) || (buf[0] === 0x4d && buf[1] === 0x4d && buf[3] === 0x2a)) return "image/tiff";
  if (buf.toString("latin1", 4, 8) === "ftyp") {
    const brand = buf.toString("latin1", 8, 12);
    if (brand === "avif" || brand === "avis") return "image/avif";
    if (brand === "heic" || brand === "heix" || brand === "mif1" || brand === "msf1") return "image/heic";
  }
  return "";
}

function bytesToBuffer(data) {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof Uint8Array) return Buffer.from(data);
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data));
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

function parseDataUrl(url) {
  if (typeof url !== "string" || !url.startsWith("data:")) return null;
  const comma = url.indexOf(",");
  if (comma < 0) return null;
  const head = url.slice(5, comma).toLowerCase();
  if (!head.split(";").includes("base64")) return null;
  const mime = normalizeMime(head.split(";")[0]);
  try {
    const buffer = Buffer.from(url.slice(comma + 1), "base64");
    return buffer.length ? { buffer, mime } : null;
  } catch {
    return null;
  }
}

function decodeSource(src, fallbackMime) {
  if (!src || typeof src !== "object") return null;
  if (src.type === "base64" && typeof src.data === "string") {
    let buffer;
    if (src.data.startsWith("data:")) {
      const parsed = parseDataUrl(src.data);
      if (!parsed) return null;
      return { buffer: parsed.buffer, mime: normalizeMime(parsed.mime || src.mediaType || fallbackMime) };
    }
    try {
      buffer = Buffer.from(src.data, "base64");
    } catch {
      return null;
    }
    return buffer.length ? { buffer, mime: normalizeMime(src.mediaType || fallbackMime) } : null;
  }
  if (src.type === "bytes") {
    const buffer = bytesToBuffer(src.data);
    return buffer && buffer.length ? { buffer, mime: normalizeMime(src.mediaType || fallbackMime) } : null;
  }
  if (src.type === "url" && typeof src.url === "string") {
    const parsed = parseDataUrl(src.url);
    if (!parsed) return null; // http(s) URLs are left alone
    return { buffer: parsed.buffer, mime: normalizeMime(parsed.mime || src.mediaType || fallbackMime) };
  }
  return null; // "ref" sources carry no local bytes
}

function extractFromMediaPart(part) {
  const m = part.media;
  if (!m || typeof m !== "object") return null;
  const img = decodeSource(m.source, m.mediaType);
  if (!img) return null;
  const mime = img.mime || sniffMime(img.buffer);
  if (!RASTER.test(mime)) return null;
  return { buffer: img.buffer, mime };
}

function extractFromLegacyPart(part) {
  const declared = normalizeMime(part.mimeType || part.mediaType || part.mime || part.contentType || "");
  let img = null;
  if (part.source && typeof part.source === "object") img = decodeSource(part.source, declared);
  if (!img && typeof part.image === "string") img = parseDataUrl(part.image);
  if (!img && typeof part.url === "string") img = parseDataUrl(part.url);
  if (!img && typeof part.data === "string" && RASTER.test(declared)) {
    const buffer = Buffer.from(part.data, "base64");
    if (buffer.length) img = { buffer, mime: declared };
  }
  if (!img && (part.data !== undefined || part.image !== undefined)) {
    const buffer = bytesToBuffer(part.data ?? part.image);
    if (buffer && buffer.length) img = { buffer, mime: declared };
  }
  if (!img) return null;
  const mime = normalizeMime(img.mime || declared || sniffMime(img.buffer));
  if (!RASTER.test(mime)) return null;
  return { buffer: img.buffer, mime };
}

function extractImage(part) {
  if (!part || typeof part !== "object") return null;
  if (part.type === "media") return extractFromMediaPart(part);
  if (part.type === "image" || part.type === "file") return extractFromLegacyPart(part);
  return null;
}

async function normalizeForTiling(buffer) {
  const meta = await sharp(buffer, { animated: false, failOn: "none" }).metadata();
  if (!meta || !meta.width || !meta.height) return null;
  if (meta.format === "svg") return null;
  if (meta.pages && meta.pages > 1) return null; // animated / multi-page: leave alone
  if (meta.orientation && meta.orientation !== 1) {
    // Bake EXIF orientation so extract coordinates match what a viewer sees.
    const out = await sharp(buffer, { animated: false, failOn: "none" }).rotate().png().toBuffer({ resolveWithObject: true });
    return { buffer: out.data, width: out.info.width, height: out.info.height };
  }
  return { buffer, width: meta.width, height: meta.height };
}

export function positionName(row, col, rows, cols) {
  const v = rows === 2 ? (row === 0 ? "top" : "bottom") : row === 0 ? "top" : row === rows - 1 ? "bottom" : "middle";
  const h = cols === 2 ? (col === 0 ? "left" : "right") : col === 0 ? "left" : col === cols - 1 ? "right" : "center";
  return `${v}-${h}`;
}

export async function splitImage(input, cfg0, sourceMime) {
  const cfg = { ...DEFAULTS, ...(cfg0 || {}) };
  const norm = await normalizeForTiling(input);
  if (!norm) return { skipped: "unreadable" };
  const { width: W, height: H } = norm;
  if (W * H < (Number(cfg.minPixels) || 0)) return { skipped: "small", width: W, height: H };
  const grid = Math.max(2, Math.min(4, Math.trunc(Number(cfg.grid) || 2)));
  const cols = grid;
  const rows = grid;
  const overlap = Math.max(0, Math.min(0.25, Number(cfg.overlap) || 0));
  const ow = Math.ceil(W / cols);
  const oh = Math.ceil(H / rows);
  const ovX = Math.round(ow * overlap);
  const ovY = Math.round(oh * overlap);
  const fmt = String(cfg.format || "auto").toLowerCase();
  const useJpeg = fmt === "jpeg" || fmt === "jpg" || (fmt === "auto" && !/png|gif|bmp|tiff/i.test(sourceMime || ""));
  const mime = useJpeg ? "image/jpeg" : "image/png";
  const quality = Math.max(1, Math.min(100, Math.trunc(Number(cfg.quality) || 92)));
  const tiles = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const left = col === 0 ? 0 : Math.max(0, col * ow - ovX);
      const right = col === cols - 1 ? W : Math.min(W, (col + 1) * ow + ovX);
      const top = row === 0 ? 0 : Math.max(0, row * oh - ovY);
      const bottom = row === rows - 1 ? H : Math.min(H, (row + 1) * oh + ovY);
      const width = right - left;
      const height = bottom - top;
      if (width < 1 || height < 1) continue;
      const pipe = sharp(norm.buffer, { animated: false, failOn: "none" }).extract({ left, top, width, height });
      const buffer = useJpeg ? await pipe.jpeg({ quality }).toBuffer() : await pipe.png({ compressionLevel: 6 }).toBuffer();
      tiles.push({ buffer, mime, width, height, row, col });
    }
  }
  if (!tiles.length) return { skipped: "empty", width: W, height: H };
  return { width: W, height: H, cols, rows, mime, tiles };
}

const tileCache = new Map();
const TILE_CACHE_MAX = 16;

async function splitCached(img, cfg) {
  const key = createHash("sha1")
    .update(img.buffer)
    .update(`|${cfg.grid},${cfg.overlap},${cfg.minPixels},${cfg.format},${cfg.quality},${img.mime}`)
    .digest("hex");
  const hit = tileCache.get(key);
  if (hit) return hit;
  const res = await splitImage(img.buffer, cfg, img.mime);
  if (res && !res.skipped) {
    if (tileCache.size >= TILE_CACHE_MAX) tileCache.delete(tileCache.keys().next().value);
    tileCache.set(key, res);
  }
  return res;
}

function baseFilename(part, index) {
  const raw = typeof part?.filename === "string" ? part.filename : "";
  const stem = raw.replace(/\.[A-Za-z0-9]+$/, "").trim();
  return stem || `image${index}`;
}

function makeTilePart(origPart, tile, stem) {
  const origMedia = origPart && origPart.type === "media" && origPart.media && typeof origPart.media === "object" ? origPart.media : null;
  const proto = origMedia ? Object.getPrototypeOf(origMedia) : null;
  // Keep the original media object's prototype so an Asset instance stays an Asset
  // (its kind/inline() getters run on the fields assigned here).
  const media = Object.assign(proto && proto !== Object.prototype ? Object.create(proto) : {}, {
    source: { type: "base64", data: tile.buffer.toString("base64"), mediaType: tile.mime },
    mediaType: tile.mime,
    info: { width: tile.width, height: tile.height },
  });
  const part = {
    type: "media",
    media,
    filename: `${stem}.${tile.mime === "image/jpeg" ? "jpg" : "png"}`,
  };
  if (origPart && origPart.cache !== undefined) part.cache = origPart.cache;
  return part;
}

function labelText(res, cfg, withOriginal) {
  const overlapPct = Math.round((Number(cfg.overlap) || 0) * 100);
  const order = res.tiles
    .map((t, i) => `image ${i + 1} = ${positionName(t.row, t.col, res.rows, res.cols)}`)
    .join(", ");
  const head = withOriginal
    ? `[opencode-image-tiles] The ${res.width}x${res.height} px image is attached first as a full view, then split into a ${res.cols}x${res.rows} grid of ${res.tiles.length} tiles`
    : `[opencode-image-tiles] The ${res.width}x${res.height} px image was split into a ${res.cols}x${res.rows} grid of ${res.tiles.length} tiles`;
  const seam = overlapPct > 0 ? ` that overlap slightly (${overlapPct}%) at the seams` : "";
  return `${head}${seam}. Read them together as one image. ${order}.`;
}

export async function applyImageTiles(event, cfg0) {
  const cfg = { ...DEFAULTS, ...(cfg0 || {}) };
  const stats = { tiled: 0, tiles: 0, images: 0, skipped: [] };
  if (!event || !Array.isArray(event.messages)) return stats;
  const maxPerMessage = Math.max(1, Math.trunc(Number(cfg.maxSourceImages) || 4));
  for (const msg of event.messages) {
    if (!msg || !Array.isArray(msg.content)) continue;
    const content = msg.content;
    const next = [];
    let changed = false;
    let msgImages = 0;
    for (const part of content) {
      const img = extractImage(part);
      if (!img) {
        next.push(part);
        continue;
      }
      stats.images += 1;
      msgImages += 1;
      if (msgImages > maxPerMessage) {
        next.push(part);
        continue;
      }
      let res;
      try {
        res = await splitCached(img, cfg);
      } catch (err) {
        stats.skipped.push("error:" + String((err && err.message) || err));
        next.push(part);
        continue;
      }
      if (!res || res.skipped) {
        stats.skipped.push(res ? res.skipped : "unreadable");
        debugLog(cfg, { event: "skip", reason: res ? res.skipped : "unreadable", mime: img.mime, sourceBytes: img.buffer.length, width: res?.width, height: res?.height });
        next.push(part);
        continue;
      }
      debugLog(cfg, { event: "tiled", width: res.width, height: res.height, mime: img.mime, sourceBytes: img.buffer.length, tiles: res.tiles.length, tile0: { width: res.tiles[0].width, height: res.tiles[0].height, bytes: res.tiles[0].buffer.length } });
      changed = true;
      stats.tiled += 1;
      stats.tiles += res.tiles.length;
      const stem = baseFilename(part, stats.tiled);
      if (cfg.keepOriginal) next.push(part);
      if (cfg.label !== false) next.push({ type: "text", text: labelText(res, cfg, !!cfg.keepOriginal) });
      res.tiles.forEach((tile, i) => {
        next.push(makeTilePart(part, tile, `${stem}-tile${i + 1}-${positionName(tile.row, tile.col, res.rows, res.cols)}`));
      });
    }
    if (changed) {
      try {
        content.splice(0, content.length, ...next);
      } catch {
        try {
          msg.content = next;
        } catch {}
      }
    }
  }
  return stats;
}

export default {
  id: "opencode-image-tiles",
  async setup(ctx) {
    const cfg = loadConfig(ctx && ctx.options);
    if (cfg.enabled === false || process.env.OPENCODE_IMAGE_TILES === "0") return;
    debugLog(cfg, { event: "setup", dir: HERE, models: cfg.models, grid: cfg.grid });
    const reg = await ctx.session.hook("context", async (event) => {
      try {
        if (!matchesModel(cfg, event)) return;
        const stats = await applyImageTiles(event, cfg);
        if (stats.tiled || stats.skipped.length) {
          debugLog(cfg, { event: "context", sessionID: event && event.sessionID, model: modelRefString(event), ...stats });
        }
      } catch (err) {
        debugLog(cfg, { event: "error", error: String((err && err.stack) || err) });
      }
    });
    return () => (reg && typeof reg.dispose === "function" ? reg.dispose() : undefined);
  },
};
