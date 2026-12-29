# Reddit post (r/opencode)

**Title options (pick one):**
1. I made an OpenCode V2 plugin that splits big images into 4 tiles so DeepSeek vision can actually read them (18.8% -> 56.3% on my test)
2. OpenCode plugin: auto-tile large images 2x2 for DeepSeek vision, with a benchmark harness

---

**Body:**

DeepSeek V4.1 Flash caps every image at 1024 image tokens. A 2000x1200 screenshot gets resized to 1680x1008, so small text turns to mush.

I wrote an OpenCode V2 plugin, `opencode-image-tiles`, that hooks the session `context` event. Right before the request goes out, any image over 1.5 MP is cut into a 2x2 grid of tiles (with 5% overlap so nothing on the seam is lost) plus a text label telling the model which tile is which corner. The model gets 4 images instead of 1.

What I measured (16 generated 2000x1200 images full of 10 px random 4-character codes, `opencode-go/deepseek-v4.1-flash`, 1 trial each):

- baseline (full image): 3/16 correct, 18.8%
- tiled 2x2: 9/16 correct, 56.3%
- delta: +37.5 pp, 95% bootstrap CI [6.3, 68.8] pp
- McNemar exact p = 0.0703 (fixed 7, broke 1)

Caveats, so you can judge it honestly: n=16 per mode, one trial, synthetic images built to stress the resize limit, not real screenshots. Tiled still missed 7/16. It is not magic, it just stops DeepSeek from throwing away half the pixels.

Token cost (DeepSeek V4.1 image token rule, 1024 cap):

| image | baseline tokens | 4 tiles | extra |
|---|---|---|---|
| 1920x1080 | 968 | 1408 | +440 (+45%) |
| 2000x1200 | 986 | 1568 | +582 (+59%) |
| 2560x1440 | 968 | 2384 | +1416 (+146%) |
| 3840x2160 | 968 | 3872 | +2904 (+300%) |

Plus ~70 text tokens for the label. Small images under 1.5 MP are untouched.

How to install (OpenCode V2 only, tested on 2.x / @opencode/plugin 2.6.7):

```powershell
git clone https://github.com/Cxsty/opencode-image-tiles
cd opencode-image-tiles/plugin
npm install
```

Add the absolute path of `opencode-image-tiles\plugin` to `plugins` in `~/.config/opencode/opencode.jsonc`:

```json
"plugins": [
  "C:\\path\\to\\opencode-image-tiles\\plugin"
]
```

Restart OpenCode. By default it only runs for models whose `provider/model` contains `deepseek`; set `"models": ["*"]` in `plugin/plugin.config.json` to tile for every model. Options: `grid`, `overlap`, `minPixels`, `keepOriginal`, `label`, `format`, `quality`.

Repo (MIT): https://github.com/Cxsty/opencode-image-tiles
There are two graphs in the README (accuracy + token cost, and what DeepSeek sees).
The benchmark script is in `bench/bench.mjs` so you can rerun it on your own provider.

Feedback welcome, especially from people using other vision models, or with real screenshots instead of my synthetic test. Does tiling help Gemini/GPT vision too, or do they downscale differently?

If this helped you: https://cxdevstudio.com (press Support) or cxdevstudio@gmail.com.
