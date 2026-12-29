# opencode-image-tiles benchmark

Model: opencode-go/deepseek-v4.1-flash
Images: 16, trials: 1, size 2000x1200, code font 10px

| mode | correct | n | accuracy |
|---|---|---|---|
| baseline | 3 | 16 | 18.8% |
| tiled (2x2) | 9 | 16 | 56.3% |

Delta accuracy (tiled - baseline): 37.5 pp, 95% bootstrap CI [6.3, 68.8] pp.
McNemar exact p = 0.0703 (tiled fixed 7, tiled broke 1).

Per-call results in results.json, hook logs in logs/.
