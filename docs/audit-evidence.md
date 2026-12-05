# Audit implementation evidence

Base: current GitHub default `main`, commit `25ebc5c`. Implementation branch:
`feat/local-editor-audit`, in a separate worktree. No shared branch was rewritten.
No merge or public deployment is part of this change.

## Export gate (passed before editor implementation)

A temporary loopback HTTP prototype served the existing DOM/CSS renderer and a
single normalized config with six synthetic 1080×2340 mobile screens. Chromium
produced an actual **3200×1800 PNG**, 1,735,677 bytes. All six images were decoded,
bundled fonts reported `loaded`, text/crop/colors were inspected at full size, and
there were no external requests. Repeating the export with browser networking
disabled gave byte-identical PNGs. The check sequence took 3,233 ms; source image
bytes totalled 661,216 and source pixels totalled 15,163,200. A broken hero asset
reported an image-load error. The temporary prototype remains outside the repo.
The reusable test fixture generator is now `tests/editor.test.mjs`.

## Input and render bounds

The maximum combined test used **six distinct PNGs, 24,000,000 decoded pixels and
exactly 33,554,432 file bytes (32 MiB)**. Valid synthetic PNGs were padded after
IEND to exercise the byte transport cap independently of compression. Rendering
and decoding completed in 9,064 ms; the complete local API export took 10,709 ms.
The PNG was 1,563,093 bytes, fonts loaded, every image completed decoding, and the
grayscale palette reported its fallback. Machine timings are observations, not a
performance guarantee. Each render has a 20-second cutoff. Per-file byte/pixel
rejections and combined-over-limit rejections are also asserted.

## Regression commands and observed outcomes

- `npm ci`: pinned runtime install; no framework or bundled browser.
- `node --test tests/editor.test.mjs`: five regression groups pass locally,
  including all original 90 browser assertions.
- Both Bash and PowerShell wrappers render configs in paths containing spaces and
  Unicode, preserve PNGs after invalid manual CSS colors, and normalize scale 1/2.
- Legacy Auto and Manual (named, short HEX, RGB, and OKLCH) config renders pass.
- Missing Chromium generates self-contained HTML and returns exit code 2.
- Browser flow covers PNG/JPEG upload, hero selection, keyboard reorder, manual
  HEX validation, reset to auto, invalid-file/input preservation, optional PNG
  logo/removal, revision-at-click PNG equality, download retry, and 390px layout.
- All PNG renders use offline Chromium contexts. UI request observation rejects
  external requests; API rejects arbitrary source URLs and foreign origins.
- `git diff --check`: no whitespace errors.

CI runs these checks and both wrappers on Windows/Linux. The PR workflow artifacts
contain full screenshots, original browser assertion output, and maximum-bound
JSON evidence. See the PR checks for exact workflow links and the latest run.

## Visual fixtures

All newly added screenshots below use synthetic drawings. The existing app preview
assets are unchanged; no new third-party app/demo material is redistributed.

![Local editor desktop](evidence/editor-desktop.png)

[390px full-page controls](evidence/editor-390.png) ·
[Full 3200×1800 exported cover](evidence/editor-cover.png) ·
[Maximum-bound machine-readable evidence](evidence/limit-evidence.json)

Creative Director review was requested through the CTO after the local demo and
these fixtures were available. Review feedback and CI outcomes are tracked in the
PR; any unresolved review must remain visible before merge.

## Residual limits

Node.js 22+ and one installed Chromium browser are required after one-time npm
setup. A skill installed without its dependencies needs `npm install` in its own
folder. No draft storage: refreshing loses the revision. A failed variant preserves
its previous file, but multi-variant CLI runs are not a batch transaction. Layouts
intentionally hide/crop some screens; contrast checks at gradient ends and clipping
checks are advisory. Valid CSS colors in an HTML-only fallback are validated when
that document is opened in a browser. Network access is unnecessary after setup,
but the local loopback server must remain running. Windows Chrome on this machine
was slower than the installed Chromium headless shell; final browser tests use the
explicit `COVER_BROWSER` executable and CI uses installed Playwright Chromium.

## Creative Director corrections

The first review correctly found that the debounce could leave Download enabled
before the iframe showed an edit, and that the two Split diagrams were reversed.
Download now disables synchronously on every edit and becomes available only when
the exact latest revision inside the iframe reports ready. Stale server responses
and iframe readiness cannot enable an older revision. The browser regression
clicks during debounce (no export request), changes text with an older render in
flight, verifies the settled iframe text, and exports after readiness. It passes
locally. The regenerated desktop, 390px, and 3200×1800 PNG fixtures all use the
same settled **Field Notes** revision. Split right now depicts copy on the right;
Split left depicts copy on the left. Auto uses a neutral arrow. The README layout
labels now match the renderer as well. These corrections also remove the upload
readiness race observed in the first PR workflow run.
