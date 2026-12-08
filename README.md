# CrimpForge

**100% client-side, zero-dependency static web app** that automatically measures climbing finger offsets, pad widths, and spacing from a single overhead photo calibrated against any standard ISO/IEC 7810 ID-1 card (`85.60 × 53.98 mm`), and connects to the CrimpForge backend for custom **Unlevel Alpha** pull block orders.

- **Zero photo uploads:** All computer vision, homography math, and parallax correction run locally in the browser using modern ES modules & TypedArrays. Only your numeric millimeter profile is sent on checkout.
- **Tiny footprint:** No OpenCV.js, no ML weight blobs, no bundler required, ideal for Cloudflare Pages static hosting.
- **Target tolerance:** `±1–2 mm` with perspective un-warping, pinhole Z-height parallax compensation, and a 3× touch magnifier loupe for instant fine-tuning.

---

## Run Locally

Tool versions are managed with [mise](https://mise.jdx.dev/) via `mise.toml` (Node.js LTS).

```bash
mise install
mise run dev
```

Or directly with Node:

```bash
node scripts/dev-server.mjs
```

Then open [http://localhost:8000](http://localhost:8000):

- `src/config.js` automatically points `API_BASE_URL` to `http://localhost:4000` when served on `localhost` / `127.0.0.1`.
- Edits to `styles.css` hot-swap in-place with zero reload.
- Edits to HTML/JS auto-reload while preserving uploaded photos and marker adjustments in local IndexedDB (dev-only; disabled in production).

Run tests:

```bash
mise run test
```

---

## Environment Configuration

Copy `.env.example` to `.env` if you want to override `API_BASE_URL`, `TURNSTILE_SITE_KEY`, or `ORDERING_ENABLED`, then run:

```bash
sh scripts/apply-env.sh
```

On **Cloudflare Pages**, set `TURNSTILE_SITE_KEY` (and optionally `API_BASE_URL`) in project environment variables with:

- **Build command:** `sh scripts/apply-env.sh`
- **Publish directory:** `.` (repository root)

---

## Project Structure

```text
├── mise.toml                   # Tool versions (Node.js) and dev/test tasks
├── DESIGN.md                   # Chalk, Granite & Carbon Workshop design system & anti-AI guardrails
├── index.html                  # Semantic HTML, SEO/JSON-LD, custom block order UI
├── order.html                  # Private #token= order status tracker
├── styles.css                  # Chalk & Granite editorial storefront + Carbon Workbench UI
├── _headers / _redirects       # Security, CSP, referrer, and cache rules (Cloudflare Pages)
├── scripts/
│   ├── dev-server.mjs          # Zero-dep Node.js hot-reloading local dev server
│   └── apply-env.sh            # Generates src/env.js from .env or CI env vars
├── src/
│   ├── config.js               # ISO ID-1 dimensions, localhost/prod API resolution
│   ├── env.js                  # Optional build-time environment overrides
│   ├── devShotStore.js         # Local-dev-only IndexedDB shot restore across reloads
│   ├── main.js                 # Measurement workspace & checkout controller
│   ├── orderPage.js            # Order status tracker page controller
│   ├── cv/                     # Pure-JS card/finger CV, homography, quality, multi-shot
│   └── ui/                     # Canvas editor, guided camera modal, SVG preview, order client
└── tests/
    ├── verify_cv.mjs           # Automated CV & math verification suite
    └── verify_order_client.mjs # Checkout & order status client verification suite
```
