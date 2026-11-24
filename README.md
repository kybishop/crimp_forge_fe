# MeasureMyCrimp

**100% client-side, zero-dependency static web app** that automatically measures climbing finger offsets, pad widths, and spacing from a single overhead photo calibrated against any standard ISO/IEC 7810 ID-1 card (`85.60 × 53.98 mm`) or a 2-point ruler.

- **Zero uploads & zero server storage:** All computer vision, homography math, parallax correction, and PNG/OpenSCAD exports run locally in the browser using modern ES modules & TypedArrays.
- **Tiny footprint:** No OpenCV.js, no ML weight blobs, no build step required, ideal for low-cost static hosting (Cloudflare Pages, Netlify, GitHub Pages, S3).
- **Target tolerance:** `±1–2 mm` with perspective un-warping, pinhole Z-height parallax compensation, and a 3× touch magnifier loupe for instant fine-tuning.

---

## Run Locally

Because the app uses standard ES modules (`<script type="module">`), serve the directory with any local static server:

```bash
python3 -m http.server 8080
```

Then open [http://localhost:8080](http://localhost:8080) and click **Try Sample Demo** or upload a photo.

---

## Project Structure

```text
├── index.html                  # Semantic HTML, SEO/JSON-LD, mobile-first layout
├── styles.css                  # Dark precision-tool UI, guided camera overlay, loupe
├── _headers                    # Security & cache headers (Cloudflare Pages / Netlify)
├── src/
│   ├── config.js               # ISO ID-1 dimensions, parallax presets, ad/analytics flags
│   ├── analytics.js            # Zero-dep event wrapper (Plausible / GA4 / CF ready)
│   ├── main.js                 # App controller & UI orchestration
│   ├── cv/
│   │   ├── exif.js             # Pure-JS JPEG EXIF focal length & orientation parser
│   │   ├── homography.js       # Normalized DLT 3×3 homography, bilinear warp, parallax math
│   │   ├── cardDetector.js     # Color Sobel, line-pair + blob quad finder, sub-pixel IRLS fit
│   │   ├── rulerDetector.js    # Bottom-edge IRLS + FFT/autocorrelation metric tick detector
│   │   ├── autoDetector.js     # Automatic card vs. metric ruler calibration selector
│   │   ├── fingerDetector.js   # Metric ROI rectification, CIE Lab bg model, DP 3-valley finder
│   │   ├── qualityScore.js     # Single-shot & live camera accuracy/reliability diagnostics
│   │   ├── multiShot.js        # Robust multi-photo Huber consensus & bilateral Left+Right averaging
│   │   └── sampleGenerator.js  # Synthetic demo generator with known ground-truth dimensions
│   └── ui/
│       ├── canvasEditor.js     # Draggable handles, rectified grid view, 3× magnifier loupe
│       ├── cameraModal.js      # Guided live viewfinder + gyroscope bubble level
│       ├── edgePreview.js      # Live-scaled SVG ergonomic edge diagram
│       └── exporter.js         # Text, JSON, OpenSCAD (.scad), and PNG spec card export
└── tests/
    └── verify_cv.mjs           # Automated CV & math verification suite (JavaScriptCore / Node)
```

---

## Deploying to Static Hosting (Cloudflare Pages / Netlify / GitHub Pages)

- **Build command:** *(none)*
- **Publish directory:** `.` (repository root)

Cloudflare Pages includes unlimited free static bandwidth, making commercial ad-supported hosting essentially free.

## Enabling Ads & Analytics

1. Edit `src/config.js`:
   - Set `SITE_CONFIG.ADS_ENABLED = true` to reveal the reserved `.ad-slot` containers (sized to prevent CLS layout shifts).
   - Set `SITE_CONFIG.ANALYTICS_PROVIDER` to `'plausible'` or `'ga4'`.
2. Add your ad network script (AdSense / Carbon / EthicalAds) and analytics snippet in `index.html`.
3. Update `Content-Security-Policy` in `_headers` to allow your chosen ad/analytics origins under `script-src`, `connect-src`, and `frame-src` (by default `script-src 'self'` and `connect-src 'none'` block all third-party network traffic).
