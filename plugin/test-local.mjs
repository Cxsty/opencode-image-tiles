// Local sanity check for the plugin core (no OpenCode needed).
// Run: node test-local.mjs
import assert from "node:assert/strict";
import sharp from "sharp";
import { applyImageTiles, splitImage, matchesModel, DEFAULTS, positionName } from "./index.js";

const cfg = { ...DEFAULTS, models: ["deepseek"] };

// synthetic 2400x1600 PNG with a colored quadrant pattern
function svg(w, h) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
      <rect width="100%" height="100%" fill="#ffffff"/>
      <rect x="0" y="0" width="${w / 2}" height="${h / 2}" fill="#ff0000"/>
      <rect x="${w / 2}" y="0" width="${w / 2}" height="${h / 2}" fill="#00ff00"/>
      <rect x="0" y="${h / 2}" width="${w / 2}" height="${h / 2}" fill="#0000ff"/>
      <rect x="${w / 2}" y="${h / 2}" width="${w / 2}" height="${h / 2}" fill="#ffff00"/>
    </svg>`,
  );
}
const big = await sharp(svg(2400, 1600)).png().toBuffer();
const small = await sharp(svg(400, 300)).png().toBuffer();

// 1. splitImage dims
const res = await splitImage(big, cfg, "image/png");
assert.equal(res.skipped, undefined);
assert.equal(res.tiles.length, 4);
assert.equal(res.cols, 2);
assert.equal(res.rows, 2);
assert.deepEqual(res.tiles.map((t) => [t.row, t.col]), [[0, 0], [0, 1], [1, 0], [1, 1]]);
const dims = await Promise.all(res.tiles.map((t) => sharp(t.buffer).metadata()));
const expW = 1200 + Math.round(1200 * 0.05);
const expH = 800 + Math.round(800 * 0.05);
assert.deepEqual(dims.map((d) => [d.width, d.height, d.format]), [[expW, expH, "png"], [expW, expH, "png"], [expW, expH, "png"], [expW, expH, "png"]]);
// quadrant colors: sample center of each tile
const px = await Promise.all(res.tiles.map((t) => sharp(t.buffer).extract({ left: 600, top: 400, width: 1, height: 1 }).raw().toBuffer()));
console.log("tile center rgb:", px.map((b) => [...b]));

// overlapping tiles are wider than half
const resOv = await splitImage(big, { ...cfg, overlap: 0.1 }, "image/png");
assert.equal(resOv.tiles.length, 4);
assert.ok(resOv.tiles[1].width > 1200, "right column tile overlaps left");
assert.ok(resOv.tiles[2].height > 800, "bottom row tile overlaps top");

// 2. small image is skipped
const smallRes = await splitImage(small, cfg, "image/png");
assert.equal(smallRes.skipped, "small");

// 3. applyImageTiles with an Asset-like part (prototype preserved)
let AssetProto = null;
try {
  const { Media } = await import("@opencode/ai");
  AssetProto = Media?.Asset?.prototype ?? null;
  console.log("Asset class loaded:", typeof Media?.Asset);
} catch (e) {
  console.log("Asset import failed:", e.message);
}
const origMedia = AssetProto ? Object.assign(Object.create(AssetProto), { source: { type: "bytes", data: new Uint8Array(big), mediaType: "image/png" }, mediaType: "image/png", info: { width: 2400, height: 1600 } }) : { source: { type: "base64", data: big.toString("base64"), mediaType: "image/png" }, mediaType: "image/png" };
const event = {
  model: { providerID: "opencode-go", id: "deepseek-v4.1-flash" },
  messages: [
    { role: "user", content: [{ type: "text", text: "read the labels" }, { type: "media", media: origMedia, filename: "shot.png" }] },
  ],
};
const stats = await applyImageTiles(event, cfg);
console.log("stats:", JSON.stringify(stats));
assert.equal(stats.tiled, 1);
assert.equal(stats.tiles, 4);
const content = event.messages[0].content;
console.log("parts:", content.map((p) => (p.type === "text" ? "text:" + p.text.slice(0, 40) : `media:${p.filename}:${p.media.info.width}x${p.media.info.height}`)).join(" | "));
assert.equal(content.length, 6); // text, label, 4 tiles
const tilePart = content[2];
assert.equal(tilePart.type, "media");
assert.ok(tilePart.media.source.type === "base64");
if (AssetProto) {
  assert.ok(tilePart.media instanceof (await import("@opencode/ai")).Media.Asset, "tile media is a Media.Asset instance");
  assert.equal(tilePart.media.kind, "image");
  const inline = tilePart.media.inline();
  assert.ok(inline && inline.dataUrl.startsWith("data:image/png;base64,"));
  assert.equal(tilePart.media.info.width, expW);
  console.log("Asset prototype: OK (kind=image, inline dataUrl len " + inline.dataUrl.length + ")");
}

// 4. second call hits cache and produces fresh part (original already replaced, so re-tiling needs a new event)
const stats2 = await applyImageTiles(event, cfg); // tiles of tiles: 1200x800 each < minPixels, skipped
console.log("stats2 (tiles re-scanned):", JSON.stringify(stats2));

// 5. model matching
assert.equal(matchesModel({ models: ["deepseek"] }, { model: { providerID: "opencode-go", id: "deepseek-v4.1-flash" } }), true);
assert.equal(matchesModel({ models: ["deepseek"] }, { model: { providerID: "opencode-go", id: "muse-ember-1.1" } }), false);
assert.equal(matchesModel({ models: ["*"] }, { model: { providerID: "x", id: "y" } }), true);
assert.equal(positionName(0, 1, 2, 2), "top-right");

// 6. keepOriginal order
const ev2 = {
  model: { providerID: "opencode-go", id: "deepseek-v4.1-flash" },
  messages: [{ role: "user", content: [{ type: "media", media: { source: { type: "bytes", data: new Uint8Array(big), mediaType: "image/png" }, mediaType: "image/png" } }] }],
};
await applyImageTiles(ev2, { ...cfg, keepOriginal: true });
const seq = ev2.messages[0].content.map((p) => (p.type === "text" ? "text" : "media"));
assert.deepEqual(seq, ["media", "text", "media", "media", "media", "media"]);
console.log("keepOriginal order:", seq.join(","));

// 7. jpeg forced
const resJ = await splitImage(big, { ...cfg, format: "jpeg" }, "image/png");
assert.equal(resJ.tiles[0].mime, "image/jpeg");
assert.equal((await sharp(resJ.tiles[0].buffer).metadata()).format, "jpeg");
console.log("ALL LOCAL CHECKS PASSED");
