import { DEFAULT_FINGER_HEIGHT_MM, FINGER_HEIGHT_MODEL } from '../config.js';
import {
  applyParallaxCorrection,
  computeParallaxFactor,
  projectPoint,
  projectPointSafe,
  warpRegionToMetric,
} from './homography.js';

/**
 * Pure-JS metric hand silhouette & 4-finger peak/valley detector.
 * Operates directly in rectified millimeter space (5 px/mm = 0.2 mm resolution),
 * using per-image CIE Lab background modeling + topological hand mask extraction +
 * combined silhouette-valley & inter-finger dark-crease dynamic programming.
 */

export const METRIC_ROI = {
  ORIGIN_X_MM: -32,
  WIDTH_MM: 150, // [-32, +118] mm (symmetric ~32 mm margin on both sides of 85.6 mm card)
  ORIGIN_Y_MM: 52, // Starts ~2 mm above card bottom edge (53.98 mm)
  HEIGHT_MM: 125, // [52, 177] mm
  PX_PER_MM: 5,
};

export function detectFingers(srcRgba, srcW, srcH, calibration, options = {}) {
  const {
    handPreference = 'auto', // 'auto' | 'right' | 'left'
    fingerHeightMm = null,
    baselineAngleDeg = 0,
  } = options;

  const originX = METRIC_ROI.ORIGIN_X_MM;
  const originY = METRIC_ROI.ORIGIN_Y_MM;
  const pxPerMm = METRIC_ROI.PX_PER_MM;
  const outW = Math.round(METRIC_ROI.WIDTH_MM * pxPerMm);
  const outH = Math.round(METRIC_ROI.HEIGHT_MM * pxPerMm);

  const warped = warpRegionToMetric(srcRgba, srcW, srcH, calibration.Hinv, originX, originY, outW, outH, pxPerMm);

  // Convert rectified ROI to CIE Lab and track valid in-bounds mask (alpha > 0)
  const valid = new Uint8Array(outW * outH);
  let maxValidV = 0;
  for (let v = 0; v < outH; v++) {
    const row = v * outW;
    for (let u = 0; u < outW; u++) {
      if (warped[(row + u) * 4 + 3] > 0) {
        valid[row + u] = 1;
        if (v > maxValidV) maxValidV = v;
      }
    }
  }
  const { L, a, b } = rgbToLabArrays(warped, outW * outH);

  // Build per-image table background model (2 Lab clusters to capture wood grain streaks)
  const bgClusters = estimateBackgroundClusters(L, a, b, valid, outW, outH, calibration.refLineYmm, originY, pxPerMm);

  // Build foreground hand color prototype from lower-central valid region
  const fgProto = estimateHandPrototype(L, a, b, valid, outW, outH, maxValidV, bgClusters, originX, pxPerMm);

  // Compute foreground score map & segment hand touching the actual bottom photo border
  const mask = segmentHandMask(
    L,
    a,
    b,
    valid,
    outW,
    outH,
    bgClusters,
    fgProto,
    calibration.refLineYmm,
    originY,
    pxPerMm,
  );

  // Extract upper silhouette y_top(u) in pixels using signed background->skin transition
  // (avoids snapping onto dark cast-shadow halos sitting 1-2 mm above the knuckles!)
  const yTopPx = extractUpperSilhouette(
    mask,
    L,
    a,
    b,
    outW,
    outH,
    bgClusters,
    fgProto,
    calibration.refLineYmm,
    originY,
    pxPerMm,
  );

  // Find active 4-finger horizontal span (automatically drops low/sideways thumb)
  const span = isolateFourFingerSpan(yTopPx, outW, outH, pxPerMm);
  if (!span) {
    return buildFallbackFingers(calibration, handPreference, fingerHeightMm, baselineAngleDeg);
  }

  // Compute inter-finger dark crease signal + silhouette curvature
  const valleys = findThreeFingerValleys(yTopPx, L, outW, outH, span.leftU, span.rightU, pxPerMm);

  const bands = [
    { leftU: span.leftU, rightU: valleys[0] },
    { leftU: valleys[0], rightU: valleys[1] },
    { leftU: valleys[1], rightU: valleys[2] },
    { leftU: valleys[2], rightU: span.rightU },
  ];

  // Extract peak (highest point closest to card) inside the central 52% of each band
  // so adjacent taller fingers (e.g. Ring next to Pinky) never pull a peak onto the side shoulder
  const rawFingers = bands.map((band, bandIdx) => {
    const bw = band.rightU - band.leftU;
    const bandMidU = 0.5 * (band.leftU + band.rightU);
    const pad = Math.max(3, Math.floor(bw * 0.24));
    let bestU = Math.round(bandMidU);
    let bestScore = Infinity;
    let bestV = outH;
    for (let u = band.leftU + pad; u <= band.rightU - pad; u++) {
      if (yTopPx[u] > 0) {
        // Gentle center tie-breaker (0.25 px penalty at band edges) keeps flat crests centered
        const centerBias = (Math.abs(u - bandMidU) / Math.max(1, bw)) * 0.6;
        const sc = yTopPx[u] + centerBias;
        if (sc < bestScore) {
          bestScore = sc;
          bestV = yTopPx[u];
          bestU = u;
        }
      }
    }
    if (bestV >= outH) bestV = Math.round((calibration.refLineYmm + 15 - originY) * pxPerMm);

    // Trim steeply sloping outer flanks on the leftmost & rightmost fingers so widths match actual pad width
    let leftU = band.leftU;
    let rightU = band.rightU;
    const flankDrop = 5.5 * pxPerMm;
    if (bandIdx === 0) {
      while (leftU < bestU - 4 && (yTopPx[leftU] <= 0 || yTopPx[leftU] > bestV + flankDrop)) leftU++;
    }
    if (bandIdx === 3) {
      while (rightU > bestU + 4 && (yTopPx[rightU] <= 0 || yTopPx[rightU] > bestV + flankDrop)) rightU--;
    }

    const mmPeak = {
      x: originX + bestU / pxPerMm,
      y: originY + bestV / pxPerMm,
    };
    const mmLeft = {
      x: originX + leftU / pxPerMm,
      y: mmPeak.y,
    };
    const mmRight = {
      x: originX + rightU / pxPerMm,
      y: mmPeak.y,
    };

    return {
      mmPeak,
      mmLeft,
      mmRight,
      imgPeak: projectPoint(calibration.Hinv, mmPeak.x, mmPeak.y),
      imgLeft: projectPoint(calibration.Hinv, mmLeft.x, mmLeft.y),
      imgRight: projectPoint(calibration.Hinv, mmRight.x, mmRight.y),
    };
  });

  // Determine hand side (pinky is further down = larger mmPeak.y than index)
  const detectedHand = rawFingers[3].mmPeak.y >= rawFingers[0].mmPeak.y ? 'right' : 'left';
  const hand = handPreference === 'auto' ? detectedHand : handPreference;

  const orderIds = hand === 'right' ? ['index', 'middle', 'ring', 'pinky'] : ['pinky', 'ring', 'middle', 'index'];

  const fingers = {};
  rawFingers.forEach((rf, idx) => {
    const id = orderIds[idx];
    fingers[id] = {
      id,
      imgPeak: rf.imgPeak,
      imgLeft: rf.imgLeft,
      imgRight: rf.imgRight,
    };
  });

  // Downsampled silhouette points in original image space for optional visualization
  const silhouetteImg = [];
  for (let u = span.leftU; u <= span.rightU; u += 4) {
    if (yTopPx[u] > 0 && yTopPx[u] < outH - 2) {
      silhouetteImg.push(projectPoint(calibration.Hinv, originX + u / pxPerMm, originY + yTopPx[u] / pxPerMm));
    }
  }

  // Compute Lab separation between hand prototype & table background (quality diagnostic)
  const labContrast = Math.sqrt(
    Math.min(
      labDistSq(fgProto[0], fgProto[1], fgProto[2], bgClusters[0][0], bgClusters[0][1], bgClusters[0][2]),
      labDistSq(fgProto[0], fgProto[1], fgProto[2], bgClusters[1][0], bgClusters[1][1], bgClusters[1][2]),
    ),
  );

  // Estimate angle of the 3 dark inter-finger creases relative to vertical (detects hand rotation vs card)
  const handCreaseAngleDeg = estimateFingerCreaseAngle(L, outW, outH, yTopPx, valleys, pxPerMm);

  const metrics = computeFingerMetrics(fingers, calibration, fingerHeightMm, baselineAngleDeg);

  return {
    detected: true,
    confidence: span.confidence,
    detectedHand,
    hand,
    fingers,
    metrics,
    silhouetteImg,
    labContrast,
    handCreaseAngleDeg,
  };
}

function estimateFingerCreaseAngle(L, w, h, yTop, valleys, pxPerMm) {
  const angles = [];
  const searchRad = Math.max(4, Math.round(3.5 * pxPerMm));

  for (const vu of valleys) {
    const y0 = yTop[vu];
    if (!y0 || y0 <= 0) continue;

    const topV0 = Math.round(y0 + 7 * pxPerMm);
    const topV1 = Math.round(y0 + 13 * pxPerMm);
    const botV0 = Math.round(y0 + 18 * pxPerMm);
    const botV1 = Math.round(y0 + 25 * pxPerMm);
    if (botV1 >= h - 2) continue;

    const findDarkestU = (vStart, vEnd, centerU) => {
      let bestU = centerU;
      let minL = Infinity;
      const u0 = Math.max(2, centerU - searchRad);
      const u1 = Math.min(w - 3, centerU + searchRad);
      for (let u = u0; u <= u1; u++) {
        let sum = 0;
        let cnt = 0;
        for (let v = vStart; v <= vEnd; v++) {
          sum += L[v * w + u];
          cnt++;
        }
        const avg = sum / cnt;
        if (avg < minL) {
          minL = avg;
          bestU = u;
        }
      }
      return bestU;
    };

    const uTop = findDarkestU(topV0, topV1, vu);
    const uBot = findDarkestU(botV0, botV1, uTop);
    const dy = 0.5 * (botV0 + botV1) - 0.5 * (topV0 + topV1);
    const dx = uTop - uBot; // Positive if fingers lean right at the top (clockwise tilt)
    const deg = (Math.atan2(dx, dy) * 180) / Math.PI;
    if (Math.abs(deg) <= 18) angles.push(deg);
  }

  if (!angles.length) return 0;
  angles.sort((a, b) => a - b);
  return angles[Math.floor(angles.length / 2)];
}

/**
 * Estimates curled half-crimp PIP knuckle Z-height (mm) dynamically from raw
 * table-plane 4-finger span and camera height using the closed-form solution to
 * `dz = SPAN_RATIO * rawSpanMm * (1 - dz / cameraHeightMm)`, clamped to [24, 42] mm.
 */
export function estimateCurledFingerHeightMm(rawSpanMm, cameraHeightMm) {
  if (!Number.isFinite(rawSpanMm) || rawSpanMm <= 0) {
    return DEFAULT_FINGER_HEIGHT_MM;
  }

  const rawEstimate = FINGER_HEIGHT_MODEL.SPAN_RATIO * rawSpanMm;
  const dz =
    Number.isFinite(cameraHeightMm) && cameraHeightMm > 0
      ? rawEstimate / (1 + rawEstimate / cameraHeightMm)
      : rawEstimate;

  const clamped = Math.max(FINGER_HEIGHT_MODEL.MIN_MM, Math.min(FINGER_HEIGHT_MODEL.MAX_MM, dz));
  return Math.round(clamped * 10) / 10;
}

/**
 * Computes exact metric measurements (vertical offsets relative to middle finger,
 * individual finger widths, center-to-center spacing, total 4-finger span)
 * from the 4 finger markers, applying uniform pinhole parallax compensation.
 * When `fingerHeightMm` is null/undefined, estimates Z-height dynamically from hand span.
 */
export function computeFingerMetrics(fingers, calibration, fingerHeightMm = null, baselineAngleDeg = 0) {
  const ids = ['index', 'middle', 'ring', 'pinky'];
  const projected = {};

  const refSign = calibration.refSign ?? 1;
  const projectMetric = (pt) => projectPointSafe(calibration.H, pt.x, pt.y, refSign) || { x: NaN, y: NaN };

  // Rotation into hand-aligned frame around the middle finger peak
  const midRaw = projectMetric(fingers.middle.imgPeak);
  const rad = (-baselineAngleDeg * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);

  const rawById = {};
  let rawSpanMm = 0;
  for (const id of ids) {
    const f = fingers[id];
    const rawPeak = projectMetric(f.imgPeak);
    const rawLeft = projectMetric(f.imgLeft);
    const rawRight = projectMetric(f.imgRight);
    rawById[id] = { rawPeak, rawLeft, rawRight };
    const dx = rawRight.x - rawLeft.x;
    const dy = rawRight.y - rawLeft.y;
    rawSpanMm += Math.abs(dx * cosR - dy * sinR);
  }

  const effectiveFingerHeightMm =
    typeof fingerHeightMm === 'number' && Number.isFinite(fingerHeightMm)
      ? fingerHeightMm
      : estimateCurledFingerHeightMm(rawSpanMm, calibration.cameraHeightMm);

  const midCorr = applyParallaxCorrection(
    midRaw,
    calibration.principalMm,
    calibration.cameraHeightMm,
    effectiveFingerHeightMm,
  );
  const rotateToHand = (pt) => {
    const dx = pt.x - midCorr.x;
    const dy = pt.y - midCorr.y;
    return {
      x: midCorr.x + dx * cosR - dy * sinR,
      y: midCorr.y + dx * sinR + dy * cosR,
    };
  };

  for (const id of ids) {
    const { rawPeak, rawLeft, rawRight } = rawById[id];

    const corrPeak = rotateToHand(
      applyParallaxCorrection(rawPeak, calibration.principalMm, calibration.cameraHeightMm, effectiveFingerHeightMm),
    );
    const corrLeft = rotateToHand(
      applyParallaxCorrection(rawLeft, calibration.principalMm, calibration.cameraHeightMm, effectiveFingerHeightMm),
    );
    const corrRight = rotateToHand(
      applyParallaxCorrection(rawRight, calibration.principalMm, calibration.cameraHeightMm, effectiveFingerHeightMm),
    );

    const widthMm = Math.abs(corrRight.x - corrLeft.x);
    const centerXMm = 0.5 * (corrLeft.x + corrRight.x);

    projected[id] = {
      id,
      rawPeak,
      peak: corrPeak,
      left: corrLeft,
      right: corrRight,
      widthMm,
      centerXMm,
      distFromRefMm: corrPeak.y - calibration.refLineYmm,
    };
  }

  // Reference Y = middle finger (standard climbing ergonomic edge convention: middle = 0.0 mm)
  const middleY = projected.middle.peak.y;

  const offsetsFromMiddleMm = {};
  const widthsMm = {};
  for (const id of ids) {
    // Negative means shorter / stepped back relative to middle finger
    offsetsFromMiddleMm[id] = -(projected[id].peak.y - middleY);
    widthsMm[id] = projected[id].widthMm;
  }

  const maxOffset = Math.max(
    offsetsFromMiddleMm.index,
    offsetsFromMiddleMm.middle,
    offsetsFromMiddleMm.ring,
    offsetsFromMiddleMm.pinky,
  );
  const offsetsFromLongestMm = {};
  for (const id of ids) {
    offsetsFromLongestMm[id] = offsetsFromMiddleMm[id] - maxOffset;
  }

  const centerSpacingMm = {
    indexToMiddle: Math.abs(projected.middle.centerXMm - projected.index.centerXMm),
    middleToRing: Math.abs(projected.ring.centerXMm - projected.middle.centerXMm),
    ringToPinky: Math.abs(projected.pinky.centerXMm - projected.ring.centerXMm),
  };

  const allXs = ids.flatMap((id) => [projected[id].left.x, projected[id].right.x]);
  const totalSpanMm = Math.max(...allXs) - Math.min(...allXs);

  const parallaxFactor = computeParallaxFactor(calibration.cameraHeightMm, effectiveFingerHeightMm);
  const parallaxPct = (parallaxFactor - 1) * 100;

  return {
    projected,
    offsetsFromMiddleMm,
    offsetsFromLongestMm,
    widthsMm,
    centerSpacingMm,
    totalSpanMm,
    cameraHeightMm: calibration.cameraHeightMm,
    fingerHeightMm: effectiveFingerHeightMm,
    baselineAngleDeg,
    parallaxPct,
  };
}

function buildFallbackFingers(calibration, handPreference, fingerHeightMm, baselineAngleDeg = 0) {
  const hand = handPreference === 'left' ? 'left' : 'right';
  const yBase = calibration.refLineYmm + 6;
  const cx = calibration.refWidthMm * 0.48;

  // Typical adult right-hand template in mm
  const rightTemplate = [
    { id: 'index', cx: cx - 27, w: 18, dy: 7 },
    { id: 'middle', cx: cx - 8, w: 19, dy: 0 },
    { id: 'ring', cx: cx + 10.5, w: 18, dy: 5 },
    { id: 'pinky', cx: cx + 27.5, w: 15.5, dy: 21 },
  ];
  const tpl =
    hand === 'right'
      ? rightTemplate
      : rightTemplate
          .slice()
          .reverse()
          .map((item, i) => ({
            ...item,
            cx: cx - 27 + i * 18.2,
          }));

  const fingers = {};
  tpl.forEach((t) => {
    const mmY = yBase + t.dy;
    fingers[t.id] = {
      id: t.id,
      imgPeak: projectPoint(calibration.Hinv, t.cx, mmY),
      imgLeft: projectPoint(calibration.Hinv, t.cx - t.w / 2, mmY),
      imgRight: projectPoint(calibration.Hinv, t.cx + t.w / 2, mmY),
    };
  });

  return {
    detected: false,
    confidence: 0,
    detectedHand: hand,
    hand,
    fingers,
    metrics: computeFingerMetrics(fingers, calibration, fingerHeightMm, baselineAngleDeg),
    silhouetteImg: [],
    labContrast: 0,
    handCreaseAngleDeg: 0,
  };
}

/**
 * Fast sRGB -> CIE Lab conversion (D65) for perceptual color separation.
 */
function rgbToLabArrays(rgba, n) {
  const L = new Float32Array(n);
  const a = new Float32Array(n);
  const b = new Float32Array(n);

  // Precompute sRGB linearization LUT
  const lin = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    lin[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }

  for (let i = 0; i < n; i++) {
    const r = lin[rgba[i * 4]];
    const g = lin[rgba[i * 4 + 1]];
    const bl = lin[rgba[i * 4 + 2]];

    // XYZ (D65 normalized)
    const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * bl) / 0.95047;
    const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * bl;
    const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * bl) / 1.08883;

    const fx = x > 0.008856 ? Math.cbrt(x) : 7.787 * x + 16 / 116;
    const fy = y > 0.008856 ? Math.cbrt(y) : 7.787 * y + 16 / 116;
    const fz = z > 0.008856 ? Math.cbrt(z) : 7.787 * z + 16 / 116;

    L[i] = 116 * fy - 16;
    a[i] = 500 * (fx - fy);
    b[i] = 200 * (fy - fz);
  }

  return { L, a, b };
}

function estimateBackgroundClusters(L, a, b, valid, w, h, refLineYmm, originY, pxPerMm) {
  const samples = [];
  const startV = Math.max(0, Math.round((refLineYmm + 2 - originY) * pxPerMm));
  const endV = Math.min(h - 1, Math.round((refLineYmm + 45 - originY) * pxPerMm));

  // Sample outer left & right margins (capped in physical mm so the hand is excluded)
  const leftMargin = Math.min(Math.round(w * 0.14), Math.round(24 * pxPerMm));
  const rightMargin = Math.max(Math.round(w * 0.86), w - Math.round(24 * pxPerMm));

  const midV = Math.round((refLineYmm + 20 - originY) * pxPerMm);
  let leftCount = 0;
  let rightCount = 0;
  for (let v = startV; v < endV; v += 3) {
    const isUpper = v < midV ? 1 : 0;
    for (let u = 4; u < leftMargin; u += 3) {
      const idx = v * w + u;
      if (valid[idx]) {
        samples.push([L[idx], a[idx], b[idx], 0, isUpper]);
        leftCount++;
      }
    }
    for (let u = rightMargin; u < w - 4; u += 3) {
      const idx = v * w + u;
      if (valid[idx]) {
        samples.push([L[idx], a[idx], b[idx], 1, isUpper]);
        rightCount++;
      }
    }
  }

  // Fallback whenever either outer margin is starved or severely imbalanced (tight/tilted/off-center cards)
  // so a one-sided outer sliver overlapping a thumb cannot hijack the background clusters
  let usedInnerFallback = false;
  const maxSide = Math.max(leftCount, rightCount);
  const minSide = Math.min(leftCount, rightCount);
  if (leftCount < 20 || rightCount < 20 || minSide < maxSide * 0.35) {
    samples.length = 0;
    const gapEndV = Math.min(h - 1, Math.round((refLineYmm + 4.5 - originY) * pxPerMm));
    for (let v = startV; v < endV; v += 3) {
      const row = v * w;
      let rowMinU = w;
      let rowMaxU = -1;
      for (let u = 0; u < w; u += 2) {
        if (valid[row + u]) {
          if (u < rowMinU) rowMinU = u;
          if (u > rowMaxU) rowMaxU = u;
        }
      }
      const rowSpan = rowMaxU - rowMinU;
      if (rowSpan <= 16) continue;

      usedInnerFallback = true;
      const innerMargin = Math.min(Math.round(rowSpan * 0.08), Math.round(7 * pxPerMm));
      for (let u = rowMinU + 2; u < rowMinU + innerMargin; u += 3) {
        if (valid[row + u]) samples.push([L[row + u], a[row + u], b[row + u]]);
      }
      for (let u = rowMaxU - innerMargin; u < rowMaxU - 2; u += 3) {
        if (valid[row + u]) samples.push([L[row + u], a[row + u], b[row + u]]);
      }
    }
    // Also sample the narrow gap strip right below the card edge across each row's valid span
    for (let v = startV; v <= gapEndV; v += 2) {
      const row = v * w;
      let rowMinU = w;
      let rowMaxU = -1;
      for (let u = 0; u < w; u += 2) {
        if (valid[row + u]) {
          if (u < rowMinU) rowMinU = u;
          if (u > rowMaxU) rowMaxU = u;
        }
      }
      if (rowMaxU <= rowMinU + 8) continue;
      usedInnerFallback = true;
      for (let u = rowMinU + 2; u < rowMaxU - 2; u += 3) {
        if (valid[row + u]) samples.push([L[row + u], a[row + u], b[row + u]]);
      }
    }
  }

  if (samples.length < 10) {
    return [
      [30, 5, 10],
      [45, 8, 15],
    ];
  }

  // Initialize 2 clusters at 25th and 75th luminance percentiles
  samples.sort((p, q) => p[0] - q[0]);
  // In inner-fallback mode, trim extreme 25% luminance tails so low-gap fingertips/thumbs cannot steal a bg cluster
  const clusterSamples =
    usedInnerFallback && samples.length >= 40
      ? samples.slice(Math.floor(samples.length * 0.25), Math.ceil(samples.length * 0.75))
      : samples;
  let c0 = clusterSamples[Math.floor(clusterSamples.length * 0.25)].slice(0, 3);
  let c1 = clusterSamples[Math.floor(clusterSamples.length * 0.75)].slice(0, 3);
  let lastN0 = 0;
  let lastN1 = 0;
  let q0 = [0, 0, 0, 0];
  let q1 = [0, 0, 0, 0];

  for (let iter = 0; iter < 8; iter++) {
    let s0 = [0, 0, 0, 0];
    let s1 = [0, 0, 0, 0];
    const trackQuad = !usedInnerFallback && iter === 7;
    if (trackQuad) {
      q0 = [0, 0, 0, 0];
      q1 = [0, 0, 0, 0];
    }
    for (const s of clusterSamples) {
      const d0 = labDistSq(s[0], s[1], s[2], c0[0], c0[1], c0[2]);
      const d1 = labDistSq(s[0], s[1], s[2], c1[0], c1[1], c1[2]);
      if (d0 <= d1) {
        s0[0] += s[0];
        s0[1] += s[1];
        s0[2] += s[2];
        s0[3]++;
        if (trackQuad) q0[s[3] * 2 + s[4]]++;
      } else {
        s1[0] += s[0];
        s1[1] += s[1];
        s1[2] += s[2];
        s1[3]++;
        if (trackQuad) q1[s[3] * 2 + s[4]]++;
      }
    }
    lastN0 = s0[3];
    lastN1 = s1[3];
    if (lastN0 > 0) c0 = [s0[0] / lastN0, s0[1] / lastN0, s0[2] / lastN0];
    if (lastN1 > 0) c1 = [s1[0] / lastN1, s1[1] / lastN1, s1[2] / lastN1];
  }

  // Reject any outer-margin cluster localized purely to one lower quadrant (e.g. a relaxed thumb or sleeve),
  // while preserving bimodal wood grain, horizontal lighting gradients, and vertical table shading
  if (!usedInnerFallback && lastN0 > 0 && lastN1 > 0) {
    const isLowerQuadLocalized = (q, n) => {
      const leftLowerOnly = q[2] + q[3] < n * 0.05 && q[1] < n * 0.1;
      const rightLowerOnly = q[0] + q[1] < n * 0.05 && q[3] < n * 0.1;
      return leftLowerOnly || rightLowerOnly;
    };
    const loc0 = isLowerQuadLocalized(q0, lastN0);
    const loc1 = isLowerQuadLocalized(q1, lastN1);
    if (loc0 && !loc1) {
      c0 = c1.slice();
    } else if (loc1 && !loc0) {
      c1 = c0.slice();
    }
  }

  // Guard uniform/low-variance surfaces against a tiny minority outlier hijacking one of the 2 background clusters
  const minShare = clusterSamples.length * 0.2;
  if (lastN0 < minShare && lastN1 > 0) {
    c0 = c1.slice();
  } else if (lastN1 < minShare && lastN0 > 0) {
    c1 = c0.slice();
  }

  return [c0, c1];
}

function estimateHandPrototype(L, a, b, valid, w, h, maxValidV, bgClusters, originX = -32, pxPerMm = 5) {
  // Sample lower valid area across the central card span where the hand sits
  const uStart = Math.min(Math.round(w * 0.22), Math.round(Math.max(0, -originX - 2) * pxPerMm));
  const uEnd = Math.max(Math.round(w * 0.78), w - Math.round(30 * pxPerMm));
  const effH = Math.max(40, maxValidV);
  const vStart = Math.round(effH * 0.45);
  const vEnd = Math.min(h - 1, Math.round(effH * 0.96));

  const candidates = [];
  for (let v = vStart; v < vEnd; v += 3) {
    for (let u = uStart; u < uEnd; u += 3) {
      const idx = v * w + u;
      if (!valid[idx]) continue;
      const dBg = Math.sqrt(
        Math.min(
          labDistSq(L[idx], a[idx], b[idx], bgClusters[0][0], bgClusters[0][1], bgClusters[0][2]),
          labDistSq(L[idx], a[idx], b[idx], bgClusters[1][0], bgClusters[1][1], bgClusters[1][2]),
        ),
      );
      candidates.push({ L: L[idx], a: a[idx], b: b[idx], dBg });
    }
  }

  if (candidates.length < 10) return [65, 14, 18];

  // Select top high-contrast foreground samples proportional to band width
  candidates.sort((p, q) => q.dBg - p.dBg);
  const bandWidthMm = Math.max(1, (uEnd - uStart) / pxPerMm);
  const topFrac = Math.min(0.35, Math.max(0.08, 45 / bandWidthMm));
  const topN = Math.max(10, Math.floor(candidates.length * topFrac));
  let sL = 0,
    sA = 0,
    sB = 0;
  for (let i = 0; i < topN; i++) {
    sL += candidates[i].L;
    sA += candidates[i].a;
    sB += candidates[i].b;
  }
  return [sL / topN, sA / topN, sB / topN];
}

function labDistSq(l1, a1, b1, l2, a2, b2) {
  const dl = l1 - l2;
  const da = a1 - a2;
  const db = b1 - b2;
  // Slightly upweight chromatic channels (a*, b*) so shadows on the table matter less
  return dl * dl * 0.8 + da * da * 1.3 + db * db * 1.1;
}

function segmentHandMask(L, a, b, valid, w, h, bgClusters, fgProto, refLineYmm, originY, pxPerMm) {
  const n = w * h;
  const score = new Float32Array(n);
  const cardCutV = Math.max(0, Math.round((refLineYmm + 0.9 - originY) * pxPerMm));

  let minS = Infinity;
  let maxS = -Infinity;

  for (let v = cardCutV; v < h; v++) {
    const row = v * w;
    for (let u = 0; u < w; u++) {
      const idx = row + u;
      if (!valid[idx]) continue;
      const dBg = Math.sqrt(
        Math.min(
          labDistSq(L[idx], a[idx], b[idx], bgClusters[0][0], bgClusters[0][1], bgClusters[0][2]),
          labDistSq(L[idx], a[idx], b[idx], bgClusters[1][0], bgClusters[1][1], bgClusters[1][2]),
        ),
      );
      const dFg = Math.sqrt(labDistSq(L[idx], a[idx], b[idx], fgProto[0], fgProto[1], fgProto[2]));
      const s = dBg - 0.72 * dFg;
      score[idx] = s;
      if (s < minS) minS = s;
      if (s > maxS) maxS = s;
    }
  }

  if (!Number.isFinite(minS) || !Number.isFinite(maxS)) {
    return new Uint8Array(n);
  }

  // Otsu threshold on valid pixels below cardCutV
  const bins = 128;
  const hist = new Uint32Array(bins);
  const range = Math.max(1e-3, maxS - minS);
  let total = 0;

  for (let v = cardCutV; v < h; v++) {
    const row = v * w;
    for (let u = 0; u < w; u++) {
      if (!valid[row + u]) continue;
      const bin = Math.min(bins - 1, Math.max(0, Math.floor(((score[row + u] - minS) / range) * (bins - 1))));
      hist[bin]++;
      total++;
    }
  }

  let sumAll = 0;
  for (let i = 0; i < bins; i++) sumAll += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let bestVar = -1;
  let bestBin = Math.floor(bins * 0.5);

  for (let i = 0; i < bins; i++) {
    wB += hist[i];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += i * hist[i];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > bestVar) {
      bestVar = between;
      bestBin = i;
    }
  }

  const thresh = minS + (bestBin / (bins - 1)) * range;
  const rawMask = new Uint8Array(n);
  for (let v = cardCutV; v < h; v++) {
    const row = v * w;
    for (let u = 0; u < w; u++) {
      const idx = row + u;
      if (valid[idx] && score[idx] > thresh) rawMask[idx] = 1;
    }
  }

  // Morphological closing (dilate 2px then erode 2px) to bridge subtle nail/crease gaps
  const closed = morphErode(morphDilate(rawMask, w, h, 2), w, h, 2);

  // Find actual bottom-most valid row for each column (handles photos framed tightly below the card!)
  const bottomValidV = new Int32Array(w).fill(-1);
  for (let u = 2; u < w - 2; u++) {
    for (let v = h - 2; v > cardCutV + 10; v--) {
      if (valid[v * w + u]) {
        bottomValidV[u] = Math.max(cardCutV + 10, v - 2);
        break;
      }
    }
  }

  // Keep ONLY the largest connected component touching the bottom valid photo edge (the hand/wrist!)
  const visited = new Uint8Array(n);
  let bestComp = null;
  const queue = new Int32Array(n);

  for (let u = 2; u < w - 2; u++) {
    const bv = bottomValidV[u];
    if (bv < 0) continue;
    const start = bv * w + u;
    if (!closed[start] || visited[start]) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    const comp = [];

    while (head < tail) {
      const cur = queue[head++];
      comp.push(cur);
      const cx = cur % w;
      const cy = (cur - cx) / w;

      if (cx > 0 && closed[cur - 1] && !visited[cur - 1]) {
        visited[cur - 1] = 1;
        queue[tail++] = cur - 1;
      }
      if (cx < w - 1 && closed[cur + 1] && !visited[cur + 1]) {
        visited[cur + 1] = 1;
        queue[tail++] = cur + 1;
      }
      if (cy > cardCutV && closed[cur - w] && !visited[cur - w]) {
        visited[cur - w] = 1;
        queue[tail++] = cur - w;
      }
      if (cy < h - 1 && closed[cur + w] && !visited[cur + w]) {
        visited[cur + w] = 1;
        queue[tail++] = cur + w;
      }
    }

    if (!bestComp || comp.length > bestComp.length) {
      bestComp = comp;
    }
  }

  const finalMask = new Uint8Array(n);
  if (bestComp) {
    for (let i = 0; i < bestComp.length; i++) {
      finalMask[bestComp[i]] = 1;
    }
  }
  return finalMask;
}

function morphDilate(src, w, h, r) {
  const tmp = new Uint8Array(w * h);
  const dst = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let on = 0;
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w - 1, x + r);
      for (let k = x0; k <= x1; k++) {
        if (src[row + k]) {
          on = 1;
          break;
        }
      }
      tmp[row + x] = on;
    }
  }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      let on = 0;
      for (let k = y0; k <= y1; k++) {
        if (tmp[k * w + x]) {
          on = 1;
          break;
        }
      }
      dst[y * w + x] = on;
    }
  }
  return dst;
}

function morphErode(src, w, h, r) {
  const tmp = new Uint8Array(w * h);
  const dst = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let on = 1;
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w - 1, x + r);
      for (let k = x0; k <= x1; k++) {
        if (!src[row + k]) {
          on = 0;
          break;
        }
      }
      tmp[row + x] = on;
    }
  }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      let on = 1;
      for (let k = y0; k <= y1; k++) {
        if (!tmp[k * w + x]) {
          on = 0;
          break;
        }
      }
      dst[y * w + x] = on;
    }
  }
  return dst;
}

function extractUpperSilhouette(mask, L, a, b, w, h, bgClusters, fgProto, refLineYmm, originY, pxPerMm) {
  const yTop = new Float32Array(w);
  const minV = Math.max(2, Math.round((refLineYmm + 0.5 - originY) * pxPerMm));

  // Helper: average Lab color in a short vertical segment at column u
  const avgLab = (u, vStart, vEnd) => {
    const a0 = Math.max(minV, Math.min(h - 1, vStart));
    const a1 = Math.max(a0, Math.min(h - 1, vEnd));
    let sL = 0,
      sA = 0,
      sB = 0,
      cnt = 0;
    for (let v = a0; v <= a1; v++) {
      const idx = v * w + u;
      sL += L[idx];
      sA += a[idx];
      sB += b[idx];
      cnt++;
    }
    return cnt > 0 ? [sL / cnt, sA / cnt, sB / cnt] : [fgProto[0], fgProto[1], fgProto[2]];
  };

  for (let u = 0; u < w; u++) {
    let found = -1;
    for (let v = minV; v < h - 4; v++) {
      if (mask[v * w + u] && mask[(v + 2) * w + u]) {
        found = v;
        break;
      }
    }

    if (found > 0) {
      // Sample local finger skin color 2.2..4.8 mm safely inside THIS finger
      const skinLoc = avgLab(u, Math.round(found + 2.2 * pxPerMm), Math.round(found + 4.8 * pxPerMm));

      // Sample local background color 3.0..5.5 mm above the mask boundary when there's room
      // (falls back to nearest global table cluster when the middle finger touches the card)
      let bgLoc;
      if (found - minV >= Math.round(4.0 * pxPerMm)) {
        bgLoc = avgLab(u, Math.round(found - 5.5 * pxPerMm), Math.round(found - 3.0 * pxPerMm));
      } else {
        const idxTop = Math.max(minV, found - 1) * w + u;
        const d0 = labDistSq(L[idxTop], a[idxTop], b[idxTop], bgClusters[0][0], bgClusters[0][1], bgClusters[0][2]);
        const d1 = labDistSq(L[idxTop], a[idxTop], b[idxTop], bgClusters[1][0], bgClusters[1][1], bgClusters[1][2]);
        bgLoc = d0 <= d1 ? bgClusters[0] : bgClusters[1];
      }

      // Weighted Lab vector from local background -> local skin (upweights chromatic a*,b* so neutral
      // gray cast shadows on white/light surfaces stay near f=0 instead of pulling the edge upward!)
      const dL = (skinLoc[0] - bgLoc[0]) * 0.85;
      const dA = (skinLoc[1] - bgLoc[1]) * 1.45;
      const dB = (skinLoc[2] - bgLoc[2]) * 1.25;
      const normSq = dL * dL + dA * dA + dB * dB;

      if (normSq > 120) {
        const rad = Math.round(2.6 * pxPerMm);
        const v0 = Math.max(minV, found - rad);
        const v1 = Math.min(h - 3, found + rad);

        const skinFrac = (v) => {
          const idx = v * w + u;
          const pL = (L[idx] - bgLoc[0]) * 0.85;
          const pA = (a[idx] - bgLoc[1]) * 1.45;
          const pB = (b[idx] - bgLoc[2]) * 1.25;
          return (pL * dL + pA * dA + pB * dB) / normSq;
        };

        // Scan downward to find the exact sub-pixel 50% crossing into true skin
        let prevF = skinFrac(v0);
        let crossed = -1;
        for (let v = v0 + 1; v <= v1; v++) {
          const curF = skinFrac(v);
          if (curF >= 0.5 && prevF < 0.5) {
            // Confirm it stays inside skin 2 px deeper (rejects 1-px noise specks)
            if (skinFrac(Math.min(h - 1, v + 2)) >= 0.55) {
              const frac = (0.5 - prevF) / Math.max(1e-4, curF - prevF);
              crossed = v - 1 + Math.max(0, Math.min(1, frac));
              break;
            }
          }
          prevF = curF;
        }
        yTop[u] = crossed > 0 ? crossed : found;
      } else {
        yTop[u] = found;
      }
    }
  }

  // Edge-preserving 1D Gaussian smoothing (sigma ~ 0.85 mm, hard-stops at >3.5 mm vertical steps
  // so taller fingers like Ring never bleed across creases into Pinky!)
  const smoothed = new Float32Array(w);
  const rad = Math.max(2, Math.round(1.2 * pxPerMm));
  const stepCutoff = 3.5 * pxPerMm;
  const sigmaSq = 0.85 * pxPerMm * (0.85 * pxPerMm);
  for (let u = 0; u < w; u++) {
    if (yTop[u] <= 0) continue;
    let sw = 0;
    let sv = 0;
    for (let k = -rad; k <= rad; k++) {
      const nu = u + k;
      if (nu < 0 || nu >= w || yTop[nu] <= 0) continue;
      if (Math.abs(yTop[nu] - yTop[u]) > stepCutoff) continue;
      const wt = Math.exp(-(k * k) / (2 * sigmaSq));
      sw += wt;
      sv += yTop[nu] * wt;
    }
    smoothed[u] = sw > 0 ? sv / sw : yTop[u];
  }

  return smoothed;
}

function isolateFourFingerSpan(yTop, w, h, pxPerMm) {
  // Find global highest point (minimum yTop)
  let minY = h;
  let minU = -1;
  for (let u = 5; u < w - 5; u++) {
    if (yTop[u] > 0 && yTop[u] < minY) {
      minY = yTop[u];
      minU = u;
    }
  }
  if (minU < 0 || minY > h * 0.82) return null;

  // Keep contiguous region around minU where fingers are within 34 mm of the longest finger.
  // This cleanly strips away a thumb sticking out lower on the side!
  const maxDropPx = 34 * pxPerMm;
  const maxGapPx = Math.round(3.5 * pxPerMm);

  let leftU = minU;
  let gap = 0;
  for (let u = minU; u >= 2; u--) {
    if (yTop[u] > 0 && yTop[u] <= minY + maxDropPx) {
      leftU = u;
      gap = 0;
    } else {
      gap++;
      if (gap > maxGapPx) break;
    }
  }

  let rightU = minU;
  gap = 0;
  for (let u = minU; u < w - 2; u++) {
    if (yTop[u] > 0 && yTop[u] <= minY + maxDropPx) {
      rightU = u;
      gap = 0;
    } else {
      gap++;
      if (gap > maxGapPx) break;
    }
  }

  // Trim steep outer drop-off slopes (> 30 mm below longest finger)
  const trimDrop = 30 * pxPerMm;
  while (leftU < minU && (yTop[leftU] <= 0 || yTop[leftU] > minY + trimDrop)) leftU++;
  while (rightU > minU && (yTop[rightU] <= 0 || yTop[rightU] > minY + trimDrop)) rightU--;

  const spanMm = (rightU - leftU) / pxPerMm;
  if (spanMm < 42 || spanMm > 125) {
    return null;
  }

  // Confidence based on plausible adult 4-finger apparent span (55–106 mm before parallax correction)
  const spanQuality = spanMm >= 55 && spanMm <= 106 ? 0.92 : 0.65;
  return { leftU, rightU, minY, spanMm, confidence: spanQuality };
}

/**
 * Finds the 3 exact inter-finger boundaries (v1 < v2 < v3) inside [leftU, rightU]
 * by combining silhouette valley dips + vertical dark-crease contrast under dynamic programming
 * with human anatomical finger-width constraints.
 */
function findThreeFingerValleys(yTop, L, w, h, leftU, rightU, pxPerMm) {
  const spanPx = rightU - leftU;
  const valleyScore = new Float32Array(w);

  // 1. Silhouette valley score (local maximum of yTop relative to +/- 7mm neighborhood)
  const silRad = Math.round(7 * pxPerMm);
  const creaseWin = Math.round(5 * pxPerMm);

  let maxSil = 1e-3;
  let maxCrease = 1e-3;
  const silArr = new Float32Array(w);
  const creaseArr = new Float32Array(w);

  for (let u = leftU + 4; u <= rightU - 4; u++) {
    const y = yTop[u];
    if (y <= 0) continue;

    // Silhouette dip: compare yTop[u] against min(yTop) on left and right sides
    let leftMin = y;
    for (let k = 2; k <= silRad && u - k >= leftU; k++) {
      if (yTop[u - k] > 0 && yTop[u - k] < leftMin) leftMin = yTop[u - k];
    }
    let rightMin = y;
    for (let k = 2; k <= silRad && u + k <= rightU; k++) {
      if (yTop[u + k] > 0 && yTop[u + k] < rightMin) rightMin = yTop[u + k];
    }
    const dip = Math.max(0, y - Math.max(leftMin, rightMin));
    silArr[u] = dip;
    if (dip > maxSil) maxSil = dip;

    // Dark vertical crease score: average local darkness 6..26 mm below yTop[u]
    const vStart = Math.min(h - 2, Math.round(y + 5 * pxPerMm));
    const vEnd = Math.min(h - 2, Math.round(y + 26 * pxPerMm));
    if (vEnd > vStart + 4) {
      let darkSum = 0;
      let count = 0;
      for (let v = vStart; v < vEnd; v += 2) {
        const lc = L[v * w + u];
        const lL = L[v * w + Math.max(leftU, u - creaseWin)];
        const lR = L[v * w + Math.min(rightU, u + creaseWin)];
        const neighborMean = 0.5 * (lL + lR);
        darkSum += Math.max(0, neighborMean - lc);
        count++;
      }
      const crease = count > 0 ? darkSum / count : 0;
      creaseArr[u] = crease;
      if (crease > maxCrease) maxCrease = crease;
    }
  }

  for (let u = leftU; u <= rightU; u++) {
    valleyScore[u] = 0.52 * (silArr[u] / maxSil) + 0.48 * (creaseArr[u] / maxCrease);
  }

  // Constrained search over (v1, v2, v3) on a 0.4 mm grid (2 px at 5 px/mm) for speed & optimality
  // Allow up to 36 mm apparent width before parallax correction for broad knuckles shot close up
  const step = 2;
  const minW = Math.max(Math.round(spanPx * 0.14), Math.round(10 * pxPerMm));
  const maxW = Math.min(Math.round(spanPx * 0.38), Math.round(36 * pxPerMm));
  const idealW = spanPx * 0.25;

  let bestTotal = -Infinity;
  let bestTriple = [
    Math.round(leftU + spanPx * 0.25),
    Math.round(leftU + spanPx * 0.51),
    Math.round(leftU + spanPx * 0.77),
  ];

  // Width regularity bonus keeps valleys from collapsing onto noise if creases are faint
  const widthPenalty = (bw) => {
    const dev = (bw - idealW) / idealW;
    return -0.35 * dev * dev;
  };

  for (let v1 = leftU + minW; v1 <= leftU + maxW; v1 += step) {
    const w0 = v1 - leftU;
    const s1 = valleyScore[v1] + widthPenalty(w0);

    for (let v2 = v1 + minW; v2 <= v1 + maxW; v2 += step) {
      if (rightU - v2 < minW * 2) break;
      const w1 = v2 - v1;
      const s2 = s1 + valleyScore[v2] + widthPenalty(w1);

      const v3Min = Math.max(v2 + minW, rightU - maxW);
      const v3Max = Math.min(v2 + maxW, rightU - minW);
      for (let v3 = v3Min; v3 <= v3Max; v3 += step) {
        const w2 = v3 - v2;
        const w3 = rightU - v3;
        const total = s2 + valleyScore[v3] + widthPenalty(w2) + widthPenalty(w3);
        if (total > bestTotal) {
          bestTotal = total;
          bestTriple = [v1, v2, v3];
        }
      }
    }
  }

  return bestTriple;
}
