# Robert Cialdini & Behavioral Psychology — Influence & The IKEA Effect

> **Core Thesis:** Human buying decisions are driven by predictable psychological triggers. For a **custom-measured physical product**, the four highest-leverage levers are **Commitment & Consistency (The IKEA / Endowment Effect)**, **Reciprocity**, **Authority & Specificity**, and **Social Proof & Unity**.
>
> **Primary Sources:** Robert Cialdini (_Influence_, _Pre-Suasion_), Norton/Mochon/Ariely (_The IKEA Effect_, Harvard Business School).

---

## 1. The IKEA Effect & Endowment Effect (CrimpForge's Secret Weapon)

- **The Research:** People place a disproportionately high monetary value on objects they **co-create, configure, or personalize** — even when the physical effort takes under 60 seconds. Once a user sees a visual blueprint of _their own_ custom object, **psychological ownership** kicks in (Endowment Effect): walking away feels like _losing something that is already theirs_.
- **How This Applies to CrimpForge:**
  - Scanning your hand and fine-tuning your finger markers in Step 2 is **pure co-creation**.
  - **CRITICAL BUG IN CURRENT FUNNEL PSYCHOLOGY:** In `index.html` today, after the user finishes Step 2, `#spec-sheet-body` (which contains `#edge-preview-container` — the 1:1 visual SVG of _their_ personalized stepped block!) is **`hidden` (collapsed by default)**!
  - Hiding the visual custom edge profile robs the user of the exact **IKEA / Endowment payoff moment**! Showing their personalized 1:1 stepped block graphic _immediately and prominently_ right above the `"Build My Custom Block — $110"` button makes the block feel already real and uniquely theirs.
  - Personalizing the post-scan copy (_"Your Custom Profile: Pinky −18.5 mm · Ring −6.2 mm · Index −9.0 mm"_) deepens psychological ownership even further.

---

## 2. Reciprocity (Give Genuine Value First)

- **The Principle:** When you give someone something genuinely useful, personalized, and zero-strings-attached first, they feel a natural urge to reciprocate and trust you.
- **How CrimpForge Applies It:**
  - The **free 30-second hand scan + downloadable PNG millimeter spec sheet** is an extraordinary reciprocity engine — even if a climber builds their own wooden block or just wants to know their finger geometry, CrimpForge gives them real precision data for free with zero login wall.
  - **Amplifier:** Highlight explicitly in the hero and Step 1 that **keeping/downloading your custom millimeter spec sheet is 100% free — even if you don't buy.** Removing perceived pressure paradoxically _increases_ trust and purchases.

---

## 3. Commitment & Consistency (Small Yeses → Big Yes)

- **The Principle:** People strive to act consistently with small commitments they have already made.
- **CrimpForge's Commitment Ladder:**
  1. Click `"Scan My Hand Free"` (tiny commitment)
  2. Snap 1 photo & adjust markers (active investment → instant 1:1 visual payoff)
  3. Add 2 more quick photos to hit 3/3 _"Great"_ quality and unlock Perfect-Fit Reprint Guarantee (deeper investment + pride in a "Great ±1.0 mm" badge!)
  4. Check the `$10 Extra Insert Kit` Order Bump
  5. Click `"Build My Custom Block — $110"`
- **Watch Out:** Never make Commitment #1 feel too heavy. Keep the first yes tiny (_"1 photo, 30 seconds"_) — introduce the 3-photo guarantee upgrade cleanly _after_ they see their first scan work.

---

## 4. Authority, Social Proof & Unity

| Cialdini Principle      | What Fails With Climbers                              | What Works for CrimpForge                                                                                                                                                                           |
| :---------------------- | :---------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Authority**           | Generic "science-backed!" buzzwords                   | Transparent engineering specifics: ISO `85.60 × 53.98 mm` card calibration, pinhole Z-height parallax math, calibrated load-cell testing (`Tested to [X] lbs`), and physical biomechanics diagrams. |
| **Social Proof**        | Vague anonymous quotes or empty `[Placeholder]` boxes | Specific peer climbers with grades, cities, and concrete hand quirks (_"19 mm pinky drop, V8 boulderer, Asheville NC"_), plus real user photos of hands sitting flush on their custom pads.         |
| **Unity ("One of Us")** | Corporate e-commerce tone                             | Authentic climber-maker identity: _"Made in small batches in Asheville, NC"_ + a 3-sentence founder note from a real climber who got tired of uneven flat edges and built this in their shop.       |
| **Scarcity (Honest)**   | Fake ticking "90% OFF ENDS IN 04:59!" timers          | Real operational cadence: weekly small-batch print runs shipping every Wednesday at 9 AM ET (CrimpForge's `batchCountdown.js` is already honest and well-engineered!).                              |

---

## 5. Pre-Suasion (Priming Before the Ask)

In _Pre-Suasion_, Cialdini shows that **what a visitor focuses on in the 10 seconds _before_ a decision** drastically shifts what they choose:

- **Prime for Fit & Injury Prevention (not raw price):** Before showing `$110`, prime the visitor to notice _how uneven their own fingers actually are_.
  - _Example Micro-Prompt:_ _"Hold your hand up in a half-crimp right now and look at your fingertips. Notice how far back your pinky sits? On a flat block, your ring finger and wrist take that slack."_
  - That 2-second physical self-test makes the visitor _feel_ the problem in their own hand right at their desk — pre-suading them to scan immediately!

---

## 6. Agent Implementation Checklist

- [ ] Is the personalized **1:1 custom edge visual** shown **immediately (expanded by default)** after scanning to trigger the IKEA / Endowment Effect?
- [ ] Does the post-scan Results view personalize the takeaway using the climber's actual measured offsets (e.g., highlighting their pinky drop in mm)?
- [ ] Does the page include a 2-second **Pre-Suasion physical self-test** (_"Curl your hand into a half-crimp right now..."_) before introducing the scanner?
- [ ] Is **Reciprocity** reinforced clearly (_"Free spec sheet & PNG download — keep it even if you never buy"_)?
- [ ] Is **Unity** anchored through authentic Asheville climber-maker voice rather than generic DTC corporate copy?
