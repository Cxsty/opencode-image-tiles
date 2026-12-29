# opencode-image-tiles

OpenCode V2 plugin. Before each model request, any large raster image in the
conversation is cut into a 2x2 grid of tiles (4 images) plus a short text note
saying which tile is which corner. DeepSeek V4.1 fits every image into a 1024
image-token budget (a 2000x1200 image is resized to 1680x1008), while each
1050x630 tile fits the budget untouched, so the model sees 2.65 MP of a
2000x1200 image instead of 1.69 MP. A 4K image gets up to ~5.5x more pixels.

## Token cost

DeepSeek V4.1 image tokens (official spec: 14 px patches, 3x downsample, 1024
token cap, `rows * (cols + 1) + 2`):

| source image | baseline image tokens | 4 tiles total | extra image tokens | pixels seen |
|---|---|---|---|---|
| 1920x1080 | 968 | 1408 | +440 (+45%) | 1.65 MP -> 2.29 MP |
| 2000x1200 (bench) | 986 | 1568 | +582 (+59%) | 1.69 MP -> 2.65 MP |
| 2560x1440 | 968 | 2384 | +1416 (+146%) | 1.63 MP -> 4.06 MP |
| 3840x2160 | 968 | 3872 | +2904 (+300%) | 1.65 MP -> 9.14 MP |

Plus the label text: about 70 tokens per tiled image. So a 2000x1200 image
costs about 650 extra input tokens (~65% more for that image); small images
under `minPixels` cost nothing.

**Support this project:** if opencode-image-tiles helped you, please
[support development at cxdevstudio.com](https://cxdevstudio.com) and press
**Support**. For questions, ideas or anything else, email
[cxdevstudio@gmail.com](mailto:cxdevstudio@gmail.com).

![How it works: one resized image vs 4 native tiles](docs/how-it-works.png)

## Status

- Verified end to end on `opencode-go/deepseek-v4.1-flash`: a 2000x1200 PNG
  went through the hook, became 4 tiles plus a label in the outgoing request,
  and the model read the bottom-right code (`P922`) correctly.
- Local model only by default (`models: ["deepseek"]`). Other models are left
  untouched. Set `"models": ["*"]` to tile every model.
- Loaded from the `plugins` array in `~/.config/opencode/opencode.jsonc`.

## Install (live config)

First install the plugin dependencies (sharp):

```powershell
cd plugin
npm install
```

Then add the plugin directory to the `plugins` array in
`~/.config/opencode/opencode.jsonc`:

```json
"plugins": [
  "C:\\path\\to\\opencode-image-tiles\\plugin"
]
```

Optional per-plugin options (in the V2 object form):

```json
{ "package": "C:\\path\\to\\opencode-image-tiles\\plugin",
  "options": { "enabled": true, "models": ["deepseek"], "grid": 2, "overlap": 0.05 } }
```

## Options (`plugin/plugin.config.json` or plugin `options`)

| key | default | meaning |
|---|---|---|
| `enabled` | `true` | master switch (also `OPENCODE_IMAGE_TILES=0`) |
| `grid` | `2` | `2` = 2x2 (4 tiles); 2..4 supported |
| `overlap` | `0.05` | seam overlap as a fraction of a tile (0..0.25) |
| `minPixels` | `1500000` | images with fewer pixels stay untouched |
| `maxSourceImages` | `4` | max images tiled per message; extras untouched |
| `keepOriginal` | `false` | also send the full image before the tiles |
| `label` | `true` | prepend a text part mapping tile N to its position |
| `format` | `"auto"` | `auto` (PNG for PNG/GIF/BMP/TIFF sources, JPEG otherwise), `png`, `jpeg` |
| `quality` | `92` | JPEG quality for jpeg output |
| `models` | `["deepseek"]` | substring match on `provider/model` or model id; `"*"` = all |
| `debug` | `false` | write JSONL debug events (also `OPENCODE_IMAGE_TILES_DEBUG=1`) |
| `debugLog` | env `OPENCODE_IMAGE_TILES_LOG` | path to the debug JSONL file |

## How it works

`plugin/index.js` exports `{ id, setup(ctx) }`. `setup` registers a `context`
session hook (`ctx.session.hook("context", fn)`). For every content part of
type `media` (V2 message parts) with an inline `base64` or `bytes` source:

1. `sharp` reads the image (EXIF orientation is baked first).
2. Images below `minPixels`, SVGs, animated GIF/WebP, `url` and `ref` sources
   are left untouched.
3. The image is cut into `grid x grid` tiles with `overlap` seam bleed and
   encoded as PNG/JPEG.
4. In place of the original part the hook puts a text label and four new
   `media` parts (`source: base64`), each tagged `<name>-tileN-<corner>`.
5. Tile results are cached in memory by content hash (LRU, 16 entries) so
   later turns in the same request do not re-encode.

If anything fails, the original part is kept and the error is logged to the
debug file; the hook never throws into OpenCode.

## Measuring the improvement

`bench/bench.mjs` generates dense-code test images (4-character codes in a
marked red box, decoys in every other cell), runs each image twice with a
fresh `opencode run --standalone --archived` (plugin disabled vs enabled),
parses the answer, and reports paired statistics:

```powershell
node bench/bench.mjs --model opencode-go/deepseek-v4.1-flash --images 8 --trials 2 --font 10
```

- `baseline`: accuracy with the full image sent as-is.
- `tiled`: accuracy with the active plugin (2x2 tiles).
- `delta`: tiled minus baseline, with 95% bootstrap CI over images.
- McNemar exact p: `tiledFixed` (baseline wrong, tiled right) vs `tiledBroke`
  (baseline right, tiled wrong) - a paired test that ignores images both
  modes solve.

Results land in `bench/results/<timestamp>/` (`results.json`, `report.md`,
per-call hook logs in `logs/`). Vary `--font`, `--width`, `--height` to map
where baseline starts failing (the readable-resolution threshold) and how
far tiling pushes it.

![Benchmark accuracy and image token cost](docs/benchmark.png)

Runs on `opencode-go/deepseek-v4.1-flash`:

| test | baseline | tiled | note |
|---|---|---|---|
| 2000x1200, font 18 px, 4 images (pilot) | 4/4 (100%) | 4/4 (100%) | both fine, too easy |
| 2000x1200, font 10 px, 4 images (pilot) | 1/4 (25%) | 2/4 (50%) | +25 pp, CI [-50, +100] pp, McNemar p = 1.0 (fixed 2, broke 1) |
| **2000x1200, font 10 px, 16 images (seed 2026)** | **3/16 (18.8%)** | **9/16 (56.3%)** | **+37.5 pp, 95% CI [6.3, 68.8] pp, McNemar p = 0.0703 (fixed 7, broke 1)** |

Full run data is in `bench/results/final-16img-font10/` (`results.json`,
`report.md`, hook logs). n=16 per mode is still small; rerun with
`--images 30 --trials 2` for a tighter CI.

## Notes and limits

- Adds 4 image parts instead of 1: more input tokens and a longer request on
  tiled images; small images are untouched to avoid that cost.
- Only images with inline bytes are tiled; remote URLs and provider refs are
  left as-is.
- Tiles are independent parts: the model must use the label and positions to
  stitch them; `overlap` keeps seam objects whole.
- Tested against OpenCode 2.x V2 plugin API (`@opencode/plugin` 2.6.7).
