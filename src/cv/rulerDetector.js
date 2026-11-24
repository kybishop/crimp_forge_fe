/**
 * Pure-JS TypedArray automatic ruler detector.
 * 1. Locates the ruler strip via signed-polarity gradient-weighted Hough accumulation
 *    (parallel top & bottom edges with opposite polarity + internal tick-mark energy).
 * 2. Refines the bottom edge to sub-pixel accuracy using Huber-weighted IRLS
 *    (robust to fingers touching or overlapping part of the edge).
 * 3. Estimates exact pixels-per-mm using dual-band 1D autocorrelation with
 *    10x / 5x / 1x metric harmonic verification along the tick strip.
 */

export function detectRulerEdge(srcRgba, srcW, srcH, targetDistMm = 100) {
  const maxWorkDim = 640;
  const scale = Math.min(1, maxWorkDim / Math.max(srcW, srcH));
  const w = Math.max(64, Math.round(srcW * scale));
  const h = Math.max(64, Math.round(srcH * scale));
  const invScaleX = srcW / w;
  const invScaleY = srcH / h;
  const scaleX = w / srcW;

  const gray = downscaleToGray(srcRgba, srcW, srcH, w, h);
  const smoothGray = blur3x3Gray(gray, w, h);
  const { gx, gy } = computeSobelGray(smoothGray, w, h);

  // 1. Signed gradient-weighted Hough over nearly-horizontal angles (-25°..+25°, 0.5° step)
  const minDeg = -25;
  const maxDeg = 25;
  const degStep = 0.5;
  const numAngles = Math.round((maxDeg - minDeg) / degStep) + 1;
  const cosTable = new Float32Array(numAngles);
  const sinTable = new Float32Array(numAngles);
  for (let ai = 0; ai < numAngles; ai++) {
    const rad = ((minDeg + ai * degStep) * Math.PI) / 180;
    cosTable[ai] = Math.cos(rad);
    sinTable[ai] = Math.sin(rad);
  }

  // Rho = y * cos(theta) - x * sin(theta), shifted into [0, numRho)
  const rhoOffset = Math.ceil(w * 0.5 + 16);
  const numRho = h + rhoOffset * 2;
  const accPos = new Float32Array(numAngles * numRho); // gy > 0 (dark -> bright downward)
  const accNeg = new Float32Array(numAngles * numRho); // gy < 0 (bright -> dark downward)

  const maxY = Math.floor(h * 0.72); // Ruler sits above the hand
  for (let y = 3; y < maxY; y++) {
    const row = y * w;
    for (let x = 3; x < w - 3; x++) {
      const idx = row + x;
      const vx = gx[idx];
      const vy = gy[idx];
      const avy = Math.abs(vy);
      if (avy < 16 || Math.abs(vx) > avy * 0.52) continue;

      // Tangent angle of the edge: (-vy, vx) or (vy, -vx) -> slope dy/dx = -vx / vy
      const edgeDeg = (Math.atan2(-vx, vy) * 180) / Math.PI;
      let normDeg = edgeDeg;
      if (normDeg > 90) normDeg -= 180;
      if (normDeg < -90) normDeg += 180;
      if (normDeg < minDeg - 2 || normDeg > maxDeg + 2) continue;

      const centerAi = Math.round((normDeg - minDeg) / degStep);
      const a0 = Math.max(0, centerAi - 16);
      const a1 = Math.min(numAngles - 1, centerAi + 16);
      const weight = Math.min(80, avy);
      const targetAcc = vy > 0 ? accPos : accNeg;

      for (let ai = a0; ai <= a1; ai++) {
        const rho = Math.round(y * cosTable[ai] - x * sinTable[ai]) + rhoOffset;
        if (rho >= 0 && rho < numRho) {
          targetAcc[ai * numRho + rho] += weight;
        }
      }
    }
  }

  // 2. Find best parallel pair (topEdge, bottomEdge) of opposite polarity
  const minThick = Math.max(18, Math.round(Math.min(w, h) * 0.055));
  const maxThick = Math.round(Math.min(w, h) * 0.28);

  let bestPair = null;
  let bestScore = -Infinity;

  for (let ai = 0; ai < numAngles; ai++) {
    const base = ai * numRho;
    // Collect top local peaks in accPos and accNeg at this angle
    const posPeaks = findTop1DPeaks(accPos, base, numRho, 8, 8);
    const negPeaks = findTop1DPeaks(accNeg, base, numRho, 8, 8);

    const evaluatePairs = (topList, botList, brightRuler) => {
      for (const tp of topList) {
        for (const bp of botList) {
          const thick = bp.rho - tp.rho;
          if (thick < minThick || thick > maxThick) continue;

          // Score edge strength + internal ruler tick-mark high-frequency texture!
          const angleRad = ((minDeg + ai * degStep) * Math.PI) / 180;
          const topY0 = tp.rho - rhoOffset;
          const botY0 = bp.rho - rhoOffset;
          const tickBonus = scoreRulerBand(gray, w, h, angleRad, topY0, botY0, brightRuler);
          if (tickBonus.spanFrac < 0.35) continue;

          const edgeStrength = Math.min(tp.val, bp.val) * 0.65 + (tp.val + bp.val) * 0.25;
          const score = edgeStrength * (0.55 + tickBonus.tickEnergy * 1.4) * tickBonus.spanFrac;
          if (score > bestScore) {
            bestScore = score;
            bestPair = {
              angleRad,
              topRho: topY0,
              botRho: botY0,
              thick,
              brightRuler,
              spanStartX: tickBonus.startX,
              spanEndX: tickBonus.endX,
              tickEnergy: tickBonus.tickEnergy,
              score,
            };
          }
        }
      }
    };

    // Bright ruler on darker surface: top is dark->bright (pos), bottom is bright->dark (neg)
    evaluatePairs(posPeaks, negPeaks, true);
    // Dark ruler on light paper: top is bright->dark (neg), bottom is dark->bright (pos)
    evaluatePairs(negPeaks, posPeaks, false);
  }

  if (!bestPair || bestScore < 450) {
    return buildFallbackRuler(srcW, srcH, targetDistMm);
  }

  // 3. Refine bottom edge in full-resolution coordinates via Huber-weighted IRLS
  const cosT = Math.cos(bestPair.angleRad);
  const sinT = Math.sin(bestPair.angleRad);
  // Line in working coords: y * cosT - x * sinT = botRho  =>  y(x) = (botRho + x * sinT) / cosT
  const initY = (xSrc) => ((bestPair.botRho + xSrc * scaleX * sinT) / cosT) * invScaleY;
  const xStartSrc = Math.max(10, bestPair.spanStartX * invScaleX);
  const xEndSrc = Math.min(srcW - 10, bestPair.spanEndX * invScaleX);

  const refined = refineBottomEdgeIRLS(
    srcRgba,
    srcW,
    srcH,
    xStartSrc,
    xEndSrc,
    initY,
    bestPair.angleRad,
    bestPair.brightRuler,
  );

  // Locate exact left/right ends of the ruler along the refined strip
  const thickSrc = bestPair.thick * invScaleY;
  const ends = locateRulerEnds(srcRgba, srcW, srcH, refined, thickSrc, bestPair.brightRuler);
  if (ends.endS - ends.startS < 60) {
    return buildFallbackRuler(srcW, srcH, targetDistMm);
  }

  // 4. Estimate exact pixels-per-mm from periodic tick marks along the bottom edge
  const tickScale = estimateRulerPxPerMm(
    srcRgba,
    srcW,
    srcH,
    refined,
    ends.startS,
    ends.endS,
    thickSrc,
    bestPair.brightRuler,
  );

  // Place point A locked onto the actual 0 mm first tick mark (skipping any blank leading margin)
  // and point B at `targetDistMm` along the exact sub-pixel bottom edge
  const rulerLenPx = ends.endS - ends.startS;
  let pxPerMm = tickScale.pxPerMm;
  let scaleDetected = tickScale.detected;

  let startS = ends.startS + (scaleDetected ? tickScale.zeroTickOffsetPx : 0);
  const availLenPx = ends.endS - startS;
  let distPx;
  let detectedDistMm = targetDistMm;
  let tickLockRate = 0;
  let foreshorteningPct = 0;

  if (scaleDetected && pxPerMm > 1.5) {
    // Clamp targetDistMm to fit comfortably inside the visible ruler span
    let desiredMm = targetDistMm;
    if (desiredMm * pxPerMm > availLenPx * 0.96) {
      desiredMm = Math.max(10, Math.floor((availLenPx * 0.92) / (pxPerMm * 10)) * 10);
    }
    detectedDistMm = desiredMm;
    // Align start tick to the nearest tall 10 mm major tick (0 mm) and walk exact 1 mm ticks to desiredMm
    const aligned = tickScale.walkAligned(desiredMm);
    startS = ends.startS + aligned.startOffsetPx;
    distPx = aligned.distPx;
    pxPerMm = distPx / desiredMm;
    tickLockRate = aligned.tickLockRate;
    foreshorteningPct = aligned.foreshorteningPct;
  } else {
    // Edge found cleanly, but tick periodicity wasn't clear enough; place A..B nicely along the detected edge
    distPx = Math.min(rulerLenPx * 0.72, srcW * 0.56);
    scaleDetected = false;
  }

  const pA = {
    x: refined.x0 + startS * refined.ux,
    y: refined.y0 + startS * refined.uy,
  };
  const pB = {
    x: refined.x0 + (startS + distPx) * refined.ux,
    y: refined.y0 + (startS + distPx) * refined.uy,
  };

  return {
    detected: true,
    edgeDetected: true,
    scaleDetected,
    rulerPtsPx: [pA, pB],
    knownDistMm: detectedDistMm > 0 ? detectedDistMm : targetDistMm,
    pxPerMm: scaleDetected ? pxPerMm : null,
    angleDeg: (Math.atan2(refined.uy, refined.ux) * 180) / Math.PI,
    scaleConfidence: tickScale.confidence,
    aspect: rulerLenPx / Math.max(1, thickSrc),
    spanFrac: rulerLenPx / Math.max(1, srcW),
    tickLockRate,
    foreshorteningPct,
    edgeSharpness: refined.meanEdgeStrength || 0,
  };
}

function buildFallbackRuler(srcW, srcH, targetDistMm) {
  const y = srcH * 0.38;
  return {
    detected: false,
    edgeDetected: false,
    scaleDetected: false,
    rulerPtsPx: [
      { x: srcW * 0.2, y },
      { x: srcW * 0.78, y },
    ],
    knownDistMm: targetDistMm,
    pxPerMm: null,
    angleDeg: 0,
    scaleConfidence: 0,
    aspect: 0,
    spanFrac: 0,
    tickLockRate: 0,
    foreshorteningPct: 0,
    edgeSharpness: 0,
  };
}

function downscaleToGray(src, sw, sh, dw, dh) {
  const dst = new Float32Array(dw * dh);
  const rx = sw / dw;
  const ry = sh / dh;
  for (let y = 0; y < dh; y++) {
    const sy0 = y * ry;
    const sy1 = (y + 1) * ry;
    const iy0 = Math.floor(sy0);
    const iy1 = Math.min(sh - 1, Math.ceil(sy1) - 1);
    for (let x = 0; x < dw; x++) {
      const sx0 = x * rx;
      const sx1 = (x + 1) * rx;
      const ix0 = Math.floor(sx0);
      const ix1 = Math.min(sw - 1, Math.ceil(sx1) - 1);
      let acc = 0;
      let wSum = 0;
      for (let sy = iy0; sy <= iy1; sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        const rowOff = sy * sw;
        for (let sx = ix0; sx <= ix1; sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          const wt = wx * wy;
          const si = (rowOff + sx) * 4;
          acc += (0.299 * src[si] + 0.587 * src[si + 1] + 0.114 * src[si + 2]) * wt;
          wSum += wt;
        }
      }
      dst[y * dw + x] = wSum > 0 ? acc / wSum : 0;
    }
  }
  return dst;
}

function blur3x3Gray(gray, w, h) {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    tmp[row] = gray[row];
    tmp[row + w - 1] = gray[row + w - 1];
    for (let x = 1; x < w - 1; x++) {
      tmp[row + x] = 0.25 * gray[row + x - 1] + 0.5 * gray[row + x] + 0.25 * gray[row + x + 1];
    }
  }
  for (let y = 1; y < h - 1; y++) {
    const rm = (y - 1) * w;
    const rc = y * w;
    const rp = (y + 1) * w;
    for (let x = 0; x < w; x++) {
      out[rc + x] = 0.25 * tmp[rm + x] + 0.5 * tmp[rc + x] + 0.25 * tmp[rp + x];
    }
  }
  for (let x = 0; x < w; x++) {
    out[x] = tmp[x];
    out[(h - 1) * w + x] = tmp[(h - 1) * w + x];
  }
  return out;
}

function computeSobelGray(gray, w, h) {
  const n = w * h;
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) {
    const ym = (y - 1) * w;
    const yc = y * w;
    const yp = (y + 1) * w;
    for (let x = 1; x < w - 1; x++) {
      gx[yc + x] =
        (-gray[ym + x - 1] +
          gray[ym + x + 1] -
          2 * gray[yc + x - 1] +
          2 * gray[yc + x + 1] -
          gray[yp + x - 1] +
          gray[yp + x + 1]) *
        0.25;
      gy[yc + x] =
        (-gray[ym + x - 1] -
          2 * gray[ym + x] -
          gray[ym + x + 1] +
          gray[yp + x - 1] +
          2 * gray[yp + x] +
          gray[yp + x + 1]) *
        0.25;
    }
  }
  return { gx, gy };
}

function findTop1DPeaks(arr, offset, len, nmsRad, maxCount) {
  const peaks = [];
  for (let i = 2; i < len - 2; i++) {
    const v = arr[offset + i];
    if (v < 300) continue;
    let isMax = true;
    const j0 = Math.max(0, i - nmsRad);
    const j1 = Math.min(len - 1, i + nmsRad);
    for (let j = j0; j <= j1; j++) {
      if (arr[offset + j] > v) {
        isMax = false;
        break;
      }
    }
    if (isMax) peaks.push({ rho: i, val: v });
  }
  peaks.sort((a, b) => b.val - a.val);
  return peaks.slice(0, maxCount);
}

/**
 * Evaluates a candidate ruler strip: verifies consistent interior-vs-exterior brightness
 * across a long span AND measures high-frequency tick-mark energy near the bottom edge.
 */
function scoreRulerBand(gray, w, h, angleRad, topRho, botRho, brightRuler) {
  const cosT = Math.cos(angleRad);
  const sinT = Math.sin(angleRad);
  const thick = botRho - topRho;

  let runStart = -1;
  let bestStart = 0;
  let bestEnd = 0;
  const tickSamples = [];

  for (let x = 4; x < w - 4; x += 2) {
    const yt = (topRho + x * sinT) / cosT;
    const yb = (botRho + x * sinT) / cosT;
    if (yt < 6 || yb > h - 6) {
      runStart = -1;
      continue;
    }

    const yMid = Math.round(0.5 * (yt + yb));
    const yOutTop = Math.round(yt - 6);
    const yOutBot = Math.round(yb + 6);
    const lumIn = gray[yMid * w + x];
    const lumOut = Math.min(gray[yOutTop * w + x], gray[yOutBot * w + x]);
    const lumOutMax = Math.max(gray[yOutTop * w + x], gray[yOutBot * w + x]);

    const ok = brightRuler ? lumIn > lumOut + 18 : lumIn < lumOutMax - 18;
    if (ok) {
      if (runStart < 0) runStart = x;
      if (x - runStart > bestEnd - bestStart) {
        bestStart = runStart;
        bestEnd = x;
      }
      // Sample high-frequency horizontal variation inside the bottom tick strip
      const yTick = Math.round(yb - Math.max(2, thick * 0.14));
      if (yTick > 0 && yTick < h) {
        tickSamples.push(gray[yTick * w + x]);
      }
    } else {
      runStart = -1;
    }
  }

  let hfEnergy = 0;
  for (let i = 1; i < tickSamples.length; i++) {
    hfEnergy += Math.abs(tickSamples[i] - tickSamples[i - 1]);
  }
  const meanHf = tickSamples.length > 10 ? hfEnergy / tickSamples.length : 0;

  return {
    startX: bestStart,
    endX: bestEnd,
    spanFrac: (bestEnd - bestStart) / w,
    tickEnergy: Math.min(1, meanHf / 14),
  };
}

function sampleGraySrc(rgba, w, h, x, y) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || ix >= w || iy < 0 || iy >= h) return 0;
  const i = (iy * w + ix) * 4;
  return 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
}

/**
 * Sub-pixel Huber-IRLS line fit along the bottom edge of the ruler in full-res pixels.
 * Ignores sections where a finger touches the edge.
 */
function refineBottomEdgeIRLS(rgba, w, h, xStart, xEnd, initY, angleRad, brightRuler) {
  const nx = -Math.sin(angleRad);
  const ny = Math.cos(angleRad); // Points downward across bottom edge
  const samples = 64;
  const searchRad = Math.max(8, Math.round(Math.min(w, h) * 0.015));
  const pts = [];

  for (let i = 0; i < samples; i++) {
    const t = 0.03 + (0.94 * i) / (samples - 1);
    const bx = xStart + (xEnd - xStart) * t;
    const by = initY(bx);

    const prof = new Float32Array(searchRad * 2 + 1);
    let bestK = 0;
    let bestVal = 0;

    for (let k = -searchRad; k <= searchRad; k++) {
      const px = bx + nx * k;
      const py = by + ny * k;
      // Sample deeper inside ruler body (avoiding dark tick marks at the rim) vs cleanly outside
      const gIn = Math.max(
        sampleGraySrc(rgba, w, h, px - nx * 2, py - ny * 2),
        sampleGraySrc(rgba, w, h, px - nx * 5, py - ny * 5),
      );
      const gInDark = Math.min(
        sampleGraySrc(rgba, w, h, px - nx * 2, py - ny * 2),
        sampleGraySrc(rgba, w, h, px - nx * 5, py - ny * 5),
      );
      const gOut = sampleGraySrc(rgba, w, h, px + nx * 2, py + ny * 2);
      const diff = brightRuler ? gIn - gOut : gOut - gInDark;
      prof[k + searchRad] = diff;
      if (diff > bestVal) {
        bestVal = diff;
        bestK = k;
      }
    }

    if (bestVal > 18 && bestK > -searchRad && bestK < searchRad) {
      // Pick the crisp outer metal rim without drifting into the shadow below the ruler
      let edgeK = bestK;
      const thresh = bestVal * 0.88;
      while (edgeK + 1 < searchRad && prof[edgeK + 1 + searchRad] >= thresh) {
        edgeK++;
      }
      pts.push({
        x: bx + nx * edgeK,
        y: by + ny * edgeK,
        w: bestVal,
      });
    }
  }

  if (pts.length < 8) {
    const ux0 = Math.cos(angleRad);
    const uy0 = Math.sin(angleRad);
    const yAtStart = initY(xStart);
    const tToZero = Math.abs(ux0) > 1e-6 ? -xStart / ux0 : 0;
    return {
      x0: xStart + tToZero * ux0,
      y0: yAtStart + tToZero * uy0,
      ux: ux0,
      uy: uy0,
      nx,
      ny,
    };
  }

  // Huber-weighted IRLS line fit
  let weights = pts.map((p) => p.w);
  let mx = xStart;
  let my = initY(xStart);
  let ux = Math.cos(angleRad);
  let uy = Math.sin(angleRad);

  for (let iter = 0; iter < 6; iter++) {
    let sw = 0;
    mx = 0;
    my = 0;
    for (let i = 0; i < pts.length; i++) {
      sw += weights[i];
      mx += pts[i].x * weights[i];
      my += pts[i].y * weights[i];
    }
    mx /= sw;
    my /= sw;

    let cxx = 0, cxy = 0, cyy = 0;
    for (let i = 0; i < pts.length; i++) {
      const dx = pts[i].x - mx;
      const dy = pts[i].y - my;
      cxx += weights[i] * dx * dx;
      cxy += weights[i] * dx * dy;
      cyy += weights[i] * dy * dy;
    }

    const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    ux = Math.cos(theta);
    uy = Math.sin(theta);
    if (ux < 0) {
      ux = -ux;
      uy = -uy;
    }
    const rnx = -uy;
    const rny = ux;

    for (let i = 0; i < pts.length; i++) {
      const r = Math.abs((pts[i].x - mx) * rnx + (pts[i].y - my) * rny);
      weights[i] = pts[i].w * (r <= 1.2 ? 1 : 1.2 / r);
    }
  }

  // Guard against degenerate near-vertical IRLS fit (rulers are within ±25 deg of horizontal)
  if (!Number.isFinite(ux) || Math.abs(ux) < 0.7) {
    const ux0 = Math.cos(angleRad);
    const uy0 = Math.sin(angleRad);
    const yAtStart = initY(xStart);
    const tFallback = Math.abs(ux0) > 1e-6 ? -xStart / ux0 : 0;
    return {
      x0: xStart + tFallback * ux0,
      y0: yAtStart + tFallback * uy0,
      ux: ux0,
      uy: uy0,
      nx,
      ny,
      meanEdgeStrength: 0,
    };
  }

  // Project origin x0=0 onto line so parametric coordinate s starts cleanly near left edge of image
  const tToZero = -mx / ux;
  const meanEdgeStrength = pts.reduce((s, p) => s + p.w, 0) / Math.max(1, pts.length);
  return {
    x0: mx + tToZero * ux,
    y0: my + tToZero * uy,
    ux,
    uy,
    nx: -uy,
    ny: ux,
    meanEdgeStrength,
  };
}

/**
 * Finds the exact left and right ends of the ruler along the refined bottom line.
 */
function locateRulerEnds(rgba, w, h, line, thickSrc, brightRuler) {
  const maxS = Math.hypot(w, h);
  // Sample 3 vertical heights inside the ruler (bottom/middle/top strips) so a hanging hole
  // punched in the center of a metal ruler never breaks continuity!
  const offsets = [thickSrc * 0.22, thickSrc * 0.5, thickSrc * 0.78];
  const sampleRulerBody = (s) => {
    const bx = line.x0 + s * line.ux;
    const by = line.y0 + s * line.uy;
    let best = brightRuler ? -Infinity : Infinity;
    let validCount = 0;
    for (const off of offsets) {
      const px = bx - line.nx * off;
      const py = by - line.ny * off;
      if (px < 0 || px >= w || py < 0 || py >= h) continue;
      const v = sampleGraySrc(rgba, w, h, px, py);
      if (brightRuler ? v > best : v < best) best = v;
      validCount++;
    }
    return validCount > 0 ? best : brightRuler ? 0 : 255;
  };

  const samples = [];
  for (let s = 2; s < maxS; s += 1) {
    const bx = line.x0 + s * line.ux;
    const by = line.y0 + s * line.uy;
    if (bx < 2 || bx >= w - 2 || by < thickSrc || by >= h - 2) continue;

    const lIn = sampleRulerBody(s);
    let ox = bx - line.nx * (thickSrc + 12);
    let oy = by - line.ny * (thickSrc + 12);
    if (ox < 0 || ox > w - 1 || oy < 0 || oy > h - 1) {
      // Ruler sits close to the top border: try a tighter clearance above (never occupied by fingers)
      // before falling back below the bottom edge
      const oxClose = bx - line.nx * (thickSrc + 4);
      const oyClose = by - line.ny * (thickSrc + 4);
      if (oxClose >= 0 && oxClose <= w - 1 && oyClose >= 0 && oyClose <= h - 1) {
        ox = oxClose;
        oy = oyClose;
      } else {
        ox = Math.max(0, Math.min(w - 1, bx + line.nx * 12));
        oy = Math.max(0, Math.min(h - 1, by + line.ny * 12));
      }
    }
    const lOut = sampleGraySrc(rgba, w, h, ox, oy);
    const contrast = brightRuler ? lIn - lOut : lOut - lIn;
    samples.push({ s, contrast });
  }

  // Find longest contiguous run where ruler body stands out clearly from background
  let bestStart = 0;
  let bestEnd = 0;
  let runStart = -1;
  let gap = 0;

  for (const item of samples) {
    if (item.contrast > 22) {
      if (runStart < 0) runStart = item.s;
      gap = 0;
      if (item.s - runStart > bestEnd - bestStart) {
        bestStart = runStart;
        bestEnd = item.s;
      }
    } else {
      gap++;
      if (gap > 14) runStart = -1;
    }
  }

  const maxInBoundsS = samples.length ? samples[samples.length - 1].s : 0;
  if (bestEnd <= bestStart + 60) {
    return { startS: 0, endS: 0 };
  }

  // Refine left end to the exact steepest transition (the 0 mm end of a flush-zero ruler!)
  let exactStart = bestStart;
  let bestStep = 0;
  for (let s = Math.max(4, bestStart - 16); s <= Math.min(maxInBoundsS - 4, bestStart + 16); s++) {
    const gL = sampleRulerBody(s - 2);
    const gR = sampleRulerBody(s + 2);
    const step = brightRuler ? gR - gL : gL - gR;
    if (step > bestStep) {
      bestStep = step;
      exactStart = s;
    }
  }

  return {
    startS: exactStart,
    endS: Math.min(maxInBoundsS, bestEnd),
  };
}

/**
 * Estimates exact pixels-per-mm by analyzing the periodic tick comb just inside
 * the ruler's bottom edge using dual-band (1mm fine + 5mm/10mm major) autocorrelation.
 */
function estimateRulerPxPerMm(rgba, w, h, line, startS, endS, thickSrc, brightRuler) {
  const len = Math.floor(endS - startS);
  if (len < 120) {
    return { detected: false, pxPerMm: null, confidence: 0 };
  }

  // Sample two parallel strips inside the ruler's bottom edge:
  // - nearBand: 3%..9% of ruler thickness (contains ALL 1 mm, 5 mm, and 10 mm ticks)
  // - deepBand: 10%..14% of ruler thickness (contains ONLY the taller 5 mm & 10 mm ticks,
  //   staying cleanly BELOW the printed numbers at >=15% thickness!)
  const nearMin = Math.max(2, Math.round(thickSrc * 0.03));
  const nearMax = Math.max(nearMin + 3, Math.round(thickSrc * 0.09));
  const deepMin = Math.max(nearMax + 1, Math.round(thickSrc * 0.105));
  const deepMax = Math.max(deepMin + 2, Math.round(thickSrc * 0.135));

  const nearProf = new Float32Array(len);
  const deepProf = new Float32Array(len);

  for (let i = 0; i < len; i++) {
    const s = startS + i;
    const bx = line.x0 + s * line.ux;
    const by = line.y0 + s * line.uy;

    let nSum = 0;
    let nCnt = 0;
    for (let d = nearMin; d <= nearMax; d++) {
      nSum += sampleGraySrc(rgba, w, h, bx - line.nx * d, by - line.ny * d);
      nCnt++;
    }
    nearProf[i] = nSum / nCnt;

    let dSum = 0;
    let dCnt = 0;
    for (let d = deepMin; d <= deepMax; d++) {
      dSum += sampleGraySrc(rgba, w, h, bx - line.nx * d, by - line.ny * d);
      dCnt++;
    }
    deepProf[i] = dSum / dCnt;
  }

  // High-pass filter each strip (removes specular glare gradients across metal rulers!)
  const nearTicks = extractTickSignal(nearProf, Math.max(7, Math.round(thickSrc * 0.14)), brightRuler);
  const deepTicks = extractTickSignal(deepProf, Math.max(13, Math.round(thickSrc * 0.30)), brightRuler);

  // Use the left-to-center portion of the ruler (up to ~72% of span, where the fingers sit)
  // so perspective foreshortening on the far-right end doesn't bias the scale over the hand!
  const acfLen = Math.min(len, Math.max(Math.round(thickSrc * 3.8), Math.round(len * 0.72)));
  const nearSub = nearTicks.subarray(0, acfLen);
  const deepSub = deepTicks.subarray(0, acfLen);

  // Compute normalized autocorrelation for near (1mm ticks) and deep (5mm/10mm ticks)
  const maxLag = Math.min(Math.floor(acfLen * 0.48), Math.round(thickSrc * 1.4));
  const acfNear = normalizedAcf(nearSub, maxLag);
  const acfDeep = normalizedAcf(deepSub, maxLag);

  // Typical metal/plastic ruler width is 22–38 mm, so 10 mm period is roughly 25%..55% of ruler thickness!
  const minT10 = Math.max(22, Math.round(thickSrc * 0.22));
  const maxT10 = Math.min(maxLag - 2, Math.round(thickSrc * 0.65));

  let bestT10 = -1;
  let bestScore = -Infinity;

  for (let t10 = minT10; t10 <= maxT10; t10 += 0.25) {
    const t5 = t10 * 0.5;
    const t1 = t10 * 0.1;
    if (t1 < 2.2) continue;

    // Metric harmonic verification: strong correlation at 10mm, 5mm, 1mm, 2mm, 3mm, and 20mm
    const s10 = sampleLerp(acfDeep, t10);
    const s5 = sampleLerp(acfDeep, t5);
    const s20 = t10 * 2 < maxLag ? sampleLerp(acfDeep, t10 * 2) : s10 * 0.8;
    const s1 = sampleLerp(acfNear, t1);
    const s2 = sampleLerp(acfNear, t1 * 2);
    const s3 = sampleLerp(acfNear, t1 * 3);
    const s10Near = sampleLerp(acfNear, t10);

    // Penalize half-period aliasing by checking odd half-mm offset (should be negative/low!)
    const antiHalf = sampleLerp(acfNear, t1 * 0.5);

    const score =
      s10 * 1.2 +
      s20 * 0.8 +
      s5 * 0.7 +
      s10Near * 0.6 +
      s1 * 1.1 +
      s2 * 0.7 +
      s3 * 0.5 -
      Math.max(0, antiHalf) * 0.8;

    if (score > bestScore) {
      bestScore = score;
      bestT10 = t10;
    }
  }

  if (bestT10 < 0 || bestScore < 0.75) {
    return { detected: false, pxPerMm: null, confidence: 0 };
  }

  // Fine refinement around bestT10 at 0.05 px resolution using 10mm + 20mm + 30mm deep peaks
  let refinedT10 = bestT10;
  let refinedBest = -Infinity;
  for (let t10 = bestT10 - 1.5; t10 <= bestT10 + 1.5; t10 += 0.05) {
    let sc = sampleLerp(acfDeep, t10) + sampleLerp(acfNear, t10);
    if (t10 * 2 < maxLag) sc += sampleLerp(acfDeep, t10 * 2) + sampleLerp(acfNear, t10 * 2);
    if (t10 * 3 < maxLag) sc += sampleLerp(acfDeep, t10 * 3);
    if (sc > refinedBest) {
      refinedBest = sc;
      refinedT10 = t10;
    }
  }

  const pxPerMm = refinedT10 / 10;
  const confidence = Math.max(0, Math.min(0.99, (bestScore - 0.6) / 2.2));
  const detected = confidence >= 0.25;

  // Locate the actual first tick mark (0 mm) by scanning from the physical left edge
  // past any blank metal/plastic leading margin, verified by 1 mm tick rhythm immediately after it!
  let zeroTickOffsetPx = 0;
  if (detected) {
    zeroTickOffsetPx = findZeroTickOffset(nearTicks, deepTicks, refinedT10);
  }

  return {
    detected,
    pxPerMm,
    confidence,
    zeroTickOffsetPx,
    walkAligned: (targetMm) => walkTicksAlignedToMajor(nearTicks, deepTicks, zeroTickOffsetPx, targetMm, pxPerMm),
  };
}

/**
 * Snaps the starting tick onto the exact 0 mm tall major tick by testing nearby +/-2 mm
 * shifts and picking the alignment whose walked 0, 10, 20, ..., targetMm marks hit the
 * tallest ticks in `deepTicks` (eliminates +/-1 mm off-by-one tick shifts!).
 */
function walkTicksAlignedToMajor(nearTicks, deepTicks, rawStartOffset, targetMm, globalPxPerMm) {
  const n = nearTicks.length;
  const steps = Math.max(1, Math.round(targetMm));

  // First walk from rawStartOffset to record the exact position of every 1 mm tick
  const baseWalk = walkTicksDetailed(nearTicks, rawStartOffset, steps + 3, globalPxPerMm);
  if (!baseWalk.locked) {
    return {
      startOffsetPx: rawStartOffset,
      distPx: targetMm * globalPxPerMm,
      tickLockRate: baseWalk.lockRate,
      foreshorteningPct: 0,
    };
  }

  // Also step backward up to 2 ticks from rawStartOffset so we can test shifts -2, -1, 0, +1, +2
  // Guard: never step onto the physical outer metal edge of the ruler (require interior margin >= 4 px
  // and bright ruler surface visible on BOTH left & right flanks of the candidate tick!)
  const initStep = baseWalk.positions.length >= 2 ? baseWalk.positions[1] - baseWalk.positions[0] : globalPxPerMm;
  const rad = Math.max(1, Math.round(initStep * 0.3));
  let refMax = 1;
  for (let i = Math.floor(n * 0.15); i < Math.floor(n * 0.8); i++) {
    if (nearTicks[i] > refMax) refMax = nearTicks[i];
  }
  const softGate = refMax * 0.12;
  const minInteriorPx = Math.max(4.5, initStep * 0.65);

  const backPositions = [];
  let backPos = rawStartOffset;
  for (let b = 1; b <= 2; b++) {
    const pred = backPos - initStep;
    if (pred < minInteriorPx) break;
    const hitNear = findNearestTickPeak(nearTicks, pred, rad, softGate);
    const hitDeep = findNearestTickPeak(deepTicks, pred, rad, softGate * 0.9);
    const hit = hitDeep !== null ? hitDeep : hitNear;
    if (hit !== null && hit >= minInteriorPx && Math.abs(hit - pred) <= rad) {
      // Ensure this peak is a real tick surrounded by ruler surface (not the physical ruler end)
      const leftFlankIdx = Math.max(0, Math.round(hit - Math.max(2, initStep * 0.42)));
      if (nearTicks[leftFlankIdx] < nearTicks[Math.round(hit)] * 0.65) {
        backPositions.unshift(hit);
        backPos = hit;
        continue;
      }
    }
    break;
  }

  // Unified array of walked tick positions: index `originIdx` corresponds to `rawStartOffset`
  const originIdx = backPositions.length;
  const allPos = [...backPositions, ...baseWalk.positions];

  let bestShift = 0;
  let bestMajorScore = -Infinity;

  // Test integer shifts in [-originIdx .. +2] (only shifts where allPos[startIdx + steps] exists)
  for (let shift = -originIdx; shift <= 2; shift++) {
    const sIdx = originIdx + shift;
    if (sIdx < 0 || sIdx + steps >= allPos.length) continue;

    // Score how strongly the 0, 10, 20, ..., targetMm marks land on tall major ticks (`deepTicks`),
    // plus a secondary bonus for 5, 15, 25, ... medium ticks!
    let majorSum = 0;
    let majorCount = 0;
    let halfSum = 0;
    let halfCount = 0;

    for (let mm = 0; mm <= steps; mm += 10) {
      const p = allPos[sIdx + mm];
      majorSum += Math.max(0, samplePeakLocal(deepTicks, p, 1));
      majorCount++;
    }
    for (let mm = 5; mm < steps; mm += 10) {
      const p = allPos[sIdx + mm];
      halfSum += Math.max(0, samplePeakLocal(deepTicks, p, 1));
      halfCount++;
    }

    // Prefer earliest valid major tick (slight tie-breaker toward shift <= 0 so we pick 0 mm over 10 mm)
    const score =
      (majorCount > 0 ? majorSum / majorCount : 0) * 1.0 +
      (halfCount > 0 ? halfSum / halfCount : 0) * 0.35 -
      Math.max(0, shift) * 0.5;

    if (score > bestMajorScore) {
      bestMajorScore = score;
      bestShift = shift;
    }
  }

  const finalStartIdx = originIdx + bestShift;
  const startOffsetPx = allPos[finalStartIdx];
  const endOffsetPx = allPos[finalStartIdx + steps];

  // Measure left-to-right perspective foreshortening gradient across the walked ticks
  let foreshorteningPct = 0;
  const seg = Math.min(20, Math.floor(steps / 3));
  if (seg >= 8 && finalStartIdx + steps < allPos.length) {
    const leftStep = (allPos[finalStartIdx + seg] - allPos[finalStartIdx]) / seg;
    const rightStep = (allPos[finalStartIdx + steps] - allPos[finalStartIdx + steps - seg]) / seg;
    const avgStep = 0.5 * (leftStep + rightStep);
    if (avgStep > 0.5) {
      foreshorteningPct = ((leftStep - rightStep) / avgStep) * 100;
    }
  }

  return {
    startOffsetPx,
    distPx: endOffsetPx - startOffsetPx,
    tickLockRate: baseWalk.lockRate,
    foreshorteningPct,
  };
}

function samplePeakLocal(arr, pos, rad) {
  const c = Math.round(pos);
  let best = -Infinity;
  for (let d = -rad; d <= rad; d++) {
    const idx = c + d;
    if (idx >= 0 && idx < arr.length && arr[idx] > best) best = arr[idx];
  }
  return best === -Infinity ? 0 : best;
}

/**
 * Walks individual 1 mm ticks starting from the start tick using a bounded adaptive step
 * so local perspective foreshortening across the ruler is tracked accurately right onto
 * every subsequent millimeter mark.
 */
function walkTicksDetailed(nearTicks, startOffset, steps, globalPxPerMm) {
  const n = nearTicks.length;

  // Reference tick height for gating real tick peaks vs flat metal
  let refMax = 1;
  const r0 = Math.floor(n * 0.15);
  const r1 = Math.floor(n * 0.8);
  for (let i = r0; i < r1; i++) {
    if (nearTicks[i] > refMax) refMax = nearTicks[i];
  }
  const peakGate = refMax * 0.14;

  // Estimate initial local 1 mm spacing right near 0 mm (first ~8 ticks)
  let localStep = globalPxPerMm;
  const minStep = globalPxPerMm * 0.82;
  const maxStep = globalPxPerMm * 1.18;

  let seedPos = startOffset;
  let seedSteps = 0;
  let seedDist = 0;
  for (let k = 0; k < 8; k++) {
    const pred = seedPos + localStep;
    const rad = Math.max(1, Math.round(localStep * 0.28));
    const hit = findNearestTickPeak(nearTicks, pred, rad, peakGate);
    if (hit !== null) {
      const d = hit - seedPos;
      if (d >= minStep && d <= maxStep) {
        seedDist += d;
        seedSteps++;
        seedPos = hit;
      } else {
        seedPos = pred;
      }
    } else {
      seedPos = pred;
    }
  }
  if (seedSteps >= 4) {
    localStep = Math.max(minStep, Math.min(maxStep, seedDist / seedSteps));
  }

  let curPos = startOffset;
  let lockedTicks = 0;
  const positions = [curPos];

  for (let k = 0; k < steps; k++) {
    const pred = curPos + localStep;
    if (pred >= n - 2) {
      curPos = pred;
      positions.push(curPos);
      continue;
    }

    const rad = Math.max(1, Math.round(localStep * 0.30));
    const hit = findNearestTickPeak(nearTicks, pred, rad, peakGate);
    if (hit !== null) {
      const actualStep = hit - curPos;
      if (actualStep >= minStep && actualStep <= maxStep) {
        localStep = localStep * 0.82 + actualStep * 0.18;
        curPos = hit;
        lockedTicks++;
        positions.push(curPos);
        continue;
      }
    }
    curPos = pred;
    positions.push(curPos);
  }

  return {
    locked: lockedTicks >= steps * 0.55,
    lockRate: lockedTicks / Math.max(1, steps),
    positions,
  };
}

function findNearestTickPeak(arr, center, rad, gate) {
  const n = arr.length;
  const i0 = Math.max(1, Math.round(center) - rad);
  const i1 = Math.min(n - 2, Math.round(center) + rad);
  let bestIdx = -1;
  let bestVal = gate;

  for (let i = i0; i <= i1; i++) {
    const v = arr[i];
    if (v >= bestVal && v >= arr[i - 1] && v >= arr[i + 1]) {
      bestVal = v;
      bestIdx = i;
    }
  }
  if (bestIdx < 0) return null;

  // Parabolic sub-pixel peak refinement
  const vL = arr[bestIdx - 1];
  const vC = arr[bestIdx];
  const vR = arr[bestIdx + 1];
  const denom = vL - 2 * vC + vR;
  const delta = Math.abs(denom) > 1e-4 ? (0.5 * (vL - vR)) / denom : 0;
  return bestIdx + Math.max(-0.5, Math.min(0.5, delta));
}

/**
 * Finds the exact 0 mm tick mark near the physical left edge of the ruler by scanning
 * for the first crisp dark tick followed by consecutive 1 mm ticks (robust to perspective
 * foreshortening across the ruler, unlike a rigid global-phase comb).
 */
function findZeroTickOffset(nearTicks, deepTicks, t10) {
  const n = nearTicks.length;
  const t1 = t10 / 10;

  // Measure reference tick peak height across the middle of the ruler
  const midStart = Math.floor(n * 0.2);
  const midEnd = Math.floor(n * 0.7);
  let refNearMax = 1;
  for (let i = midStart; i < midEnd; i++) {
    if (nearTicks[i] > refNearMax) refNearMax = nearTicks[i];
  }
  const peakThresh = refNearMax * 0.22;

  // Scan within the first 2.2 cm (covers flush-zero rulers AND rulers with a 3–18 mm blank margin)
  // Stay slightly inside the physical ruler end so the dark outer edge isn't mistaken for tick 0
  const searchEnd = Math.min(n - Math.ceil(t1 * 6), Math.round(t10 * 2.2));
  const minStart = Math.max(4, Math.round(t1 * 0.55));

  for (let i = minStart; i < searchEnd; i++) {
    const v = nearTicks[i];
    if (v < peakThresh) continue;
    // Must be a local peak within +/- 2 px
    if (v < nearTicks[i - 1] || v < nearTicks[i + 1]) continue;

    // Verify this is the start of the real tick comb: check for periodic 1 mm peaks at +1, +2, +3, +4 mm
    let followHits = 0;
    for (let k = 1; k <= 4; k++) {
      const target = Math.round(i + k * t1);
      let bestFollow = 0;
      for (let d = -2; d <= 2; d++) {
        const idx = target + d;
        if (idx >= 0 && idx < n && nearTicks[idx] > bestFollow) {
          bestFollow = nearTicks[idx];
        }
      }
      if (bestFollow >= peakThresh * 0.85) followHits++;
    }

    if (followHits >= 3) {
      // Parabolic sub-pixel peak center
      const vL = nearTicks[i - 1];
      const vR = nearTicks[i + 1];
      const denom = vL - 2 * v + vR;
      const delta = Math.abs(denom) > 1e-4 ? (0.5 * (vL - vR)) / denom : 0;
      let startPos = i + Math.max(-0.5, Math.min(0.5, delta));

      // Step backward 1 mm at a time in case the first 1–2 ticks near the shadowed ruler end
      // were slightly softer than the forward gate (while staying cleanly off the physical ruler edge)
      const backGate = peakThresh * 0.45;
      const rad = Math.max(1, Math.round(t1 * 0.28));
      const minBackPx = Math.max(4.5, t1 * 0.65);
      for (let b = 0; b < 5; b++) {
        const prevPred = startPos - t1;
        if (prevPred < minBackPx) break;
        const prevHit = findNearestTickPeak(nearTicks, prevPred, rad, backGate);
        if (prevHit !== null && prevHit >= minBackPx && Math.abs(prevHit - prevPred) <= rad) {
          startPos = prevHit;
        } else {
          break;
        }
      }

      return startPos;
    }
  }

  return 0;
}

function extractTickSignal(prof, winHalf, brightRuler) {
  const n = prof.length;
  const out = new Float32Array(n);
  // Prefix sum for O(n) local moving average
  const pref = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pref[i + 1] = pref[i] + prof[i];

  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - winHalf);
    const b = Math.min(n - 1, i + winHalf);
    const localMean = (pref[b + 1] - pref[a]) / (b - a + 1);
    // Dark ticks on bright ruler -> localMean - prof[i] > 0
    const v = brightRuler ? localMean - prof[i] : prof[i] - localMean;
    out[i] = v > 0 ? v : 0;
  }

  // Zero-mean normalize
  let mean = 0;
  for (let i = 0; i < n; i++) mean += out[i];
  mean /= n;
  for (let i = 0; i < n; i++) out[i] -= mean;
  return out;
}

function normalizedAcf(sig, maxLag) {
  const n = sig.length;
  const acf = new Float32Array(maxLag + 1);
  let energy = 0;
  for (let i = 0; i < n; i++) energy += sig[i] * sig[i];
  if (energy < 1e-6) return acf;

  acf[0] = 1;
  for (let lag = 1; lag <= maxLag; lag++) {
    let sum = 0;
    const lim = n - lag;
    for (let i = 0; i < lim; i++) {
      sum += sig[i] * sig[i + lag];
    }
    // Scale by (n / lim) so longer lags (20mm, 30mm) don't artificially decay
    acf[lag] = (sum / energy) * (n / lim);
  }
  return acf;
}

function sampleLerp(arr, idx) {
  if (idx < 0 || idx >= arr.length - 1) return 0;
  const i0 = Math.floor(idx);
  const f = idx - i0;
  return arr[i0] * (1 - f) + arr[i0 + 1] * f;
}
