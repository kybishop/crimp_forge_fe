# CrimpForge Frontend — Engineering & Agent Guidelines

This document defines the conventions, commit hygiene, and verification workflow for the CrimpForge static frontend (`~/code/crimp_forge_fe`).

---

## 1. Architecture & Zero-Dependency Principles

- **100% Client-Side, Zero Bundler:** Pure ES modules, vanilla HTML/CSS, and TypedArrays. Do not introduce bundlers, frameworks, or heavy runtime dependencies unless explicitly requested.
- **Privacy First:** Never upload user photos to any server. All computer vision, homography, and parallax math must stay 100% local in the browser; only numeric millimeter profiles are sent at checkout.
- **Cache Busting:** When updating `styles.css`, `src/main.js`, or `src/orderPage.js`, keep the query-string cache-busting versions in `index.html` and `order.html` in sync.

---

## 2. Git & Commit Hygiene

- **Commit in Logical Chunks:** Break work into clean, cohesive, self-contained commits (e.g., separate config/API changes, UI/UX feature increments, bug fixes, and documentation updates) rather than lumping unrelated changes into one massive commit.
- **Keep Every Commit Green:** Each commit must leave the codebase buildable and passing all verification tests — never split tightly coupled HTML/CSS/JS edits across broken intermediate commits.
- **Feature Branches:** Perform rework and feature development on dedicated branches rather than directly on `main`.

---

## 3. Verification

- **NEVER Hit Real External Services in Tests:** Automated tests must **never** make real network requests to Stripe, Resend, Cloudflare Turnstile, or any live backend API — always inject mocked `fetch` / stubbed dependencies.

Run formatting checks and both verification suites before committing:

```bash
npm run format:check
node tests/verify_order_client.mjs
node tests/verify_cv.mjs
```

To auto-format with Prettier, run `npm run format` (or `mise run format`).

When changing layout, interactions, or responsive styles, visually inspect the live local dev server (`http://localhost:8000`) and check for zero browser console errors.
