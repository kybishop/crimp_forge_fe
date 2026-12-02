# Baymard Institute & Custom-Fit DTC UX — Empirical E-Commerce Conversion Research

> **Core Thesis:** Persuasion fails when usability breaks. Based on 200,000+ hours of empirical UX testing, shoppers abandon product and customizer pages primarily due to **hidden pricing/shipping, poor product imagery/scale cues, critical info buried in accordions/tooltips, and unframed high-friction inputs (like camera scans)**.
>
> **Primary Sources:** Baymard Institute Product Page UX Benchmarks, Checkout Usability Research, Custom-Fit / Phone-Scan DTC UX Studies.

---

## 1. Empirical Baymard Product Page Findings

### A. Pricing & Shipping Transparency (Zero Surprises)

- **Finding:** Hiding price, shipping cost, or delivery timelines until late in a funnel is one of the top drivers of abandonment. Shoppers assume hidden prices mean sticker shock ("custom = $300?").
- **Rule:** Display **flat base price (`$110`)**, **shipping cost (`Free Continental US Shipping`)**, and **delivery estimate (`Ships Wed · 3–5 business days`)** upfront on the initial landing view — _never_ gated behind a tool or buried inside FAQ #4.

### B. Image Gallery UX, Scale & Zoom

- **Finding:** Users rely on images to judge **scale, surface texture, and physical build quality**. Low-res images, missing "in-context" scale shots, or inability to zoom make hardware feel cheap or untrustworthy.
- **Rule:**
  - Include **in-scale shots** (hand holding the block, block next to a loading pin/card).
  - Clearly label gallery thumbnails/tabs (CrimpForge's labeled tabs `In-Hand Fit` / `10 mm Insert` / `5 mm Cord Rig` already follow this!).
  - Support click-to-expand / zoom lightbox on real product photography so gear-nerdy climbers can inspect the carbon-composite texture and rounded edge radius up close.

### C. Don't Hide Essential Specs Behind Accordions or Tooltips

- **Finding:** Users routinely miss critical specs, sizing rules, or return/guarantee terms when hidden behind generic tabs, collapsed accordions, or tiny hover tooltips (especially on mobile touchscreens where hover doesn't exist!).
- **Rule:**
  - Keep **core specs** (30 mm depth, 10 mm insert, double-sided L+R, carbon-reinforced composite, tested load rating) and **guarantee terms** directly scannable on the page.
  - Reserve accordions strictly for _secondary_ Q&A details.
  - Ensure any interactive popover (like CrimpForge's guarantee popover) works cleanly on tap and never hides a surprise restriction that feels punitive.

### D. Review Authenticity & Context

- **Finding:** Generic 5-star praise without context is ignored or suspected as fake. Shoppers trust reviews that include **user attributes** (e.g., grade, hand quirk/pinky drop, training style) and specific, balanced details.
- **Rule:** When adding real climber testimonials, include concrete attributes: climber name, climbing grade / discipline, specific finger offset or problem solved, and real photo if available.

---

## 2. Custom-Fit Phone-Scan Conversion UX (Specific to CrimpForge's Archetype)

Asking a cold/warm visitor to grant camera permission and take an overhead photo with a credit card is **far higher friction** than clicking "Add to Cart." Empirical custom-fit DTC research (custom insoles, eyewear, rings, footwear) highlights five critical UX patterns:

### 1. Show Price & Product Value _Before_ Requesting a Scan

- Never make visitors earn the right to see the price or what's included. Upfront transparency increases scan _start_ rate AND scan-to-purchase _completion_ rate because scanners are pre-qualified buyers.

### 2. Frame the Scan as an Instant Sizing Benefit (Not Chore/Homework)

- Lead with what they get immediately: _"Get your exact millimeter finger profile in 30 seconds (Free)"_ — not technical camera jargon.
- Show a **visual preview of the exact pose & output** right next to the instructions (currently `pose-hint` is a tiny `?` button with a placeholder — making a crisp real overhead example photo directly visible in Step 2 eliminates massive capture anxiety and bad photos!).

### 3. Pre-Permission Privacy Framing

- Right before triggering the native browser camera permission prompt, reassure the user clearly: _"Camera runs 100% locally in your browser — your card & hand photo is never uploaded or stored."_
- **Credit Card Privacy Nuance:** Even when told photos aren't uploaded, some users hesitate to put their _actual credit card_ in front of a camera. Explicitly reminding them **"Use any gift card, library card, transit card, hotel key, or flip your card face-down"** dramatically lowers psychological friction! (All ISO/IEC 7810 ID-1 cards have identical `85.60 × 53.98 mm` dimensions.)

### 4. Solve the Desktop & "Not at a Table Right Now" Dead End

- **Desktop visitors** (from Reddit, YouTube, newsletters) rarely have an easy way to shoot a flat overhead photo using a laptop webcam.
- **Mobile visitors on the go** (at the climbing gym, on the couch, commuting) don't have a flat contrasting table handy right now.
- **UX Fixes:**
  - On desktop viewports, provide a **"Scan on Your Phone"** QR code (zero external dependency — simple client-side SVG QR of the current URL!) or `"Email/text myself a link to scan later"` option right in Step 1.
  - Keep `"Try Interactive Demo"` easily accessible so anyone can explore the output immediately regardless of where they are.

### 5. Progressive Commitment (1 Shot Instant Win → Optional 2 Extra Shots for Guarantee)

- Getting **1 photo** delivers the instant 1:1 spec sheet immediately (low barrier to the "aha" moment).
- Showing the 1:1 custom edge profile **expanded by default** (note: currently `#spec-sheet-body` is _collapsed by default_!) gives an immediate visual payoff and triggers psychological ownership before asking them to snap 2 more photos or pay $110.

---

## 3. CrimpForge Context & High-Impact UX Audits

| Current CrimpForge Behavior                                                                     | Baymard / Custom-Fit UX Diagnosis                                                                             | High-ROI Fix                                                                                             |
| :---------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------- |
| `#results-section` (with `$110` price & Value Stack) is `hidden` until scan/demo                | Violates upfront pricing & offer clarity — shoppers can't see price/kit without scanning or hunting in FAQ #4 | Add a crisp **Price & "What's Included" summary** visible on initial page load (above Step 1 or in Hero) |
| `#spec-sheet-body` (the 1:1 visual custom edge SVG!) is **collapsed by default** after scanning | Hides the single coolest personalized "aha!" moment (IKEA/endowment payoff) behind an extra click             | Auto-expand the 1:1 visual edge profile (keep only the dense numerical table collapsible if needed)      |
| Step 1 Tip #1 says _"Set a credit, gift, or ID card..."_                                        | Some users still flinch at photographing a credit card                                                        | Add explicit comfort cue: _"Any gift card, hotel key, or face-down credit card works"_                   |
| Step 1 Tip #2 hides the example pose photo inside a tiny `? See example pose` popover           | Users scan visually — hiding the pose visual causes crooked photos and lower quality scores                   | Show a clean visual diagram / real overhead example photo **inline**                                     |
| No desktop-to-phone handoff in Step 1                                                           | Desktop users can't easily take an overhead table photo with a laptop webcam                                  | Detect/offer a simple **"Open on Phone" QR code** or **"Email me a link to scan later"** on desktop      |

---

## 4. Agent Implementation Checklist

- [ ] Are **price (`$110`)**, **shipping (`Free US`)**, and **turnaround (`Ships Wed · 3–5 days`)** visible on initial page load without scrolling to the FAQ or scanning?
- [ ] Does Step 1 explicitly mention **face-down card / gift card / hotel key** to kill credit-card camera fear?
- [ ] Is the **example half-crimp pose visual** visible inline (not buried behind a tiny `?` popover)?
- [ ] Does the post-scan Results screen **immediately show the 1:1 custom stepped edge graphic** (not collapsed behind a toggle)?
- [ ] Do **desktop visitors** have an effortless way to switch to their phone (QR code or email link) to take the overhead photo?
- [ ] Do real product photos support zoom/inspection and show clear physical scale?
