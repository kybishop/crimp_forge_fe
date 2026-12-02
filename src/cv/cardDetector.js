import { CARD } from '../config.js';
import { dist, orderQuadCorners } from './homography.js';

/**
 * Pure-JS TypedArray credit/ID card detector (ISO/IEC 7810 ID-1, aspect ratio 1.5858).
 * Combines color-aware Sobel gradients, straight line segment extraction,
 * connected-component oriented bounding quads, and sub-pixel IRLS edge refinement
 * (which automatically ignores the 3.18 mm rounded card corners).
 */

export function detectCardQuad(srcRgba, srcW, srcH) {
  const maxWorkDim = 640;
  const scale = Math.min(1, maxWorkDim / Math.max(srcW, srcH));
  const w = Math.max(64, Math.round(srcW * scale));
  const h = Math.max(64, Math.round(srcH * scale));
  const invScaleX = srcW / w;
  const invScaleY = srcH / h;

  const work = downscaleRgba(srcRgba, srcW, srcH, w, h);
  const { gx, gy, mag } = computeColorSobel(work, w, h);

  const candidates = [];

  // Strategy A: Edge-chain straight line segments -> orthogonal parallel pairs
  const lineQuads = findQuadsFromLineSegments(gx, gy, mag, w, h);
  for (const q of lineQuads) candidates.push({ quad: q, source: 'lines' });

  // Strategy B: Background-contrast & luminance blob rectangles
  const blobQuads = findQuadsFromBlobs(work, w, h);
  for (const q of blobQuads) candidates.push({ quad: q, source: 'blobs' });

  let best = null;
  let bestScore = -Infinity;

  for (const cand of candidates) {
    const ordered = safeOrderQuad(cand.quad);
    if (!ordered) continue;
    const score = scoreQuadCandidate(ordered, work, gx, gy, mag, w, h);
    if (score > bestScore) {
      bestScore = score;
      best = { quad: ordered, score, source: cand.source };
    }
  }

  if (!best || bestScore < 0.28) {
    // Low-confidence fallback: place a sensible default card quad in upper-center (clamped for ultrawide photos)
    const ch = Math.min((srcW * 0.48) / CARD.ASPECT_RATIO, srcH * 0.46);
    const cw = ch * CARD.ASPECT_RATIO;
    const cx = srcW * 0.5;
    const cy = Math.max(ch * 0.5 + 8, srcH * 0.3);
    const fallback = [
      { x: cx - cw / 2, y: cy - ch / 2 },
      { x: cx + cw / 2, y: cy - ch / 2 },
      { x: cx + cw / 2, y: cy + ch / 2 },
      { x: cx - cw / 2, y: cy + ch / 2 },
    ];
    return {
      corners: fallback,
      confidence: 0,
      detected: false,
      method: 'fallback',
      aspectErrorPct: 0,
      edgeSharpness: 0,
    };
  }

  // Scale winning quad back to source coordinates (exact per-axis pixel-center mapping) and refine sub-pixel edges
  const srcQuad = best.quad.map((p) => ({
    x: (p.x + 0.5) * invScaleX - 0.5,
    y: (p.y + 0.5) * invScaleY - 0.5,
  }));
  const refined = refineQuadSubpixel(srcQuad, srcRgba, srcW, srcH);
  const finalOrdered = safeOrderQuad(refined) || srcQuad;

  const confidence = Math.max(0.1, Math.min(0.99, (bestScore - 0.22) / 0.72));
  const wAvg = 0.5 * (dist(finalOrdered[0], finalOrdered[1]) + dist(finalOrdered[3], finalOrdered[2]));
  const hAvg = 0.5 * (dist(finalOrdered[0], finalOrdered[3]) + dist(finalOrdered[1], finalOrdered[2]));
  const apparentAspect = wAvg / Math.max(1e-3, hAvg);
  const aspectErrorPct = (Math.abs(apparentAspect - CARD.ASPECT_RATIO) / CARD.ASPECT_RATIO) * 100;

  return {
    corners: finalOrdered,
    confidence,
    detected: confidence >= 0.35,
    method: best.source,
    aspectErrorPct,
    edgeSharpness: measureQuadSharpness(finalOrdered, srcRgba, srcW, srcH),
  };
}

function measureQuadSharpness(quad, rgba, w, h) {
  let sum = 0;
  let cnt = 0;
  for (let e = 0; e < 4; e++) {
    const a = quad[e];
    const b = quad[(e + 1) % 4];
    const edx = b.x - a.x;
    const edy = b.y - a.y;
    const elen = Math.hypot(edx, edy) || 1;
    const nx = edy / elen;
    const ny = -edx / elen;
    for (let s = 0; s < 10; s++) {
      const t = 0.15 + (0.7 * s) / 9;
      const g = sampleNormalGradient(rgba, w, h, a.x + edx * t, a.y + edy * t, nx, ny);
      sum += g;
      cnt++;
    }
  }
  return cnt > 0 ? sum / cnt : 0;
}

function downscaleRgba(src, sw, sh, dw, dh) {
  if (sw === dw && sh === dh) return src;
  const dst = new Uint8ClampedArray(dw * dh * 4);
  const rx = sw / dw;
  const ry = sh / dh;

  // Exact fractional-weight area downsampling eliminates nearest-neighbor aliasing on wood grain
  // and keeps sub-pixel edge positions unbiased & deterministic across CPU/GPU canvas decoders.
  for (let y = 0; y < dh; y++) {
    const fy0 = y * ry;
    const fy1 = Math.min(sh, (y + 1) * ry);
    const sy0 = Math.floor(fy0);
    const sy1 = Math.min(sh - 1, Math.ceil(fy1) - 1);
    for (let x = 0; x < dw; x++) {
      const fx0 = x * rx;
      const fx1 = Math.min(sw, (x + 1) * rx);
      const sx0 = Math.floor(fx0);
      const sx1 = Math.min(sw - 1, Math.ceil(fx1) - 1);
      let r = 0,
        g = 0,
        b = 0,
        wSum = 0;
      for (let sy = sy0; sy <= sy1; sy++) {
        const wy = Math.min(sy + 1, fy1) - Math.max(sy, fy0);
        const row = sy * sw;
        for (let sx = sx0; sx <= sx1; sx++) {
          const wx = Math.min(sx + 1, fx1) - Math.max(sx, fx0);
          const wt = wx * wy;
          const si = (row + sx) * 4;
          r += src[si] * wt;
          g += src[si + 1] * wt;
          b += src[si + 2] * wt;
          wSum += wt;
        }
      }
      const inv = wSum > 0 ? 1 / wSum : 1;
      const di = (y * dw + x) * 4;
      dst[di] = r * inv;
      dst[di + 1] = g * inv;
      dst[di + 2] = b * inv;
      dst[di + 3] = 255;
    }
  }
  return dst;
}

/**
 * Computes color-aware Sobel gradient (takes channel with maximum edge magnitude
 * after light 3x3 smoothing so colored cards on equal-luminance desks still pop).
 */
function computeColorSobel(rgba, w, h) {
  const n = w * h;
  const r = new Float32Array(n);
  const g = new Float32Array(n);
  const b = new Float32Array(n);

  // Separable 3x3 Gaussian [1, 2, 1] / 4
  const tmpR = new Float32Array(n);
  const tmpG = new Float32Array(n);
  const tmpB = new Float32Array(n);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < w - 1 ? x + 1 : w - 1;
      const i0 = (row + xm) * 4;
      const i1 = (row + x) * 4;
      const i2 = (row + xp) * 4;
      tmpR[row + x] = (rgba[i0] + 2 * rgba[i1] + rgba[i2]) * 0.25;
      tmpG[row + x] = (rgba[i0 + 1] + 2 * rgba[i1 + 1] + rgba[i2 + 1]) * 0.25;
      tmpB[row + x] = (rgba[i0 + 2] + 2 * rgba[i1 + 2] + rgba[i2 + 2]) * 0.25;
    }
  }

  for (let y = 0; y < h; y++) {
    const ym = (y > 0 ? y - 1 : 0) * w;
    const yc = y * w;
    const yp = (y < h - 1 ? y + 1 : h - 1) * w;
    for (let x = 0; x < w; x++) {
      r[yc + x] = (tmpR[ym + x] + 2 * tmpR[yc + x] + tmpR[yp + x]) * 0.25;
      g[yc + x] = (tmpG[ym + x] + 2 * tmpG[yc + x] + tmpG[yp + x]) * 0.25;
      b[yc + x] = (tmpB[ym + x] + 2 * tmpB[yc + x] + tmpB[yp + x]) * 0.25;
    }
  }

  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  const mag = new Float32Array(n);

  for (let y = 1; y < h - 1; y++) {
    const ym = (y - 1) * w;
    const yc = y * w;
    const yp = (y + 1) * w;
    for (let x = 1; x < w - 1; x++) {
      const rgx =
        -r[ym + x - 1] + r[ym + x + 1] - 2 * r[yc + x - 1] + 2 * r[yc + x + 1] - r[yp + x - 1] + r[yp + x + 1];
      const rgy = -r[ym + x - 1] - 2 * r[ym + x] - r[ym + x + 1] + r[yp + x - 1] + 2 * r[yp + x] + r[yp + x + 1];

      const ggx =
        -g[ym + x - 1] + g[ym + x + 1] - 2 * g[yc + x - 1] + 2 * g[yc + x + 1] - g[yp + x - 1] + g[yp + x + 1];
      const ggy = -g[ym + x - 1] - 2 * g[ym + x] - g[ym + x + 1] + g[yp + x - 1] + 2 * g[yp + x] + g[yp + x + 1];

      const bgx =
        -b[ym + x - 1] + b[ym + x + 1] - 2 * b[yc + x - 1] + 2 * b[yc + x + 1] - b[yp + x - 1] + b[yp + x + 1];
      const bgy = -b[ym + x - 1] - 2 * b[ym + x] - b[ym + x + 1] + b[yp + x - 1] + 2 * b[yp + x] + b[yp + x + 1];

      const rm = rgx * rgx + rgy * rgy;
      const gm = ggx * ggx + ggy * ggy;
      const bm = bgx * bgx + bgy * bgy;

      const idx = yc + x;
      if (rm >= gm && rm >= bm) {
        gx[idx] = rgx * 0.25;
        gy[idx] = rgy * 0.25;
        mag[idx] = Math.sqrt(rm) * 0.25;
      } else if (gm >= bm) {
        gx[idx] = ggx * 0.25;
        gy[idx] = ggy * 0.25;
        mag[idx] = Math.sqrt(gm) * 0.25;
      } else {
        gx[idx] = bgx * 0.25;
        gy[idx] = bgy * 0.25;
        mag[idx] = Math.sqrt(bm) * 0.25;
      }
    }
  }

  return { gx, gy, mag };
}

/**
 * Strategy A: Non-max suppression -> edge chain tracing -> straight segment extraction ->
 * orthogonal parallel line pairs -> quad intersection candidates.
 */
function findQuadsFromLineSegments(gx, gy, mag, w, h) {
  const n = w * h;
  const nms = new Float32Array(n);

  // Sample magnitudes to pick adaptive threshold
  const hist = new Uint32Array(256);
  let nonZero = 0;

  for (let y = 2; y < h - 2; y++) {
    const row = y * w;
    for (let x = 2; x < w - 2; x++) {
      const idx = row + x;
      const m = mag[idx];
      if (m < 8) continue;

      const angle = ((Math.atan2(gy[idx], gx[idx]) * 180) / Math.PI + 180) % 180;
      let m1 = 0;
      let m2 = 0;
      if (angle < 22.5 || angle >= 157.5) {
        m1 = mag[idx - 1];
        m2 = mag[idx + 1];
      } else if (angle < 67.5) {
        m1 = mag[idx - w - 1];
        m2 = mag[idx + w + 1];
      } else if (angle < 112.5) {
        m1 = mag[idx - w];
        m2 = mag[idx + w];
      } else {
        m1 = mag[idx - w + 1];
        m2 = mag[idx + w - 1];
      }

      if (m >= m1 && m >= m2) {
        nms[idx] = m;
        hist[Math.min(255, m | 0)]++;
        nonZero++;
      }
    }
  }

  if (nonZero < 50) return [];

  // Adaptive high threshold capped at 24 so high-contrast wood grain or dark left edges
  // never starve a glare-softened metallic card edge on the opposite side!
  let acc = 0;
  let highT = 18;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= nonZero * 0.68) {
      highT = Math.min(24, Math.max(12, i));
      break;
    }
  }
  const lowT = Math.max(7, highT * 0.45);

  // Hysteresis thresholding
  const edges = new Uint8Array(n);
  const stack = new Int32Array(n);
  let sp = 0;
  for (let i = 0; i < n; i++) {
    if (nms[i] >= highT) {
      edges[i] = 2;
      stack[sp++] = i;
    } else if (nms[i] >= lowT) {
      edges[i] = 1;
    }
  }
  while (sp > 0) {
    const idx = stack[--sp];
    const x = idx % w;
    const y = (idx - x) / w;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx > 1 && nx < w - 2 && ny > 1 && ny < h - 2) {
          const ni = ny * w + nx;
          if (edges[ni] === 1) {
            edges[ni] = 2;
            stack[sp++] = ni;
          }
        }
      }
    }
  }

  // Trace edge chains using gradient-tangent consistency
  const visited = new Uint8Array(n);
  const rawSegments = [];
  const minRawLen = Math.max(10, Math.min(w, h) * 0.025);
  const minFinalLen = Math.max(22, Math.min(w, h) * 0.065);

  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const startIdx = y * w + x;
      if (edges[startIdx] !== 2 || visited[startIdx]) continue;

      // Grow region of edge pixels with similar gradient orientation (within 15 deg)
      const seedAng = Math.atan2(gy[startIdx], gx[startIdx]);
      const seedCos = Math.cos(seedAng);
      const seedSin = Math.sin(seedAng);

      const pts = [];
      const queue = [startIdx];
      visited[startIdx] = 1;

      let qi = 0;
      while (qi < queue.length) {
        const cur = queue[qi++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        pts.push({ x: cx, y: cy, w: mag[cur] });

        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx <= 1 || nx >= w - 2 || ny <= 1 || ny >= h - 2) continue;
            const ni = ny * w + nx;
            if (edges[ni] !== 2 || visited[ni]) continue;

            const m = mag[ni];
            if (m < 1e-3) continue;
            const dot = Math.abs((gx[ni] * seedCos + gy[ni] * seedSin) / m);
            if (dot > 0.94) {
              // within ~20 deg
              visited[ni] = 1;
              queue.push(ni);
            }
          }
        }
      }

      if (pts.length >= minRawLen * 0.7) {
        const seg = fitSegmentFromPoints(pts);
        if (seg && seg.len >= minRawLen) {
          rawSegments.push(seg);
        }
      }
    }
  }

  // Merge collinear segments (bridges glare spots, dark bands, or text interrupting a card edge,
  // while capping longitudinal gap so a card edge never fuses with distant wood grain!)
  const maxMergeGap = Math.max(45, Math.min(w, h) * 0.14);
  const segments = mergeCollinearSegments(rawSegments, minFinalLen, maxMergeGap);
  if (segments.length < 4) return [];

  // Rank segments by edge sharpness (meanMag^2 * cappedLen) so faint full-width bamboo/wood grain
  // never outranks crisp card edges (keep long lines too in case a card edge merges with wood grain!)
  const rankCardSeg = (s) => {
    const cappedLen = Math.min(s.len, Math.max(w, h) * 0.48);
    const meanMag = s.meanMag || s.score / Math.max(1, s.len);
    return meanMag * meanMag * cappedLen;
  };
  const horiz = segments
    .filter((s) => s.angle <= 45 || s.angle >= 135)
    .sort((a, b) => rankCardSeg(b) - rankCardSeg(a))
    .slice(0, 44);
  const vert = segments
    .filter((s) => s.angle > 45 && s.angle < 135)
    .sort((a, b) => rankCardSeg(b) - rankCardSeg(a))
    .slice(0, 44);
  const topSegs = [...horiz, ...vert];

  // Group into parallel pairs and orthogonal pairs
  const quads = [];
  const minSide = Math.min(w, h) * 0.1;
  const maxSide = Math.max(w, h) * 0.85;

  // Find candidate parallel pairs (ranked by sharpness so crisp card edges beat faint wood grain!)
  const parallelPairs = [];
  for (let i = 0; i < topSegs.length; i++) {
    for (let j = i + 1; j < topSegs.length; j++) {
      const a = topSegs[i];
      const b = topSegs[j];
      const angleDiff = angleDiffMod180(a.angle, b.angle);
      if (angleDiff > 14) continue; // Allow perspective convergence up to 14 deg

      // Distance between segment midpoints perpendicular to average direction
      const sep = pointLineDist(b.mx, b.my, a);
      if (sep < minSide || sep > maxSide) continue;

      // Require some overlap along the shared tangent direction
      const overlap = longitudinalOverlap(a, b);
      if (overlap < -sep * 0.5) continue;

      const ra = rankCardSeg(a);
      const rb = rankCardSeg(b);
      parallelPairs.push({
        a,
        b,
        sep,
        angle: meanAngleMod180(a.angle, b.angle),
        strength: Math.min(ra, rb) * 0.65 + (ra + rb) * 0.25,
      });
    }
  }

  const hPairs = parallelPairs
    .filter((p) => p.angle <= 45 || p.angle >= 135)
    .sort((p1, p2) => p2.strength - p1.strength)
    .slice(0, 35);
  const vPairs = parallelPairs
    .filter((p) => p.angle > 45 && p.angle < 135)
    .sort((p1, p2) => p2.strength - p1.strength)
    .slice(0, 35);
  const topPairs = [...hPairs, ...vPairs];

  for (let i = 0; i < topPairs.length; i++) {
    for (let j = i + 1; j < topPairs.length; j++) {
      const p1 = topPairs[i];
      const p2 = topPairs[j];
      const orthoDiff = Math.abs(angleDiffMod180(p1.angle, p2.angle) - 90);
      if (orthoDiff > 16) continue;

      // Aspect ratio quick filter
      const ratio = Math.max(p1.sep, p2.sep) / Math.max(1, Math.min(p1.sep, p2.sep));
      if (ratio < 1.2 || ratio > 2.05) continue;

      const c0 = intersectLines(p1.a, p2.a);
      const c1 = intersectLines(p1.a, p2.b);
      const c2 = intersectLines(p1.b, p2.b);
      const c3 = intersectLines(p1.b, p2.a);
      if (!c0 || !c1 || !c2 || !c3) continue;

      const quad = [c0, c1, c2, c3];
      let inBounds = true;
      for (const c of quad) {
        if (c.x < -w * 0.08 || c.x > w * 1.08 || c.y < -h * 0.08 || c.y > h * 1.08) {
          inBounds = false;
          break;
        }
      }
      if (inBounds) quads.push(quad);
    }
  }

  // 3-Edge ISO ID-1 completion: if specular glare washes out one short side of a shiny/metallic card,
  // project the missing 4th side at exact distance `sep * 1.5858` from a strong Top/Bottom pair + 1 vertical side!
  const cardHeightPairs = hPairs.filter((hp) => hp.sep * CARD.ASPECT_RATIO <= maxSide);
  for (const hp of cardHeightPairs.slice(0, 32)) {
    const expectedW = hp.sep * CARD.ASPECT_RATIO;
    if (expectedW < minSide || expectedW > maxSide) continue;
    for (const vs of vert.slice(0, 24)) {
      const orthoDiff = Math.abs(angleDiffMod180(hp.angle, vs.angle) - 90);
      if (orthoDiff > 14) continue;

      const cTop = intersectLines(hp.a, vs);
      const cBot = intersectLines(hp.b, vs);
      if (!cTop || !cBot) continue;

      // Tangent direction along horizontal pair
      const hRad = (hp.angle * Math.PI) / 180;
      const hx = Math.cos(hRad);
      const hy = Math.sin(hRad);

      for (const dir of [1, -1]) {
        const quad = [
          cTop,
          { x: cTop.x + dir * hx * expectedW, y: cTop.y + dir * hy * expectedW },
          { x: cBot.x + dir * hx * expectedW, y: cBot.y + dir * hy * expectedW },
          cBot,
        ];
        let inBounds = true;
        for (const c of quad) {
          if (c.x < -w * 0.05 || c.x > w * 1.05 || c.y < -h * 0.05 || c.y > h * 1.05) {
            inBounds = false;
            break;
          }
        }
        if (inBounds) quads.push(quad);
      }
    }
  }

  return quads;
}

function fitSegmentFromPoints(pts) {
  let sw = 0,
    mx = 0,
    my = 0;
  for (const p of pts) {
    sw += p.w;
    mx += p.x * p.w;
    my += p.y * p.w;
  }
  mx /= sw;
  my /= sw;

  let cxx = 0,
    cxy = 0,
    cyy = 0;
  for (const p of pts) {
    const dx = p.x - mx;
    const dy = p.y - my;
    cxx += p.w * dx * dx;
    cxy += p.w * dx * dy;
    cyy += p.w * dy * dy;
  }

  // Principal axis direction (tangent of line segment)
  const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  const ux = Math.cos(theta);
  const uy = Math.sin(theta);
  const nx = -uy;
  const ny = ux;

  // Reject blobs that are too thick perpendicular to line
  let tMin = Infinity,
    tMax = -Infinity;
  let perpSum = 0;
  for (const p of pts) {
    const dx = p.x - mx;
    const dy = p.y - my;
    const t = dx * ux + dy * uy;
    const d = Math.abs(dx * nx + dy * ny);
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
    perpSum += d;
  }

  const len = tMax - tMin;
  const meanPerp = perpSum / pts.length;
  if (len < 12 || meanPerp > 2.5) return null;

  const angleDeg = ((theta * 180) / Math.PI + 180) % 180;
  const meanMag = Math.min(90, sw / pts.length);
  return {
    x1: mx + tMin * ux,
    y1: my + tMin * uy,
    x2: mx + tMax * ux,
    y2: my + tMax * uy,
    mx,
    my,
    ux,
    uy,
    nx,
    ny,
    c: -(nx * mx + ny * my), // nx*x + ny*y + c = 0
    len,
    meanMag,
    angle: angleDeg,
    score: len * meanMag,
  };
}

function mergeCollinearSegments(raw, minFinalLen, maxGap = 80) {
  const used = new Uint8Array(raw.length);
  const merged = [];

  for (let i = 0; i < raw.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    let group = [raw[i]];

    for (let j = i + 1; j < raw.length; j++) {
      if (used[j]) continue;
      if (angleDiffMod180(raw[i].angle, raw[j].angle) > 5) continue;
      const d1 = pointLineDist(raw[j].x1, raw[j].y1, raw[i]);
      const d2 = pointLineDist(raw[j].x2, raw[j].y2, raw[i]);
      if (d1 < 4.5 && d2 < 4.5) {
        // Require segments to be reasonably close along their shared line
        if (longitudinalOverlap(raw[i], raw[j]) < -maxGap) continue;
        used[j] = 1;
        group.push(raw[j]);
      }
    }

    if (group.length === 1) {
      if (group[0].len >= minFinalLen) merged.push(group[0]);
    } else {
      // Refit across all endpoints weighted by segment lengths
      const pts = [];
      let totalScore = 0;
      let weightedMag = 0;
      let lenSum = 0;
      for (const s of group) {
        pts.push({ x: s.x1, y: s.y1, w: s.len });
        pts.push({ x: s.x2, y: s.y2, w: s.len });
        totalScore += s.score;
        weightedMag += (s.meanMag || s.score / Math.max(1, s.len)) * s.len;
        lenSum += s.len;
      }
      const refit = fitSegmentFromPoints(pts);
      if (refit && refit.len >= minFinalLen) {
        refit.score = totalScore;
        refit.meanMag = weightedMag / Math.max(1, lenSum);
        merged.push(refit);
      }
    }
  }

  return merged;
}

function pointLineDist(x, y, line) {
  return Math.abs(line.nx * x + line.ny * y + line.c);
}

function intersectLines(l1, l2) {
  const det = l1.nx * l2.ny - l2.nx * l1.ny;
  if (Math.abs(det) < 1e-6) return null;
  const x = (l1.ny * l2.c - l2.ny * l1.c) / det;
  const y = (l2.nx * l1.c - l1.nx * l2.c) / det;
  return { x, y };
}

function angleDiffMod180(a, b) {
  const d = Math.abs(a - b) % 180;
  return d > 90 ? 180 - d : d;
}

function meanAngleMod180(a, b) {
  const ra = (a * Math.PI) / 90;
  const rb = (b * Math.PI) / 90;
  const avg = (Math.atan2(Math.sin(ra) + Math.sin(rb), Math.cos(ra) + Math.cos(rb)) * 90) / Math.PI;
  return (avg + 180) % 180;
}

function longitudinalOverlap(a, b) {
  const proj = (x, y) => (x - a.mx) * a.ux + (y - a.my) * a.uy;
  const a1 = proj(a.x1, a.y1),
    a2 = proj(a.x2, a.y2);
  const b1 = proj(b.x1, b.y1),
    b2 = proj(b.x2, b.y2);
  const minA = Math.min(a1, a2),
    maxA = Math.max(a1, a2);
  const minB = Math.min(b1, b2),
    maxB = Math.max(b1, b2);
  return Math.min(maxA, maxB) - Math.max(minA, minB);
}

/**
 * Strategy B: Finds large rectangular blobs that contrast with the surrounding surface
 * (samples BOTH outer border AND mid-side table margins so a countertop behind a cutting
 * board never corrupts the background estimate!).
 */
function findQuadsFromBlobs(rgba, w, h) {
  const n = w * h;
  const bgCandidates = [];

  // Reference 1: Upper & side image borders (classic single-table photo)
  let br = 0,
    bg = 0,
    bb = 0,
    bc = 0;
  const sampleBorder = (x, y) => {
    const i = (y * w + x) * 4;
    br += rgba[i];
    bg += rgba[i + 1];
    bb += rgba[i + 2];
    bc++;
  };
  for (let x = 0; x < w; x += 4) {
    sampleBorder(x, 4);
    sampleBorder(x, 12);
  }
  for (let y = 0; y < Math.floor(h * 0.55); y += 4) {
    sampleBorder(4, y);
    sampleBorder(w - 5, y);
  }
  bgCandidates.push([br / bc, bg / bc, bb / bc]);

  // Reference 2: Mid-height left & right margins (captures cutting board / paper surface cleanly!)
  let mr = 0,
    mg = 0,
    mb = 0,
    mc = 0;
  for (let y = Math.floor(h * 0.22); y < Math.floor(h * 0.62); y += 3) {
    for (const x of [Math.floor(w * 0.08), Math.floor(w * 0.14), Math.floor(w * 0.86), Math.floor(w * 0.92)]) {
      const i = (y * w + x) * 4;
      mr += rgba[i];
      mg += rgba[i + 1];
      mb += rgba[i + 2];
      mc++;
    }
  }
  if (mc > 0) bgCandidates.push([mr / mc, mg / mc, mb / mc]);

  const quads = [];
  const distMap = new Float32Array(n);
  const minArea = n * 0.025;
  const maxArea = n * 0.42;

  for (const [refR, refG, refB] of bgCandidates) {
    let meanD = 0;
    for (let i = 0; i < n; i++) {
      const dr = rgba[i * 4] - refR;
      const dg = rgba[i * 4 + 1] - refG;
      const db = rgba[i * 4 + 2] - refB;
      const d = Math.sqrt(dr * dr + dg * dg + db * db);
      distMap[i] = d;
      meanD += d;
    }
    meanD /= n;

    const thresholds = [Math.max(25, meanD * 1.15), Math.max(40, meanD * 1.65)];

    for (const thresh of thresholds) {
      const visited = new Uint8Array(n);

      for (let y = 4; y < h - 4; y += 3) {
        for (let x = 4; x < w - 4; x += 3) {
          const idx = y * w + x;
          if (visited[idx] || distMap[idx] < thresh) continue;

          const queue = [idx];
          visited[idx] = 1;
          let qi = 0;
          let touchesBottom = false;

          while (qi < queue.length) {
            const cur = queue[qi++];
            const cx = cur % w;
            const cy = (cur - cx) / w;
            if (cy >= h - 3) touchesBottom = true;

            if (cx > 1) {
              const ni = cur - 1;
              if (!visited[ni] && distMap[ni] >= thresh) {
                visited[ni] = 1;
                queue.push(ni);
              }
            }
            if (cx < w - 2) {
              const ni = cur + 1;
              if (!visited[ni] && distMap[ni] >= thresh) {
                visited[ni] = 1;
                queue.push(ni);
              }
            }
            if (cy > 1) {
              const ni = cur - w;
              if (!visited[ni] && distMap[ni] >= thresh) {
                visited[ni] = 1;
                queue.push(ni);
              }
            }
            if (cy < h - 2) {
              const ni = cur + w;
              if (!visited[ni] && distMap[ni] >= thresh) {
                visited[ni] = 1;
                queue.push(ni);
              }
            }
          }

          // Ignore blobs touching the bottom border (that's usually the hand/arm!)
          if (touchesBottom || queue.length < minArea || queue.length > maxArea) continue;

          const obb = fitOrientedBox(queue, w);
          if (obb && obb.fillRatio > 0.72 && obb.aspect >= 1.2 && obb.aspect <= 1.98) {
            quads.push(obb.corners);
          }
        }
      }
    }
  }

  return quads;
}

function fitOrientedBox(pixelIndices, w) {
  let mx = 0,
    my = 0;
  const step = Math.max(1, Math.floor(pixelIndices.length / 4000));
  let count = 0;

  for (let i = 0; i < pixelIndices.length; i += step) {
    const idx = pixelIndices[i];
    mx += idx % w;
    my += (idx / w) | 0;
    count++;
  }
  mx /= count;
  my /= count;

  let cxx = 0,
    cxy = 0,
    cyy = 0;
  for (let i = 0; i < pixelIndices.length; i += step) {
    const idx = pixelIndices[i];
    const dx = (idx % w) - mx;
    const dy = ((idx / w) | 0) - my;
    cxx += dx * dx;
    cxy += dx * dy;
    cyy += dy * dy;
  }

  const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  const ux = Math.cos(theta);
  const uy = Math.sin(theta);
  const vx = -uy;
  const vy = ux;

  let uMin = Infinity,
    uMax = -Infinity;
  let vMin = Infinity,
    vMax = -Infinity;
  for (let i = 0; i < pixelIndices.length; i += step) {
    const idx = pixelIndices[i];
    const dx = (idx % w) - mx;
    const dy = ((idx / w) | 0) - my;
    const u = dx * ux + dy * uy;
    const v = dx * vx + dy * vy;
    if (u < uMin) uMin = u;
    if (u > uMax) uMax = u;
    if (v < vMin) vMin = v;
    if (v > vMax) vMax = v;
  }

  const bw = uMax - uMin;
  const bh = vMax - vMin;
  if (bw < 20 || bh < 20) return null;

  const boxArea = bw * bh;
  const fillRatio = pixelIndices.length / boxArea;
  const aspect = Math.max(bw, bh) / Math.min(bw, bh);

  const pt = (u, v) => ({ x: mx + u * ux + v * vx, y: my + u * uy + v * vy });
  return {
    corners: [pt(uMin, vMin), pt(uMax, vMin), pt(uMax, vMax), pt(uMin, vMax)],
    fillRatio,
    aspect,
  };
}

function safeOrderQuad(quad) {
  if (!quad || quad.length !== 4) return null;
  for (const p of quad) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  }
  const ordered = orderQuadCorners(quad);
  // Ensure strictly convex
  for (let i = 0; i < 4; i++) {
    const a = ordered[i];
    const b = ordered[(i + 1) % 4];
    const c = ordered[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (cross <= 0) return null;
  }
  return ordered;
}

function quadArea(q) {
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) * 0.5;
}

function scoreQuadCandidate(quad, rgba, gx, gy, mag, w, h) {
  const area = quadArea(quad);
  const imgArea = w * h;
  const areaFrac = area / imgArea;
  if (areaFrac < 0.02 || areaFrac > 0.48) return -1;

  // Check corner angles & measure rectangularity (closeness to 90 deg)
  let maxAngDev = 0;
  for (let i = 0; i < 4; i++) {
    const prev = quad[(i + 3) % 4];
    const curr = quad[i];
    const next = quad[(i + 1) % 4];
    const v1x = prev.x - curr.x,
      v1y = prev.y - curr.y;
    const v2x = next.x - curr.x,
      v2y = next.y - curr.y;
    const d1 = Math.hypot(v1x, v1y);
    const d2 = Math.hypot(v2x, v2y);
    if (d1 < 18 || d2 < 18) return -1;
    const cosAng = (v1x * v2x + v1y * v2y) / (d1 * d2);
    const angDeg = (Math.acos(Math.max(-1, Math.min(1, cosAng))) * 180) / Math.PI;
    if (angDeg < 68 || angDeg > 112) return -1;
    const dev = Math.abs(angDeg - 90);
    if (dev > maxAngDev) maxAngDev = dev;
  }
  const rectScore = Math.max(0, 1 - maxAngDev / 22);

  // Aspect ratio score vs ISO ID-1 (1.5858)
  const wAvg = 0.5 * (dist(quad[0], quad[1]) + dist(quad[3], quad[2]));
  const hAvg = 0.5 * (dist(quad[0], quad[3]) + dist(quad[1], quad[2]));
  const aspect = wAvg / Math.max(1e-3, hAvg);
  if (aspect < 1.25 || aspect > 2.0) return -1;
  const aspectErr = Math.abs(aspect - CARD.ASPECT_RATIO) / CARD.ASPECT_RATIO;
  const aspectScore = Math.max(0, 1 - aspectErr * 3.0);

  // Opposing edge symmetry (parallelism / mild perspective)
  const wSym =
    Math.min(dist(quad[0], quad[1]), dist(quad[3], quad[2])) / Math.max(dist(quad[0], quad[1]), dist(quad[3], quad[2]));
  const hSym =
    Math.min(dist(quad[0], quad[3]), dist(quad[1], quad[2])) / Math.max(dist(quad[0], quad[3]), dist(quad[1], quad[2]));
  if (wSym < 0.72 || hSym < 0.72) return -1;

  // Edge alignment & half-edge continuity along the middle 76% of all 4 edges (avoids rounded corners).
  // Checking BOTH halves of every edge kills fake tall quads that extend through blank table/cutting-board
  // space up to a countertop seam!
  let totalEdgeScore = 0;
  let totalContrast = 0;
  const edgeSupports = [];
  const edgeHalfMins = [];
  const edgeContrasts = [];

  for (let e = 0; e < 4; e++) {
    const a = quad[e];
    const b = quad[(e + 1) % 4];
    const edx = b.x - a.x;
    const edy = b.y - a.y;
    const elen = Math.hypot(edx, edy);
    const nx = edy / elen; // Outward normal (for CW quad in image coords, inward is (-edy, edx))
    const ny = -edx / elen;

    const samples = 20;
    let hitsA = 0;
    let hitsB = 0;
    let contrastSum = 0;

    for (let s = 0; s < samples; s++) {
      const t = 0.12 + (0.76 * s) / (samples - 1);
      const px = a.x + edx * t;
      const py = a.y + edy * t;

      // Search +/-2px along normal for max normal-aligned gradient
      let bestG = 0;
      for (let d = -2; d <= 2; d++) {
        const sx = Math.round(px + nx * d);
        const sy = Math.round(py + ny * d);
        if (sx < 1 || sx >= w - 1 || sy < 1 || sy >= h - 1) continue;
        const idx = sy * w + sx;
        const gNormal = Math.abs(gx[idx] * nx + gy[idx] * ny);
        if (gNormal > bestG) bestG = gNormal;
      }
      if (bestG > 12) {
        if (s < 10) hitsA++;
        else hitsB++;
      }

      // Check color contrast 8px outside vs 6px inside (catches false internal cuts on longer strips)
      const ox = Math.round(px + nx * 8);
      const oy = Math.round(py + ny * 8);
      const ix = Math.round(px - nx * 6);
      const iy = Math.round(py - ny * 6);
      if (ox >= 0 && ox < w && oy >= 0 && oy < h && ix >= 0 && ix < w && iy >= 0 && iy < h) {
        const oi = (oy * w + ox) * 4;
        const ii = (iy * w + ix) * 4;
        const cd = Math.hypot(rgba[oi] - rgba[ii], rgba[oi + 1] - rgba[ii + 1], rgba[oi + 2] - rgba[ii + 2]);
        contrastSum += Math.min(1, cd / 70);
      }
    }

    const supA = hitsA / 10;
    const supB = hitsB / 10;
    const support = (hitsA + hitsB) / samples;
    const halfMin = Math.min(supA, supB);
    const edgeContrast = contrastSum / samples;
    edgeSupports.push(support);
    edgeHalfMins.push(halfMin);
    edgeContrasts.push(edgeContrast);
    totalEdgeScore += support;
    totalContrast += edgeContrast;
  }

  edgeSupports.sort((a, b) => a - b);
  edgeHalfMins.sort((a, b) => a - b);
  edgeContrasts.sort((a, b) => a - b);
  const minEdgeSupport = edgeSupports[0];
  const secondEdgeSupport = edgeSupports[1];
  const secondHalfMin = edgeHalfMins[1]; // At least 3 of 4 edges must be continuous across BOTH halves!
  const minEdgeContrast = edgeContrasts[0];
  const secondEdgeContrast = edgeContrasts[1];

  const avgEdge = totalEdgeScore * 0.25;
  const avgContrast = totalContrast * 0.25;

  // Reject quads where >= 2 edges have a completely blank half (classic cutting-board/table-seam extension!)
  if (secondHalfMin < 0.3) return -1;

  // Allow 1 glare-softened edge on shiny/metallic cards as long as the other 3 edges are strong
  // AND the quad closely matches the ISO ID-1 1.586:1 aspect ratio!
  const strong3Edges = secondEdgeSupport >= 0.42 && secondEdgeContrast >= 0.22 && aspectErr < 0.14;
  if (strong3Edges) {
    if (minEdgeSupport < 0.15 || minEdgeContrast < 0.08) return -1;
  } else {
    if (minEdgeSupport < 0.3 || minEdgeContrast < 0.18) return -1;
  }

  // Reject vertical/portrait rectangles (e.g. window panes, doors, or hand outlines rotated ~90 deg).
  // Cards are placed roughly horizontally above the fingers (allow up to ~37 deg hand-held rotation).
  const longDx = Math.abs(quad[1].x - quad[0].x);
  const longDy = Math.abs(quad[1].y - quad[0].y);
  if (longDy > longDx * 0.75) return -1;

  // Slight preference for cards in the upper 70% of the image and in horizontal (landscape) orientation
  const cy = (quad[0].y + quad[1].y + quad[2].y + quad[3].y) * 0.25;
  const posBonus = cy < h * 0.65 ? 0.04 : 0;
  const landscapeBonus = longDx > longDy * 1.4 ? 0.07 : 0;

  return (
    avgEdge * 0.32 +
    secondHalfMin * 0.14 +
    secondEdgeSupport * 0.1 +
    minEdgeSupport * 0.06 +
    aspectScore * 0.16 +
    rectScore * 0.08 +
    avgContrast * 0.08 +
    secondEdgeContrast * 0.06 +
    posBonus +
    landscapeBonus
  );
}

/**
 * Refines each of the 4 straight card edges in original-resolution pixels using
 * normal gradient peaks + Huber-weighted IRLS line fitting, then intersects the 4 lines.
 */
function refineQuadSubpixel(quad, rgba, w, h) {
  const refinedLines = [];

  for (let e = 0; e < 4; e++) {
    const a = quad[e];
    const b = quad[(e + 1) % 4];
    const edx = b.x - a.x;
    const edy = b.y - a.y;
    const elen = Math.hypot(edx, edy);
    if (elen < 30) return quad;

    const nx = edy / elen;
    const ny = -edx / elen;
    // Determine dominant edge polarity (outside brighter vs inside brighter) along the edge
    // so specular glare inside a dark metallic card cannot pull the refined line inward!
    let polVotes = 0;
    for (let s = 0; s < 14; s++) {
      const t = 0.14 + (0.72 * s) / 13;
      const bx = a.x + edx * t;
      const by = a.y + edy * t;
      const lOut = sampleLuma(rgba, w, h, bx + nx * 6, by + ny * 6);
      const lIn = sampleLuma(rgba, w, h, bx - nx * 6, by - ny * 6);
      polVotes += lOut - lIn;
    }
    const edgeSign = Math.abs(polVotes) > 14 * 12 ? (polVotes > 0 ? 1 : -1) : 0;

    // Keep normal search tight so specular glare on one half of a metallic card can't grab interior smudges
    const searchRad = Math.max(6, Math.min(9, Math.round(elen * 0.02)));
    const samples = 28;
    const edgePts = [];

    for (let s = 0; s < samples; s++) {
      const t = 0.12 + (0.76 * s) / (samples - 1);
      const bx = a.x + edx * t;
      const by = a.y + edy * t;

      const prof = new Float32Array(searchRad * 2 + 1);
      let bestK = -1;
      let bestVal = 0;

      for (let k = -searchRad; k <= searchRad; k++) {
        const px = Math.round(bx + nx * k);
        const py = Math.round(by + ny * k);
        const g = sampleNormalGradient(rgba, w, h, px, py, nx, ny, edgeSign);
        prof[k + searchRad] = g;
        if (g > bestVal) {
          bestVal = g;
          bestK = k;
        }
      }

      if (bestVal > 14 && bestK > -searchRad && bestK < searchRad) {
        // Parabolic sub-pixel peak refinement
        const gL = prof[bestK - 1 + searchRad];
        const gC = prof[bestK + searchRad];
        const gR = prof[bestK + 1 + searchRad];
        const denom = gL - 2 * gC + gR;
        const delta = Math.abs(denom) > 1e-4 ? (0.5 * (gL - gR)) / denom : 0;
        const shift = bestK + Math.max(-0.5, Math.min(0.5, delta));
        edgePts.push({
          x: bx + nx * shift,
          y: by + ny * shift,
          shift,
          w: bestVal,
        });
      }
    }

    if (edgePts.length >= 6) {
      const line = fitLineIRLS(edgePts, nx, ny);
      if (line) {
        // Guard against glare on one end pivoting the refined edge: if IRLS rotates the edge > 1.8 deg
        // from the coarse quad, keep the coarse normal and apply the median perpendicular shift instead!
        const dotN = Math.abs(line.nx * nx + line.ny * ny);
        if (dotN >= Math.cos((1.8 * Math.PI) / 180)) {
          refinedLines.push(line);
          continue;
        }
        const shifts = edgePts.map((p) => p.shift).sort((u, v) => u - v);
        const medShift = shifts[Math.floor(shifts.length * 0.5)];
        refinedLines.push({
          nx,
          ny,
          c: -(nx * (a.x + nx * medShift) + ny * (a.y + ny * medShift)),
        });
        continue;
      }
    }

    // Fallback to unrefined edge line
    refinedLines.push({
      nx,
      ny,
      c: -(nx * a.x + ny * a.y),
    });
  }

  const corners = [
    intersectLines(refinedLines[3], refinedLines[0]),
    intersectLines(refinedLines[0], refinedLines[1]),
    intersectLines(refinedLines[1], refinedLines[2]),
    intersectLines(refinedLines[2], refinedLines[3]),
  ];

  // Sanity check: refined corners shouldn't jump wildly away from coarse corners
  for (let i = 0; i < 4; i++) {
    if (!corners[i] || dist(corners[i], quad[i]) > Math.max(w, h) * 0.04) {
      return quad;
    }
  }
  return corners;
}

function sampleLuma(rgba, w, h, x, y) {
  const ix = Math.max(0, Math.min(w - 1, Math.round(x)));
  const iy = Math.max(0, Math.min(h - 1, Math.round(y)));
  const i = (iy * w + ix) * 4;
  return 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
}

function sampleNormalGradient(rgba, w, h, x, y, nx, ny, edgeSign = 0) {
  const x1 = Math.round(x + nx * 1.5);
  const y1 = Math.round(y + ny * 1.5);
  const x0 = Math.round(x - nx * 1.5);
  const y0 = Math.round(y - ny * 1.5);
  if (x1 < 0 || x1 >= w || y1 < 0 || y1 >= h || x0 < 0 || x0 >= w || y0 < 0 || y0 >= h) {
    return 0;
  }
  const i1 = (y1 * w + x1) * 4;
  const i0 = (y0 * w + x0) * 4;
  if (edgeSign !== 0) {
    const l1 = 0.299 * rgba[i1] + 0.587 * rgba[i1 + 1] + 0.114 * rgba[i1 + 2];
    const l0 = 0.299 * rgba[i0] + 0.587 * rgba[i0 + 1] + 0.114 * rgba[i0 + 2];
    // Reject opposite-polarity interior glare/graphic edges when overall edge polarity is strong
    if ((l1 - l0) * edgeSign < -6) return 0;
  }
  return Math.max(
    Math.abs(rgba[i1] - rgba[i0]),
    Math.abs(rgba[i1 + 1] - rgba[i0 + 1]),
    Math.abs(rgba[i1 + 2] - rgba[i0 + 2]),
  );
}

function fitLineIRLS(pts, initNx, initNy) {
  let weights = pts.map((p) => p.w);
  let line = { nx: initNx, ny: initNy, c: -(initNx * pts[0].x + initNy * pts[0].y) };

  for (let iter = 0; iter < 5; iter++) {
    let sw = 0,
      mx = 0,
      my = 0;
    for (let i = 0; i < pts.length; i++) {
      sw += weights[i];
      mx += pts[i].x * weights[i];
      my += pts[i].y * weights[i];
    }
    if (sw < 1e-6) return null;
    mx /= sw;
    my /= sw;

    let cxx = 0,
      cxy = 0,
      cyy = 0;
    for (let i = 0; i < pts.length; i++) {
      const dx = pts[i].x - mx;
      const dy = pts[i].y - my;
      cxx += weights[i] * dx * dx;
      cxy += weights[i] * dx * dy;
      cyy += weights[i] * dy * dy;
    }

    const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    const nx = -Math.sin(theta);
    const ny = Math.cos(theta);
    const c = -(nx * mx + ny * my);
    line = { nx, ny, c };

    // Huber reweighting (delta = 1.5 px)
    for (let i = 0; i < pts.length; i++) {
      const r = Math.abs(nx * pts[i].x + ny * pts[i].y + c);
      weights[i] = pts[i].w * (r <= 1.5 ? 1 : 1.5 / r);
    }
  }

  return line;
}
