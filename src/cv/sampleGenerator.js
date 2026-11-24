import { CARD } from '../config.js';
import { computeHomography, invert3x3, projectPoint } from './homography.js';

/**
 * Generates an ideal overhead sample demo photo (clean light matte tabletop +
 * contrasting dark ID-1 sample card + level half-crimp right hand ~12 mm below
 * the card edge with known exact dimensions) so visitors can both test the CV
 * pipeline in 1 click and see an ideal framing example to mimic.
 */

export const SAMPLE_GROUND_TRUTH = {
  hand: 'right',
  offsetsFromMiddleMm: {
    index: -8.5,
    middle: 0.0,
    ring: -5.5,
    pinky: -20.5,
  },
  widthsMm: {
    index: 19.5,
    middle: 21.0,
    ring: 19.5,
    pinky: 16.5,
  },
};

export function renderSampleDemoCanvas(width = 1200, height = 1440) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // 1. Clean, neutral light-gray / warm-white matte tabletop (ideal high-contrast background)
  const bgGrad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.42,
    60,
    width * 0.5,
    height * 0.5,
    height * 0.78,
  );
  bgGrad.addColorStop(0, '#eeece7');
  bgGrad.addColorStop(0.7, '#e4e1da');
  bgGrad.addColorStop(1, '#d6d2c9');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Very subtle matte surface grain (no distracting clutter)
  ctx.fillStyle = 'rgba(120, 114, 102, 0.025)';
  for (let y = 0; y < height; y += 6) {
    ctx.fillRect(0, y, width, 1);
  }

  // 2. Define a flat, well-centered overhead card quad (~39 cm camera height at 1.6x zoom)
  // Card width ~386 px (~4.51 px/mm) with generous margins and realistic ~0.6 deg natural hand-held micro-tilt
  const cardW = width * 0.322; // ~386.4 px
  const cardH = cardW / CARD.ASPECT_RATIO; // ~243.7 px
  const cx = width * 0.5;
  const topY = height * 0.255;

  const cardCornersPx = [
    { x: cx - cardW * 0.5, y: topY }, // TL
    { x: cx + cardW * 0.5, y: topY + 2 }, // TR
    { x: cx + cardW * 0.5 - 1, y: topY + cardH + 2 }, // BR
    { x: cx - cardW * 0.5 - 1, y: topY + cardH }, // BL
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

  // 3. Soft ambient card shadow
  ctx.save();
  ctx.beginPath();
  cardCornersPx.forEach((p, idx) => {
    if (idx === 0) ctx.moveTo(p.x + 2, p.y + 4);
    else ctx.lineTo(p.x + 2, p.y + 4);
  });
  ctx.closePath();
  ctx.fillStyle = 'rgba(20, 24, 32, 0.16)';
  ctx.filter = 'blur(5px)';
  ctx.fill();
  ctx.restore();

  // 4. Crisp matte dark-charcoal ISO ID-1 sample card (high contrast on light table, zero glare)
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
  const cardGrad = ctx.createLinearGradient(
    cardCornersPx[0].x,
    cardCornersPx[0].y,
    cardCornersPx[2].x,
    cardCornersPx[2].y,
  );
  cardGrad.addColorStop(0, '#2a3340');
  cardGrad.addColorStop(0.55, '#1f2631');
  cardGrad.addColorStop(1, '#181e27');
  ctx.fillStyle = cardGrad;
  ctx.fill();
  ctx.clip();

  // Subtle decorative topo lines inside card
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1.2;
  for (let k = 0; k < 5; k++) {
    ctx.beginPath();
    const p0 = mmToPx(0, 10 + k * 9);
    const p1 = mmToPx(42, 4 + k * 10);
    const p2 = mmToPx(86, 16 + k * 8);
    ctx.moveTo(p0.x, p0.y);
    ctx.quadraticCurveTo(p1.x, p1.y, p2.x, p2.y);
    ctx.stroke();
  }

  // Subtle chip + label
  const chipPts = [mmToPx(10, 20), mmToPx(22, 20), mmToPx(22, 30), mmToPx(10, 30)];
  ctx.beginPath();
  chipPts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = '#c8b27c';
  ctx.fill();
  ctx.strokeStyle = '#8b7748';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  const labelPos = mmToPx(27, 13);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 17px system-ui, -apple-system, sans-serif';
  ctx.fillText('SAMPLE ID-1 CARD', labelPos.x, labelPos.y);
  const subPos = mmToPx(27, 19);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 12px ui-monospace, monospace';
  ctx.fillText('85.60 × 53.98 mm', subPos.x, subPos.y);
  ctx.restore();

  // 5. Ideal level half-crimp right hand positioned ~12 mm below the card's bottom edge
  const w = SAMPLE_GROUND_TRUTH.widthsMm;
  const off = SAMPLE_GROUND_TRUTH.offsetsFromMiddleMm;
  const totalFingerW = w.index + w.middle + w.ring + w.pinky; // 76.5 mm
  const startX = (CARD.WIDTH_MM - totalFingerW) * 0.5; // Centered neatly beneath the card!
  const middleTopY = CARD.HEIGHT_MM + 12.0; // Ideal ~1.2 cm gap below card bottom edge

  const fingerSpecs = [
    { x0: startX, w: w.index, topY: middleTopY - off.index },
    { x0: startX + w.index, w: w.middle, topY: middleTopY - off.middle },
    { x0: startX + w.index + w.middle, w: w.ring, topY: middleTopY - off.ring },
    { x0: startX + w.index + w.middle + w.ring, w: w.pinky, topY: middleTopY - off.pinky },
  ];

  // Very soft ambient contact shadow underneath the hand (minimal upward halo)
  ctx.save();
  ctx.fillStyle = 'rgba(42, 34, 28, 0.15)';
  ctx.filter = 'blur(8px)';
  drawHandShape(ctx, mmToPx, fingerSpecs, 4, 6);
  ctx.fill();
  ctx.restore();

  // Base skin fill for back of hand, fingers & wrist
  ctx.save();
  const handTopPx = mmToPx(CARD.WIDTH_MM * 0.5, middleTopY);
  const palmGrad = ctx.createLinearGradient(0, handTopPx.y, 0, height);
  palmGrad.addColorStop(0, '#dfb094');
  palmGrad.addColorStop(0.35, '#d5a184');
  palmGrad.addColorStop(0.75, '#c79072');
  palmGrad.addColorStop(1, '#ba8367');
  drawHandShape(ctx, mmToPx, fingerSpecs, 0, 0);
  ctx.fillStyle = palmGrad;
  ctx.fill();
  ctx.clip();

  // Cylindrical shading on each curled finger with smooth vertical fade into the back of the hand
  for (const f of fingerSpecs) {
    const pL = mmToPx(f.x0, f.topY + 14);
    const pR = mmToPx(f.x0 + f.w, f.topY + 14);
    const pTop = mmToPx(f.x0 + f.w * 0.5, f.topY);
    const pBot = mmToPx(f.x0 + f.w * 0.5, f.topY + 46);

    ctx.save();
    ctx.beginPath();
    traceFingerArch(ctx, mmToPx, f, 0, 0, true);
    ctx.clip();

    // Horizontal cylindrical shading
    const fGrad = ctx.createLinearGradient(pL.x, pL.y, pR.x, pR.y);
    fGrad.addColorStop(0, 'rgba(92, 46, 30, 0.22)');
    fGrad.addColorStop(0.28, 'rgba(255, 224, 206, 0.14)');
    fGrad.addColorStop(0.54, 'rgba(255, 234, 218, 0.20)');
    fGrad.addColorStop(1, 'rgba(84, 40, 26, 0.26)');
    ctx.fillStyle = fGrad;
    ctx.fillRect(pL.x - 4, pTop.y - 4, pR.x - pL.x + 8, pBot.y - pTop.y + 8);

    // Smoothly blend the lower knuckle base back into the dorsal skin tone (no hard horizontal seam!)
    const fadeGrad = ctx.createLinearGradient(0, pTop.y + (pBot.y - pTop.y) * 0.55, 0, pBot.y);
    fadeGrad.addColorStop(0, 'rgba(213, 161, 132, 0)');
    fadeGrad.addColorStop(1, 'rgba(213, 161, 132, 0.96)');
    ctx.fillStyle = fadeGrad;
    ctx.fillRect(pL.x - 4, pTop.y + (pBot.y - pTop.y) * 0.5, pR.x - pL.x + 8, (pBot.y - pTop.y) * 0.55 + 4);
    ctx.restore();

    // Subtle horizontal PIP knuckle skin crease lines
    for (const dy of [10, 13.5]) {
      const c0 = mmToPx(f.x0 + f.w * 0.22, f.topY + dy);
      const c1 = mmToPx(f.x0 + f.w * 0.78, f.topY + dy);
      ctx.beginPath();
      ctx.moveTo(c0.x, c0.y);
      ctx.quadraticCurveTo(0.5 * (c0.x + c1.x), c0.y + 2, c1.x, c1.y);
      ctx.strokeStyle = 'rgba(110, 62, 44, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  // Natural dark inter-finger creases
  for (let i = 0; i < 3; i++) {
    const fA = fingerSpecs[i];
    const fB = fingerSpecs[i + 1];
    const creaseX = fA.x0 + fA.w;
    const creaseTop = Math.max(fA.topY, fB.topY) + 3.5;
    const creaseBot = creaseTop + 28;
    const p0 = mmToPx(creaseX, creaseTop);
    const p1 = mmToPx(creaseX, creaseBot);

    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.strokeStyle = 'rgba(72, 34, 22, 0.56)';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Subtle MCP knuckle shading & dorsal tendon modeling on the flat back of the hand
  for (const f of fingerSpecs) {
    const mcp = mmToPx(f.x0 + f.w * 0.5, middleTopY + 52);
    const kGrad = ctx.createRadialGradient(mcp.x, mcp.y, 4, mcp.x, mcp.y, 32);
    kGrad.addColorStop(0, 'rgba(255, 232, 215, 0.15)');
    kGrad.addColorStop(1, 'rgba(255, 232, 215, 0)');
    ctx.fillStyle = kGrad;
    ctx.fillRect(mcp.x - 36, mcp.y - 36, 72, 72);
  }

  // Subtle thumb cylindrical shading (softly blurred so it blends seamlessly into the palm)
  const first = fingerSpecs[0];
  ctx.save();
  ctx.filter = 'blur(5px)';
  const thSh0 = mmToPx(first.x0 - 28, first.topY + 62);
  const thSh1 = mmToPx(first.x0 - 16, first.topY + 49);
  const thGrad = ctx.createLinearGradient(thSh0.x, thSh0.y, thSh1.x, thSh1.y);
  thGrad.addColorStop(0, 'rgba(92, 46, 30, 0.18)');
  thGrad.addColorStop(0.5, 'rgba(255, 232, 215, 0.14)');
  thGrad.addColorStop(1, 'rgba(92, 46, 30, 0.14)');
  ctx.fillStyle = thGrad;
  ctx.beginPath();
  const thA = mmToPx(first.x0 - 9, first.topY + 82);
  const thB = mmToPx(first.x0 - 38, first.topY + 56);
  const thC = mmToPx(first.x0 - 28, first.topY + 42);
  const thD = mmToPx(first.x0 - 8, first.topY + 62);
  ctx.moveTo(thA.x, thA.y);
  ctx.lineTo(thB.x, thB.y);
  ctx.lineTo(thC.x, thC.y);
  ctx.lineTo(thD.x, thD.y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Subtle oval thumbnail angled along the thumb tip
  const nailC = mmToPx(first.x0 - 31, first.topY + 50.5);
  ctx.save();
  ctx.translate(nailC.x, nailC.y);
  ctx.rotate((-38 * Math.PI) / 180);
  ctx.beginPath();
  ctx.ellipse(0, 0, 14, 21, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(246, 214, 198, 0.55)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(130, 76, 56, 0.25)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();

  // Subtle thumb web crease
  const web0 = mmToPx(first.x0 - 3, first.topY + 58);
  const web1 = mmToPx(first.x0 - 11, first.topY + 67);
  ctx.beginPath();
  ctx.moveTo(web0.x, web0.y);
  ctx.quadraticCurveTo(web0.x - 14, web0.y + 8, web1.x, web1.y);
  ctx.strokeStyle = 'rgba(105, 58, 40, 0.22)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.restore();

  return {
    canvas,
    focalLength35mm: 40,
    groundTruth: {
      cardCornersPx,
      ...SAMPLE_GROUND_TRUTH,
    },
  };
}

function drawHandShape(ctx, mmToPx, fingerSpecs, dxPx, dyPx) {
  const first = fingerSpecs[0];
  const last = fingerSpecs[fingerSpecs.length - 1];
  const wristBottomY = 260;

  ctx.beginPath();
  // Left wrist rising toward thumb base
  const wristL = mmToPx(first.x0 + 6, wristBottomY);
  ctx.moveTo(wristL.x + dxPx, wristL.y + dyPx);

  const palmLowL = mmToPx(first.x0 - 5, first.topY + 102);
  ctx.lineTo(palmLowL.x + dxPx, palmLowL.y + dyPx);

  // Anatomical relaxed thumb angled up-left (~40 deg) with rounded tip and natural web curve
  const thBaseOut = mmToPx(first.x0 - 18, first.topY + 86);
  const thShaftOut = mmToPx(first.x0 - 34, first.topY + 66);
  const thTipOut = mmToPx(first.x0 - 41, first.topY + 56);
  const thTipApex = mmToPx(first.x0 - 37, first.topY + 46);
  const thTipIn = mmToPx(first.x0 - 28, first.topY + 44);
  const thShaftIn = mmToPx(first.x0 - 16, first.topY + 53);
  const thWeb = mmToPx(first.x0 - 5, first.topY + 58);
  const idxSideLow = mmToPx(first.x0 - 1, first.topY + 40);
  const idxSideMid = mmToPx(first.x0, first.topY + 24);

  ctx.quadraticCurveTo(thBaseOut.x + dxPx, thBaseOut.y + dyPx, thShaftOut.x + dxPx, thShaftOut.y + dyPx);
  ctx.bezierCurveTo(
    thTipOut.x + dxPx,
    thTipOut.y + dyPx,
    thTipApex.x + dxPx,
    thTipApex.y + dyPx,
    thTipIn.x + dxPx,
    thTipIn.y + dyPx,
  );
  ctx.quadraticCurveTo(thShaftIn.x + dxPx, thShaftIn.y + dyPx, thWeb.x + dxPx, thWeb.y + dyPx);
  ctx.quadraticCurveTo(idxSideLow.x + dxPx, idxSideLow.y + dyPx, idxSideMid.x + dxPx, idxSideMid.y + dyPx);

  // Trace the 4 finger arches across the top
  for (let i = 0; i < fingerSpecs.length; i++) {
    traceFingerArch(ctx, mmToPx, fingerSpecs[i], dxPx, dyPx, false);
  }

  // Right outer edge of hand tapering naturally into wrist
  const palmSideR = mmToPx(last.x0 + last.w + 4, last.topY + 58);
  const wristR = mmToPx(last.x0 + last.w - 4, wristBottomY);
  ctx.quadraticCurveTo(palmSideR.x + dxPx, palmSideR.y + dyPx, wristR.x + dxPx, wristR.y + dyPx);
  ctx.closePath();
}

function traceFingerArch(ctx, mmToPx, f, dxPx, dyPx, closeSelf) {
  const r = Math.min(f.w * 0.46, 8.2);
  const cx = f.x0 + f.w * 0.5;
  const cy = f.topY + r;

  if (closeSelf) {
    const s0 = mmToPx(f.x0, f.topY + 46);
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
    const s1 = mmToPx(f.x0 + f.w, f.topY + 46);
    ctx.lineTo(s1.x + dxPx, s1.y + dyPx);
    ctx.closePath();
  }
}
