# Reddit post (r/opencode)

**Title:** I made an OpenCode V2 plugin that splits big images into 4 tiles so DeepSeek vision can actually read them (18.8% -> 56.3% on my test)

**Images to attach:** `docs/benchmark.png` and `docs/how-it-works.png`

**Body:**

DeepSeek V4.1 Flash caps every image at 1024 image tokens. A 2000x1200 screenshot gets resized to 1680x1008, so small text turns to mush.

I wrote an OpenCode V2 plugin, `opencode-image-tiles`, that hooks the session `context` event. Before each request, any image over 1.5 MP is cut into a 2x2 grid (5% overlap at the seams) plus a short label telling the model which tile is which corner. The model gets 4 images instead of 1.

Benchmark (16 generated 2000x1200 images with 10 px random 4-character codes, `opencode-go/deepseek-v4.1-flash`, one trial each):

- baseline: 3/16 correct (18.8%)
- tiled 2x2: 9/16 correct (56.3%)
- delta: +37.5 pp, 95% bootstrap CI [6.3, 68.8] pp, McNemar exact p = 0.0703 (fixed 7, broke 1)

Small sample, one model, synthetic images. Tiled still missed 7/16. It just stops DeepSeek from throwing away half the pixels.

Image tokens (DeepSeek V4.1 rule, 1024 cap):

| image | baseline | 4 tiles | extra |
|---|---|---|---|
| 1920x1080 | 968 | 1408 | +440 |
| 2000x1200 | 986 | 1568 | +582 |
| 2560x1440 | 968 | 2384 | +1416 |
| 3840x2160 | 968 | 3872 | +2904 |

Plus ~70 label tokens. Images under 1.5 MP are untouched.

Install (OpenCode V2):

```powershell
git clone https://github.com/Cxsty/opencode-image-tiles
cd opencode-image-tiles/plugin
npm install
```

Add the absolute path to `opencode-image-tiles\plugin` to `plugins` in `~/.config/opencode/opencode.jsonc`, then restart OpenCode. By default it only runs for models whose `provider/model` contains `deepseek`; set `"models": ["*"]` in `plugin/plugin.config.json` to tile for every model.

Repo (MIT): https://github.com/Cxsty/opencode-image-tiles
Benchmark script: `bench/bench.mjs`.

Feedback welcome, especially with real screenshots or other vision models.
