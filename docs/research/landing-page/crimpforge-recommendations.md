# CrimpForge Landing Page Audit & Prioritized Recommendations

This document synthesizes all 11 authority playbooks in `docs/research/landing-page/` and audits our live landing page (`index.html`, `styles.css`, `src/config.js`, `src/ui/batchCountdown.js`) to identify exactly what to keep, what to fix, and in what order.

---

## 1. What CrimpForge Already Nails (Protect These!)

Before changing anything, preserve these strong foundations already present in `index.html`:

1. **Mass-Desire Hero Headline (`index.html:120`):** _"Train harder without wrecking your fingers"_ directly channels both pre-existing climber desires (pulling heavier + preventing finger pulley injuries — **Schwartz, Hormozi, Dry**).
2. **Clean, Distraction-Free Header (`index.html:48-113`):** Zero distracting nav links competing with the funnel, plus authentic _"Made in Asheville, NC"_ origin craft (**Laja, Cialdini Unity**).
3. **Genuine Free Value-First Lead Magnet (`index.html:404-539`):** A 30-second, zero-login, 100% browser-local scanner with free PNG spec sheet download is textbook **Hormozi ($100M Leads)** + **Cialdini (Reciprocity)**.
4. **Honest Operational Urgency (`src/ui/batchCountdown.js`):** Real weekly Wednesday 9 AM ET small-batch cutoff countdown — never fake (**Hormozi, Cialdini**).
5. **Strong All-In Offer Bundle (`index.html:825-842`):** Double-sided L+R block + 10 mm insert + 5 mm cord + Free Continental US Shipping + `$10` 50%-off Extra Insert Kit (**Hormozi, Firestone**).
6. **Smart Save-for-Later Resume Loop (`index.html:676-685, 934-936, 1048-1089`):** Emailing the `#spec` resume link handles multi-session buyers cleanly (**Firestone, Schwartz Most-Aware**).
7. **Zero-Fluff Voice:** Recent copy cleanup removed em dashes and AI clichés (**Dry, Shapiro**).

---

## 2. Consensus Conversion Leaks (Flagged by 4+ Gurus Independently)

When independent authorities from completely different schools (Hormozi, Baymard, Peep Laja, Ezra Firestone, Julian Shapiro, April Dunford, Robert Cialdini) point at the **exact same friction point**, it is almost certainly leaking significant revenue:

| #     | Leak in Current `index.html`                                                                                                                                                   | Flagged By                                           | Why It Hurts Conversion                                                                                                                                                                                                                                 |
| :---- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1** | **All Product Photos, Load Rating, Pose Photo & Testimonials Are Placeholders** (`L188-398, L443-459, L768-813`)                                                               | Firestone, Dry, Laja, Baymard, Shapiro               | Physical hardware buyers cannot touch the product. Placeholder badges (`Photo Placeholder · 1 of 3`, `[Placeholder: Tested to ___ lbs]`, `[Climber Name]`) immediately kill trust before launch.                                                        |
| **2** | **Price (`$110`) & "What's Included" Offer Are Hidden Until After Scanning** (`#results-section` is `hidden` at `L653`; `$110` only appears inside collapsed FAQ #4 at `L981`) | Baymard, Laja, Firestone, Hormozi, Dunford           | Shoppers refuse to stand up, grab a credit card, and scan their hand when they don't know if the block costs `$65` or `$350`. Hiding price triggers sticker-shock anxiety and tanks scan-start rate.                                                    |
| **3** | **The Core Biomechanics / Unique Mechanism Argument Is Buried in FAQ #1** (`L948-955`)                                                                                         | Schwartz, Wiebe, Dunford, Shapiro, Brunson, Cialdini | Right now the page jumps from Hero + Proof straight to _"1. Measure Your Finger Offsets"_. Cold/warm climbers aren't shown _why_ flat blocks fail uneven fingers or why `$110` beats a `$50` wooden block before being asked to do physical scan labor. |
| **4** | **The 1:1 Custom Edge SVG Profile Is Collapsed (`hidden`) by Default After Scanning** (`#spec-sheet-body` at `L748`)                                                           | Cialdini (IKEA/Endowment), Hormozi, Baymard, Shapiro | Hides the single biggest personalized "aha!" moment right after the user finishes scanning! Showing _their_ stepped edge visually + diagnosing _their_ pinky offset bridges the free scan straight into buying.                                         |
| **5** | **No Desktop-to-Phone Handoff or Pre-Scan "Not at a Table" Escape Hatch** (`#capture-section` at `L404-539`)                                                                   | Baymard, Firestone, Laja, Shapiro                    | Many climbers find links on desktop (Reddit/YouTube) or on their phone at the gym/couch without a table & card nearby. Today they hit a dead end unless they click Demo.                                                                                |
| **6** | **The `$10` Extra Insert Kit Order Bump Is Buried in a `<select>` Defaulted to `None ($0)`** (`L903-918`)                                                                      | Brunson, Firestone, Hormozi                          | Passive dropdowns defaulted to `None` convert poorly compared to a single visual **Order Bump checkbox card** explaining _why now_ (custom-printed to this scan, 50% off, ships free in the same box).                                                  |
| **7** | **Zero Final CTA After the FAQ + No Sticky Mobile CTA Bar** (`L945-1006`)                                                                                                      | Shapiro, Firestone, Wiebe, Baymard                   | Bottom-of-page readers who finish the FAQ hit a dead-end footer with no action button. Mobile scrollers lose the CTA after leaving the hero.                                                                                                            |

---

## 3. Prioritized Implementation Roadmap

### P0 — Launch Blockers (Do First; Biggest Trust & Clarity Lifts)

#### P0.1 Replace All Media & Proof Placeholders With Real "Point & Call" Assets

- **Sources:** Ezra Firestone, Harry Dry, Peep Laja, Baymard
- **Locations:** `#product-hero` (`L188-329`), `#proof-section` (`L334-398`), `#pose-hint` (`L443-459`), `#order-card` (`L768-813`)
- **Action:**
  - Capture and wire 5–6 real, sharp photos:
    1. **Hero Shot 1 (`In-Hand Fit`):** Chalked hand in half-crimp on the Unlevel Alpha showing level knuckles & full pinky engagement (with subtle Point & Call captions).
    2. **Hero Shot 2 (`10 mm Insert`):** Close-up of the drop-in 10 mm insert seated in the 30 mm edge + matte chalk-friendly texture macro.
    3. **Hero Shot 3 (`5 mm Cord Rig`):** Unlevel Alpha rigged on a loading pin / kettlebell pulling real weight (anchors the physical category instantly).
    4. **Kit Flat-Lay (for Offer section):** Double-sided block + 10 mm insert + 5 mm cord side-by-side.
    5. **Inline Overhead Example Pose (Step 1 Tip #2):** Real top-down photo of card + half-crimped hand so users copy the exact pose on try #1.
  - Replace `[Placeholder: Tested to ___ lbs]` with actual calibrated load-test figure (and photo/caption of the test rig if available).
  - Replace the two `[Climber Name]` slots with real beta-tester quotes containing concrete attributes (name, grade, city, specific finger offset/pulley win).
  - Add click-to-zoom lightbox on gallery photos (Baymard).

#### P0.2 Make Price (`$110`), Category Anchor, & Click Triggers Visible Above the Fold (**Strategy B — Chosen**)

- **Decision:** Use **Strategy B (Hero Price Transparency)** rather than a separate mid-page price reveal section, keeping the page layout clean and avoiding visual clutter while eliminating open-loop price anxiety before scanning.
- **Sources:** Baymard, Peep Laja, Joanna Wiebe, Harry Dry, April Dunford
- **Location:** `#product-hero` (`L119-185`)
- **Current copy (`L121-124`):**
  > **The Unlevel Alpha** is a custom ergonomic edge shaped to your exact measurements from a single phone photo in just 30 seconds.
- **Recommended upgrade:**
  - Anchor the physical category + flat all-in price immediately in the Hero:
    > **The Unlevel Alpha** is a custom-molded **climbing training edge** stepped to your exact millimeter finger offsets from one 30-second phone photo. **$110 all-in · Free US shipping · 10 mm insert & cord included.**
  - Sharpen CTA hierarchy (Rule of One):
    - Primary button: **`Scan My Hand Free (30s)`** (dominant `btn--primary btn--lg`)
    - Secondary action: Lighter/ghost button or text link **`See Interactive Demo`** so it doesn't visually compete 50/50 with the primary CTA.
  - Add a **Click Trigger** directly under the CTA row:
    > _Free spec sheet · 100% private (photos never leave your browser) · No app needed_
  - Replace unfalsifiable bullet 1 (`Carbon-Reinforced and Ultra Strong`) with a falsifiable spec:
    > **`Carbon-reinforced composite`** — tested to `[X]` lbs (once finalized)
  - De-asterisk Bullet 3 (`Perfect-Fit Reprint and Breakage Guarantee*`) so it reads cleanly without "fine-print fear" — e.g. concise plain text right in the bullet or clean inline summary (_"Free breakage replacement & Perfect-Fit Reprint Guarantee (with 3 quick photos)"_).

---

### P1 — High-ROI Structural & Funnel Improvements

#### P1.1 Add a Compact "Why Stepped Pads + What's in the $110 Kit" Section _Before_ Step 1

- **Sources:** Eugene Schwartz, Joanna Wiebe, April Dunford, Julian Shapiro, Robert Cialdini, Baymard
- **Location:** Insert between `#proof-section` (`L398`) and `#capture-section` (`L404`)
- **Why:** Gives Problem-Aware and Solution-Aware climbers the _desire_, _unique mechanism_, and _price justification_ **before** asking them to get up and grab a card.
- **Compact 3-Part Structure (keep it crisp and scannable — zero bloat!):**
  1. **2-Second Physical Pre-Suasion + PAS Visual Contrast (Flat Block vs. Unlevel Alpha):**
     - _Prompt:_ _"Curl your hand into a half-crimp right now and look at your fingertips. Your pinky sits 10–25 mm behind your middle finger — on a flat edge, it either pops off or forces your wrist to roll and overloads your ring A2 pulley."_
     - Side-by-side visual or clean **3-column positioning table** (Dunford):
       - **Flat Wood Block ($45–$65):** One flat height · Pinky drops off or wrist rolls · Absorbs sweat / splinters · Extras sold separately.
       - **Fixed-Step Block ($60–$90):** Generic S/M/L steps guessed for "average" hands · Still doesn't match Left vs. Right asymmetry.
       - **Unlevel Alpha ($110 all-in):** Molded to _your_ exact mm offsets (Left + Right sides) · 30s phone scan (`±1–2 mm`) · Carbon-reinforced & waterproof · 10 mm insert, 5 mm cord & Free US Shipping included · Reprint & Breakage Guarantee.
  2. **Upfront "What's Included for $110" Strip:**
     - Clean 4-item kit summary + weekly batch turnaround (`Ships every Wednesday from Asheville, NC · 3–5 day USPS`) + button jumping straight to `#capture-section` (`Measure My Hand Free →`).
  3. **3-Sentence Asheville Climber-Maker Note (Optional, compact):**
     - Humanizes the brand (Brunson Epiphany Bridge + Cialdini Unity): _why a climber in Asheville engineered this rather than settling for flat wood._

#### P1.2 Auto-Expand the 1:1 Custom Edge SVG Visual After Scanning + Add Dynamic Offset Diagnosis

- **Sources:** Robert Cialdini (IKEA / Endowment Effect), Alex Hormozi ($100M Leads Results Bridge), Baymard
- **Location:** `#results-section` (`L653-761`) and `src/main.js`
- **Action:**
  - Keep `#edge-preview-container` (the 1:1 stepped custom block graphic!) **visible by default** as soon as a scan completes — only keep the verbose numerical spec breakdown collapsible if desired to keep the viewport compact.
  - Add a **1-sentence personalized diagnostic callout** right above/below the 1:1 edge graphic calculated from their actual numbers, e.g.:
    > _"Your pinky sits **18.4 mm** below your middle finger (and your index sits **9.2 mm** below). On a flat edge, your ring & middle pulleys absorb that gap every pull — your custom Unlevel Alpha steps each pad to match."_
  - This creates an undeniable psychological bridge from free scan → custom purchase.

#### P1.3 Upgrade the `$10` Extra Insert Kit Into a High-Salience Order Bump Checkbox

- **Sources:** Russell Brunson, Ezra Firestone, Alex Hormozi
- **Location:** `#order-card` (`L903-918`) and `src/main.js`
- **Current UI:** A `<select id="order-insert-kit-qty">` defaulted to `None ($0)`.
- **Recommended UI:**
  - Replace (or pair) the dropdown with a distinct **highlighted Order Bump card** containing a checkbox:
    - `[ ]` **Add Extra Custom Insert Kit (10 mm + 5 mm) — +$10** `<s>$20</s> · Save 50%`
    - Sub-copy: _"Printed custom-fit to this exact scan for smaller micro-edge pulls. Ships free in the same box."_
  - Keep a clean `qty` stepper/select only if checked (or simple `1 / 2` selector when checked), so single-block buyers get a frictionless one-tap `+ $10` AOV lift!

#### P1.4 Solve the Desktop & "Not at a Table Right Now" Dead End in Step 1

- **Sources:** Baymard, Peep Laja, Ezra Firestone
- **Location:** `#capture-section` (`L404-539`)
- **Action:**
  - **Inline Example Pose Visual (`L431-464`):** Show the real overhead example pose thumbnail inline in Tip #2 (instead of hiding it behind `? See example pose`).
  - **Desktop / Later Handoff:** Add a lightweight secondary bar inside or right under `#drop-zone`:
    - On desktop screens (or via a toggle): **"Easier on your phone? Scan this QR code to open on mobile"** (pure client-side SVG QR code, zero dependencies!).
    - For anyone on the go (at the gym / couch): **"Not near a table right now? Email me a quick link to scan later"** (reuses the existing email capture pipeline or simple mailto/save-link flow!).
  - _Note on card copy:_ Keep Tip #1 simple (`Set a credit, gift, or ID card...`) paired with our **100% Private** browser-local guarantee rather than telling users to place a card face-down — nothing is uploaded, so telling them to hide the card isn't needed.

---

### P2 — Conversion Polish & Copy Refinements

#### P2.1 Add a Sticky Mobile CTA Bar + Bottom-of-Page Final CTA After FAQ

- **Sources:** Ezra Firestone, Baymard, Julian Shapiro, Joanna Wiebe
- **Locations:** After `#faq-section` (`L999`) + mobile sticky bar via `IntersectionObserver` in `src/main.js`
- **Action:**
  - **Post-FAQ Final CTA Card:** Concise closing summary (_"Ready to see your exact millimeter offsets? Scan your hand free in 30 seconds — keep the spec sheet even if you don't order."_ + `Scan My Hand Free (30s)` button + `$110 · Free US Shipping · Ships Wednesday`).
  - **Sticky Mobile Footer Bar (≤ 768px):** Appears smoothly once `#product-hero` CTA scrolls out of view (and hides automatically once `#workspace-section` or `#order-card` is active/visible so it never obstructs the editor or checkout!). Shows **`Unlevel Alpha · $110`** + **`Scan Free (30s)`**.

#### P2.2 Reframe the 3-Photo Guarantee Nudge as Helpful Accuracy (Not a Fine-Print Gate)

- **Sources:** Alex Hormozi, Baymard, Robert Cialdini
- **Location:** `#order-guarantee` (`L845-887`)
- **Action:**
  - Keep the initial scan friction at **1 effortless photo** so users get their instant 1:1 visual payoff immediately.
  - On `#order-guarantee`, frame the 2 additional photos warmly:
    > _"Snap 2 quick extra angles (takes 15s) to average out camera tilt to ±1 mm and automatically unlock our Free Perfect-Fit Reprint Guarantee."_
  - Add a reassuring line for single-photo buyers too: _"Your Breakage Guarantee is already active on every order."_

#### P2.3 Add a Low-Cost High-Perceived-Value Digital Bonus to the Value Stack

- **Sources:** Alex Hormozi ($100M Offers)
- **Location:** `#order-card` Value Stack (`L825-842`)
- **Idea:** Climbers buying a no-hang block often wonder _"What protocol should I actually run on this?"_ Including a crisp 1-page **"Half-Crimp No-Hang Quick-Start Protocol Card"** (either printed in the box or emailed with their order — e.g., warm-up, max-pull, and A2 pulley rehab progressions) solves the post-purchase _next obstacle_ at near-zero marginal cost while strengthening the Value Stack.

---

### P3 — Analytics & Continuous Optimization (Peep Laja's _ResearchXL_)

Check and extend `src/analytics.js` so real traffic tells us _exactly_ where leaks happen once live:

1. **Funnel Step Conversion Rates (segmented by Mobile vs. Desktop):**
   - `page_view` → `hero_scan_click` vs `hero_demo_click`
   - `camera_opened` vs `file_uploaded` → `scan_completed (1 photo)` → `3_good_photos_unlocked`
   - `order_bump_toggled` → `checkout_clicked` vs `spec_emailed`
2. **Exit / Save-Spec Micro-Question (Optional):** On `#save-spec-modal` (`L1048`), an optional 1-click chip (_"What's holding you back today? Just browsing / Need to measure both hands / Checking price / Questions about strength"_) gives pure **Joanna Wiebe VoC gold** directly from high-intent prospects.

---

## 4. Recommended Target Page Flow (Before Scan)

```text
[Sticky Header: CrimpForge · Made in Asheville, NC]
        │
        ▼
1. HERO (Above the Fold)
   • Headline: "Train harder without wrecking your fingers"
   • Subhead: Custom-molded climbing training edge stepped to your exact mm offsets
     in 30s · $110 all-in · Free US Shipping
   • Primary CTA: "Scan My Hand Free (30s)"  |  Secondary: "See Interactive Demo"
   • Click Trigger: "Free spec sheet · 100% private in browser · No app needed"
   • 3 Falsifiable Trust Bullets (Tested lbs · Sweat/waterproof · Reprint & Breakage Guarantee)
   • Real 3-Tab Product Gallery (In-Hand Half-Crimp Fit · 10 mm Insert & Texture · 5 mm Cord Rig)
        │
        ▼
2. SOCIAL PROOF & MATERIAL AUTHORITY STRIP
   • Calibrated Load-Test Card (real lbs + test photo/detail)
   • 2+ Real Climber Testimonials (with Grade, City, specific pinky/pulley win)
        │
        ▼
3. WHY STEPPED PADS + WHAT'S IN THE $110 KIT  [NEW HIGH-ROI SECTION]
   • 2-Second Half-Crimp Self-Test + Flat Edge vs. Fixed-Step vs. Unlevel Alpha visual/table
   • Compact "What's Included for $110" kit flat-lay & 4-item stack + weekly Wednesday shipping
   • Short 3-sentence Asheville climber-maker note
        │
        ▼
4. STEP 1: MEASURE YOUR FINGER OFFSETS (30 SECONDS, FREE)
   • 3 Clear Visual Tip Cards (100% browser-local privacy + inline real pose photo!)
   • Guided Camera / Upload Photo(s) Drop Zone + Sample Demo
   • Desktop QR / "Not near a table? Scan later" handoff
        │
        ▼
5. STEP 2: INTERACTIVE CALIBRATION WORKSPACE (Appears on scan/demo)
   • Shot tray + Canvas editor + 3× Loupe + Baseline trim
        │
        ▼
6. STEP 3: YOUR CUSTOM BLOCK PREVIEW & ORDER CARD (Appears on scan/demo)
   • AUTO-EXPANDED 1:1 Custom Stepped Edge SVG + personalized mm offset diagnosis
   • Collapsible Full Millimeter Table + Free PNG Download
   • Grand Slam Offer Card ($110 Value Stack + 3-Photo Guarantee Progress + Checkbox Order Bump
     for $10 Extra Insert Kit + Checkout CTA + Weekly Batch Countdown + Email Spec Sheet link)
        │
        ▼
7. OBJECTION-CRUSHING FAQ (5 concise accordions)
        │
        ▼
8. FINAL CTA CLOSER ("Keep your free 1:1 spec sheet even if you don't order" → Scan My Hand Free)
        │
        ▼
[Footer + Sticky Mobile CTA Bar when scrolling]
```

---

## 5. What We Explicitly Chose NOT to Adopt

To protect CrimpForge's precision-engineering aesthetic and climber credibility, we intentionally **reject**:

- Inflated fake retail value stacks (_"$487 Total Value — Yours Today for $110!"_)
- Fake ticking urgency banners or bogus _"Only 2 left!"_ counters
- Gating the free PNG spec sheet behind a forced email opt-in (keep it zero-strings Reciprocity!)
- Long 2,500-word info-product storytelling walls — keep every section tight, visual, and scannable in under 90 seconds.
