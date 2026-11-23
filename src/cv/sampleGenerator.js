import { CARD } from '../config.js';
import { computeHomography, invert3x3, projectPoint } from './homography.js';

/**
 * Generates a realistic synthetic demo photo (warm walnut wood table + perspective-tilted
 * ISO ID-1 sample card + curled right hand with realistic shading & known exact dimensions)
 * so visitors can try the full CV pipeline in 1 click, and we can benchmark accuracy.
 */

export const SAMPLE_GROUND_TRUTH = {
  hand: 'right',
  offsetsFromMiddleMm: {
    index: -6.5,
    middle: 0.0,
    ring: -4.2,
    pinky: -21.0,
  },
  widthsMm: {
    index: 18.5,
    middle: 19.5,
    ring: 18.0,
    pinky: 15.5,
  },
};

export function renderSampleDemoCanvas(width = 1200, height = 960) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // 1. Warm dark walnut wood table with subtle grain & overhead lighting
  ctx.fillStyle = '#3b281c';
  ctx.fillRect(0, 0, width, height);

  for (let y = 0; y < height; y += 2) {
    const wave = Math.sin(y * 0.045) * 8 + Math.sin(y * 0.13) * 4;
    const r = Math.max(0, Math.min(255, Math.round(58 + wave)));
    const g = Math.max(0, Math.min(255, Math.round(39 + wave * 0.65)));
    const b = Math.max(0, Math.min(255, Math.round(28 + wave * 0.45)));
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, y, width, 2);
  }

  const lightGrad = ctx.createRadialGradient(
    width * 0.56,
    height * 0.25,
    40,
    width * 0.52,
    height * 0.45,
    width * 0.85,
  );
  lightGrad.addColorStop(0, 'rgba(255,235,205,0.16)');
  lightGrad.addColorStop(1, 'rgba(0,0,0,0.34)');
  ctx.fillStyle = lightGrad;
  ctx.fillRect(0, 0, width, height);

  // 2. Define a mildly perspective-tilted ground-truth card quad in image pixels
  const cardCornersPx = [
    { x: 308, y: 112 }, // TL
    { x: 874, y: 128 }, // TR
    { x: 866, y: 492 }, // BR
    { x: 280, y: 472 }, // BL
  ];

  const cardMm = [
    { x: 0, y: 0 },
    { x: CARD.WIDTH_MM, y: 0 },
    { x: CARD.WIDTH_MM, y: CARD.HEIGHT_MM },
    { x: 0, y: CARD.HEIGHT_MM },
  ];

  const H = computeHomography(cardCornersPx, cardMm);
  const Hinv = invert3x3(H);

  // Helper to map mm table coordinates -> image pixels
  const mmToPx = (mx, my) => projectPoint(Hinv, mx, my);

  // 3. Draw soft card drop shadow
  ctx.save();
  ctx.beginPath();
  cardCornersPx.forEach((p, idx) => {
    if (idx === 0) ctx.moveTo(p.x + 5, p.y + 7);
    else ctx.lineTo(p.x + 5, p.y + 7);
  });
  ctx.closePath();
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.filter = 'blur(6px)';
  ctx.fill();
  ctx.restore();

  // 4. Draw crisp ISO ID-1 sample card with rounded 3.18 mm corners
  const drawRoundedCardPath = () => {
    const r = CARD.CORNER_RADIUS_MM;
    const pts = [];
    const corners = [
      { cx: r, cy: r, a0: Math.PI, a1: Math.PI * 1.5 },
      { cx: CARD.WIDTH_MM - r, cy: r, a0: Math.PI * 1.5, a1: Math.PI * 2 },
      { cx: CARD.WIDTH_MM - r, cy: CARD.HEIGHT_MM - r, a0: 0, a1: Math.PI * 0.5 },
      { cx: r, cy: CARD.HEIGHT_MM - r, a0: Math.PI * 0.5, a1: Math.PI },
    ];
    for (const c of corners) {
      for (let i = 0; i <= 8; i++) {
        const ang = c.a0 + ((c.a1 - c.a0) * i) / 8;
        pts.push(mmToPx(c.cx + Math.cos(ang) * r, c.cy + Math.sin(ang) * r));
      }
    }
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
  };

  ctx.save();
  drawRoundedCardPath();
  const cardGrad = ctx.createLinearGradient(cardCornersPx[0].x, cardCornersPx[0].y, cardCornersPx[2].x, cardCornersPx[2].y);
  cardGrad.addColorStop(0, '#e6edf5');
  cardGrad.addColorStop(0.55, '#cfdbe8');
  cardGrad.addColorStop(1, '#b8c8da');
  ctx.fillStyle = cardGrad;
  ctx.fill();
  ctx.clip();

  // Subtle decorative card graphics (chip + stripe + label)
  const chipPts = [mmToPx(11, 19), mmToPx(23, 19), mmToPx(23, 29), mmToPx(11, 29)];
  ctx.beginPath();
  chipPts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = '#d4af57';
  ctx.fill();
  ctx.strokeStyle = '#9c7c32';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const barPts = [mmToPx(0, 38), mmToPx(CARD.WIDTH_MM, 38), mmToPx(CARD.WIDTH_MM, 45), mmToPx(0, 45)];
  ctx.beginPath();
  barPts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = '#253952';
  ctx.fill();

  const labelPos = mmToPx(30, 14);
  ctx.fillStyle = '#1e2f44';
  ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
  ctx.fillText('DEMO ID-1 CARD', labelPos.x, labelPos.y);
  const subPos = mmToPx(30, 22);
  ctx.fillStyle = '#475e78';
  ctx.font = '600 17px ui-monospace, monospace';
  ctx.fillText('85.60 × 53.98 mm', subPos.x, subPos.y);
  ctx.restore();

  // 5. Draw realistic curled right hand below the card with EXACT ground-truth finger offsets
  const startX = 6.0; // Index left edge in mm
  const middleTopY = CARD.HEIGHT_MM + 2.5; // Middle finger sits 2.5 mm below card edge
  const w = SAMPLE_GROUND_TRUTH.widthsMm;
  const off = SAMPLE_GROUND_TRUTH.offsetsFromMiddleMm;

  const fingerSpecs = [
    { x0: startX, w: w.index, topY: middleTopY - off.index },
    { x0: startX + w.index, w: w.middle, topY: middleTopY - off.middle },
    { x0: startX + w.index + w.middle, w: w.ring, topY: middleTopY - off.ring },
    { x0: startX + w.index + w.middle + w.ring, w: w.pinky, topY: middleTopY - off.pinky },
  ];

  // Draw hand drop shadow
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  ctx.filter = 'blur(9px)';
  drawHandShape(ctx, mmToPx, fingerSpecs, 7, 6);
  ctx.fill();
  ctx.restore();

  // Draw palm + base of hand
  ctx.save();
  const palmGrad = ctx.createLinearGradient(0, cardCornersPx[2].y, 0, height);
  palmGrad.addColorStop(0, '#e8be9e');
  palmGrad.addColorStop(0.5, '#d8a684');
  palmGrad.addColorStop(1, '#c38e6d');
  drawHandShape(ctx, mmToPx, fingerSpecs, 0, 0);
  ctx.fillStyle = palmGrad;
  ctx.fill();

  // Individual finger cylindrical shading + subtle top knuckle highlight
  for (const f of fingerSpecs) {
    const pL = mmToPx(f.x0, f.topY + 12);
    const pR = mmToPx(f.x0 + f.w, f.topY + 12);
    const fGrad = ctx.createLinearGradient(pL.x, pL.y, pR.x, pR.y);
    fGrad.addColorStop(0, 'rgba(95,48,28,0.28)');
    fGrad.addColorStop(0.28, 'rgba(255,226,204,0.16)');
    fGrad.addColorStop(0.55, 'rgba(255,236,220,0.24)');
    fGrad.addColorStop(1, 'rgba(85,42,24,0.34)');

    ctx.beginPath();
    traceFingerArch(ctx, mmToPx, f, 0, 0, true);
    ctx.fillStyle = fGrad;
    ctx.fill();
  }

  // Crisp dark inter-finger creases (matching real dorsal curled hands)
  for (let i = 0; i < 3; i++) {
    const fA = fingerSpecs[i];
    const fB = fingerSpecs[i + 1];
    const creaseX = fA.x0 + fA.w;
    const creaseTop = Math.max(fA.topY, fB.topY) + 3.5;
    const creaseBot = creaseTop + 26;
    const p0 = mmToPx(creaseX, creaseTop);
    const p1 = mmToPx(creaseX, creaseBot);

    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.strokeStyle = 'rgba(72,34,18,0.68)';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  ctx.restore();

  return {
    canvas,
    groundTruth: {
      cardCornersPx,
      ...SAMPLE_GROUND_TRUTH,
    },
  };
}

function drawHandShape(ctx, mmToPx, fingerSpecs, dxPx, dyPx) {
  const first = fingerSpecs[0];
  const last = fingerSpecs[fingerSpecs.length - 1];
  const palmBottomY = 175;

  ctx.beginPath();
  const bl = mmToPx(first.x0 - 4, palmBottomY);
  ctx.moveTo(bl.x + dxPx, bl.y + dyPx);

  // Subtle thumb peeking out lower-left (tests thumb exclusion!)
  const thumbBase = mmToPx(first.x0 - 3, first.topY + 56);
  const thumbTip = mmToPx(first.x0 - 20, first.topY + 42);
  const thumbWeb = mmToPx(first.x0 - 1, first.topY + 34);
  ctx.lineTo(thumbBase.x + dxPx, thumbBase.y + dyPx);
  ctx.quadraticCurveTo(thumbTip.x + dxPx, thumbTip.y + dyPx, thumbWeb.x + dxPx, thumbWeb.y + dyPx);

  // Trace the 4 finger arches across the top
  for (let i = 0; i < fingerSpecs.length; i++) {
    traceFingerArch(ctx, mmToPx, fingerSpecs[i], dxPx, dyPx, false);
  }

  const br = mmToPx(last.x0 + last.w + 5, palmBottomY);
  ctx.lineTo(br.x + dxPx, br.y + dyPx);
  ctx.closePath();
}

function traceFingerArch(ctx, mmToPx, f, dxPx, dyPx, closeSelf) {
  const r = Math.min(f.w * 0.48, 8.5);
  const cx = f.x0 + f.w * 0.5;
  const cy = f.topY + r;

  if (closeSelf) {
    const s0 = mmToPx(f.x0, f.topY + 36);
    ctx.moveTo(s0.x + dxPx, s0.y + dyPx);
  }

  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const ang = Math.PI + (Math.PI * i) / steps; // left -> top -> right
    const mx = cx + Math.cos(ang) * (f.w * 0.5);
    const my = cy + Math.sin(ang) * r;
    const p = mmToPx(mx, my);
    ctx.lineTo(p.x + dxPx, p.y + dyPx);
  }

  if (closeSelf) {
    const s1 = mmToPx(f.x0 + f.w, f.topY + 36);
    ctx.lineTo(s1.x + dxPx, s1.y + dyPx);
    ctx.closePath();
  }
}
