import { CARD } from '../src/config.js';
import { parseJpegExif } from '../src/cv/exif.js';
import {
  applyParallaxCorrection,
  buildCardCalibration,
  buildRulerCalibration,
  computeHomography,
  dist,
  invert3x3,
  orderQuadCorners,
  projectPoint,
  warpRegionToMetric,
} from '../src/cv/homography.js';
import { detectCalibrationAuto } from '../src/cv/autoDetector.js';
import { detectRulerEdge } from '../src/cv/rulerDetector.js';
import { computeFingerMetrics, detectFingers } from '../src/cv/fingerDetector.js';
import { evaluateLiveCameraFrame, evaluatePhotoQuality } from '../src/cv/qualityScore.js';
import { combineShotMetrics } from '../src/cv/multiShot.js';
import { formatOpenScad, formatSpecJson, formatSpecText, formatVal } from '../src/ui/exporter.js';

const log = typeof print === 'function' ? print : console.log;

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    passed++;
  } else {
    failed++;
    log(`FAIL: ${msg}`);
  }
}

function assertClose(actual, expected, tol, label) {
  const err = Math.abs(actual - expected);
  assert(err <= tol, `${label}: expected ${expected.toFixed(3)} ± ${tol}, got ${actual.toFixed(3)} (err=${err.toFixed(3)})`);
}

// ---------------------------------------------------------------------------
// 1. Homography, ordering, ruler & parallax math tests
// ---------------------------------------------------------------------------
{
  const src = [
    { x: 210, y: 120 },
    { x: 790, y: 145 },
    { x: 775, y: 505 },
    { x: 185, y: 470 },
  ];
  // Shuffled input order should still sort cleanly to [TL, TR, BR, BL]
  const ordered = orderQuadCorners([src[2], src[0], src[3], src[1]]);
  for (let i = 0; i < 4; i++) {
    assertClose(ordered[i].x, src[i].x, 1e-6, `orderQuadCorners[${i}].x`);
    assertClose(ordered[i].y, src[i].y, 1e-6, `orderQuadCorners[${i}].y`);
  }

  const dst = [
    { x: 0, y: 0 },
    { x: CARD.WIDTH_MM, y: 0 },
    { x: CARD.WIDTH_MM, y: CARD.HEIGHT_MM },
    { x: 0, y: CARD.HEIGHT_MM },
  ];
  const H = computeHomography(src, dst);
  const Hinv = invert3x3(H);
  assert(H !== null && Hinv !== null, 'Homography and inverse computed');

  for (let i = 0; i < 4; i++) {
    const p = projectPoint(H, src[i].x, src[i].y);
    assertClose(p.x, dst[i].x, 1e-4, `H corner ${i} x`);
    assertClose(p.y, dst[i].y, 1e-4, `H corner ${i} y`);
    const back = projectPoint(Hinv, p.x, p.y);
    assertClose(back.x, src[i].x, 1e-4, `Hinv corner ${i} x`);
    assertClose(back.y, src[i].y, 1e-4, `Hinv corner ${i} y`);
  }

  // Ruler calibration rotated by ~4 degrees
  const rCalib = buildRulerCalibration({ x: 200, y: 300 }, { x: 700, y: 335 }, 100, 1200, 900, 26);
  const pA = projectPoint(rCalib.H, 200, 300);
  const pB = projectPoint(rCalib.H, 700, 335);
  assertClose(pA.x, 0, 1e-4, 'Ruler A x');
  assertClose(pB.x, 100, 1e-4, 'Ruler B x');
  assertClose(pA.y, CARD.HEIGHT_MM, 1e-4, 'Ruler A y');
  assertClose(pB.y, CARD.HEIGHT_MM, 1e-4, 'Ruler B y');

  // Negative & ordering tests for buildRulerCalibration
  assert(buildRulerCalibration({ x: 200, y: 300 }, { x: 205, y: 300 }, 100, 1200, 900) === null, 'buildRulerCalibration rejects pxDist < 10');
  assert(buildRulerCalibration({ x: 200, y: 300 }, { x: 700, y: 300 }, 0, 1200, 900) === null, 'buildRulerCalibration rejects knownDistMm <= 0');
  assert(buildRulerCalibration({ x: 200, y: 300 }, { x: 700, y: 300 }, NaN, 1200, 900) === null, 'buildRulerCalibration rejects NaN knownDistMm');
  const rSwapped = buildRulerCalibration({ x: 700, y: 300 }, { x: 200, y: 300 }, 100, 1200, 900);
  assert(rSwapped !== null && rSwapped.rulerPtsPx[0].x === 200 && rSwapped.rulerPtsPx[1].x === 700, 'buildRulerCalibration orders swapped p2.x < p1.x left-to-right');

  // Pinhole parallax compensation exactness: h = 300 mm, dz = 20 mm => factor = 280/300
  const corr = applyParallaxCorrection({ x: 100, y: 120 }, { x: 40, y: 60 }, 300, 20);
  assertClose(corr.x, 40 + 60 * (280 / 300), 1e-6, 'Parallax X');
  assertClose(corr.y, 60 + 60 * (280 / 300), 1e-6, 'Parallax Y');

  // Non-convex dart quad must be rejected by buildCardCalibration
  const concaveQuad = [
    { x: 200, y: 100 },
    { x: 600, y: 100 },
    { x: 400, y: 145 },
    { x: 400, y: 400 },
  ];
  assert(buildCardCalibration(concaveQuad, 1200, 900, 26) === null, 'buildCardCalibration rejects concave quad');

  // Behind-camera horizon pixels (sign flip in projective w) must be skipped, not wrapped
  const srcSolid = new Uint8ClampedArray(200 * 200 * 4);
  for (let i = 0; i < srcSolid.length; i += 4) {
    srcSolid[i] = 255;
    srcSolid[i + 1] = 128;
    srcSolid[i + 2] = 64;
    srcSolid[i + 3] = 255;
  }
  // At card center (42.8, 26.99), w = 1 - 0.01*26.99 = +0.73 > 0; at y=120, w = -0.20 < 0 (behind horizon)
  const horizonHinv = [1, 0, 60, 0, 1, 60, 0, -0.01, 1];
  const warpedH = warpRegionToMetric(srcSolid, 200, 200, horizonHinv, 0, 0, 10, 140, 1);
  const frontPxR = warpedH[(10 * 10 + 5) * 4];
  const behindPxR = warpedH[(130 * 10 + 5) * 4];
  assert(frontPxR === 255 && behindPxR === 0, `warpRegionToMetric skips behind-horizon pixels (front=${frontPxR}, behind=${behindPxR})`);
}

// ---------------------------------------------------------------------------
// 2. EXIF Parser tests
// ---------------------------------------------------------------------------
{
  // Non-JPEG gracefully returns defaults
  const nonJpeg = parseJpegExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0]).buffer);
  assert(nonJpeg.orientation === 1 && nonJpeg.focalLengthIn35mm === null, 'EXIF handles PNG gracefully');

  // Build minimal valid JPEG with APP1 little-endian TIFF containing Orientation=6 & FocalLengthIn35mm=26
  const buf = new ArrayBuffer(128);
  const v = new DataView(buf);
  let o = 0;
  v.setUint16(o, 0xffd8, false); o += 2; // SOI
  v.setUint16(o, 0xffe1, false); o += 2; // APP1
  v.setUint16(o, 80, false); o += 2; // length
  v.setUint32(o, 0x45786966, false); o += 4; // "Exif"
  v.setUint16(o, 0x0000, false); o += 2;
  const tiffStart = o;
  v.setUint16(o, 0x4949, false); o += 2; // "II" little-endian
  v.setUint16(o, 0x002a, true); o += 2;
  v.setUint32(o, 8, true); o += 4; // IFD0 offset = 8
  // IFD0: 2 entries (Orientation=6, ExifIFD pointer=38)
  v.setUint16(o, 2, true); o += 2;
  // Entry 1: Orientation (0x0112, SHORT=3, count=1, val=6)
  v.setUint16(o, 0x0112, true); v.setUint16(o + 2, 3, true); v.setUint32(o + 4, 1, true); v.setUint16(o + 8, 6, true);
  o += 12;
  // Entry 2: ExifIFD (0x8769, LONG=4, count=1, offset=38)
  v.setUint16(o, 0x8769, true); v.setUint16(o + 2, 4, true); v.setUint32(o + 4, 1, true); v.setUint32(o + 8, 38, true);
  o += 12;
  v.setUint32(o, 0, true); o += 4; // next IFD
  // ExifIFD at tiffStart + 38
  o = tiffStart + 38;
  v.setUint16(o, 1, true); o += 2;
  // FocalLengthIn35mmFilm (0xA405, SHORT=3, count=1, val=26)
  v.setUint16(o, 0xa405, true); v.setUint16(o + 2, 3, true); v.setUint32(o + 4, 1, true); v.setUint16(o + 8, 26, true);

  const parsed = parseJpegExif(buf);
  assert(parsed.orientation === 6, `EXIF orientation expected 6, got ${parsed.orientation}`);
  assert(parsed.focalLengthIn35mm === 26, `EXIF focalLengthIn35mm expected 26, got ${parsed.focalLengthIn35mm}`);

  // Big-endian "MM" EXIF preceded by standalone marker (0xFF01) and 0xFF fill padding bytes
  const bufBE = new ArrayBuffer(144);
  const vb = new DataView(bufBE);
  let ob = 0;
  vb.setUint16(ob, 0xffd8, false); ob += 2; // SOI
  vb.setUint16(ob, 0xff01, false); ob += 2; // TEM standalone marker
  vb.setUint8(ob++, 0xff); // legal 0xFF fill bytes before APP1
  vb.setUint8(ob++, 0xff);
  vb.setUint16(ob, 0xffe1, false); ob += 2; // APP1
  vb.setUint16(ob, 80, false); ob += 2;
  vb.setUint32(ob, 0x45786966, false); ob += 4; // "Exif"
  vb.setUint16(ob, 0x0000, false); ob += 2;
  const tiffBE = ob;
  vb.setUint16(ob, 0x4d4d, false); ob += 2; // "MM" big-endian
  vb.setUint16(ob, 0x002a, false); ob += 2;
  vb.setUint32(ob, 8, false); ob += 4;
  vb.setUint16(ob, 2, false); ob += 2;
  // Orientation = 3 (big-endian SHORT stored in upper 2 bytes of 4-byte value field)
  vb.setUint16(ob, 0x0112, false); vb.setUint16(ob + 2, 3, false); vb.setUint32(ob + 4, 1, false); vb.setUint16(ob + 8, 3, false);
  ob += 12;
  // ExifIFD pointer = 38
  vb.setUint16(ob, 0x8769, false); vb.setUint16(ob + 2, 4, false); vb.setUint32(ob + 4, 1, false); vb.setUint32(ob + 8, 38, false);
  ob += 12;
  vb.setUint32(ob, 0, false);
  ob = tiffBE + 38;
  vb.setUint16(ob, 1, false); ob += 2;
  // FocalLengthIn35mmFilm = 28
  vb.setUint16(ob, 0xa405, false); vb.setUint16(ob + 2, 3, false); vb.setUint32(ob + 4, 1, false); vb.setUint16(ob + 8, 28, false);

  const parsedBE = parseJpegExif(bufBE);
  assert(parsedBE.orientation === 3, `Big-endian EXIF with 0xFF padding orientation expected 3, got ${parsedBE.orientation}`);
  assert(parsedBE.focalLengthIn35mm === 28, `Big-endian EXIF with 0xFF padding focal35 expected 28, got ${parsedBE.focalLengthIn35mm}`);
}

// ---------------------------------------------------------------------------
// 3. End-to-End Synthetic Image Test (Perspective Card + Curled Hand on Wood)
// ---------------------------------------------------------------------------
{
  const W = 900;
  const Himg = 720;
  const rgba = new Uint8ClampedArray(W * Himg * 4);

  const trueCorners = [
    { x: 230, y: 82 },
    { x: 656, y: 96 },
    { x: 648, y: 368 },
    { x: 210, y: 352 },
  ];
  const cardMm = [
    { x: 0, y: 0 },
    { x: CARD.WIDTH_MM, y: 0 },
    { x: CARD.WIDTH_MM, y: CARD.HEIGHT_MM },
    { x: 0, y: CARD.HEIGHT_MM },
  ];
  const Htrue = computeHomography(trueCorners, cardMm);

  const trueOffsets = { index: -7.0, middle: 0.0, ring: -4.5, pinky: -21.0 };
  const trueWidths = { index: 18.5, middle: 19.5, ring: 18.0, pinky: 15.5 };
  const startX = 7.0;
  const midTopY = CARD.HEIGHT_MM + 3.0;
  const fSpecs = [
    { x0: startX, w: trueWidths.index, topY: midTopY - trueOffsets.index },
    { x0: startX + trueWidths.index, w: trueWidths.middle, topY: midTopY - trueOffsets.middle },
    { x0: startX + trueWidths.index + trueWidths.middle, w: trueWidths.ring, topY: midTopY - trueOffsets.ring },
    {
      x0: startX + trueWidths.index + trueWidths.middle + trueWidths.ring,
      w: trueWidths.pinky,
      topY: midTopY - trueOffsets.pinky,
    },
  ];
  const lastF = fSpecs[3];
  const rCorner = CARD.CORNER_RADIUS_MM;

  // Rasterize wood table + rounded card + realistic shaded curled right hand + thumb
  for (let y = 0; y < Himg; y++) {
    const wave = Math.sin(y * 0.05) * 6 + Math.sin(y * 0.14) * 3;
    for (let x = 0; x < W; x++) {
      const mm = projectPoint(Htrue, x, y);
      let r = 60 + wave;
      let g = 41 + wave * 0.65;
      let b = 29 + wave * 0.45;

      // Inside ISO ID-1 rounded card?
      if (mm.x >= 0 && mm.x <= CARD.WIDTH_MM && mm.y >= 0 && mm.y <= CARD.HEIGHT_MM) {
        let inside = true;
        const dxL = rCorner - mm.x;
        const dxR = mm.x - (CARD.WIDTH_MM - rCorner);
        const dyT = rCorner - mm.y;
        const dyB = mm.y - (CARD.HEIGHT_MM - rCorner);
        if (dxL > 0 && dyT > 0 && dxL * dxL + dyT * dyT > rCorner * rCorner) inside = false;
        if (dxR > 0 && dyT > 0 && dxR * dxR + dyT * dyT > rCorner * rCorner) inside = false;
        if (dxL > 0 && dyB > 0 && dxL * dxL + dyB * dyB > rCorner * rCorner) inside = false;
        if (dxR > 0 && dyB > 0 && dxR * dxR + dyB * dyB > rCorner * rCorner) inside = false;

        if (inside) {
          r = 216 - mm.y * 0.35;
          g = 226 - mm.y * 0.3;
          b = 238 - mm.y * 0.2;
          // Add dark card band to simulate printed graphics
          if (mm.y > 36 && mm.y < 44) {
            r = 38;
            g = 56;
            b = 80;
          }
        }
      }

      // Inside hand?
      let inHand = false;
      let shade = 1.0;

      // Check 4 finger arches
      for (let fi = 0; fi < 4; fi++) {
        const f = fSpecs[fi];
        if (mm.x >= f.x0 && mm.x <= f.x0 + f.w) {
          const halfW = f.w * 0.5;
          const cx = f.x0 + halfW;
          const nx = (mm.x - cx) / halfW;
          const archR = Math.min(halfW * 0.9, 8.0);
          const archY = f.topY + archR - archR * Math.sqrt(Math.max(0, 1 - nx * nx));
          if (mm.y >= archY && mm.y <= 185) {
            inHand = true;
            // Cylindrical finger shading + dark inter-finger creases
            shade = 1.0 - 0.14 * nx * nx;
            if (fi < 3 && mm.x > f.x0 + f.w - 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) {
              shade *= 0.62;
            }
            if (fi > 0 && mm.x < f.x0 + 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) {
              shade *= 0.62;
            }
          }
        }
      }

      // Palm below fingers
      if (!inHand && mm.x >= startX - 2 && mm.x <= lastF.x0 + lastF.w + 3 && mm.y >= midTopY + 34 && mm.y <= 185) {
        inHand = true;
        shade = 0.96;
      }

      // Thumb peeking out lower-left (42 mm below middle finger)
      if (!inHand && mm.x >= startX - 18 && mm.x <= startX && mm.y >= midTopY + 44 && mm.y <= midTopY + 64) {
        inHand = true;
        shade = 0.92;
      }

      if (inHand) {
        r = 224 * shade;
        g = 178 * shade;
        b = 148 * shade;
      }

      const idx = (y * W + x) * 4;
      rgba[idx] = Math.max(0, Math.min(255, r));
      rgba[idx + 1] = Math.max(0, Math.min(255, g));
      rgba[idx + 2] = Math.max(0, Math.min(255, b));
      rgba[idx + 3] = 255;
    }
  }

  // Run automatic Card-vs-Ruler classifier & verify it chooses 'card'
  const autoRes = detectCalibrationAuto(rgba, W, Himg, 100);
  assert(autoRes.mode === 'card' && autoRes.autoSelected, `Auto classifier picks 'card' on card photo (got ${autoRes.mode})`);

  // Run automatic card detector
  const cardRes = autoRes.card;
  assert(cardRes.detected, `Card detected (conf=${cardRes.confidence.toFixed(2)}, method=${cardRes.method})`);
  let maxCornerErr = 0;
  for (let i = 0; i < 4; i++) {
    const err = dist(cardRes.corners[i], trueCorners[i]);
    if (err > maxCornerErr) maxCornerErr = err;
  }
  assert(maxCornerErr <= 2.5, `Card sub-pixel corner max error <= 2.5 px (got ${maxCornerErr.toFixed(2)} px)`);

  // Build calibration & run finger detector (Z=0 for planar synthetic hand)
  const calib = buildCardCalibration(cardRes.corners, W, Himg, 26);
  const fRes = detectFingers(rgba, W, Himg, calib, { handPreference: 'auto', fingerHeightMm: 0 });
  assert(fRes.detected, 'Fingers detected automatically');
  assert(fRes.hand === 'right', `Auto-detected right hand (got ${fRes.hand})`);

  const off = fRes.metrics.offsetsFromMiddleMm;
  const wid = fRes.metrics.widthsMm;
  log(
    `Synthetic offsets (mm): I=${off.index.toFixed(1)} (true -7.0), M=${off.middle.toFixed(1)} (0.0), R=${off.ring.toFixed(1)} (-4.5), P=${off.pinky.toFixed(1)} (-21.0)`,
  );
  log(
    `Synthetic widths  (mm): I=${wid.index.toFixed(1)} (18.5), M=${wid.middle.toFixed(1)} (19.5), R=${wid.ring.toFixed(1)} (18.0), P=${wid.pinky.toFixed(1)} (15.5)`,
  );

  assertClose(off.index, trueOffsets.index, 1.5, 'Index offset mm');
  assertClose(off.middle, trueOffsets.middle, 0.2, 'Middle offset mm');
  assertClose(off.ring, trueOffsets.ring, 1.5, 'Ring offset mm');
  assertClose(off.pinky, trueOffsets.pinky, 1.5, 'Pinky offset mm');

  assertClose(wid.index, trueWidths.index, 2.0, 'Index width mm');
  assertClose(wid.middle, trueWidths.middle, 2.0, 'Middle width mm');
  assertClose(wid.ring, trueWidths.ring, 2.0, 'Ring width mm');
  assertClose(wid.pinky, trueWidths.pinky, 2.0, 'Pinky width mm');

  // Verify exporters
  const textOut = formatSpecText(fRes.metrics, fRes.hand);
  const jsonOut = JSON.parse(formatSpecJson(fRes.metrics, fRes.hand));
  const scadOut = formatOpenScad(fRes.metrics, fRes.hand);
  assert(textOut.includes('MeasureMyCrimp'), 'Spec text contains brand');
  assert(jsonOut.hand === 'right' && typeof jsonOut.totalSpanMm === 'number', 'Spec JSON valid');
  assert(scadOut.includes('finger_widths') && scadOut.includes('finger_drops'), 'OpenSCAD export valid');

  // Verify photo quality diagnostics on synthetic card photo
  const qGood = evaluatePhotoQuality({
    calibration: calib,
    metrics: fRes.metrics,
    cardInfo: cardRes,
    fingerInfo: fRes,
    manuallyAdjusted: false,
    hasExifFocal: true,
    baselineAngleDeg: 0,
  });
  assert(qGood && qGood.estimatedErrorMm <= 1.5 && (qGood.grade === 'great' || qGood.grade === 'good'), `Synthetic card quality great/good (got ±${qGood?.estimatedErrorMm}mm ${qGood?.grade})`);

  // Verify live camera frame analyzer distinguishes dark/blurry vs sharp/well-lit frame
  const darkBuf = new Uint8ClampedArray(160 * 120 * 4).fill(20);
  const liveDark = evaluateLiveCameraFrame(darkBuf, 160, 120, 14);
  assert(liveDark.status === 'poor', `Live camera flags dark+tilted+blurry frame as poor (got ${liveDark.status})`);
}

// ---------------------------------------------------------------------------
// 4. Cutting-Board Stress Test (Bamboo Grain + Juice Groove + Glared Metallic Card)
// ---------------------------------------------------------------------------
{
  const W = 800;
  const Himg = 640;
  const rgba = new Uint8ClampedArray(W * Himg * 4);
  const trueCard = [
    { x: 270, y: 210 },
    { x: 524, y: 212 },
    { x: 524, y: 372 },
    { x: 270, y: 370 },
  ];

  for (let y = 0; y < Himg; y++) {
    // Pale bamboo horizontal grain lines
    const grain = Math.sin(y * 0.9) * 14 + Math.sin(y * 0.25) * 10;
    for (let x = 0; x < W; x++) {
      let r = 212 + grain;
      let g = 188 + grain * 0.9;
      let b = 152 + grain * 0.7;

      // Dark counter above cutting board (y < 60) + horizontal juice groove (y = 115..123)
      if (y < 60) {
        r = 120; g = 104; b = 92;
      } else if (y >= 115 && y <= 123) {
        r -= 48; g -= 44; b -= 38;
      }

      // Dark metallic card with strong specular glare washing out the right 30% of the card!
      if (x >= 270 && x <= 524 && y >= 211 && y <= 371) {
        const t = (x - 270) / (524 - 270);
        const glare = Math.pow(Math.max(0, t - 0.35) / 0.65, 1.5) * 145;
        r = Math.min(240, 52 + glare);
        g = Math.min(238, 56 + glare * 0.98);
        b = Math.min(235, 62 + glare * 0.95);
      }

      const i = (y * W + x) * 4;
      rgba[i] = Math.max(0, Math.min(255, r));
      rgba[i + 1] = Math.max(0, Math.min(255, g));
      rgba[i + 2] = Math.max(0, Math.min(255, b));
      rgba[i + 3] = 255;
    }
  }

  const autoRes = detectCalibrationAuto(rgba, W, Himg, 100);
  assert(autoRes.mode === 'card', `Cutting board groove must NOT hijack Auto-Detect as ruler (got ${autoRes.mode})`);
  assert(autoRes.card.detected, `Glared metallic card detected on bamboo cutting board (conf=${autoRes.card.confidence.toFixed(2)})`);
  let maxErr = 0;
  for (let i = 0; i < 4; i++) {
    maxErr = Math.max(maxErr, dist(autoRes.card.corners[i], trueCard[i]));
  }
  assert(maxErr <= 3.5, `Glared card corners accurate <= 3.5 px (got ${maxErr.toFixed(2)} px)`);
}

// ---------------------------------------------------------------------------
// 5. Uniform Parallax Compensation & Framing-Position Invariance Tests
// ---------------------------------------------------------------------------
{
  // Build clean 10 px/mm calibration where camera sits at h = 250 mm
  const calib = buildRulerCalibration({ x: 100, y: 200 }, { x: 1100, y: 200 }, 100, 1200, 900, 26);
  calib.cameraHeightMm = 250;
  calib.principalMm = { x: 50, y: 50 };

  // Raw metric peaks: Index=(20, 77), Middle=(40, 70), Ring=(60, 75), Pinky=(80, 90)
  // Raw offsets vs Middle: I=-7.0, M=0.0, R=-5.0, P=-20.0
  const mkFinger = (id, mmX, mmY, wMm) => ({
    id,
    imgPeak: projectPoint(calib.Hinv, mmX, mmY),
    imgLeft: projectPoint(calib.Hinv, mmX - wMm / 2, mmY),
    imgRight: projectPoint(calib.Hinv, mmX + wMm / 2, mmY),
  });
  const fingers = {
    index: mkFinger('index', 20, 77, 18),
    middle: mkFinger('middle', 40, 70, 20),
    ring: mkFinger('ring', 60, 75, 18),
    pinky: mkFinger('pinky', 80, 90, 15),
  };

  // 5a. Flat hand (fingerHeightMm = 0) -> zero parallax
  const mFlat = computeFingerMetrics(fingers, calib, 0, 0);
  assertClose(mFlat.offsetsFromMiddleMm.index, -7.0, 1e-4, 'Flat index offset');
  assertClose(mFlat.offsetsFromMiddleMm.pinky, -20.0, 1e-4, 'Flat pinky offset');
  assertClose(mFlat.parallaxPct, 0, 1e-6, 'Flat parallaxPct = 0');

  // 5b. Uniform Z = 16 mm at h = 250 mm -> exact (1 - 16/250) scaling on offsets & widths
  const dz = 16;
  const k = 1 - dz / 250;
  const mCurled = computeFingerMetrics(fingers, calib, dz, 0);
  assertClose(mCurled.offsetsFromMiddleMm.index, -7.0 * k, 1e-5, 'Uniform Z index offset');
  assertClose(mCurled.offsetsFromMiddleMm.ring, -5.0 * k, 1e-5, 'Uniform Z ring offset');
  assertClose(mCurled.offsetsFromMiddleMm.pinky, -20.0 * k, 1e-5, 'Uniform Z pinky offset');
  assertClose(mCurled.widthsMm.middle, 20 * k, 1e-5, 'Uniform Z middle width');
  assertClose(mCurled.widthsMm.pinky, 15 * k, 1e-5, 'Uniform Z pinky width');

  // 5c. Key geometric property: shifting where the hand sits relative to principalMm
  // must NOT change relative offsets or widths under uniform Z!
  const calibShifted = { ...calib, principalMm: { x: 10, y: 120 } };
  const mShifted = computeFingerMetrics(fingers, calibShifted, dz, 0);
  for (const id of ['index', 'middle', 'ring', 'pinky']) {
    assertClose(
      mShifted.offsetsFromMiddleMm[id],
      mCurled.offsetsFromMiddleMm[id],
      1e-5,
      `Framing-position invariance for ${id} offset`,
    );
    assertClose(
      mShifted.widthsMm[id],
      mCurled.widthsMm[id],
      1e-5,
      `Framing-position invariance for ${id} width`,
    );
  }

  // 5d. Exporters report clean uniform parallax metadata
  const txtOut = formatSpecText(mCurled, 'right');
  const jsonOut = JSON.parse(formatSpecJson(mCurled, 'right'));
  assert(txtOut.includes('Parallax Z=16 mm'), 'Spec text reports uniform parallax Z');
  assert(
    jsonOut.parallaxCalibration.fingerHeightMm === 16 &&
      jsonOut.parallaxCalibration.estimatedCameraHeightMm === 250 &&
      !('perFingerZProfile' in jsonOut.parallaxCalibration),
    'Spec JSON reports clean uniform parallax calibration',
  );
}

// ---------------------------------------------------------------------------
// 6. Multi-Shot Averaging, Outlier Downweighting & Hand-Mismatch Tests
// ---------------------------------------------------------------------------
{
  const mkShot = (id, offI, offR, offP, span, errMm = 0.7, hand = 'right') => ({
    id,
    hand,
    qualityReport: { estimatedErrorMm: errMm, grade: errMm <= 0.9 ? 'great' : 'good', gradeLabel: 'Great' },
    metrics: {
      projected: {},
      offsetsFromMiddleMm: { index: offI, middle: 0, ring: offR, pinky: offP },
      offsetsFromLongestMm: { index: offI, middle: 0, ring: offR, pinky: offP },
      widthsMm: { index: 20, middle: 24.5, ring: 21, pinky: 17 },
      centerSpacingMm: { indexToMiddle: 22.5, middleToRing: 23.0, ringToPinky: 19.2 },
      totalSpanMm: span,
      cameraHeightMm: 300,
      fingerHeightMm: 16,
      baselineAngleDeg: 0,
      parallaxPct: -5.3,
    },
  });

  // 6a. Single-shot passthrough
  const s1 = mkShot('s1', -8.8, -6.2, -20.9, 83.1, 0.7);
  const c1 = combineShotMetrics([s1]);
  assert(c1.multiShot.shotCount === 1 && c1.multiShot.repeatabilityMm === null, '1-shot passthrough sets shotCount=1');
  assertClose(c1.offsetsFromMiddleMm.pinky, -20.9, 1e-6, '1-shot pinky passthrough');

  // 6b. 2-shot quality-weighted average (0.7 mm shot gets > 4x weight of 2.0 mm shot)
  const sGood = mkShot('g', -9.0, -6.0, -21.0, 83.0, 0.7);
  const sNoisy = mkShot('n', -11.0, -8.0, -23.0, 87.0, 2.0);
  const c2 = combineShotMetrics([sGood, sNoisy]);
  assert(c2.multiShot.shotCount === 2 && c2.multiShot.usedCount === 2, '2-shot uses both shots');
  assert(
    c2.offsetsFromMiddleMm.pinky > -21.4 && c2.offsetsFromMiddleMm.pinky < -21.0,
    `Quality-weighted 2-shot stays close to cleaner shot (got ${c2.offsetsFromMiddleMm.pinky.toFixed(2)})`,
  );

  // 6c. 3-shot consensus across realistic 3-surface spread (matches real bamboo/white/stone measurements!)
  const real3 = [
    mkShot('bamboo', -8.8, -6.2, -20.9, 83.1, 0.7),
    mkShot('white', -9.0, -6.3, -21.7, 82.3, 0.7),
    mkShot('stone', -9.7, -5.0, -19.9, 85.5, 0.7),
  ];
  const c3 = combineShotMetrics(real3);
  assert(c3.multiShot.shotCount === 3 && c3.multiShot.usedCount === 3 && !c3.multiShot.hasOutliers, '3 clean shots -> no outliers');
  assertClose(c3.offsetsFromMiddleMm.index, (-8.8 - 9.0 - 9.7) / 3, 1e-4, '3-shot mean index');
  assertClose(c3.offsetsFromMiddleMm.pinky, (-20.9 - 21.7 - 19.9) / 3, 1e-4, '3-shot mean pinky');
  assert(c3.multiShot.repeatabilityMm > 0.3 && c3.multiShot.repeatabilityMm < 1.0, `3-shot repeatability reasonable (${c3.multiShot.repeatabilityMm})`);
  assert(c3.multiShot.combinedErrorMm <= 0.6 && c3.multiShot.grade === 'great', `3-shot tightens combinedErrorMm (got ±${c3.multiShot.combinedErrorMm} mm)`);

  // 6d. 3-shot with 1 bad outlier (+6 mm off on pinky) -> flagged & downweighted!
  const withOutlier = [
    mkShot('a', -9.0, -6.0, -21.0, 83.0, 0.7),
    mkShot('b', -9.2, -5.8, -20.8, 83.4, 0.7),
    mkShot('bad', -9.1, -6.1, -14.8, 83.2, 0.7),
  ];
  const cOut = combineShotMetrics(withOutlier);
  assert(cOut.multiShot.hasOutliers && cOut.multiShot.shotStatuses[2].isOutlier, 'Outlier shot flagged in 3-shot set');
  assert(
    Math.abs(cOut.offsetsFromMiddleMm.pinky - -20.9) < 0.7,
    `Outlier downweighted cleanly (pinky=${cOut.offsetsFromMiddleMm.pinky.toFixed(2)}, naive would be -18.87)`,
  );

  // 6e. Bilateral Left + Right averaging (both hands combined cleanly in anatomical finger space)
  const bilateralSet = [
    mkShot('r1', -9.0, -6.0, -21.0, 83.0, 0.7, 'right'),
    mkShot('r2', -9.2, -6.2, -20.8, 83.4, 0.7, 'right'),
    mkShot('l1', -8.3, -5.3, -19.7, 81.8, 0.7, 'left'),
  ];
  const cBi = combineShotMetrics(bilateralSet);
  assert(
    cBi.multiShot.isBilateral &&
      !cBi.multiShot.hasHandMismatch &&
      cBi.multiShot.usedCount === 3 &&
      cBi.multiShot.rightCount === 2 &&
      cBi.multiShot.leftCount === 1,
    'Left + Right shots combined into bilateral 3-shot consensus',
  );
  assertClose(cBi.offsetsFromMiddleMm.pinky, (-21.0 - 20.8 - 19.7) / 3, 1e-4, 'Bilateral consensus averages Left & Right pinky');
  const biText = formatSpecText(cBi, 'right');
  const biJson = JSON.parse(formatSpecJson(cBi, 'right'));
  const biScad = formatOpenScad(cBi, 'right');
  assert(biText.includes('Left & Right Combined Average (1L + 2R)') && biText.includes('Bilateral spread'), 'Bilateral spec text labels Left & Right Combined Average (1L + 2R) & bilateral spread');
  assert(
    biText.includes('Left Hand Only (1 photo):') &&
      biText.includes('Right Hand Only (2 photos):') &&
      biText.includes('-19.7 mm') &&
      biText.includes('-20.9 mm'),
    'Bilateral spec text includes separate Left Hand Only & Right Hand Only summaries',
  );
  assert(
    biJson.hand === 'both' &&
      biJson.multiShot.isBilateral === true &&
      biJson.byHand?.left?.shotCount === 1 &&
      biJson.byHand?.right?.shotCount === 2,
    'Bilateral spec JSON includes hand="both" and byHand.left / byHand.right blocks',
  );
  assertClose(biJson.byHand.left.offsetsFromMiddleMm.pinky, -19.7, 1e-2, 'Bilateral JSON byHand.left pinky');
  assertClose(biJson.byHand.right.offsetsFromMiddleMm.pinky, -20.9, 1e-2, 'Bilateral JSON byHand.right pinky');
  assertClose(biJson.offsetsFromMiddleMm.pinky, (-21.0 - 20.8 - 19.7) / 3, 1e-2, 'Bilateral JSON top-level combined pinky');
  assert(
    biScad.includes('Left & Right combined average (1L + 2R)') &&
      biScad.includes('bilateral spread') &&
      biScad.includes('edge_profile = "combined";') &&
      biScad.includes('right_finger_drops  = [9.1, 0, 6.1, 20.9];') &&
      biScad.includes('left_finger_drops   = [19.7, 5.3, 0, 8.3];'),
    'Bilateral OpenSCAD includes combined + right + left profiles with edge_profile selector',
  );

  // 6f. Exporters include multi-shot consensus metadata
  const msText = formatSpecText(c3, 'right');
  const msJson = JSON.parse(formatSpecJson(c3, 'right'));
  const msScad = formatOpenScad(c3, 'right');
  assert(msText.includes('Multi-Shot Consensus: 3/3 photos'), 'Spec text includes multi-shot consensus line');
  assert(msJson.multiShot?.shotCount === 3 && msJson.multiShot?.usedCount === 3, 'Spec JSON includes multiShot block');
  assert(msScad.includes('Multi-shot consensus: 3/3 photos'), 'OpenSCAD includes multi-shot comment');

  // 6g. Unreliable shot (e.g. non-hand photo) is excluded from multi-shot consensus and flags single-shot sessions
  const badShot = {
    ...mkShot('dog', -6.7, -4.8, -20.1, 68.2, 5.0),
    qualityReport: {
      estimatedErrorMm: 5.0,
      grade: 'poor',
      gradeLabel: 'Low Confidence',
      unreliable: true,
      unreliableReasons: ['Could not detect your 4 fingers below the card or ruler.'],
    },
  };
  const cBadOnly = combineShotMetrics([badShot]);
  assert(cBadOnly.multiShot.unreliable && cBadOnly.multiShot.usedCount === 0, 'Single unreliable photo marks session unreliable');

  const cMixed = combineShotMetrics([real3[0], real3[1], badShot]);
  assert(
    !cMixed.multiShot.unreliable &&
      cMixed.multiShot.hasUnreliableShots &&
      cMixed.multiShot.usedCount === 2 &&
      cMixed.multiShot.shotStatuses[2].unreliable &&
      !cMixed.multiShot.shotStatuses[2].included,
    'Unreliable photo excluded from multi-shot consensus when good shots exist',
  );
  assertClose(cMixed.offsetsFromMiddleMm.pinky, (-20.9 - 21.7) / 2, 1e-4, 'Excluded bad shot does not alter consensus pinky');

  // 6h. All shots unreliable in a multi-shot set -> usedCount=0, unreliable=true, repeatabilityMm=null
  const badShot2 = { ...badShot, id: 'dog2' };
  const cAllBad = combineShotMetrics([badShot, badShot2]);
  assert(
    cAllBad.multiShot.unreliable &&
      cAllBad.multiShot.usedCount === 0 &&
      cAllBad.multiShot.repeatabilityMm === null,
    'Multi-shot with all unreliable shots reports usedCount=0, unreliable=true, repeatabilityMm=null',
  );

  // 6i. 1 Right + 1 Left bilateral pair averages both and uses preferredHand for display layout
  const oneR = mkShot('tieR', -9.0, -6.0, -21.0, 83.0, 0.7, 'right');
  const oneL = mkShot('tieL', -8.0, -5.0, -19.0, 81.0, 0.7, 'left');
  const cTieLeft = combineShotMetrics([oneR, oneL], 'left');
  const cTieRight = combineShotMetrics([oneR, oneL], 'right');
  assert(
    cTieLeft.multiShot.hand === 'left' && cTieLeft.multiShot.usedCount === 2 && cTieLeft.multiShot.isBilateral,
    '1 Right + 1 Left bilateral pair averages both and uses preferredHand=left',
  );
  assertClose(cTieLeft.offsetsFromMiddleMm.pinky, -20.0, 1e-6, '1 Right + 1 Left averages pinky (-20.0)');
  assert(
    cTieRight.multiShot.hand === 'right' && cTieRight.multiShot.usedCount === 2 && cTieRight.multiShot.isBilateral,
    '1 Right + 1 Left bilateral pair averages both and uses preferredHand=right',
  );
  assertClose(cTieRight.offsetsFromMiddleMm.pinky, -20.0, 1e-6, '1 Right + 1 Left right-view keeps identical average (-20.0)');

  // 6j. Non-bilateral 2R + 1 unreliable L must NOT flip display hand when preferredHand='left'
  const badLeft = { ...badShot, id: 'badL', hand: 'left' };
  const cUnanimousR = combineShotMetrics([real3[0], real3[1], badLeft], 'left');
  assert(
    cUnanimousR.multiShot.hand === 'right' &&
      !cUnanimousR.multiShot.isBilateral &&
      cUnanimousR.multiShot.rightCount === 2 &&
      cUnanimousR.multiShot.leftCount === 0,
    'Unanimous reliable Right shots ignore preferredHand=left from excluded unreliable shot',
  );

  // 6k. Bilateral 2R + 2L with >5 mm L/R asymmetry must NOT falsely flag all shots as outliers
  const asymBilateral = [
    mkShot('r1', -9.0, -6.0, -22.0, 83.0, 0.7, 'right'),
    mkShot('r2', -9.1, -5.9, -21.9, 83.2, 0.7, 'right'),
    mkShot('l1', -7.2, -4.5, -16.4, 80.5, 0.7, 'left'),
    mkShot('l2', -7.3, -4.4, -16.5, 80.6, 0.7, 'left'),
  ];
  const cAsym = combineShotMetrics(asymBilateral, 'right');
  assert(
    cAsym.multiShot.isBilateral &&
      !cAsym.multiShot.hasOutliers &&
      cAsym.multiShot.shotStatuses.every((st) => !st.isOutlier),
    'Bilateral 2R+2L with >5 mm L/R asymmetry does not falsely flag shots as outliers',
  );

  // 6l. Bilateral 3R + 1L with 1 bumped Right shot flags ONLY the bumped Right shot, not the lone Left shot
  const bilateralWithRightOutlier = [
    mkShot('r1', -9.0, -6.0, -21.0, 83.0, 0.7, 'right'),
    mkShot('r2', -9.1, -5.9, -20.9, 83.1, 0.7, 'right'),
    mkShot('rBad', -9.0, -6.0, -14.8, 83.0, 0.7, 'right'),
    mkShot('l1', -7.5, -4.8, -17.8, 81.0, 0.7, 'left'),
  ];
  const cBiOut = combineShotMetrics(bilateralWithRightOutlier, 'right');
  assert(
    cBiOut.multiShot.hasOutliers &&
      cBiOut.multiShot.shotStatuses[2].isOutlier &&
      !cBiOut.multiShot.shotStatuses[3].isOutlier,
    'Bilateral 3R+1L flags bumped Right shot without falsely flagging lone Left shot',
  );
}

// ---------------------------------------------------------------------------
// 7. Portrait Window-Pane Rejection & Non-Hand Low-Confidence Flagging Tests
// ---------------------------------------------------------------------------
{
  // Synthetic scene with ONLY a high-contrast vertical/portrait ID-1 rectangle (like a window pane) & no hand
  const W = 640;
  const Himg = 800;
  const rgba = new Uint8ClampedArray(W * Himg * 4);
  for (let y = 0; y < Himg; y++) {
    for (let x = 0; x < W; x++) {
      let r = 210, g = 205, b = 195;
      // Sharp vertical portrait rectangle (width 150, height 238 -> exact 1.586:1 portrait!)
      if (x >= 245 && x <= 395 && y >= 80 && y <= 318) {
        r = 35; g = 45; b = 55;
      }
      const i = (y * W + x) * 4;
      rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255;
    }
  }
  const autoRes = detectCalibrationAuto(rgba, W, Himg, 100);
  assert(!autoRes.card.detected, `Vertical portrait rectangle (window pane) rejected as horizontal card (conf=${autoRes.card.confidence.toFixed(2)})`);

  // Verify evaluatePhotoQuality flags undetected fingers as unreliable (even if fallback template looks anatomical!)
  const calib = buildCardCalibration(autoRes.card.corners, W, Himg, null);
  const fRes = detectFingers(rgba, W, Himg, calib, { handPreference: 'auto', fingerHeightMm: 16 });
  assert(!fRes.detected, 'Blank scene reports fingers.detected = false');
  const qBad = evaluatePhotoQuality({
    calibration: calib,
    metrics: fRes.metrics,
    cardInfo: autoRes.card,
    fingerInfo: fRes,
    manuallyAdjusted: false,
    hasExifFocal: false,
    baselineAngleDeg: 0,
  });
  assert(qBad.unreliable && qBad.grade === 'poor', `Non-hand scene flagged unreliable/poor (got unreliable=${qBad.unreliable}, grade=${qBad.grade})`);
  assert(qBad.unreliableReasons.length >= 1, 'Unreliable photo provides explicit reason(s)');

  // Verify extreme perspective skew (>= 24%), anatomically impossible offsets (e.g. Ring = +7.1 mm),
  // and fingers far off to the side of the card all trigger unreliable=true even when detected=true!
  const fakeCalibSkew = { mode: 'card', pxPerMmApprox: 5.0, cameraHeightMm: 300, skewRatio: 1.36, refWidthMm: 85.6 };
  const fakeGoodMetrics = {
    offsetsFromMiddleMm: { index: -8.0, middle: 0, ring: -5.0, pinky: -20.0 },
    widthsMm: { index: 19, middle: 20, ring: 19, pinky: 16 },
    totalSpanMm: 74,
    fingerHeightMm: 16,
    projected: { middle: { peak: { x: 42, y: 66 }, distFromRefMm: 12 } },
  };
  const qSkew = evaluatePhotoQuality({
    calibration: fakeCalibSkew,
    metrics: fakeGoodMetrics,
    cardInfo: { detected: true, confidence: 0.95, aspectErrorPct: 2, edgeSharpness: 80 },
    fingerInfo: { detected: true, labContrast: 30, handCreaseAngleDeg: 0 },
  });
  assert(qSkew.unreliable && qSkew.grade === 'poor', '36% perspective skew flagged as unreliable/poor');

  const flatCalib = { mode: 'card', pxPerMmApprox: 5.0, cameraHeightMm: 300, skewRatio: 1.04, refWidthMm: 85.6 };
  const feetMetrics = {
    ...fakeGoodMetrics,
    offsetsFromMiddleMm: { index: -0.1, middle: 0, ring: 7.1, pinky: -9.9 },
  };
  const qFeet = evaluatePhotoQuality({
    calibration: flatCalib,
    metrics: feetMetrics,
    cardInfo: { detected: true, confidence: 0.95, aspectErrorPct: 2, edgeSharpness: 80 },
    fingerInfo: { detected: true, labContrast: 30, handCreaseAngleDeg: 0 },
  });
  assert(qFeet.unreliable && qFeet.grade === 'poor', 'Impossible Ring +7.1 mm offset flagged as unreliable/poor');

  const offsideMetrics = {
    ...fakeGoodMetrics,
    projected: { middle: { peak: { x: 112, y: 120 }, distFromRefMm: 66 } },
  };
  const qOffside = evaluatePhotoQuality({
    calibration: flatCalib,
    metrics: offsideMetrics,
    cardInfo: { detected: true, confidence: 0.95, aspectErrorPct: 2, edgeSharpness: 80 },
    fingerInfo: { detected: true, labContrast: 30, handCreaseAngleDeg: 0 },
  });
  assert(qOffside.unreliable && qOffside.grade === 'poor', 'Fingers detected far outside card zone flagged as unreliable/poor');
}

// ---------------------------------------------------------------------------
// 8. Metric Ruler Detection & Auto-Selector Tests
// ---------------------------------------------------------------------------
{
  const W = 960;
  const Himg = 720;
  const rgba = new Uint8ClampedArray(W * Himg * 4);
  const truePxPerMm = 6.0;
  const rLeft = 100;
  const rRight = 860;
  const rTop = 140;
  const rBot = 240;

  for (let y = 0; y < Himg; y++) {
    for (let x = 0; x < W; x++) {
      let r = 138;
      let g = 108;
      let b = 82;

      if (x >= rLeft && x <= rRight && y >= rTop && y <= rBot) {
        r = 228;
        g = 231;
        b = 236;
        // Crisp 1 mm / 5 mm / 10 mm metric ticks along bottom edge of ruler
        const dx = x - rLeft;
        const mmIdx = Math.round(dx / truePxPerMm);
        const distToTick = Math.abs(dx - mmIdx * truePxPerMm);
        const isTen = mmIdx % 10 === 0;
        const isFive = mmIdx % 5 === 0;
        const tickHalfW = isTen ? 1.1 : 0.75;
        const tickLen = isTen ? 36 : isFive ? 26 : 18;
        if (dx >= 12 && dx <= rRight - rLeft - 12 && distToTick <= tickHalfW && y >= rBot - tickLen) {
          r = 22;
          g = 24;
          b = 28;
        }
      }

      const i = (y * W + x) * 4;
      rgba[i] = r;
      rgba[i + 1] = g;
      rgba[i + 2] = b;
      rgba[i + 3] = 255;
    }
  }

  const autoRes = detectCalibrationAuto(rgba, W, Himg, 100);
  assert(autoRes.mode === 'ruler', `Auto classifier selects 'ruler' on metric ruler image (got ${autoRes.mode})`);
  assert(autoRes.ruler.edgeDetected, 'Ruler bottom edge detected');
  assert(autoRes.ruler.scaleDetected, 'Ruler metric tick pitch detected');
  const measPxPerMm =
    dist(autoRes.ruler.rulerPtsPx[0], autoRes.ruler.rulerPtsPx[1]) / autoRes.ruler.knownDistMm;
  assertClose(measPxPerMm, truePxPerMm, truePxPerMm * 0.04, 'Ruler detected pxPerMm accuracy');

  // 8b. Blank scene must return fallback ruler (detected=false, non-zero span, never pA===pB)
  const blankBuf = new Uint8ClampedArray(640 * 480 * 4).fill(180);
  const blankRuler = detectRulerEdge(blankBuf, 640, 480, 100);
  assert(
    !blankRuler.detected &&
      !blankRuler.edgeDetected &&
      dist(blankRuler.rulerPtsPx[0], blankRuler.rulerPtsPx[1]) > 100,
    'detectRulerEdge returns non-degenerate fallback on blank scene',
  );

  // 8c. Tilted (+6 deg) dark-on-light ruler (brightRuler=false) with white metric ticks
  const tiltDeg = 6.0;
  const tiltRad = (tiltDeg * Math.PI) / 180;
  const ux = Math.cos(tiltRad);
  const uy = Math.sin(tiltRad);
  const nx = -uy;
  const ny = ux;
  const cxR = W * 0.5;
  const cyR = 230;
  const halfLen = 360;
  const rulerThick = 92;
  const darkPxPerMm = 5.5;
  const darkRgba = new Uint8ClampedArray(W * Himg * 4);
  for (let y = 0; y < Himg; y++) {
    for (let x = 0; x < W; x++) {
      let r = 238;
      let g = 236;
      let b = 232;
      const dx = x - cxR;
      const dy = y - cyR;
      const s = dx * ux + dy * uy;
      const n = dx * nx + dy * ny; // bottom edge at n=0, ruler body at n in [-rulerThick, 0]
      if (s >= -halfLen && s <= halfLen && n >= -rulerThick && n <= 0) {
        r = 32;
        g = 36;
        b = 42;
        const fromLeft = s + halfLen;
        const mmIdx = Math.round(fromLeft / darkPxPerMm);
        const dTick = Math.abs(fromLeft - mmIdx * darkPxPerMm);
        const isTen = mmIdx % 10 === 0;
        const isFive = mmIdx % 5 === 0;
        const tickHalfW = isTen ? 1.1 : 0.75;
        const tickLen = isTen ? 34 : isFive ? 24 : 16;
        if (fromLeft >= 12 && fromLeft <= halfLen * 2 - 12 && dTick <= tickHalfW && n >= -tickLen) {
          r = 235;
          g = 238;
          b = 242;
        }
      }
      const i = (y * W + x) * 4;
      darkRgba[i] = r;
      darkRgba[i + 1] = g;
      darkRgba[i + 2] = b;
      darkRgba[i + 3] = 255;
    }
  }
  const darkRulerRes = detectRulerEdge(darkRgba, W, Himg, 100);
  assert(darkRulerRes.edgeDetected && darkRulerRes.scaleDetected, 'Tilted dark-on-light ruler edge & ticks detected');
  assertClose(darkRulerRes.angleDeg, tiltDeg, 1.2, 'Tilted dark ruler angleDeg');
  const darkMeasPxPerMm =
    dist(darkRulerRes.rulerPtsPx[0], darkRulerRes.rulerPtsPx[1]) / darkRulerRes.knownDistMm;
  assertClose(darkMeasPxPerMm, darkPxPerMm, darkPxPerMm * 0.04, 'Tilted dark ruler pxPerMm accuracy');

  // 8d. Dark ruler placed within 10 px of top photo border on a 900x700 image still resolves ends & ticks
  {
    const tw = 900;
    const th = 700;
    const topBuf = new Uint8ClampedArray(tw * th * 4);
    const rTop = 10;
    const rBot = 94;
    const rL = 100;
    const rR = 800;
    const pxMm = 5.5;
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        let r = 238, g = 236, b = 232;
        if (x >= rL && x <= rR && y >= rTop && y <= rBot) {
          r = 32; g = 36; b = 42;
          const dx = x - rL;
          const mmIdx = Math.round(dx / pxMm);
          const dTick = Math.abs(dx - mmIdx * pxMm);
          const isTen = mmIdx % 10 === 0;
          const isFive = mmIdx % 5 === 0;
          const tickLen = isTen ? 32 : isFive ? 22 : 14;
          if (dx >= 12 && dx <= rR - rL - 12 && dTick <= (isTen ? 1.1 : 0.75) && y >= rBot - tickLen) {
            r = 235; g = 238; b = 242;
          }
        }
        const i = (y * tw + x) * 4;
        topBuf[i] = r; topBuf[i + 1] = g; topBuf[i + 2] = b; topBuf[i + 3] = 255;
      }
    }
    const topRes = detectRulerEdge(topBuf, tw, th, 100);
    assert(topRes.edgeDetected && topRes.scaleDetected, 'Dark ruler 10 px from top border detects edge & metric ticks');
  }

  // 8e. Bright silver ruler 10 px from top border with fair-skinned hand 6 px below must NOT split ruler run
  {
    const sw = 900;
    const sh = 700;
    const silBuf = new Uint8ClampedArray(sw * sh * 4);
    const rTop = 10;
    const rBot = 94;
    const rL = 100;
    const rR = 800;
    const pxMm = 5.5;
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        let r = 68, g = 52, b = 40;
        if (x >= rL && x <= rR && y >= rTop && y <= rBot) {
          r = 215; g = 215; b = 215;
          const dx = x - rL;
          const mmIdx = Math.round(dx / pxMm);
          const dTick = Math.abs(dx - mmIdx * pxMm);
          const isTen = mmIdx % 10 === 0;
          const isFive = mmIdx % 5 === 0;
          const tickLen = isTen ? 32 : isFive ? 22 : 14;
          if (dx >= 12 && dx <= rR - rL - 12 && dTick <= (isTen ? 1.1 : 0.75) && y >= rBot - tickLen) {
            r = 22; g = 24; b = 28;
          }
        } else if (x >= 280 && x <= 620 && y >= rBot + 6 && y <= 500) {
          // Fair-skinned hand sitting just 6 px below bright silver ruler
          r = 225; g = 205; b = 190;
        }
        const i = (y * sw + x) * 4;
        silBuf[i] = r; silBuf[i + 1] = g; silBuf[i + 2] = b; silBuf[i + 3] = 255;
      }
    }
    const silRes = detectRulerEdge(silBuf, sw, sh, 100);
    assert(
      silRes.edgeDetected && silRes.scaleDetected && silRes.spanFrac > 0.65 && silRes.knownDistMm === 100,
      `Silver ruler 10 px from top with fair hand 6 px below keeps full span (spanFrac=${silRes.spanFrac?.toFixed(2)}, dist=${silRes.knownDistMm})`,
    );
  }
}

// ---------------------------------------------------------------------------
// 9. Left Hand Auto-Detection & Non-Zero Baseline Angle Trim Tests
// ---------------------------------------------------------------------------
{
  const W = 900;
  const Himg = 720;
  const rgba = new Uint8ClampedArray(W * Himg * 4);
  const cardCorners = [
    { x: 220, y: 80 },
    { x: 648, y: 80 },
    { x: 648, y: 350 },
    { x: 220, y: 350 },
  ];
  const cardMm = [
    { x: 0, y: 0 },
    { x: CARD.WIDTH_MM, y: 0 },
    { x: CARD.WIDTH_MM, y: CARD.HEIGHT_MM },
    { x: 0, y: CARD.HEIGHT_MM },
  ];
  const Htrue = computeHomography(cardCorners, cardMm);

  // Left hand: Pinky -> Ring -> Middle -> Index from left to right
  const trueOffsets = { pinky: -20.5, ring: -5.0, middle: 0.0, index: -7.5 };
  const trueWidths = { pinky: 15.5, ring: 18.0, middle: 19.5, index: 18.5 };
  const startX = 7.0;
  const midTopY = CARD.HEIGHT_MM + 4.0;
  const fSpecs = [
    { x0: startX, w: trueWidths.pinky, topY: midTopY - trueOffsets.pinky },
    { x0: startX + trueWidths.pinky, w: trueWidths.ring, topY: midTopY - trueOffsets.ring },
    { x0: startX + trueWidths.pinky + trueWidths.ring, w: trueWidths.middle, topY: midTopY - trueOffsets.middle },
    {
      x0: startX + trueWidths.pinky + trueWidths.ring + trueWidths.middle,
      w: trueWidths.index,
      topY: midTopY - trueOffsets.index,
    },
  ];
  const lastF = fSpecs[3];

  for (let y = 0; y < Himg; y++) {
    for (let x = 0; x < W; x++) {
      const mm = projectPoint(Htrue, x, y);
      let r = 56;
      let g = 40;
      let b = 30;
      if (mm.x >= 0 && mm.x <= CARD.WIDTH_MM && mm.y >= 0 && mm.y <= CARD.HEIGHT_MM) {
        r = 222; g = 230; b = 238;
      }
      let inHand = false;
      let shade = 1.0;
      for (let fi = 0; fi < 4; fi++) {
        const f = fSpecs[fi];
        if (mm.x >= f.x0 && mm.x <= f.x0 + f.w) {
          const halfW = f.w * 0.5;
          const nx = (mm.x - (f.x0 + halfW)) / halfW;
          const archR = Math.min(halfW * 0.9, 8.0);
          const archY = f.topY + archR - archR * Math.sqrt(Math.max(0, 1 - nx * nx));
          if (mm.y >= archY && mm.y <= 185) {
            inHand = true;
            shade = 1.0 - 0.14 * nx * nx;
            if (fi < 3 && mm.x > f.x0 + f.w - 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
            if (fi > 0 && mm.x < f.x0 + 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
          }
        }
      }
      if (!inHand && mm.x >= startX - 2 && mm.x <= lastF.x0 + lastF.w + 2 && mm.y >= midTopY + 34 && mm.y <= 185) {
        inHand = true;
        shade = 0.96;
      }
      if (inHand) {
        r = 224 * shade; g = 178 * shade; b = 148 * shade;
      }
      const idx = (y * W + x) * 4;
      rgba[idx] = r; rgba[idx + 1] = g; rgba[idx + 2] = b; rgba[idx + 3] = 255;
    }
  }

  const calib = buildCardCalibration(cardCorners, W, Himg, 26);
  const fRes = detectFingers(rgba, W, Himg, calib, { handPreference: 'auto', fingerHeightMm: 0 });
  assert(fRes.detected && fRes.hand === 'left', `Auto-detected Left Hand (got detected=${fRes.detected}, hand=${fRes.hand})`);
  assertClose(fRes.metrics.offsetsFromMiddleMm.pinky, trueOffsets.pinky, 1.5, 'Left hand pinky offset mm');
  assertClose(fRes.metrics.offsetsFromMiddleMm.index, trueOffsets.index, 1.5, 'Left hand index offset mm');

  // Non-zero baselineAngleDeg invariant: 4 collinear peaks tilted at +5 deg should read 0.0 mm when trimmed by +5 deg
  const tiltCalib = buildRulerCalibration({ x: 100, y: 200 }, { x: 1100, y: 200 }, 100, 1200, 900, 26);
  const slope = Math.tan((5 * Math.PI) / 180);
  const mkTilted = (id, mmX) => {
    const mmY = 70 + (mmX - 40) * slope;
    return {
      id,
      imgPeak: projectPoint(tiltCalib.Hinv, mmX, mmY),
      imgLeft: projectPoint(tiltCalib.Hinv, mmX - 9, mmY),
      imgRight: projectPoint(tiltCalib.Hinv, mmX + 9, mmY),
    };
  };
  const tiltedFingers = {
    index: mkTilted('index', 20),
    middle: mkTilted('middle', 40),
    ring: mkTilted('ring', 60),
    pinky: mkTilted('pinky', 80),
  };
  const mTrimmed = computeFingerMetrics(tiltedFingers, tiltCalib, 0, 5.0);
  for (const id of ['index', 'middle', 'ring', 'pinky']) {
    assertClose(mTrimmed.offsetsFromMiddleMm[id], 0.0, 1e-4, `Baseline trim +5 deg zeros ${id} offset`);
  }
}

// ---------------------------------------------------------------------------
// 10. Exporter Edge-Case & Unit-Formatting Regression Tests
// ---------------------------------------------------------------------------
{
  // Millimeter formatting epsilon: small offsets stay visible, tiny sub-0.05 mm values zero cleanly
  assert(formatVal(0.8, true) === '+0.8 mm', `formatVal(0.8, true) got ${formatVal(0.8, true)}`);
  assert(formatVal(-0.8, true) === '-0.8 mm', `formatVal(-0.8, true) got ${formatVal(-0.8, true)}`);
  assert(formatVal(0.02, true) === '0.0 mm', `formatVal(0.02, true) got ${formatVal(0.02, true)}`);

  // Multi-shot with shotCount=2, usedCount=1, repeatabilityMm=null must NOT crash exporters
  const oneGoodOneBad = combineShotMetrics([
    {
      id: 'good',
      hand: 'right',
      qualityReport: { estimatedErrorMm: 0.8, grade: 'great', gradeLabel: 'Great' },
      metrics: {
        projected: {},
        offsetsFromMiddleMm: { index: -7.0, middle: 0, ring: -5.0, pinky: -20.0 },
        offsetsFromLongestMm: { index: -7.0, middle: 0, ring: -5.0, pinky: -20.0 },
        widthsMm: { index: 19, middle: 21, ring: 19, pinky: 16 },
        centerSpacingMm: { indexToMiddle: 20, middleToRing: 20, ringToPinky: 18 },
        totalSpanMm: 75,
        cameraHeightMm: 300,
        fingerHeightMm: 16,
        baselineAngleDeg: 0,
        parallaxPct: -5.3,
      },
    },
    {
      id: 'bad',
      hand: 'right',
      qualityReport: { estimatedErrorMm: 5.0, grade: 'poor', gradeLabel: 'Low Confidence', unreliable: true },
      metrics: {
        projected: {},
        offsetsFromMiddleMm: { index: -1, middle: 0, ring: 8, pinky: -5 },
        offsetsFromLongestMm: { index: -9, middle: -8, ring: 0, pinky: -13 },
        widthsMm: { index: 19, middle: 21, ring: 19, pinky: 16 },
        centerSpacingMm: { indexToMiddle: 20, middleToRing: 20, ringToPinky: 18 },
        totalSpanMm: 75,
        cameraHeightMm: 300,
        fingerHeightMm: 16,
        baselineAngleDeg: 0,
        parallaxPct: -5.3,
      },
    },
  ]);
  assert(
    oneGoodOneBad.multiShot.shotCount === 2 &&
      oneGoodOneBad.multiShot.usedCount === 1 &&
      oneGoodOneBad.multiShot.repeatabilityMm === null,
    '1 good + 1 bad shot yields shotCount=2, usedCount=1, repeatabilityMm=null',
  );
  const txtNullRep = formatSpecText(oneGoodOneBad, 'right');
  const scadNullRep = formatOpenScad(oneGoodOneBad, 'right');
  assert(
    txtNullRep.includes('1/2 photos') && !txtNullRep.includes('null') && !txtNullRep.includes('NaN'),
    'formatSpecText handles null repeatabilityMm cleanly',
  );
  assert(
    scadNullRep.includes('1/2 photos') && !scadNullRep.includes('null') && !scadNullRep.includes('NaN'),
    'formatOpenScad handles null repeatabilityMm cleanly',
  );

  // Finger longer than Middle (Ring = +2.5 mm): OpenSCAD must reference longest finger, stepping Middle down by 2.5 mm
  const ringLongestMetrics = {
    offsetsFromMiddleMm: { index: -5.0, middle: 0.0, ring: 2.5, pinky: -16.0 },
    offsetsFromLongestMm: { index: -7.5, middle: -2.5, ring: 0.0, pinky: -18.5 },
    widthsMm: { index: 19, middle: 21, ring: 20, pinky: 16 },
    centerSpacingMm: { indexToMiddle: 20, middleToRing: 20.5, ringToPinky: 18 },
    totalSpanMm: 76,
    cameraHeightMm: 300,
    fingerHeightMm: 16,
    parallaxPct: -5.3,
  };
  const scadRingLong = formatOpenScad(ringLongestMetrics, 'right');
  assert(
    scadRingLong.includes('finger_drops  = [7.5, 2.5, 0, 18.5];'),
    `formatOpenScad uses offsetsFromLongestMm when Ring > Middle (got ${scadRingLong.match(/finger_drops.*/)?.[0]})`,
  );
}

// ---------------------------------------------------------------------------
// 11. Split Manual-Edit Flags in evaluatePhotoQuality
// ---------------------------------------------------------------------------
{
  const flatCalib = { mode: 'card', pxPerMmApprox: 5.0, cameraHeightMm: 300, skewRatio: 1.04, refWidthMm: 85.6 };
  const goodMetrics = {
    offsetsFromMiddleMm: { index: -8.0, middle: 0, ring: -5.0, pinky: -20.0 },
    widthsMm: { index: 19, middle: 20, ring: 19, pinky: 16 },
    totalSpanMm: 74,
    fingerHeightMm: 16,
    projected: { middle: { peak: { x: 42, y: 66 }, distFromRefMm: 12 } },
  };

  // Dragging fingers must NOT clear a failed card calibration
  const qNoCardFingersDragged = evaluatePhotoQuality({
    calibration: flatCalib,
    metrics: goodMetrics,
    cardInfo: { detected: false, confidence: 0.1 },
    fingerInfo: { detected: true, labContrast: 30, handCreaseAngleDeg: 0 },
    calibrationManuallyEdited: false,
    fingersManuallyEdited: true,
  });
  assert(qNoCardFingersDragged.unreliable, 'Dragging fingers alone does not clear failed card detection');

  // Dragging card corners DOES clear failed card detection when fingers were detected
  const qNoCardCornersDragged = evaluatePhotoQuality({
    calibration: flatCalib,
    metrics: goodMetrics,
    cardInfo: { detected: false, confidence: 0.1 },
    fingerInfo: { detected: true, labContrast: 30, handCreaseAngleDeg: 0 },
    calibrationManuallyEdited: true,
    fingersManuallyEdited: false,
  });
  assert(!qNoCardCornersDragged.unreliable, 'Dragging card corners clears failed card detection when fingers detected');

  // Dragging card corners must NOT clear undetected fingers
  const qNoFingersCornersDragged = evaluatePhotoQuality({
    calibration: flatCalib,
    metrics: goodMetrics,
    cardInfo: { detected: true, confidence: 0.95, aspectErrorPct: 2, edgeSharpness: 80 },
    fingerInfo: { detected: false, labContrast: 6, handCreaseAngleDeg: 0 },
    calibrationManuallyEdited: true,
    fingersManuallyEdited: false,
  });
  assert(qNoFingersCornersDragged.unreliable, 'Dragging card corners alone does not clear undetected fingers');

  // Dragging fingers DOES clear undetected fingers when card was detected
  const qNoFingersDragged = evaluatePhotoQuality({
    calibration: flatCalib,
    metrics: goodMetrics,
    cardInfo: { detected: true, confidence: 0.95, aspectErrorPct: 2, edgeSharpness: 80 },
    fingerInfo: { detected: false, labContrast: 6, handCreaseAngleDeg: 0 },
    calibrationManuallyEdited: false,
    fingersManuallyEdited: true,
  });
  assert(!qNoFingersDragged.unreliable, 'Dragging fingers clears undetected fingers when card detected');
}

// ---------------------------------------------------------------------------
// 12. End-to-End Wide Ruler (200 mm) + Hand Pipeline, Ruler Quality & Striped-Card Disambiguation
// ---------------------------------------------------------------------------
{
  // 12a. Wide 200 mm ruler with hand positioned around x_mm in [115, 190] (past old 132 mm ROI cap!)
  const W = 1100;
  const Himg = 760;
  const rgba = new Uint8ClampedArray(W * Himg * 4);
  const pA = { x: 50, y: 220 };
  const pB = { x: 1050, y: 220 }; // 1000 px = 200 mm -> 5 px/mm
  const calib = buildRulerCalibration(pA, pB, 200, W, Himg, 26);
  const trueOff = { index: -7.5, middle: 0.0, ring: -5.0, pinky: -20.5 };
  const trueWid = { index: 18.5, middle: 19.5, ring: 18.0, pinky: 15.5 };
  const handStartX = 116.0; // Entirely beyond 116..187.5 mm!
  const midTopY = CARD.HEIGHT_MM + 5.0;
  const fSpecs = [
    { x0: handStartX, w: trueWid.index, topY: midTopY - trueOff.index },
    { x0: handStartX + trueWid.index, w: trueWid.middle, topY: midTopY - trueOff.middle },
    { x0: handStartX + trueWid.index + trueWid.middle, w: trueWid.ring, topY: midTopY - trueOff.ring },
    { x0: handStartX + trueWid.index + trueWid.middle + trueWid.ring, w: trueWid.pinky, topY: midTopY - trueOff.pinky },
  ];
  const lastF = fSpecs[3];

  for (let y = 0; y < Himg; y++) {
    for (let x = 0; x < W; x++) {
      const mm = projectPoint(calib.H, x, y);
      let r = 58, g = 42, b = 32;
      if (x >= 50 && x <= 1050 && y >= 135 && y <= 220) {
        r = 228; g = 231; b = 236;
      }
      let inHand = false;
      let shade = 1.0;
      for (let fi = 0; fi < 4; fi++) {
        const f = fSpecs[fi];
        if (mm.x >= f.x0 && mm.x <= f.x0 + f.w) {
          const halfW = f.w * 0.5;
          const nx = (mm.x - (f.x0 + halfW)) / halfW;
          const archR = Math.min(halfW * 0.9, 8.0);
          const archY = f.topY + archR - archR * Math.sqrt(Math.max(0, 1 - nx * nx));
          if (mm.y >= archY && mm.y <= 185) {
            inHand = true;
            shade = 1.0 - 0.14 * nx * nx;
            if (fi < 3 && mm.x > f.x0 + f.w - 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
            if (fi > 0 && mm.x < f.x0 + 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
          }
        }
      }
      if (!inHand && mm.x >= handStartX - 2 && mm.x <= lastF.x0 + lastF.w + 2 && mm.y >= midTopY + 34 && mm.y <= 185) {
        inHand = true;
        shade = 0.96;
      }
      if (inHand) {
        r = 224 * shade; g = 178 * shade; b = 148 * shade;
      }
      const idx = (y * W + x) * 4;
      rgba[idx] = r; rgba[idx + 1] = g; rgba[idx + 2] = b; rgba[idx + 3] = 255;
    }
  }

  const fRes = detectFingers(rgba, W, Himg, calib, { handPreference: 'auto', fingerHeightMm: 0 });
  assert(fRes.detected && fRes.hand === 'right', 'Wide 200 mm ruler ROI detects hand positioned at x=116..188 mm');
  assertClose(fRes.metrics.offsetsFromMiddleMm.index, trueOff.index, 1.5, 'Wide ruler index offset');
  assertClose(fRes.metrics.offsetsFromMiddleMm.pinky, trueOff.pinky, 1.5, 'Wide ruler pinky offset');

  // 12a-ii. 300 mm and 400 mm rulers (exercising physical-mm bg margins & pxPerMm < 5 scaling) with hand near 0 mm
  for (const rulerMm of [300, 400]) {
    const rw = 1200;
    const rh = 720;
    const rRgba = new Uint8ClampedArray(rw * rh * 4);
    const rCalib = buildRulerCalibration({ x: 80, y: 200 }, { x: 1120, y: 200 }, rulerMm, rw, rh, 26);
    const startX0 = 10.0;
    const specs = [
      { x0: startX0, w: trueWid.index, topY: midTopY - trueOff.index },
      { x0: startX0 + trueWid.index, w: trueWid.middle, topY: midTopY - trueOff.middle },
      { x0: startX0 + trueWid.index + trueWid.middle, w: trueWid.ring, topY: midTopY - trueOff.ring },
      { x0: startX0 + trueWid.index + trueWid.middle + trueWid.ring, w: trueWid.pinky, topY: midTopY - trueOff.pinky },
    ];
    const lastS = specs[3];
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        const mm = projectPoint(rCalib.H, x, y);
        let r = 56, g = 40, b = 30;
        if (x >= 80 && x <= 1120 && y >= 135 && y <= 200) {
          r = 228; g = 231; b = 236;
        }
        let inHand = false;
        let shade = 1.0;
        for (let fi = 0; fi < 4; fi++) {
          const f = specs[fi];
          if (mm.x >= f.x0 && mm.x <= f.x0 + f.w) {
            const halfW = f.w * 0.5;
            const nx = (mm.x - (f.x0 + halfW)) / halfW;
            const archR = Math.min(halfW * 0.9, 8.0);
            const archY = f.topY + archR - archR * Math.sqrt(Math.max(0, 1 - nx * nx));
            if (mm.y >= archY && mm.y <= 185) {
              inHand = true;
              shade = 1.0 - 0.14 * nx * nx;
              if (fi < 3 && mm.x > f.x0 + f.w - 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
              if (fi > 0 && mm.x < f.x0 + 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
            }
          }
        }
        if (!inHand && mm.x >= startX0 - 2 && mm.x <= lastS.x0 + lastS.w + 2 && mm.y >= midTopY + 34 && mm.y <= 185) {
          inHand = true;
          shade = 0.96;
        }
        if (inHand) {
          r = 224 * shade; g = 178 * shade; b = 148 * shade;
        }
        const idx = (y * rw + x) * 4;
        rRgba[idx] = r; rRgba[idx + 1] = g; rRgba[idx + 2] = b; rRgba[idx + 3] = 255;
      }
    }
    const rFingers = detectFingers(rRgba, rw, rh, rCalib, { handPreference: 'auto', fingerHeightMm: 0 });
    assert(
      rFingers.detected && rFingers.hand === 'right' && rFingers.labContrast > 20,
      `${rulerMm} mm ruler detects hand near 0 mm with strong Lab contrast (detected=${rFingers.detected}, contrast=${rFingers.labContrast?.toFixed(1)})`,
    );
    assertClose(rFingers.metrics.offsetsFromMiddleMm.pinky, trueOff.pinky, 1.8, `${rulerMm} mm ruler pinky offset`);
  }

  // 12a-iii. White-paper edge-to-edge wide rulers (200/300/400 mm, hand at 0 mm & far right end)
  // and tightly-framed card (85% of image width) on white paper (padded outer margins out of bounds!)
  for (const cfg of [
    { label: '200 mm edge-to-edge white paper (hand x=0)', rulerMm: 200, startX0: 0.0 },
    { label: '300 mm edge-to-edge white paper (hand x=220)', rulerMm: 300, startX0: 220.0 },
    { label: '400 mm edge-to-edge white paper (hand x=0)', rulerMm: 400, startX0: 0.0 },
  ]) {
    const rw = 1200;
    const rh = 720;
    const wRgba = new Uint8ClampedArray(rw * rh * 4);
    const wCalib = buildRulerCalibration({ x: 15, y: 200 }, { x: 1185, y: 200 }, cfg.rulerMm, rw, rh, 26);
    const specs = [
      { x0: cfg.startX0, w: trueWid.index, topY: midTopY - trueOff.index },
      { x0: cfg.startX0 + trueWid.index, w: trueWid.middle, topY: midTopY - trueOff.middle },
      { x0: cfg.startX0 + trueWid.index + trueWid.middle, w: trueWid.ring, topY: midTopY - trueOff.ring },
      { x0: cfg.startX0 + trueWid.index + trueWid.middle + trueWid.ring, w: trueWid.pinky, topY: midTopY - trueOff.pinky },
    ];
    const lastS = specs[3];
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        const mm = projectPoint(wCalib.H, x, y);
        let r = 242, g = 240, b = 236; // Crisp white paper background
        if (x >= 15 && x <= 1185 && y >= 135 && y <= 200) {
          r = 42; g = 46; b = 52; // Dark anodized ruler
        }
        let inHand = false;
        let shade = 1.0;
        for (let fi = 0; fi < 4; fi++) {
          const f = specs[fi];
          if (mm.x >= f.x0 && mm.x <= f.x0 + f.w) {
            const halfW = f.w * 0.5;
            const nx = (mm.x - (f.x0 + halfW)) / halfW;
            const archR = Math.min(halfW * 0.9, 8.0);
            const archY = f.topY + archR - archR * Math.sqrt(Math.max(0, 1 - nx * nx));
            if (mm.y >= archY && mm.y <= 185) {
              inHand = true;
              shade = 1.0 - 0.14 * nx * nx;
              if (fi < 3 && mm.x > f.x0 + f.w - 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
              if (fi > 0 && mm.x < f.x0 + 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
            }
          }
        }
        if (!inHand && mm.x >= cfg.startX0 - 2 && mm.x <= lastS.x0 + lastS.w + 2 && mm.y >= midTopY + 34 && mm.y <= 185) {
          inHand = true;
          shade = 0.96;
        }
        if (inHand) {
          r = 212 * shade; g = 160 * shade; b = 128 * shade;
        }
        const idx = (y * rw + x) * 4;
        wRgba[idx] = r; wRgba[idx + 1] = g; wRgba[idx + 2] = b; wRgba[idx + 3] = 255;
      }
    }
    const wf = detectFingers(wRgba, rw, rh, wCalib, { handPreference: 'auto', fingerHeightMm: 0 });
    assert(
      wf.detected && wf.hand === 'right' && wf.labContrast > 18,
      `${cfg.label} detected cleanly on white paper (detected=${wf.detected}, contrast=${wf.labContrast?.toFixed(1)})`,
    );
    assertClose(wf.metrics.offsetsFromMiddleMm.pinky, trueOff.pinky, 1.8, `${cfg.label} pinky offset`);
  }

  // Tightly-framed ID-1 card (86% of photo width) on white paper
  {
    const tw = 900;
    const th = 900;
    const tRgba = new Uint8ClampedArray(tw * th * 4);
    const cardWpx = tw * 0.86;
    const cardHpx = cardWpx / CARD.ASPECT_RATIO;
    const cx0 = (tw - cardWpx) * 0.5;
    const cy0 = 40;
    const tCalib = buildCardCalibration(
      [
        { x: cx0, y: cy0 },
        { x: cx0 + cardWpx, y: cy0 },
        { x: cx0 + cardWpx, y: cy0 + cardHpx },
        { x: cx0, y: cy0 + cardHpx },
      ],
      tw,
      th,
      26,
    );
    const startX0 = 7.0;
    const specs = [
      { x0: startX0, w: trueWid.index, topY: midTopY - trueOff.index },
      { x0: startX0 + trueWid.index, w: trueWid.middle, topY: midTopY - trueOff.middle },
      { x0: startX0 + trueWid.index + trueWid.middle, w: trueWid.ring, topY: midTopY - trueOff.ring },
      { x0: startX0 + trueWid.index + trueWid.middle + trueWid.ring, w: trueWid.pinky, topY: midTopY - trueOff.pinky },
    ];
    const lastS = specs[3];
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        const mm = projectPoint(tCalib.H, x, y);
        let r = 242, g = 240, b = 236;
        if (mm.x >= 0 && mm.x <= CARD.WIDTH_MM && mm.y >= 0 && mm.y <= CARD.HEIGHT_MM) {
          r = 40; g = 55; b = 78;
        }
        let inHand = false;
        let shade = 1.0;
        for (let fi = 0; fi < 4; fi++) {
          const f = specs[fi];
          if (mm.x >= f.x0 && mm.x <= f.x0 + f.w) {
            const halfW = f.w * 0.5;
            const nx = (mm.x - (f.x0 + halfW)) / halfW;
            const archR = Math.min(halfW * 0.9, 8.0);
            const archY = f.topY + archR - archR * Math.sqrt(Math.max(0, 1 - nx * nx));
            if (mm.y >= archY && mm.y <= 185) {
              inHand = true;
              shade = 1.0 - 0.14 * nx * nx;
              if (fi < 3 && mm.x > f.x0 + f.w - 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
              if (fi > 0 && mm.x < f.x0 + 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
            }
          }
        }
        if (!inHand && mm.x >= startX0 - 2 && mm.x <= lastS.x0 + lastS.w + 2 && mm.y >= midTopY + 34 && mm.y <= 185) {
          inHand = true;
          shade = 0.96;
        }
        if (inHand) {
          r = 212 * shade; g = 160 * shade; b = 128 * shade;
        }
        const idx = (y * tw + x) * 4;
        tRgba[idx] = r; tRgba[idx + 1] = g; tRgba[idx + 2] = b; tRgba[idx + 3] = 255;
      }
    }
    const tf = detectFingers(tRgba, tw, th, tCalib, { handPreference: 'auto', fingerHeightMm: 0 });
    assert(
      tf.detected && tf.hand === 'right' && tf.labContrast > 18,
      `Tightly-framed 86%-width card on white paper detects hand cleanly (detected=${tf.detected}, contrast=${tf.labContrast?.toFixed(1)})`,
    );
    assertClose(tf.metrics.offsetsFromMiddleMm.pinky, trueOff.pinky, 1.8, 'Tightly-framed white-paper card pinky offset');
  }

  // 12a-iv. Low-gap (2 mm) edge-to-edge 200 mm ruler on light wood & white paper,
  // tilted 90%-width tight card, and normal card on white paper with outer-margin thumb contamination
  for (const bgCfg of [
    { label: '200 mm edge-to-edge light wood (gap=2 mm, hand x=0)', bg: [214, 192, 156], skin: [188, 128, 96] },
    { label: '200 mm edge-to-edge white paper (gap=2 mm, hand x=0)', bg: [242, 240, 236], skin: [204, 152, 120] },
  ]) {
    const rw = 1200;
    const rh = 720;
    const rgba2 = new Uint8ClampedArray(rw * rh * 4);
    const c2 = buildRulerCalibration({ x: 15, y: 200 }, { x: 1185, y: 200 }, 200, rw, rh, 26);
    const lowTopY = CARD.HEIGHT_MM + 2.0;
    const specs2 = [
      { x0: 0, w: trueWid.index, topY: lowTopY - trueOff.index },
      { x0: trueWid.index, w: trueWid.middle, topY: lowTopY - trueOff.middle },
      { x0: trueWid.index + trueWid.middle, w: trueWid.ring, topY: lowTopY - trueOff.ring },
      { x0: trueWid.index + trueWid.middle + trueWid.ring, w: trueWid.pinky, topY: lowTopY - trueOff.pinky },
    ];
    const last2 = specs2[3];
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        const mm = projectPoint(c2.H, x, y);
        let [r, g, b] = bgCfg.bg;
        if (x >= 15 && x <= 1185 && y >= 135 && y <= 200) {
          r = 42; g = 46; b = 52;
        }
        let inHand = false;
        let shade = 1.0;
        for (let fi = 0; fi < 4; fi++) {
          const f = specs2[fi];
          if (mm.x >= f.x0 && mm.x <= f.x0 + f.w) {
            const halfW = f.w * 0.5;
            const nx = (mm.x - (f.x0 + halfW)) / halfW;
            const archR = Math.min(halfW * 0.9, 8.0);
            const archY = f.topY + archR - archR * Math.sqrt(Math.max(0, 1 - nx * nx));
            if (mm.y >= archY && mm.y <= 185) {
              inHand = true;
              shade = 1.0 - 0.14 * nx * nx;
              if (fi < 3 && mm.x > f.x0 + f.w - 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
              if (fi > 0 && mm.x < f.x0 + 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
            }
          }
        }
        if (!inHand && mm.x >= 0 && mm.x <= last2.x0 + last2.w + 2 && mm.y >= lowTopY + 34 && mm.y <= 185) {
          inHand = true;
          shade = 0.96;
        }
        if (inHand) {
          r = bgCfg.skin[0] * shade; g = bgCfg.skin[1] * shade; b = bgCfg.skin[2] * shade;
        }
        const idx = (y * rw + x) * 4;
        rgba2[idx] = r; rgba2[idx + 1] = g; rgba2[idx + 2] = b; rgba2[idx + 3] = 255;
      }
    }
    const f2 = detectFingers(rgba2, rw, rh, c2, { handPreference: 'auto', fingerHeightMm: 0 });
    assert(
      f2.detected && f2.hand === 'right' && f2.labContrast > 16,
      `${bgCfg.label} resists bg cluster hijacking (detected=${f2.detected}, contrast=${f2.labContrast?.toFixed(1)})`,
    );
    assertClose(f2.metrics.offsetsFromMiddleMm.pinky, trueOff.pinky, 1.8, `${bgCfg.label} pinky offset`);
  }

  // Normal 45%-width card on white paper where a thumb clips ~1-2% of the outer left bg margin
  {
    const nw = 1000;
    const nh = 800;
    const nRgba = new Uint8ClampedArray(nw * nh * 4);
    const cw = nw * 0.45;
    const ch = cw / CARD.ASPECT_RATIO;
    const x0 = (nw - cw) * 0.5;
    const y0 = 60;
    const nCalib = buildCardCalibration(
      [
        { x: x0, y: y0 },
        { x: x0 + cw, y: y0 },
        { x: x0 + cw, y: y0 + ch },
        { x: x0, y: y0 + ch },
      ],
      nw,
      nh,
      26,
    );
    const startX0 = 7.0;
    const specsN = [
      { x0: startX0, w: trueWid.index, topY: midTopY - trueOff.index },
      { x0: startX0 + trueWid.index, w: trueWid.middle, topY: midTopY - trueOff.middle },
      { x0: startX0 + trueWid.index + trueWid.middle, w: trueWid.ring, topY: midTopY - trueOff.ring },
      { x0: startX0 + trueWid.index + trueWid.middle + trueWid.ring, w: trueWid.pinky, topY: midTopY - trueOff.pinky },
    ];
    const lastN = specsN[3];
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        const mm = projectPoint(nCalib.H, x, y);
        let r = 242, g = 240, b = 236;
        if (mm.x >= 0 && mm.x <= CARD.WIDTH_MM && mm.y >= 0 && mm.y <= CARD.HEIGHT_MM) {
          r = 40; g = 55; b = 78;
        }
        let inHand = false;
        let shade = 1.0;
        for (let fi = 0; fi < 4; fi++) {
          const f = specsN[fi];
          if (mm.x >= f.x0 && mm.x <= f.x0 + f.w) {
            const halfW = f.w * 0.5;
            const nx = (mm.x - (f.x0 + halfW)) / halfW;
            const archR = Math.min(halfW * 0.9, 8.0);
            const archY = f.topY + archR - archR * Math.sqrt(Math.max(0, 1 - nx * nx));
            if (mm.y >= archY && mm.y <= 185) {
              inHand = true;
              shade = 1.0 - 0.14 * nx * nx;
              if (fi < 3 && mm.x > f.x0 + f.w - 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
              if (fi > 0 && mm.x < f.x0 + 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
            }
          }
        }
        if (!inHand && mm.x >= startX0 - 2 && mm.x <= lastN.x0 + lastN.w + 2 && mm.y >= midTopY + 34 && mm.y <= 185) {
          inHand = true;
          shade = 0.96;
        }
        // Thumb clipping the outer left background margin (x in [-16, -8], y in [refLine+35, refLine+46])
        if (!inHand && mm.x >= -16 && mm.x <= -8 && mm.y >= CARD.HEIGHT_MM + 35 && mm.y <= CARD.HEIGHT_MM + 46) {
          inHand = true;
          shade = 0.94;
        }
        if (inHand) {
          r = 204 * shade; g = 152 * shade; b = 120 * shade;
        }
        const idx = (y * nw + x) * 4;
        nRgba[idx] = r; nRgba[idx + 1] = g; nRgba[idx + 2] = b; nRgba[idx + 3] = 255;
      }
    }
    const fn = detectFingers(nRgba, nw, nh, nCalib, { handPreference: 'auto', fingerHeightMm: 0 });
    assert(
      fn.detected && fn.hand === 'right' && fn.labContrast > 18,
      `Outer-margin thumb on white paper does not hijack bg cluster (detected=${fn.detected}, contrast=${fn.labContrast?.toFixed(1)})`,
    );
  }

  // Tilted 88%/90%-width tight cards & 78%-width upright card with right-hand thumb in one-sided outer margin
  for (const tc of [
    { label: '88%-width card tilted -5 deg with thumb on white paper', widthFrac: 0.88, tiltDeg: -5, hasThumb: true },
    { label: '78%-width upright card with thumb on white paper', widthFrac: 0.78, tiltDeg: 0, hasThumb: true },
    { label: '90%-width card tilted +10 deg on white paper', widthFrac: 0.90, tiltDeg: 10, hasThumb: false },
  ]) {
    const cwImg = 900;
    const chImg = 960;
    const tRgba = new Uint8ClampedArray(cwImg * chImg * 4);
    const cardWpx = cwImg * tc.widthFrac;
    const cardHpx = cardWpx / CARD.ASPECT_RATIO;
    const rad = (tc.tiltDeg * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);
    const cx = cwImg * 0.5;
    const cy = 60 + cardHpx * 0.5;
    const rotCorner = (dx, dy) => ({
      x: cx + dx * cosA - dy * sinA,
      y: cy + dx * sinA + dy * cosA,
    });
    const tCalib = buildCardCalibration(
      [
        rotCorner(-cardWpx * 0.5, -cardHpx * 0.5),
        rotCorner(cardWpx * 0.5, -cardHpx * 0.5),
        rotCorner(cardWpx * 0.5, cardHpx * 0.5),
        rotCorner(-cardWpx * 0.5, cardHpx * 0.5),
      ],
      cwImg,
      chImg,
      26,
    );
    const startX0 = 7.0;
    const specsT = [
      { x0: startX0, w: trueWid.index, topY: midTopY - trueOff.index },
      { x0: startX0 + trueWid.index, w: trueWid.middle, topY: midTopY - trueOff.middle },
      { x0: startX0 + trueWid.index + trueWid.middle, w: trueWid.ring, topY: midTopY - trueOff.ring },
      { x0: startX0 + trueWid.index + trueWid.middle + trueWid.ring, w: trueWid.pinky, topY: midTopY - trueOff.pinky },
    ];
    const lastT = specsT[3];
    for (let y = 0; y < chImg; y++) {
      for (let x = 0; x < cwImg; x++) {
        const mm = projectPoint(tCalib.H, x, y);
        let r = 242, g = 240, b = 236;
        if (mm.x >= 0 && mm.x <= CARD.WIDTH_MM && mm.y >= 0 && mm.y <= CARD.HEIGHT_MM) {
          r = 40; g = 55; b = 78;
        }
        let inHand = false;
        let shade = 1.0;
        for (let fi = 0; fi < 4; fi++) {
          const f = specsT[fi];
          if (mm.x >= f.x0 && mm.x <= f.x0 + f.w) {
            const halfW = f.w * 0.5;
            const nx = (mm.x - (f.x0 + halfW)) / halfW;
            const archR = Math.min(halfW * 0.9, 8.0);
            const archY = f.topY + archR - archR * Math.sqrt(Math.max(0, 1 - nx * nx));
            if (mm.y >= archY && mm.y <= 185) {
              inHand = true;
              shade = 1.0 - 0.14 * nx * nx;
              if (fi < 3 && mm.x > f.x0 + f.w - 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
              if (fi > 0 && mm.x < f.x0 + 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
            }
          }
        }
        if (!inHand && mm.x >= startX0 - 2 && mm.x <= lastT.x0 + lastT.w + 2 && mm.y >= midTopY + 34 && mm.y <= 185) {
          inHand = true;
          shade = 0.96;
        }
        if (tc.hasThumb && !inHand && mm.x >= -24 && mm.x <= -6 && mm.y >= CARD.HEIGHT_MM + 24 && mm.y <= CARD.HEIGHT_MM + 48) {
          inHand = true;
          shade = 0.94;
        }
        if (inHand) {
          r = 204 * shade; g = 152 * shade; b = 120 * shade;
        }
        const idx = (y * cwImg + x) * 4;
        tRgba[idx] = r; tRgba[idx + 1] = g; tRgba[idx + 2] = b; tRgba[idx + 3] = 255;
      }
    }
    const ft = detectFingers(tRgba, cwImg, chImg, tCalib, { handPreference: 'auto', fingerHeightMm: 0 });
    assert(
      ft.detected && ft.hand === 'right' && ft.labContrast > 18,
      `${tc.label} detects cleanly without one-sided bg inversion (detected=${ft.detected}, contrast=${ft.labContrast?.toFixed(1)})`,
    );
    assertClose(ft.metrics.offsetsFromMiddleMm.pinky, trueOff.pinky, 1.8, `${tc.label} pinky offset`);
  }

  // 12a-v. Guided-camera 56%/60% cards, off-center left-hand card, and 45% card with larger relaxed thumb
  for (const gc of [
    { label: '56% guided-camera card on wood grain + R thumb', wFrac: 0.56, xShift: 0, hand: 'right', wood: true, thumb: [-24, -6, 24, 48] },
    { label: '60% centered card on wood grain + R thumb', wFrac: 0.60, xShift: 0, hand: 'right', wood: true, thumb: [-24, -6, 24, 48] },
    { label: '56% guided-camera card on white paper + R thumb', wFrac: 0.56, xShift: 0, hand: 'right', wood: false, thumb: [-24, -6, 24, 48] },
    { label: '45% off-center (-10%) card on wood grain + L thumb', wFrac: 0.45, xShift: -0.10, hand: 'left', wood: true, thumb: [94, 114, 24, 48] },
    { label: '45% centered card on white paper + large R thumb', wFrac: 0.45, xShift: 0, hand: 'right', wood: false, thumb: [-28, -8, 20, 48] },
  ]) {
    const gw = 900;
    const gh = 1200;
    const gRgba = new Uint8ClampedArray(gw * gh * 4);
    const cardWpx = gw * gc.wFrac;
    const cardHpx = cardWpx / CARD.ASPECT_RATIO;
    const cx0 = (gw - cardWpx) * 0.5 + gw * gc.xShift;
    const cy0 = 80;
    const gCalib = buildCardCalibration(
      [
        { x: cx0, y: cy0 },
        { x: cx0 + cardWpx, y: cy0 },
        { x: cx0 + cardWpx, y: cy0 + cardHpx },
        { x: cx0, y: cy0 + cardHpx },
      ],
      gw,
      gh,
      26,
    );
    const startX0 = 7.0;
    const ordered =
      gc.hand === 'right'
        ? [
            { w: trueWid.index, off: trueOff.index },
            { w: trueWid.middle, off: trueOff.middle },
            { w: trueWid.ring, off: trueOff.ring },
            { w: trueWid.pinky, off: trueOff.pinky },
          ]
        : [
            { w: trueWid.pinky, off: trueOff.pinky },
            { w: trueWid.ring, off: trueOff.ring },
            { w: trueWid.middle, off: trueOff.middle },
            { w: trueWid.index, off: trueOff.index },
          ];
    let curX = startX0;
    const specsG = ordered.map((o) => {
      const s = { x0: curX, w: o.w, topY: midTopY - o.off };
      curX += o.w;
      return s;
    });
    const lastG = specsG[3];
    for (let y = 0; y < gh; y++) {
      const wave = gc.wood ? Math.sin(y * 0.06) * 8 + Math.sin(y * 0.16) * 4 : 0;
      for (let x = 0; x < gw; x++) {
        const mm = projectPoint(gCalib.H, x, y);
        let r = gc.wood ? 68 + wave : 242;
        let g = gc.wood ? 46 + wave * 0.65 : 240;
        let b = gc.wood ? 32 + wave * 0.45 : 236;
        if (mm.x >= 0 && mm.x <= CARD.WIDTH_MM && mm.y >= 0 && mm.y <= CARD.HEIGHT_MM) {
          r = gc.wood ? 224 : 40;
          g = gc.wood ? 230 : 55;
          b = gc.wood ? 238 : 78;
        }
        let inHand = false;
        let shade = 1.0;
        for (let fi = 0; fi < 4; fi++) {
          const f = specsG[fi];
          if (mm.x >= f.x0 && mm.x <= f.x0 + f.w) {
            const halfW = f.w * 0.5;
            const nx = (mm.x - (f.x0 + halfW)) / halfW;
            const archR = Math.min(halfW * 0.9, 8.0);
            const archY = f.topY + archR - archR * Math.sqrt(Math.max(0, 1 - nx * nx));
            if (mm.y >= archY && mm.y <= 185) {
              inHand = true;
              shade = 1.0 - 0.14 * nx * nx;
              if (fi < 3 && mm.x > f.x0 + f.w - 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
              if (fi > 0 && mm.x < f.x0 + 1.4 && mm.y > f.topY + 4 && mm.y < f.topY + 32) shade *= 0.62;
            }
          }
        }
        if (!inHand && mm.x >= startX0 - 2 && mm.x <= lastG.x0 + lastG.w + 2 && mm.y >= midTopY + 34 && mm.y <= 185) {
          inHand = true;
          shade = 0.96;
        }
        const [tx0, tx1, ty0, ty1] = gc.thumb;
        if (!inHand && mm.x >= tx0 && mm.x <= tx1 && mm.y >= CARD.HEIGHT_MM + ty0 && mm.y <= CARD.HEIGHT_MM + ty1) {
          inHand = true;
          shade = 0.94;
        }
        if (inHand) {
          r = 210 * shade; g = 160 * shade; b = 128 * shade;
        }
        const idx = (y * gw + x) * 4;
        gRgba[idx] = Math.max(0, Math.min(255, r));
        gRgba[idx + 1] = Math.max(0, Math.min(255, g));
        gRgba[idx + 2] = Math.max(0, Math.min(255, b));
        gRgba[idx + 3] = 255;
      }
    }
    const fg = detectFingers(gRgba, gw, gh, gCalib, { handPreference: 'auto', fingerHeightMm: 0 });
    assert(
      fg.detected && fg.hand === gc.hand && fg.labContrast > 18,
      `${gc.label} detects right/left hand & contrast cleanly (detected=${fg.detected}, hand=${fg.hand}, contrast=${fg.labContrast?.toFixed(1)})`,
    );
    assertClose(fg.metrics.offsetsFromMiddleMm.pinky, trueOff.pinky, 1.8, `${gc.label} pinky offset`);
  }

  // 12b. Ruler-mode evaluatePhotoQuality diagnostics
  const qRulerGood = evaluatePhotoQuality({
    calibration: calib,
    metrics: fRes.metrics,
    rulerInfo: { edgeDetected: true, scaleDetected: true, tickLockRate: 0.9, foreshorteningPct: 2, edgeSharpness: 70 },
    fingerInfo: fRes,
    calibrationManuallyEdited: false,
    fingersManuallyEdited: false,
    hasExifFocal: true,
    baselineAngleDeg: 0,
  });
  assert(!qRulerGood.unreliable && (qRulerGood.grade === 'great' || qRulerGood.grade === 'good'), `Ruler-mode quality good/great (got ${qRulerGood.grade})`);

  const qRulerNoEdge = evaluatePhotoQuality({
    calibration: calib,
    metrics: fRes.metrics,
    rulerInfo: { edgeDetected: false, scaleDetected: false, tickLockRate: 0, foreshorteningPct: 0 },
    fingerInfo: fRes,
    calibrationManuallyEdited: false,
    fingersManuallyEdited: false,
  });
  assert(qRulerNoEdge.unreliable, 'Ruler-mode !edgeDetected flags unreliable');

  const qRulerManualOk = evaluatePhotoQuality({
    calibration: calib,
    metrics: fRes.metrics,
    rulerInfo: { edgeDetected: false, scaleDetected: false, tickLockRate: 0, foreshorteningPct: 0 },
    fingerInfo: fRes,
    calibrationManuallyEdited: true,
    fingersManuallyEdited: false,
  });
  assert(!qRulerManualOk.unreliable, 'Ruler-mode calibrationManuallyEdited clears !edgeDetected');

  const qRulerForeshortened = evaluatePhotoQuality({
    calibration: calib,
    metrics: fRes.metrics,
    rulerInfo: { edgeDetected: true, scaleDetected: true, tickLockRate: 0.7, foreshorteningPct: 18, edgeSharpness: 60 },
    fingerInfo: fRes,
    calibrationManuallyEdited: false,
    fingersManuallyEdited: false,
  });
  const tiltCheck = qRulerForeshortened.checks.find((c) => c.id === 'tilt');
  assert(
    tiltCheck?.status === 'bad' && qRulerForeshortened.estimatedErrorMm > qRulerGood.estimatedErrorMm,
    `Ruler-mode foreshorteningPct >= 16% flags bad tilt check & raises error (status=${tiltCheck?.status}, err=${qRulerForeshortened.estimatedErrorMm})`,
  );

  // 12c. Adversarial card with dark magnetic stripe + periodic barcode ticks must stay mode='card'
  const cW = 900;
  const cH = 700;
  const cardStripeRgba = new Uint8ClampedArray(cW * cH * 4);
  for (let y = 0; y < cH; y++) {
    for (let x = 0; x < cW; x++) {
      let r = 64, g = 48, b = 36;
      if (x >= 230 && x <= 658 && y >= 100 && y <= 370) {
        r = 225; g = 230; b = 236;
        // High-contrast dark magnetic stripe across full card width
        if (y >= 140 && y <= 195) {
          r = 24; g = 26; b = 30;
        }
        // Periodic barcode ticks near bottom edge of card
        if (y >= 315 && y <= 360 && x >= 260 && x <= 620 && Math.floor((x - 260) / 5) % 2 === 0) {
          r = 28; g = 30; b = 34;
        }
      }
      const idx = (y * cW + x) * 4;
      cardStripeRgba[idx] = r; cardStripeRgba[idx + 1] = g; cardStripeRgba[idx + 2] = b; cardStripeRgba[idx + 3] = 255;
    }
  }
  const stripedAuto = detectCalibrationAuto(cardStripeRgba, cW, cH, 100);
  assert(
    stripedAuto.mode === 'card' && stripedAuto.card.detected,
    `Striped/barcode ID-1 card stays mode='card' (got mode=${stripedAuto.mode}, cardDetected=${stripedAuto.card.detected})`,
  );
}

log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) {
  throw new Error(`${failed} CV test assertions failed`);
}
