# Joanna Wiebe (Copyhackers) — Conversion Copywriting

> **Core Thesis:** Great landing page copy is **assembled from customer research, not invented in a vacuum**. Match the visitor's **Awareness Level**, follow the **Rule of One**, write **value-driven first-person CTAs**, and surround every conversion point with **Click Triggers** that neutralize last-second anxiety.
>
> **Primary Sources:** Copyhackers, _Copy School_, _Where Stellar Messages Come From_.

---

## 1. Voice of Customer (VoC) & Message Mining

Wiebe's #1 rule: **never write copy from the founder's head when you can mine the buyer's exact words.**

- **Where to mine VoC for CrimpForge:** Climbing forums (`r/climbharder`, Mountain Project, UKClimbing), YouTube comments on no-hang / Unlevel Edge / Tindeq / fingerboard videos, and customer beta tester interviews.
- **What to extract:**
  - _Exact pain phrases_ (e.g., _"my pinky pops off on 20 mm edges," "tweaky ring finger A2 pulley," "my knuckles roll sideways on flat blocks," "wooden blocks get greasy when my hands sweat"_).
  - _Exact skeptical objections_ (e.g., _"is 3D-printed carbon actually strong enough for 120 lb no-hangs?", "does it chew up skin?", "why pay $110 when a wooden block is $45?"_).
  - _Exact desired outcomes_ (e.g., _"pull heavier cleanly," "finally engage my pinky in half-crimp," "train consistently without finger tweaks"_).

---

## 2. Matching the Visitor's Stage of Awareness

Adapting Eugene Schwartz to landing page structure, Wiebe maps copy depth to visitor awareness:

| Awareness Level    | Visitor Mindset on CrimpForge                                                            | What the Page Must Lead With                                                                                                                                                   |
| :----------------- | :--------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Problem-Aware**  | _"My ring/pinky fingers feel tweaky or drop off when hangboarding."_                     | Agitate the flat-edge biomechanics problem visually before pitching the product.                                                                                               |
| **Solution-Aware** | _"I want a stepped / ergonomic pull block (like Unlevel Edge), which one should I buy?"_ | Highlight CrimpForge's **differentiation**: custom-molded to _your_ exact mm offsets in 30s (not generic fixed S/M/L steps), carbon-reinforced, double-sided L+R, $110 all-in. |
| **Product-Aware**  | _"I saw CrimpForge on Instagram/Reddit — is it legit, strong, and accurate?"_            | Proof first: real product photos, load-test rating, climber quotes, `±1–2 mm` accuracy explanation, Perfect-Fit Guarantee.                                                     |
| **Most Aware**     | _"I want to scan my hand and order now."_                                                | Immediate, frictionless primary CTA above the fold + clear price & turnaround.                                                                                                 |

> **Implication for CrimpForge:** Traffic from Reddit (`r/climbharder`), Instagram, and climbing gyms is mostly **Solution-Aware to Product-Aware**, with a slice of **Problem-Aware**. That means the hero must quickly clarify _what it is_ AND _why flat edges fail_, while keeping the scan CTA one click away for Most-Aware visitors.

---

## 3. The "Rule of One"

Every high-converting page focuses on:

- **One Reader:** Serious climber who trains finger strength (half-crimp / no-hangs) and cares about avoiding pulley injuries.
- **One Big Idea:** Flat edges force uneven fingers to compensate; a block molded to _your_ exact millimeter offsets loads all 4 fingers evenly.
- **One Promise:** Pull heavier and train harder with evenly loaded fingers — sized from one phone photo in 30 seconds.
- **One Primary Goal (CTA):** Scan your hand (with a clearly subordinated secondary path for browsers not ready to scan yet).

---

## 4. High-Converting Copy Formulas (PAS & "Even If")

### PAS (Problem → Agitate → Solve)

- **Problem:** Your index, middle, ring, and pinky fingers are all different lengths.
- **Agitate:** When you pull on a flat edge, your pinky drops off or your wrist rolls to compensate — overloading your middle and ring A2 pulleys while leaving strength on the table.
- **Solve:** The Unlevel Alpha steps each pad to your exact millimeter offsets so all four fingers share the load evenly in a neutral half-crimp.

### The "Even If" Objection-Buster

Pair big claims with an _"even if..."_ clause that preempts the reader's immediate doubt:

- _"Sized to ±1–2 mm from a single phone photo — **even if** you've never measured your hands and don't own calipers."_
- _"Custom-fit to both hands — **even if** your left and right fingers have completely different lengths."_

---

## 5. Value-Driven CTA Copy & Click Triggers

### CTA Button Rules

1. **Complete the sentence `"I want to..."`** — write from the user's point of view in active, outcome-focused verbs.
2. **Avoid generic or high-labor labels:** Replace friction words (_Submit, Upload, Register, Buy_) with value words (_Scan My Hand Free, See My Custom Fit, Build My Custom Block — $110_).
3. **Avoid competing equal-weight buttons:** When two buttons look equally prominent, conversions drop (decision paralysis). One primary button should clearly dominate; the secondary option should be visibly lighter/subordinated.

### Click Triggers (Micro-Copy Adjacent to the CTA)

Click triggers sit **right next to or immediately beneath** the button to neutralize the exact fear firing at the moment of click:

- **Under Hero Scan CTA:** _"Free · 30 seconds · 100% private (photos never leave your browser) · No app needed"_
- **Under Checkout CTA:** _"Free US shipping · 10 mm insert & cord included · Covered by Breakage & Perfect-Fit Guarantee"_
- **Under Save Spec Sheet Link:** _"On desktop or away from a table? Text/email yourself a link to scan later."_

---

## 6. CrimpForge Context & Calibration

- **Hero CTA Competition Check:** Currently `index.html` places `Scan Your Hand in 30s (Free)` and `Preview Interactive Demo` side-by-side at the same `btn--lg` size. Making the Demo clearly secondary (or a clean text/ghost link) sharpens the Rule of One while keeping the preview accessible.
- **First-Person Copy Upgrade:** Testing `"Scan My Hand Free (30s)"` / `"See My Custom Profile"` vs. `"Scan Your Hand in 30s (Free)"` aligns with Copyhackers' `"I want to..."` principle.
- **Missing PAS Section Above Step 1:** Currently the biomechanics explanation ("Why custom stepped edges instead of a flat block?") is **buried inside FAQ Accordion #1 at the very bottom of the page!** Wiebe's framework strongly flags pulling that core Problem-Agitate-Solve argument right below the hero / proof strip so Problem-Aware & Solution-Aware climbers understand _why_ before being asked to grab a credit card and scan.

---

## 7. Agent Implementation Checklist

- [ ] Is the core **Problem → Agitate → Solve** argument visible _above_ the scan step (not buried in an FAQ accordion)?
- [ ] Does copy use authentic **climber VoC language** (half-crimp, A2 pulley, pinky drop-off, no-hangs, loading pin, chalk feel) instead of generic marketing adjectives?
- [ ] Does every primary CTA pass the `"I want to..."` test and have clear visual dominance over secondary actions?
- [ ] Does every primary CTA have a **Click Trigger** directly beneath it addressing the exact micro-anxiety at that step (privacy/no-app for scan; shipping/guarantee for checkout)?
- [ ] Are `"Even if..."` clauses used to preempt top doubts (asymmetric hands, phone accuracy, no calipers)?
