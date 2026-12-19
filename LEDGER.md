# CrimpForge Frontend — Launch & Remaining Work Ledger

Tracks remaining photography, copy placeholders, environment configuration, deployment, and CRO polish items for the CrimpForge static storefront (`crimp_forge_fe`). Check items off as they are completed.

---

## 1. Product Photography & Visual Assets (Launch Blockers)

- [ ] **Hero gallery — Slide 0 (`In-Hand Fit`):** Replace placeholder in `index.html` (`#hero-gallery-panel-0`) with a real photo of a chalked hand in half-crimp on the Unlevel Alpha showing level knuckles and full pinky engagement.
- [ ] **Hero gallery — Slide 1 (`10 mm Insert`):** Replace placeholder in `index.html` (`#hero-gallery-panel-1`) with a close-up of the drop-in 10 mm depth insert seated in the 30 mm edge showing the matte carbon-reinforced texture.
- [ ] **Hero gallery — Slide 2 (`5 mm Cord Rig`):** Replace placeholder in `index.html` (`#hero-gallery-panel-2`) with the Unlevel Alpha rigged on a loading pin or kettlebell using the included 5 mm accessory cord.
- [ ] **Step 1 example pose & blueprint photos (`scan.html`):** Replace the pose hint / 1:1 blueprint & finished block placeholders in `scan.html` with real overhead photos of a standard card + half-crimped hand and a finished Unlevel Alpha block.
- [ ] **Order card product photos (`scan.html`):** The Alpha side of the order card now shows the to-scale shape picker (`src/ui/alphaCustomizer.js`) instead of a placeholder. Add real photos of a printed classic, Send.FM and Yeti Mode block, with their inserts, once they exist, next to the picker rather than in place of it.
- [ ] **Deploy order for custom shapes:** Deploy the backend and run its migration before this storefront. The older API ignores the shape field, so it would charge $110 and build a classic block.
- [ ] **Shape add-on price:** Confirm `SHAPE_PRICE_USD` (`src/config.js`, currently $20) and the matching `shape_price_cents` in the backend `Catalog` before launch.
- [ ] **Atlas Hangboard product photos (`atlas.html` & `index.html`):** Capture and wire real photos of a printed PETG-CF Atlas Hangboard pair mounted on a doorway/header board (front view, side profile showing stepped overhang & 45 mm sloper/jug hood, and chalked hand in half-crimp).
- [ ] **Insert Kit page (`/inserts`) action photo:** Replace placeholder in `inserts.html` (`#inserts-photo-stage`) with a real close-up / Point & Call photo of the custom-molded 10 mm + 5 mm inserts seated in the 30 mm stepped edge (stackable with the included 10 mm insert down to 5 mm).
- [ ] **Social / Open Graph preview image:** Add a 1200×630 `og:image` asset and wire `og:image`, `og:url`, `twitter:card`, and JSON-LD `Product.image` in `index.html`.
- [ ] **Image optimization & CSP check:** Export responsive WebP/AVIF (with JPEG fallback) and `width`/`height` attributes, lazy-load below-the-fold images, and verify `_headers` CSP (`img-src 'self' data: blob:`) serves them cleanly.

---

## 2. Proof, Load-Test Numbers & Copy Placeholders (Launch Blockers)

- [ ] **Calibrated load-test figure:** Complete load-cell testing (Unlevel Alpha and Atlas Hangboard) and replace `[Placeholder: Tested to ___ lbs]` in `index.html` (`#proof-section`).
- [ ] **FAQ & Terms strength / guarantee numbers:** Replace temporary `500 lbs` / `200 lbs` placeholder values in `index.html` (`#faq-fit-guarantee`) and `terms.html` (working-load limit `<!-- TODO -->`) once calibrated load-cell testing is finalized, and align hero trust bullets with final tested specs.
- [ ] **Real climber testimonials (`index.html` & `atlas.html`):** Replace both `[Placeholder: Real climber quote ...]` blocks in `index.html` (`#proof-section`) and both `[Placeholder: Real climber quote ...]` blocks in `atlas.html` with real beta-tester quotes and attributions.
- [x] **Footer support & policy links:** Added `terms.html` (`/terms`), `privacy.html` (`/privacy`), and footer links across all pages.
- [ ] **Legal review & `support@crimpforge.com` check:** Review `terms.html` and `privacy.html` (optional attorney review of non-PPE safety disclaimer & Terms of Sale) and verify `support@crimpforge.com` receives mail before launch.
- [ ] **In-Box printed cards:** Design and print insert cards for shipped boxes covering:
  - **Unlevel Alpha:** (1) 5 mm cord loop knot diagram (double fisherman's), (2) seating/removing the 10 mm insert, (3) non-PPE safety & load notice, and (4) prompt to reply with a hand-on-block photo for fit tweaks or tag `@crimpforge`.
  - **Atlas Hangboard:** (1) mounting instructions (see the printout TODO below), (2) shoulder-width Left/Right spacing guide, (3) non-PPE safety & load notice, and (4) feedback / tag prompt.
- [ ] **TODO: Atlas mounting instructions printout:** Write, design, and print a sheet that ships in every Atlas order. Mounting instructions live on this printout, not in the `atlas.html` FAQ. Confirm the draft specs below against a real install and the load test before printing:
  - **Backing:** plywood at least 3/4 in (18 mm) thick, itself screwed into wall studs, or a solid doorway header. The holes don't match standard stud spacing, so never mount through drywall alone.
  - **Fasteners:** #10 or M5 washer-head structural wood screws, or pan-head screws with 12 mm OD flat washers, in every hole. No countersunk / bugle drywall screws.
  - **Length:** at least 1-1/4 in (32 mm) for 3/4 in plywood; up to 10 mm of each screw sits inside the board.
  - **Tightening:** by hand until snug, no impact driver; re-check after a few weeks.

---

## 3. Environment, Security & Cloudflare Pages Deployment

- [ ] **Cloudflare Pages project setup:** Connect repo with build command `sh scripts/apply-env.sh`, publish directory `.`, and custom domains `crimpforge.com` + `www.crimpforge.com`.
- [ ] **Production environment variables:** Set in Cloudflare Pages (matching `.env.production.example`):
  - `API_BASE_URL=https://api.crimpforge.com`
  - `TURNSTILE_SITE_KEY=<live Cloudflare Turnstile site key>`
  - `ORDERING_ENABLED=true`
  - `ANALYTICS_PROVIDER=beacon`
  - `SENTRY_DSN=<Sentry Browser JS project DSN>`
  - `SENTRY_ENVIRONMENT=production` (and optionally `SENTRY_ENVIRONMENT=preview` on Cloudflare Pages Preview deployments)
- [ ] **Sentry error tracking (storefront):** Create a free-tier Browser JS project (`crimp-forge-web`) in [Sentry](https://sentry.io):
  - Restrict **Allowed Domains** (Project Settings → Client Security) to `crimpforge.com` and `www.crimpforge.com` (plus `*.pages.dev` if testing previews).
  - Under Project Settings → Security & Privacy, enable **Prevent Storing of IP Addresses** and **Data Scrubber** (add `token`, `spec`, `email`, `hand_spec`, `X-Order-Token`, `X-Spec-Token`, `X-Insert-Token` to Sensitive Fields).
  - Enable **Inbound Data Filters** (browser extensions & web crawlers), configure email alerts on new issues, and verify an error appears in Sentry without CSP violations on a preview deploy.
- [ ] **Headers & redirects check:** Verify `_headers` (CSP for `api.crimpforge.com`, `challenges.cloudflare.com`, `browser.sentry-cdn.com`, and `*.ingest*.sentry.io`, plus `no-referrer` on `/order`), `_redirects` (`/measure` → `/scan`), clean routes (`/scan`, `/atlas`, `/inserts`, `/order`, `/terms`, `/privacy`), `robots.txt`, and `sitemap.xml` in a live Cloudflare Pages preview deploy.
- [ ] **Search Console sitemap submission:** Submit `https://crimpforge.com/sitemap.xml` in Google Search Console once the live domain is active.
- [ ] **Real-device end-to-end QA:** Test on iOS Safari, Android Chrome, and in-app WebViews (Instagram/Reddit) — guided camera modal (`scan.html`), photo upload, 3× loupe, Atlas Hangboard configurator (`atlas.html`), Turnstile widget, Stripe Checkout redirect, emailed `#spec=` resume link, and `/order#token=` status tracker.

---

## 4. Post-Launch CRO & UX Polish

_(Tracked from `docs/research/landing-page/crimpforge-recommendations.md`)_

- [ ] **Gallery click-to-zoom lightbox:** Allow tapping hero and order-card product photos to inspect full-resolution detail.
- [ ] **"Not near a table right now?" capture flow:** Add a quick email-myself-a-link handoff in Step 1 (`scan.html`) alongside the desktop QR code for mobile visitors at the gym or on the couch.
- [ ] **Quick-Start Protocol bonus card:** Create a 1-page "Half-Crimp No-Hang Quick-Start Protocol Card" (printed insert or post-purchase email bonus) to reinforce the Value Stack.
- [ ] **Funnel & VoC review:** After initial traffic, review `/admin/analytics` conversion rates (mobile vs. desktop, WebView drop-off, Save-Spec holdback reasons) and iterate on bottlenecks.
