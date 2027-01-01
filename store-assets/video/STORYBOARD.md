# AdFree — Chrome Web Store Promo Video Spec (45s · 1920×1080 · 60fps)

Ready-to-use storyboard, voiceover script, and design tokens tailored to **AdFree — Ad & Tracker Blocker** (zero personal developer data or external personal links), rendered programmatically via `store-assets/video/render.mjs`.

> **Honesty & Chrome Web Store note:** Every metric in this video reflects the real built extension (`16,682` bundled static DNR rules, `13,370` active by default, `93,958` cosmetic filters, `0` telemetry) instead of fabricated user counts. YouTube is framed accurately for AdFree's safe mode (`"Feed & banner ads hidden"`). To change the typed URL (for example, to your live Chrome Web Store link or custom domain), pass `--url your-domain.com` to `render.mjs`.

---

## 1. Voiceover Script (45s · 108 words)

> **[0:00–0:03]** The web is full of pop-ups and trackers.
>
> **[0:03–0:07]** Meet **AdFree** — your web, clean again.
>
> **[0:07–0:13]** One lightweight extension clears annoying pop-ups, collapses cookie notices, and stops hidden trackers right inside Chrome.
>
> **[0:13–0:17]** Watch videos without distracting feed and banner clutter getting in your way.
>
> **[0:17–0:21]** Fake download buttons disappear, so you only click what's real.
>
> **[0:21–0:25]** In one sweep, cluttered pages turn calm and readable.
>
> **[0:25–0:29]** Over sixteen thousand built-in rules, running locally with zero telemetry.
>
> **[0:29–0:33]** Click the toolbar icon, flip the switch, and you're protected.
>
> **[0:33–0:38]** Find AdFree on the **Chrome Web Store** — no accounts, no tracking.
>
> **[0:38–0:45]** AdFree for Chrome. Browse peacefully, with fewer ads. Add it free today.

*Word count: 108 words (~144 WPM — natural, friendly, zero dead air).*

To mix your own recorded or AI voiceover into the rendered MP4:

```powershell
node store-assets/video/render.mjs --vo path/to/voiceover.mp3
```

---

## 2. Scene-by-Scene Storyboard (0:00 – 0:45)

| # | Time | Scene | On-Screen Text | Visual Elements | Motion & Easing | SFX Cue |
|---|---|---|---|---|---|---|
| 1 | `0:00–0:03` | **The Hook** (Dark `#0F172A`) | `The web is` **`chaotic.`** | Wireframe browser swarmed by tilted pastel coral, yellow, and pale-blue pop-up ads + blinking red tracker eye badges. | Pop-ups pop in briskly (`spring` overshoot, alternating ±6° tilt); tracker eyes blink every `0.45s`. | Soft rapid clutter pop blips (`0.2–2.4s`). |
| 2 | `0:03–0:07` | **Brand Reveal** (Snap to `#FFFFFF`) | `Your web.` **`Clean.`** · `LOCAL-FIRST CHROME EXTENSION` | Radial shockwave clears dark clutter; AdFree bamboo-shield panda mascot pops center with concentric radar rings & 4-point sparkles. | Crisp radial reveal (`easeOutExpo`), mascot `spring` scale `0.6 → 1.0`, gentle breathing pulse. | Airy radial swoosh + warm shield chime (`3.0s`). |
| 3 | `0:07–0:13` | **3-Card Feature Grid** | `01 / POP-UPS` · `02 / BANNERS` (`Back to reading.`) · `03 / TRACKERS` | Three rounded `20px` white cards with micro-loops: popup bounces off-screen, cookie banner collapses to green pill, cursor clicks away red tracker eyes. | Staggered card slide-in (`0.22s` offset, `spring`); internal micro-loops timed tightly to VO phrasing. | 3 soft entrance ticks + bounce blip + collapse tick + mouse click (`11.6s`). |
| 4 | `0:13–0:17` | **Use Case 1 — Video Streaming** | **`Video on.`** `Clutter off.` · `Feed & banner ads hidden safely` | Dark rounded video player (`#0F172A`) with crisp white play triangle, smooth red progress bar (`#EF4444`), and floating mint-green pill badge. | Player settles with soft lift; progress bar advances smoothly; side/banner clutter slots collapse out; pill pops in (`spring`). | Play click (`13.2s`) + soft mint pill pop (`14.2s`). |
| 5 | `0:17–0:21` | **Use Case 2 — Safe Browsing** | `Only click` **`what's real.`** | Three fake tilted download ads (`DOWNLOAD NOW!`, `FAST INSTALL`, `FREE UPDATE`) surrounding one clean real card (`Download File`). | Fake ads flash coral outline, shrink & fade out sequentially (`0.5s` stagger); real button glows orange/mint and pulses gently. | 3 muted vanish pops + clean confirmation ding (`19.3s`). |
| 6 | `0:21–0:25` | **Before / After Wipe** | `BEFORE` / `AFTER` · `Calm pages in` **`one sweep.`** | Full browser frame divided by an active vertical `#FF6B00` sweep handle: left side shows ad slots/popups/eyes; right side shows clean readable article. | Divider sweeps continuously left-to-right (`easeInOutCubic`, `x: 12% → 88%`) revealing clean layout. | Smooth filtered-noise wipe swoosh (`21.4–24.3s`). |
| 7 | `0:25–0:29` | **Rule Engine Counter** | **`16,682`** `built-in blocking rules` · `Filters stay local. Updates optional.` | Huge tabular counter rolling rapidly from `0` → `16,682` with 3 real pill chips (`13,370 active by default`, `93,958 cosmetic filters`, `0 telemetry`). | Exponential ease-out count roll (`25.2–27.5s`); metric pills pop cleanly after settle. | Ascending soft ticker clicks + warm bell ding (`27.5s`). |
| 8 | `0:29–0:33` | **Toolbar UI Demo** | `One click.` **`Protected.`** | Sleek dark Chrome toolbar (`#111827`) with AdFree navy panda icon; vector cursor clicks icon, authentic warm-white AdFree popup drops down, cursor flips orange switch ON. | Smooth cubic cursor path, click ripple ring, popup spring drop (`origin: top right`), springy toggle thumb + green pulsing `Protected` dot. | Mouse click (`30.2s`) + popup tick (`30.4s`) + snappy toggle click (`31.7s`). |
| 9 | `0:33–0:38` | **URL Typing** | `chromewebstore.google.com` (configurable via `--url`) | Large rounded browser address bar with green HTTPS lock, letter-by-letter typing, blinking `#FF6B00` caret, and soft accent outer glow. | Deterministic char-per-step typing (`25 chars` across `2.45s`); lock turns mint green + glow expands on completion. | Soft mechanical keyboard clicks + lock chime (`36.4s`). |
| 10 | `0:38–0:45` | **Final CTA End-Card** | `Browse peacefully.` **`Fewer ads.`** · `Add to Chrome — It's Free` | Centered AdFree navy shield icon + friendly panda mascot peeking beside logo, Chrome Web Store pill badge, solid `#FF6B00` CTA button, subtle radar rings & sparkles. | Logo springs in, headline lifts, CTA button pops with gentle shimmer sweep, soft hold for clear Store thumbnail legibility. | Uplifting warm pad chord + crisp button pop (`39.2s`) + smooth fade (`43.8–45.0s`). |

---

## 3. Design & Animation Tokens (Figma / After Effects / Remotion)

```css
:root {
  /* Canvases */
  --canvas-hook: #0f172a;       /* Scene 1 dark midnight charcoal/navy */
  --canvas-main: #ffffff;       /* Scenes 2–10 crisp white */
  --canvas-soft: #f8fafc;       /* Subtle radar / soft card wash */
  --chrome-dark: #111827;       /* Scene 8 browser toolbar chrome */

  /* Brand & AdFree Palette (matched to src/styles/tokens.css) */
  --brand-accent: #ff6b00;      /* Warm orange CTA, active shield, key words */
  --brand-accent-hover: #e65f00;
  --brand-accent-soft: #fff2e8;
  --brand-ink: #4a2816;
  --text-primary: #11100f;
  --text-secondary: #5c5955;
  --text-muted: #73706c;
  --border-subtle: #e7e4e0;

  /* Bad / Distraction UI */
  --bad-coral: #fee2e2;
  --bad-coral-border: #fca5a5;
  --bad-yellow: #fef3c7;
  --bad-yellow-border: #fcd34d;
  --bad-blue: #dbeafe;
  --bad-blue-border: #93c5fd;
  --tracker-red: #ef4444;

  /* Success / Good UI */
  --good-mint: #dcfce7;
  --good-green: #15803d;
  --good-border: #86efac;

  /* Geometry */
  --radius-card: 20px;
  --radius-window: 22px;
  --radius-pill: 999px;
  --shadow-card: 0 24px 60px -18px rgba(15, 23, 42, 0.14), 0 4px 14px rgba(15, 23, 42, 0.05);
  --shadow-accent: 0 18px 42px -12px rgba(255, 107, 0, 0.42);

  /* Typography (bundled locally via @fontsource/*) */
  --font-display: "Inter", system-ui, -apple-system, sans-serif; /* 800 / 900 Black headlines */
  --font-body: "Inter", system-ui, -apple-system, sans-serif;    /* 400 / 500 / 600 */
  --font-mono: "JetBrains Mono", ui-monospace, monospace;        /* URLs, micro-labels, counters */
}
```

### Motion Physics
- **Frame rate:** `60 fps` (`2,700` frames total for `45.0s`)
- **Primary spring curve:** damped overshoot (`stiffness ≈ 260, damping ≈ 18`, slight `~1.05` settle)
- **Exit / clear curve:** fast cubic ease-in (`220ms–320ms`)
- **Wipe curve:** `cubic-bezier(0.65, 0, 0.35, 1)`
- **Audio:** `48 kHz`, stereo, `16-bit PCM` → `AAC 192 kbps`; music `112 BPM` in `F major` (`Fmaj7 → G6 → Em7 → Am7`).

### Rendering Commands

```powershell
# Quick 10-scene keyframe inspection (~4s)
node store-assets/video/render.mjs --preview

# Full 1920x1080 60fps Chrome Web Store MP4
node store-assets/video/render.mjs

# Custom URL and optional voiceover track (music auto-ducks under VO)
node store-assets/video/render.mjs --url "your-domain.com" --vo "path/to/voiceover.mp3"
```
