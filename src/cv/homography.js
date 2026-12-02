import { CARD, DEFAULT_FOCAL_LENGTH_35MM } from '../config.js';

/**
 * Pure-JS 2D projective geometry, normalized DLT homography solver,
 * bilinear perspective warp, and pinhole parallax compensation.
 */

export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Orders 4 quadrilateral corners into [TL, TR, BR, BL] (clockwise in image coords)
 * such that the longer pair of sides runs horizontally (TL->TR, BL->BR = 85.60mm).
 */
export function orderQuadCorners(points) {
  if (!points || points.length !== 4) {
    throw new Error('orderQuadCorners requires exactly 4 points');
  }

  // Sort clockwise around centroid (image coordinates: +x right, +y down)
  let cx = 0;
  let cy = 0;
  for (const p of points) {
    cx += p.x;
    cy += p.y;
  }
  cx /= 4;
  cy /= 4;

  const sorted = points
    .map((p) => ({ x: p.x, y: p.y, ang: Math.atan2(p.y - cy, p.x - cx) }))
    .sort((a, b) => a.ang - b.ang)
    .map(({ x, y }) => ({ x, y }));

  // Check edge pair lengths: pair A = (0->1, 2->3), pair B = (1->2, 3->0)
  const lenA = 0.5 * (dist(sorted[0], sorted[1]) + dist(sorted[2], sorted[3]));
  const lenB = 0.5 * (dist(sorted[1], sorted[2]) + dist(sorted[3], sorted[0]));

  // Build candidate rotations where edge (0->1) is a long edge
  let candidates;
  if (lenA >= lenB) {
    candidates = [
      [sorted[0], sorted[1], sorted[2], sorted[3]],
      [sorted[2], sorted[3], sorted[0], sorted[1]],
    ];
  } else {
    candidates = [
      [sorted[1], sorted[2], sorted[3], sorted[0]],
      [sorted[3], sorted[0], sorted[1], sorted[2]],
    ];
  }

  // Pick the candidate where the top long edge (0->1) is higher (smaller avg y)
  // and points generally left-to-right (or top-to-bottom if card is vertical)
  const score = (quad) => {
    const [tl, tr, br, bl] = quad;
    const dx = tr.x - tl.x;
    const dy = tr.y - tl.y;
    const topY = 0.5 * (tl.y + tr.y);
    const botY = 0.5 * (bl.y + br.y);
    // Prefer top edge above bottom edge AND TL->TR going left-to-right
    return (botY - topY) * 2 + dx - Math.abs(dy) * 0.1;
  };

  return score(candidates[0]) >= score(candidates[1]) ? candidates[0] : candidates[1];
}

function normalizePoints(pts) {
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p.x;
    my += p.y;
  }
  mx /= pts.length;
  my /= pts.length;

  let avgDist = 0;
  for (const p of pts) {
    avgDist += Math.hypot(p.x - mx, p.y - my);
  }
  avgDist /= pts.length;
  const s = avgDist > 1e-9 ? Math.SQRT2 / avgDist : 1;

  const norm = pts.map((p) => ({
    x: (p.x - mx) * s,
    y: (p.y - my) * s,
  }));

  const T = new Float64Array([s, 0, -s * mx, 0, s, -s * my, 0, 0, 1]);
  const Tinv = new Float64Array([1 / s, 0, mx, 0, 1 / s, my, 0, 0, 1]);
  return { norm, T, Tinv };
}

export function multiply3x3(A, B) {
  const C = new Float64Array(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      C[r * 3 + c] = A[r * 3 + 0] * B[0 * 3 + c] + A[r * 3 + 1] * B[1 * 3 + c] + A[r * 3 + 2] * B[2 * 3 + c];
    }
  }
  return C;
}

export function invert3x3(m) {
  const a = m[0],
    b = m[1],
    c = m[2];
  const d = m[3],
    e = m[4],
    f = m[5];
  const g = m[6],
    h = m[7],
    i = m[8];

  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const D = -(b * i - c * h);
  const E = a * i - c * g;
  const F = -(a * h - b * g);
  const G = b * f - c * e;
  const H = -(a * f - c * d);
  const I = a * e - b * d;

  const det = a * A + b * B + c * C;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-18) return null;

  const invDet = 1 / det;
  return new Float64Array([
    A * invDet,
    D * invDet,
    G * invDet,
    B * invDet,
    E * invDet,
    H * invDet,
    C * invDet,
    F * invDet,
    I * invDet,
  ]);
}

function solveLinearSystem8(A, b) {
  const n = 8;
  const M = Array.from({ length: n }, (_, r) => {
    const row = new Float64Array(n + 1);
    for (let c = 0; c < n; c++) row[c] = A[r][c];
    row[n] = b[r];
    return row;
  });

  for (let col = 0; col < n; col++) {
    // Partial pivoting
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-12) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let c = col; c <= n; c++) {
      M[col][c] /= pivot;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = M[i][n];
  return x;
}

/**
 * Computes exact 3x3 projective homography H mapping srcPts[i] -> dstPts[i].
 */
export function computeHomography(srcPts, dstPts) {
  if (srcPts.length !== 4 || dstPts.length !== 4) return null;

  const { norm: s, T: Ts } = normalizePoints(srcPts);
  const { norm: d, Tinv: TdInv } = normalizePoints(dstPts);

  const A = [];
  const b = [];

  for (let i = 0; i < 4; i++) {
    const sx = s[i].x;
    const sy = s[i].y;
    const dx = d[i].x;
    const dy = d[i].y;

    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);
    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }

  const h = solveLinearSystem8(A, b);
  if (!h) return null;

  const Hnorm = new Float64Array([h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1]);
  const H = multiply3x3(TdInv, multiply3x3(Hnorm, Ts));

  // Normalize by Frobenius norm (not H[8], which can approach 0 when the vanishing line passes near pixel (0, 0))
  let normSq = 0;
  for (let i = 0; i < 9; i++) normSq += H[i] * H[i];
  const frob = Math.sqrt(normSq);
  if (!Number.isFinite(frob) || frob < 1e-12) return null;

  // Fix sign so projective denominator w > 0 at the source quad centroid
  let cx = 0;
  let cy = 0;
  for (const p of srcPts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= 4;
  cy /= 4;
  const wCenter = H[6] * cx + H[7] * cy + H[8];
  const sign = wCenter < 0 ? -1 : 1;
  const scale = sign / frob;
  for (let i = 0; i < 9; i++) H[i] *= scale;

  return H;
}

export function projectPoint(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  if (!Number.isFinite(w) || Math.abs(w) < 1e-12) return { x: 0, y: 0 };
  return {
    x: (H[0] * x + H[1] * y + H[2]) / w,
    y: (H[3] * x + H[4] * y + H[5]) / w,
  };
}

/**
 * Horizon-aware projective mapping that rejects points crossing or approaching the vanishing line.
 */
export function projectPointSafe(H, x, y, refSign = 1) {
  if (!H || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const w = H[6] * x + H[7] * y + H[8];
  if (!Number.isFinite(w) || w * refSign <= 1e-6) return null;
  const px = (H[0] * x + H[1] * y + H[2]) / w;
  const py = (H[3] * x + H[4] * y + H[5]) / w;
  if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
  return { x: px, y: py };
}

/**
 * Builds metric calibration transform from 4 ordered card corners [TL, TR, BR, BL].
 * Card occupies x in [0, 85.60] mm, y in [0, 53.98] mm.
 */
export function buildCardCalibration(cornersPx, imageW, imageH, focalLength35mm = null, options = {}) {
  const ordered =
    options?.preserveCornerOrder && Array.isArray(cornersPx) && cornersPx.length === 4
      ? cornersPx.map((p) => ({ x: p.x, y: p.y }))
      : orderQuadCorners(cornersPx);
  // Reject non-convex / bowtie quads (all 4 consecutive edge cross-products must be strictly positive CW)
  for (let i = 0; i < 4; i++) {
    const a = ordered[i];
    const b = ordered[(i + 1) % 4];
    const c = ordered[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (!Number.isFinite(cross) || cross <= 1e-3) return null;
  }

  const dstMm = [
    { x: 0, y: 0 },
    { x: CARD.WIDTH_MM, y: 0 },
    { x: CARD.WIDTH_MM, y: CARD.HEIGHT_MM },
    { x: 0, y: CARD.HEIGHT_MM },
  ];

  const H = computeHomography(ordered, dstMm);
  if (!H) return null;
  const Hinv = invert3x3(H);
  if (!Hinv) return null;

  const cxPx = 0.25 * (ordered[0].x + ordered[1].x + ordered[2].x + ordered[3].x);
  const cyPx = 0.25 * (ordered[0].y + ordered[1].y + ordered[2].y + ordered[3].y);
  const centerW = H[6] * cxPx + H[7] * cyPx + H[8];
  const refSign = centerW >= 0 ? 1 : -1;

  const cameraHeightMm = estimateCameraDistanceMm(imageW, imageH, ordered, focalLength35mm);
  const rawPrincipal = projectPointSafe(H, imageW * 0.5, imageH * 0.5, refSign);
  const principalMm =
    rawPrincipal && Math.abs(rawPrincipal.x) <= 2000 && Math.abs(rawPrincipal.y) <= 2000
      ? rawPrincipal
      : { x: CARD.WIDTH_MM * 0.5, y: CARD.HEIGHT_MM * 0.5 };

  // Measure perspective skew severity (ratio of opposing edge lengths)
  const topLen = dist(ordered[0], ordered[1]);
  const botLen = dist(ordered[3], ordered[2]);
  const leftLen = dist(ordered[0], ordered[3]);
  const rightLen = dist(ordered[1], ordered[2]);
  const skewRatio = Math.max(
    Math.max(topLen, botLen) / Math.max(1e-6, Math.min(topLen, botLen)),
    Math.max(leftLen, rightLen) / Math.max(1e-6, Math.min(leftLen, rightLen)),
  );

  return {
    cornersPx: ordered,
    H,
    Hinv,
    refSign,
    refLineYmm: CARD.HEIGHT_MM,
    refWidthMm: CARD.WIDTH_MM,
    cameraHeightMm,
    principalMm,
    skewRatio,
    pxPerMmApprox: (0.5 * (topLen + botLen)) / CARD.WIDTH_MM,
  };
}

/**
 * Estimates camera distance above the card plane (in mm) using pinhole model + 35mm-eq focal length.
 */
export function estimateCameraDistanceMm(imageW, imageH, orderedCornersPx, focalLength35mm = null) {
  const f35 = focalLength35mm || DEFAULT_FOCAL_LENGTH_35MM;
  const fPx = (f35 / 36.0) * Math.max(imageW, imageH);
  const wPx = 0.5 * (dist(orderedCornersPx[0], orderedCornersPx[1]) + dist(orderedCornersPx[3], orderedCornersPx[2]));
  if (wPx < 5) return 400;
  const hMm = fPx * (CARD.WIDTH_MM / wPx);
  return Math.min(2000, Math.max(120, hMm));
}

/**
 * Shared pinhole parallax scale factor in [0.75, 1.0].
 * Returns 1.0 when parallax compensation is disabled or cameraHeightMm <= fingerHeightMm * 2.
 */
export function computeParallaxFactor(cameraHeightMm, fingerHeightMm) {
  if (
    !Number.isFinite(fingerHeightMm) ||
    fingerHeightMm <= 0 ||
    !Number.isFinite(cameraHeightMm) ||
    cameraHeightMm <= fingerHeightMm * 2
  ) {
    return 1;
  }
  return Math.max(0.75, 1 - fingerHeightMm / cameraHeightMm);
}

/**
 * Applies pinhole radial parallax correction for a point raised `fingerHeightMm`
 * above the calibration (table) plane.
 */
export function applyParallaxCorrection(mmPt, principalMm, cameraHeightMm, fingerHeightMm) {
  const factor = computeParallaxFactor(cameraHeightMm, fingerHeightMm);
  if (factor === 1) {
    return { x: mmPt.x, y: mmPt.y };
  }
  return {
    x: principalMm.x + (mmPt.x - principalMm.x) * factor,
    y: principalMm.y + (mmPt.y - principalMm.y) * factor,
  };
}

/**
 * Bilinear perspective warp from source RGBA buffer onto a metric grid canvas buffer.
 * Pixel (u, v) in the output corresponds to metric coordinates:
 *   mmX = originMmX + u / pxPerMm
 *   mmY = originMmY + v / pxPerMm
 */
export function warpRegionToMetric(srcRgba, srcW, srcH, Hinv, originMmX, originMmY, outW, outH, pxPerMm) {
  const out = new Uint8ClampedArray(outW * outH * 4);
  const invScale = 1 / pxPerMm;

  const h0 = Hinv[0],
    h1 = Hinv[1],
    h2 = Hinv[2];
  const h3 = Hinv[3],
    h4 = Hinv[4],
    h5 = Hinv[5];
  const h6 = Hinv[6],
    h7 = Hinv[7],
    h8 = Hinv[8];

  const maxX = srcW - 2;
  const maxY = srcH - 2;
  // Determine expected projective sign of w at the card center so behind-camera points (horizon crossing) are skipped
  const refW = h6 * (CARD.WIDTH_MM * 0.5) + h7 * (CARD.HEIGHT_MM * 0.5) + h8;
  const refSign = refW >= 0 ? 1 : -1;

  for (let v = 0; v < outH; v++) {
    const mmY = originMmY + v * invScale;
    const rowBaseX = h1 * mmY + h2;
    const rowBaseY = h4 * mmY + h5;
    const rowBaseW = h7 * mmY + h8;
    let outIdx = v * outW * 4;

    for (let u = 0; u < outW; u++) {
      const mmX = originMmX + u * invScale;
      const w = h6 * mmX + rowBaseW;
      if (w * refSign <= 1e-6) {
        outIdx += 4;
        continue;
      }
      const invW = 1 / w;
      const sx = (h0 * mmX + rowBaseX) * invW;
      const sy = (h3 * mmX + rowBaseY) * invW;

      if (sx >= 0 && sx <= maxX && sy >= 0 && sy <= maxY) {
        const x0 = sx | 0;
        const y0 = sy | 0;
        const fx = sx - x0;
        const fy = sy - y0;
        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;

        const i00 = (y0 * srcW + x0) * 4;
        const i10 = i00 + 4;
        const i01 = i00 + srcW * 4;
        const i11 = i01 + 4;

        out[outIdx] = srcRgba[i00] * w00 + srcRgba[i10] * w10 + srcRgba[i01] * w01 + srcRgba[i11] * w11;
        out[outIdx + 1] =
          srcRgba[i00 + 1] * w00 + srcRgba[i10 + 1] * w10 + srcRgba[i01 + 1] * w01 + srcRgba[i11 + 1] * w11;
        out[outIdx + 2] =
          srcRgba[i00 + 2] * w00 + srcRgba[i10 + 2] * w10 + srcRgba[i01 + 2] * w01 + srcRgba[i11 + 2] * w11;
        out[outIdx + 3] = 255;
      } else {
        out[outIdx] = 16;
        out[outIdx + 1] = 20;
        out[outIdx + 2] = 26;
        out[outIdx + 3] = 0;
      }
      outIdx += 4;
    }
  }

  return out;
}
