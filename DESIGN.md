# CrimpForge Design System & Anti-AI Guardrails

This document defines the visual language, materiality, typography, and voice for CrimpForge (`crimp_forge_fe`). It exists so every UI change stays grounded in **real climbing hardware and workshop craft** instead of drifting toward generic AI-generated SaaS templates.

---

## 1. Brand Aesthetic: Chalk, Granite & Carbon Workshop

CrimpForge makes physical, custom-molded climbing training edges in Asheville, NC, paired with a browser-local millimeter measurement bench. The interface should feel like an **independent outdoor hardware monograph** combined with a **machinist's caliper spec sheet** — never a generic SaaS landing page or direct-response funnel.

### Color Tokens (`styles.css`)

| Role                 | Token                                    | Value                                      | Usage                                                                          |
| :------------------- | :--------------------------------------- | :----------------------------------------- | :----------------------------------------------------------------------------- |
| Chalk Canvas         | `--bg`                                   | `#f7f4ee`                                  | Primary light editorial surface                                                |
| Granite Band         | `--bg-stone`                             | `#ece6db`                                  | Alternating section surface                                                    |
| Paper Surface        | `--surface`                              | `#fcfaf6`                                  | Elevated panels, inputs, featured ledger column                                |
| Hairline Border      | `--border`                               | `#d9d1c3`                                  | Architectural dividers, section rules                                          |
| Strong Rule          | `--border-strong`                        | `#bfb5a3`                                  | Interactive outlines, ledger borders                                           |
| Primary Ink          | `--text`                                 | `#1a1816`                                  | Headlines and primary copy                                                     |
| Secondary Ink        | `--text-secondary`                       | `#48433c`                                  | Body copy                                                                      |
| Muted Ink            | `--text-muted`                           | `#635c53`                                  | Captions, metadata                                                             |
| Terracotta Accent    | `--accent`                               | `#c4491f`                                  | Primary CTA, active tab underline, key rules                                   |
| Pine Accent          | `--pine`                                 | `#245743`                                  | Verification checks, qualified guarantee, selected add-on                      |
| Carbon Workbench     | `--bench-bg`                             | `#181715`                                  | Step 2 measurement canvas, 1:1 spec plate, dark bookend                        |
| 4-Finger Calibration | `--cyan`, `--green`, `--amber`, `--rose` | `#38bdf8`, `#22c55e`, `#f59e0b`, `#f43f5e` | **Strictly reserved** for brand mark, canvas markers, and 1:1 finger breakdown |

---

## 2. Typography & Scale Contrast

- **Zero External Font Requests:** Privacy-first and instant-loading. Use the local system stacks (`--display`, `--sans`, `--mono`).
- **High Structural Contrast:** Pair heavy, tightly tracked display headlines (`--display`, weight `800`, `letter-spacing: -0.035em` to `-0.04em`) with crisp, uppercase monospace spec labels (`--mono`, `0.72rem`, `letter-spacing: 0.08em`) for eyebrows, step indices (`01`, `02`, `03`), prices, and measurements.
- **Tabular Numerals:** Always apply `font-variant-numeric: tabular-nums` to prices, millimeter readouts, step numbers, and countdown timers so numbers never jitter.

---

## 3. Materiality, Geometry & Layout Rhythm

- **Machined Corners:** Keep border radii crisp (`--radius: 6px`, `--radius-sm: 4px`). Reserve `999px` pills strictly for compact live-status indicators (quality grade, camera level, filter chips) — never decorative section tags.
- **Tactile Chalk Surface:** Maintain the subtle inline-SVG chalk grain overlay so light bands read like matte cardstock/granite rather than flat digital white.
- **Architectural Hairlines over Box Nesting:** Separate sections and columns with `1px` hairline rules and whitespace instead of wrapping every group in a shadowed, rounded card. Never nest cards inside cards.
- **Marks of Precision:** Use subtle corner registration ticks on technical frames (product showcase stage, 1:1 carbon spec plate) to reinforce millimeter measurement craft.
- **Alternating Density:** Alternate between spacious editorial bands (Hero, Proof, FAQ) and dense technical surfaces (Step 2 Carbon Workbench, 1:1 Blueprint Plate).

---

## 4. Voice & Copywriting Rules

Write like a climber and workshop machinist talking directly to another climber.

- **Concrete over Hype:** Cite exact millimeters, materials, and physics (`85.60 × 53.98 mm`, `10–25 mm pinky drop`, `carbon-reinforced composite`).
- **Banned AI/Marketing Buzzwords:** Never use _"elevate"_, _"seamless"_, _"unlock"_ (gamification), _"precision-engineered"_, _"revolutionary"_, _"game-changer"_, _"cutting-edge"_, _"transform"_, _"empower"_, _"bespoke"_, _"effortless"_, or _"ultimate"_.
- **Minimal Em-Dashes:** Avoid em-dash prose tics (`—`) in UI labels and buttons. Prefer clean punctuation, middle dots (`·`), or parentheses.
- **No Raw Emojis in UI Chrome:** Use crisp inline SVGs (`stroke-width: 1.8`–`2`) or clean typography instead of Unicode emojis (`🛡`, `✅`, `✨`, `🚀`).

---

## 5. Never Do (Anti-AI Slop Checklist)

Before merging any UI change, verify it introduces **zero** of these patterns:

1. **No purple/indigo/cyan SaaS gradients** or ambient background blur blobs.
2. **No gradient-clipped headline text.**
3. **No decorative pill badges above headings** (`✨ New`, `Feature Overview`).
4. **No pulsing or halo-glowing status dots** next to static copy or timers.
5. **No arbitrary 3–4px colored `border-left` accent stripes** on cards, price bars, or callout blocks. Use hairline top/bottom rules or full structural borders instead.
6. **No dashed-border "order bump" boxes** or fake urgency banners. Style optional add-ons like a calm hardware catalog line item.
7. **No symmetrical 3-card floating SaaS pricing grids** with drop-shadowed "featured" cards. Use ruled editorial comparison ledgers.
8. **No decorative icon-in-a-box badges** next to every list item or feature title.
