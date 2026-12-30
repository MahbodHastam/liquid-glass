# Performance notes

Measurements only. Each entry names the device, browser and method. Anything not measured is
listed under **Pending**.

## Budgets (from the spec) and status

| Budget | Status | Evidence |
|---|---|---|
| Idle cost is zero: no rAF, no GL calls | ✅ | `e2e/glass.spec.ts` "idle" wraps `requestAnimationFrame` for 1.5 s: 0 calls, 0 draws (Chromium, Firefox, WebKit) |
| Idle stays zero under `prefers-reduced-motion: reduce` | ✅ | `e2e/glass.spec.ts` "reduced motion": pointer moves cause 0 draws |
| Glass pass ≤ 4 taps/px | ✅ 3 (aberration on), 1 (aberration 0 / low tier) | `renderer.stats.tapsPerPixel`; blur is cached per backdrop change (5-tap down, 8-tap up passes run once, not per frame) |
| One WebGL context per page | ✅ | Shared `Renderer`; `e2e` "one shared context" |
| Core + Vue ≤ 15.7 kB (15.33 KiB) min+gzip | ✅ 15.26 KiB (`dist/index.js`, every export) · 14.49 KiB (`dist/core.js`). The budget was 12.5 KiB before interactive glass, 14.65 KiB before variants and 15.14 KiB before the reveal. The variants load another 1.3 KiB on demand (budget 4 KiB). Snapshot backdrops load another 9.2 KiB on demand (budget 9.5 KiB), plus snapDOM | `pnpm size` (esbuild, `vue` external, `NODE_ENV=production`) |
| Capture library absent when unused | ✅ | `pnpm size` asserts no snapDOM in main/core; playground emits it as its own lazy chunk |
| Scroll over a backdrop: no re-capture / re-upload | ✅ | e2e "scrolling … re-uploads nothing"; snapshot navbar: 30 scroll frames → 29 draws, 0 uploads, 0 blur passes (Chromium) |
| 60 fps scrolling, 3 lenses, mid-range Android + iPhone | ⏳ Pending | Needs real devices |
| No long task > 50 ms after first paint (except an explicit snapshot) | ⏳ Pending | Needs a trace on a real phone |

## Presentation spike (M1): `bitmap` vs `copy`

The shared GL canvas is never in the DOM. Each `<LiquidGlass>` has its own small canvas that
receives pixels only when that lens changed:

- **`bitmap`** (default where supported): the GL canvas is an `OffscreenCanvas`, and
  `transferToImageBitmap()` → `ImageBitmapRenderingContext.transferFromImageBitmap()`. No
  copy. The GL canvas is resized to the lens before each draw.
- **`copy`** (fallback): `drawImage(glCanvas → 2D canvas)`.

Method: `pnpm bench` (`bench/present.spec.ts`). It drags one lens 200 steps, one lens redraw
per frame, and reports main-thread ms per draw (`renderer.stats.cpuMs`, which includes layout
reads in the frame).

**2026-11-16 · Apple M4, 16 GB, macOS · Playwright 1.65.1 headless**

| Browser | `copy` ms/draw | `bitmap` ms/draw |
|---|---|---|
| Chromium | 2.34 | **1.87** |
| Firefox | 1.42 | **1.08** |
| WebKit | **0.14** | 0.41 |

Decision: `bitmap` by default. It is faster in two of three engines and stays under 0.5 ms in
WebKit. There is no UA sniffing. You can force either path with
`configureRenderer({ present: 'copy' | 'bitmap' })`, or `?present=` in the playground.

The full-viewport overlay canvas alternative was **not built**. Its main advantage is avoiding
the per-lens copy, and the `bitmap` path already removes that copy without the
stacking-context constraints. Revisit only if real-device numbers show presentation is the
bottleneck.

**Must re-measure on real phones.** Desktop headless numbers do not represent mobile GPUs.

## DOM snapshot cost

Chromium logs `GL Driver Message … GPU stall due to ReadPixels` (about 4 lines) once per
snapshot capture. Bisected on 2026-11-16 (M4, headless Chromium):

| Config | Stall notices on load |
|---|---|
| media + snapshot backdrops | 4 |
| media only (`?nosnap`) | 0 |
| media only, `present=copy` | 0 |

The stall happens inside snapDOM's rasterisation. Uploading its result as an `ImageBitmap`
instead of a canvas made no difference. It happens once per capture and never while scrolling.
That fits the spec's "explicit DOM snapshot" exemption. The `media` source avoids it entirely.

## Moving backdrops

Moving elements are captured once each and composited per lens. `bench/motion.spec.ts` runs the
playground's `/?motion` page (`pnpm bench motion`): first a blob, a marquee and a per-frame JS tween
behind one 640×180 lens, then a scroll through eight AOS reveals at 12 px per frame. Each phase
lasts 4 s.

**2026-12-26 · Apple silicon Mac · Playwright 1.65.1 headless**

| Setup | Loops: page fps · glass draws/s · ms per frame | Scroll: same | Page captures | Long tasks |
|---|---|---|---|---|
| Chromium, desktop | 60 · 60 · 3.22 | 60 · 60 · 3.03 | 0 | none |
| Chromium, Pixel 7 profile, 4× CPU throttle | 60 · 60 · 3.22 | 60 · 60 · 3.13 | 0 | none |
| Chromium, Pixel 7 profile, 6× CPU throttle | 60 · 60 · 4.04 | 60 · 60 · 3.51 | 0 | none |
| Firefox, desktop | 240 · 62 · 0.93 | 239 · 145 · 1.34 | 0 | not reported by Firefox |
| WebKit, desktop | 60 · 60 · 1.48 | 60 · 60 · 1.54 | 0 | not reported by WebKit |

CPU throttling slows the main thread but not the GPU, so the phone rows say nothing about a phone's
GPU. While the page loads there are still long tasks of 50 to 130 ms at 6× throttle, with `live` on
or off. They come from the first capture.

## Refraction over the whole lens

One draw of a 1200×1200 px lens with aberration on, median of 200, four runs. Before: only a band at
the rim was bent. After: Snell's law at every pixel.

| Renderer | Before | After |
|---|---|---|
| Apple M4 (Metal) | 0.09 ms | 0.135 ms |
| SwiftShader, no GPU | 6.6 ms | 11.0 ms |

Light only bends inward, so a lens over a moving backdrop no longer composites a strip outside its
own box for it.

## Scroll motion blur

Four touch flings through the `/?motion` page on the Pixel 7 profile at 6× CPU throttle, six runs
each, alternating. Frames over 20 ms per run:

| Setup | Late frames | ms per glass draw |
|---|---|---|
| `motionBlur: 0.7` (default) | 0 in every run | 4.16 to 4.46 |
| `motionBlur: 0` | 0 in every run | 3.57 to 3.86 |

Captures of moving elements wait for a scroll to end, except for those about to reach a lens. The
blur shader is compiled and drawn once at load: its first draw takes about 40 ms at this throttle.

## Pending (real devices)

- [ ] Mid-range Android (Chrome): 3 lenses, `media` source, scroll trace, fps, long tasks
- [ ] iPhone (Safari): same, plus snapshot capture time (snapDOM notes Safari is slower with embedded fonts)
- [ ] Both: the `/?motion` page, for the GPU cost of compositing
- [ ] Re-run `pnpm bench` on both and update the presentation table
