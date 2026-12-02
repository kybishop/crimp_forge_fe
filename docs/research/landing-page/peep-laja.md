# Peep Laja (CXL / Wynter) — Evidence-Based CRO

> **Core Thesis:** **Clarity trumps persuasion.** Most landing pages don't fail because they lack clever hype — they fail because visitors can't immediately understand what the product is, why it's different, what it costs, or what happens next. Reduce cognitive load, maximize visual hierarchy, and replace vague adjectives with verifiable specifics.
>
> **Primary Sources:** CXL (ConversionXL) CRO Institute, Wynter B2B/Technical Messaging Research, _ResearchXL_ framework.

---

## 1. "Clarity Trumps Persuasion"

Laja's foundational maxim from thousands of usability tests and A/B experiments:

- If a visitor has to burn mental calories decoding _what_ you sell or _how_ it works, they bounce — no matter how persuasive the copy below the fold is.
- **The 5-Second Clarity Test:** Without scrolling, a first-time visitor must be able to answer:
  1. **What is this?** (_Custom-molded ergonomic climbing training edge_)
  2. **Who is it for / what's in it for me?** (_Climbers who want to load all 4 fingers evenly in half-crimp without pulley strain_)
  3. **What does it cost / what's the catch?** (_$110 all-in, free 30s phone scan_)
  4. **What do I do next?** (_Scan my hand or view how it works_)

---

## 2. Cognitive Load & Friction Reduction

Working memory is tiny. Every unnecessary decision, ambiguous control, hidden price, or unexplained caveat adds **cognitive friction**:

- **Eliminate Surprise Costs & Hidden Specs:** Never force a user to complete an interactive flow just to discover the price, dimensions, or what's included. Uncertainty creates anxiety and causes visitors to abandon before even starting the tool.
- **Remove Distractions & Clutter:** CrimpForge already does a great job with a clean, single-purpose header (no distracting top nav links). Protect that focus.
- **Avoid Mystery UI / Hidden Essential Info:** Tooltips behind tiny `*` asterisks or essential product info hidden inside collapsed accordions create friction and signal "fine print." Essential value and guarantee terms should be readable at a glance.
- **Minimize Form & Task Effort:** Asking someone to grab a credit card, find a plain contrasting table, curl into a half-crimp, hold a phone flat 1.5 ft overhead, AND snap 3+ photos is **significant physical friction**. Every ounce of that friction must be justified upfront by clear desire + effortless guidance.

---

## 3. Specificity & Proof for Skeptical, Analytical Buyers

Laja's messaging research at Wynter highlights how **technical / analytical buyers** (engineers, athletes, gear nerds — a near-100% overlap with serious climbers) read landing pages:

- **Adjectives Create Skepticism; Numbers Create Trust:**
  - _Weak:_ "Ultra strong," "super accurate," "premium composite."
  - _Strong:_ "Tested to [X] lbs on a calibrated load cell," "Measured to ±1–2 mm via ISO card homography & parallax correction," "30 mm primary depth + drop-in 10 mm insert."
- **Never Ship Placeholders to Real Traffic:** Placeholder slots (`[Placeholder: Tested to ___ lbs]`, `Photo Placeholder · 1 of 3`, `[Climber Name]`) destroy perceived credibility instantly. Real, unpolished-but-authentic workshop/load-test photos convert dramatically higher than polished placeholder boxes.
- **Show Real Differentiation:** Technical buyers immediately compare you against what they already own (e.g., a $45 flat wooden block or a fixed-step ergonomic block). Make the comparison explicit and objective.

---

## 4. Visual Hierarchy & Scanning Patterns

Users **scan**, they do not read prose top-to-bottom:

- **F-Pattern / Z-Pattern Scanability:** Headlines, subheads, bold lead-ins, and visual captions must tell the complete story _even if the user skips every body paragraph_.
- **Visual Direction:** Imagery should show the product in real context (a real hand on the stepped pads with level knuckles) so the user understands the geometry in 0.5 seconds.
- **One Primary Action per Viewport:** Contrast, size, and whitespace should make the primary next action unmistakable.
- **Above-the-Fold Discipline:** Don't let bulky headers, oversized padding, or tall copy push the primary CTA or hero product visual below the fold on mobile (`375×812` / `390×844`).

---

## 5. ResearchXL — Measuring What Actually Matters

Before guessing at redesigns, instrument the funnel to find the exact drop-off point:

1. **Funnel Telemetry:** Track `hero_cta_click` → `camera_opened / photo_uploaded` → `scan_completed` → `3_good_photos_reached` → `checkout_clicked` → `email_spec_saved`. (CrimpForge already has `src/analytics.js` — ensure events cover scroll depth, demo vs. scan split, and mobile vs. desktop drop-off!)
2. **Qualitative Micro-Polls / Exit Feedback:** Ask visitors who save their spec sheet or don't check out one question: _"What's the main thing holding you back from ordering today?"_
3. **5-Second Tests & User Testing:** Watch 5 climbers try to complete the card + hand photo scan on their phone on their first visit. Every hesitation point during capture is a direct revenue leak.

---

## 6. CrimpForge Context & Calibration

- **Biggest CXL Violation Today:** The **entire Offer Card (price `$110`, what's included, shipping, add-on kit)** is `hidden` inside `#results-section` until after the user uploads a photo or clicks Demo! From a CXL clarity standpoint, hiding the price and offer forces visitors to wonder _"Is this $60? $250? A subscription?"_ before deciding whether to go grab a credit card and scan their hand.
- **Second CXL Violation:** "Ultra Strong" in the hero bullet is an unfalsifiable adjective until backed by the real load-test number right in the hero or immediately below.
- **Desktop vs. Mobile Reality:** Many visitors discover links on desktop (Reddit, YouTube, newsletters) where taking an overhead phone photo is awkward. Without a clear desktop-to-mobile handoff (QR code or SMS/email scan link) OR visible offer details, desktop traffic bounces.

---

## 7. Agent Implementation Checklist

- [ ] Can a first-time visitor answer **What is it, Why it's better, What it costs, and What to do next** within 5 seconds without scrolling or clicking?
- [ ] Are all vague superlatives ("ultra strong", "best", "revolutionary") replaced with verifiable numbers (`±1–2 mm`, tested load lbs, `30 mm` + `10 mm` insert, `3–5 day` shipping)?
- [ ] If you read _only_ the headlines, subheads, bold lead-ins, and image captions, does the full sales argument still make sense?
- [ ] Is essential buyer info (price, what's included, guarantee terms) visible _without_ opening accordions, hovering `*` tooltips, or completing the scan first?
- [ ] Are analytics funnel events capturing where users drop off (landing → scan start → scan finish → checkout)?
