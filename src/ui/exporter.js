import { FINGER_META, SITE_CONFIG } from '../config.js';

/**
 * Pure client-side spec exporters:
 * - Human-readable text (for hangboard/custom edge order forms)
 * - Structured JSON (for CAD/scripts)
 * - OpenSCAD parametric 3D-printable custom test edge (.scad)
 * - Shareable high-DPI PNG Spec Card rendered locally on Canvas
 */

export function formatVal(mm, signed = false) {
  if (!Number.isFinite(mm)) return '—';
  if (Math.abs(mm) < 0.05) return '0.0 mm';
  return `${signed && mm > 0 ? '+' : ''}${mm.toFixed(1)} mm`;
}

export function formatSpecText(metrics, hand = 'right') {
  const off = metrics.offsetsFromMiddleMm;
  const w = metrics.widthsMm;
  const sp = metrics.centerSpacingMm;
  const ms = metrics.multiShot;

  const handTitle = ms?.isBilateral
    ? `Left & Right Combined Average (${ms.leftCount}L + ${ms.rightCount}R)`
    : `${hand === 'left' ? 'Left' : 'Right'} Hand`;

  const lines = [
    `${SITE_CONFIG.APP_NAME} - Finger Spec Sheet (${handTitle})`,
    `--------------------------------------------------`,
    `Vertical Offsets (relative to Middle = 0.0):`,
    `  Index:   ${formatVal(off.index, true)}`,
    `  Middle:  ${formatVal(off.middle, true)}`,
    `  Ring:    ${formatVal(off.ring, true)}`,
    `  Pinky:   ${formatVal(off.pinky, true)}`,
    ``,
    `Finger Widths:`,
    `  Index:   ${formatVal(w.index)}`,
    `  Middle:  ${formatVal(w.middle)}`,
    `  Ring:    ${formatVal(w.ring)}`,
    `  Pinky:   ${formatVal(w.pinky)}`,
    `  Total 4-Finger Span: ${formatVal(metrics.totalSpanMm)}`,
    ``,
    `Center-to-Center Spacing:`,
    `  Index–Middle: ${formatVal(sp.indexToMiddle)}`,
    `  Middle–Ring:  ${formatVal(sp.middleToRing)}`,
    `  Ring–Pinky:   ${formatVal(sp.ringToPinky)}`,
  ];

  if (ms?.isBilateral && ms.perHand) {
    const appendHandSummary = (label, h) => {
      const n = h.shotCount;
      lines.push(
        ``,
        `${label} Only (${n} photo${n === 1 ? '' : 's'}):`,
        `  Offsets: Index ${formatVal(h.offsetsFromMiddleMm.index, true)} · Middle ${formatVal(h.offsetsFromMiddleMm.middle, true)} · Ring ${formatVal(h.offsetsFromMiddleMm.ring, true)} · Pinky ${formatVal(h.offsetsFromMiddleMm.pinky, true)}`,
        `  Widths:  Index ${formatVal(h.widthsMm.index)} · Middle ${formatVal(h.widthsMm.middle)} · Ring ${formatVal(h.widthsMm.ring)} · Pinky ${formatVal(h.widthsMm.pinky)} · Span ${formatVal(h.totalSpanMm)}`,
        `  Spacing: Index–Middle ${formatVal(h.centerSpacingMm.indexToMiddle)} · Middle–Ring ${formatVal(h.centerSpacingMm.middleToRing)} · Ring–Pinky ${formatVal(h.centerSpacingMm.ringToPinky)}`,
      );
    };
    appendHandSummary('Left Hand', ms.perHand.left);
    appendHandSummary('Right Hand', ms.perHand.right);
  }

  lines.push(
    ``,
    `Calibration: Est. camera height ${Math.round(metrics.cameraHeightMm / 10)} cm · Parallax Z=${metrics.fingerHeightMm} mm (${metrics.parallaxPct.toFixed(1)}%)`,
  );

  if (ms && ms.shotCount > 1) {
    const spreadKind = ms.isBilateral ? 'Bilateral spread' : 'Measured repeatability';
    const repStr =
      ms.usedCount > 1 && Number.isFinite(ms.repeatabilityMm)
        ? ` · ${spreadKind} ±${formatVal(ms.repeatabilityMm)}`
        : '';
    lines.push(`Multi-Shot Consensus: ${ms.usedCount}/${ms.shotCount} photos${repStr}`);
  }

  return lines.join('\n');
}

export function formatSpecJson(metrics, hand = 'right') {
  const r = (n) => Number(n.toFixed(2));
  const ms = metrics.multiShot;
  const formatHandMetrics = (m) => ({
    offsetsFromMiddleMm: {
      index: r(m.offsetsFromMiddleMm.index),
      middle: r(m.offsetsFromMiddleMm.middle),
      ring: r(m.offsetsFromMiddleMm.ring),
      pinky: r(m.offsetsFromMiddleMm.pinky),
    },
    widthsMm: {
      index: r(m.widthsMm.index),
      middle: r(m.widthsMm.middle),
      ring: r(m.widthsMm.ring),
      pinky: r(m.widthsMm.pinky),
    },
    centerSpacingMm: {
      indexToMiddle: r(m.centerSpacingMm.indexToMiddle),
      middleToRing: r(m.centerSpacingMm.middleToRing),
      ringToPinky: r(m.centerSpacingMm.ringToPinky),
    },
    totalSpanMm: r(m.totalSpanMm),
  });

  const payload = {
    generator: SITE_CONFIG.APP_NAME,
    version: SITE_CONFIG.APP_VERSION,
    hand: ms?.isBilateral ? 'both' : hand,
    units: 'mm',
    ...formatHandMetrics(metrics),
    parallaxCalibration: {
      estimatedCameraHeightMm: Math.round(metrics.cameraHeightMm),
      fingerHeightMm: metrics.fingerHeightMm,
    },
  };
  if (ms?.isBilateral && ms.perHand) {
    payload.byHand = {
      left: {
        shotCount: ms.perHand.left.shotCount,
        ...formatHandMetrics(ms.perHand.left),
      },
      right: {
        shotCount: ms.perHand.right.shotCount,
        ...formatHandMetrics(ms.perHand.right),
      },
    };
  }
  if (ms && ms.shotCount > 1) {
    payload.multiShot = {
      shotCount: ms.shotCount,
      usedCount: ms.usedCount,
      isBilateral: Boolean(ms.isBilateral),
      leftCount: ms.leftCount ?? 0,
      rightCount: ms.rightCount ?? 0,
      repeatabilityMm: ms.repeatabilityMm,
      combinedErrorMm: ms.combinedErrorMm,
      perFingerSpreadMm: ms.perFingerSpreadMm,
    };
  }
  return JSON.stringify(payload, null, 2);
}

function extractScadArrays(m, order) {
  const widths = order.map((id) => Number(m.widthsMm[id].toFixed(1)));
  const maxOff = Math.max(...order.map((id) => m.offsetsFromMiddleMm[id]));
  const baseOff =
    m.offsetsFromLongestMm || Object.fromEntries(order.map((id) => [id, m.offsetsFromMiddleMm[id] - maxOff]));
  const drops = order.map((id) => Number(Math.max(0, -baseOff[id]).toFixed(1)));
  return { widths, drops };
}

export function formatOpenScad(metrics, hand = 'right') {
  const rightOrder = ['index', 'middle', 'ring', 'pinky'];
  const leftOrder = ['pinky', 'ring', 'middle', 'index'];
  const order = hand === 'left' ? leftOrder : rightOrder;
  const { widths, drops } = extractScadArrays(metrics, order);
  const ms = metrics.multiShot;
  const spreadNote = ms?.isBilateral ? 'bilateral spread' : 'repeatability';
  const multiNote =
    ms && ms.shotCount > 1
      ? ms.usedCount > 1 && Number.isFinite(ms.repeatabilityMm)
        ? `\n// Multi-shot consensus: ${ms.usedCount}/${ms.shotCount} photos (±${ms.repeatabilityMm.toFixed(1)} mm ${spreadNote})`
        : `\n// Multi-shot consensus: ${ms.usedCount}/${ms.shotCount} photos`
      : '';

  const scadHandDesc = ms?.isBilateral
    ? `Left & Right combined average (${ms.leftCount}L + ${ms.rightCount}R), ${hand} hand layout`
    : `${hand} hand`;
  const hasPerHand = Boolean(ms?.isBilateral && ms.perHand);

  let profileSection;
  let wVar = 'finger_widths';
  let dVar = 'finger_drops';
  if (hasPerHand) {
    const rightArr = extractScadArrays(ms.perHand.right, rightOrder);
    const leftArr = extractScadArrays(ms.perHand.left, leftOrder);
    wVar = 'active_widths';
    dVar = 'active_drops';
    profileSection = `edge_profile = "combined"; // "combined" | "right" | "left"

// Combined Left & Right average (${hand === 'left' ? 'Pinky -> Index' : 'Index -> Pinky'}):
finger_widths = [${widths.join(', ')}];
finger_drops  = [${drops.join(', ')}]; // mm stepped down from longest finger

// Hand-specific profiles (Right: Index -> Pinky, Left: Pinky -> Index):
right_finger_widths = [${rightArr.widths.join(', ')}];
right_finger_drops  = [${rightArr.drops.join(', ')}];
left_finger_widths  = [${leftArr.widths.join(', ')}];
left_finger_drops   = [${leftArr.drops.join(', ')}];

active_widths = edge_profile == "right" ? right_finger_widths : (edge_profile == "left" ? left_finger_widths : finger_widths);
active_drops  = edge_profile == "right" ? right_finger_drops  : (edge_profile == "left" ? left_finger_drops  : finger_drops);`;
  } else {
    profileSection = `// Order (${hand === 'left' ? 'Pinky -> Index' : 'Index -> Pinky'}):
finger_widths = [${widths.join(', ')}];
finger_drops  = [${drops.join(', ')}]; // mm stepped down from longest finger`;
  }

  return `// ${SITE_CONFIG.APP_NAME} - Custom Ergonomic Climbing Edge (${scadHandDesc})${multiNote}
// Units: millimeters. Print in PETG/PLA+ with >= 5 perimeters & 40% gyroid infill.

edge_depth = 20.0;       // Crimp pad depth (mm)
base_height = 24.0;      // Structural body below lowest finger step (mm)
lip_radius = 4.0;        // Comfortable front-edge fillet (mm)
margin_x = 12.0;         // Extra wood/plastic margin on left & right (mm)

${profileSection}

max_drop = max(${dVar});
total_finger_w = ${wVar}[0] + ${wVar}[1] + ${wVar}[2] + ${wVar}[3];
block_w = total_finger_w + margin_x * 2;
block_h = base_height + max_drop + 10;

module rounded_edge_segment(w, h, d, r) {
  hull() {
    cube([w, d, h - r]);
    translate([0, r, h - r])
      rotate([0, 90, 0])
        cylinder(h = w, r = r, $fn = 32);
    translate([0, d - r, h - r])
      rotate([0, 90, 0])
        cylinder(h = w, r = r, $fn = 32);
  }
}

union() {
  // Base mounting block
  cube([block_w, edge_depth, base_height]);

  // Stepped finger pads
  for (i = [0 : 3]) {
    x_off = margin_x + (i == 0 ? 0 : (i == 1 ? ${wVar}[0] : (i == 2 ? ${wVar}[0] + ${wVar}[1] : ${wVar}[0] + ${wVar}[1] + ${wVar}[2])));
    pad_h = block_h - ${dVar}[i];
    translate([x_off, 0, 0])
      rounded_edge_segment(${wVar}[i] + 0.1, pad_h, edge_depth, lip_radius);
  }
}
`;
}

export function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function downloadSpecCardPng(metrics, hand = 'right') {
  const ms = metrics.multiShot;
  const hasPerHand = Boolean(ms?.isBilateral && ms.perHand);
  const W = 1000;
  const H = hasPerHand ? 684 : 620;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Background
  ctx.fillStyle = '#181715';
  ctx.fillRect(0, 0, W, H);

  // Subtle top accent bar
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, '#38bdf8');
  grad.addColorStop(0.5, '#22c55e');
  grad.addColorStop(1, '#f59e0b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, 6);

  // Header
  ctx.fillStyle = '#f4efe6';
  ctx.font = '700 32px system-ui, -apple-system, sans-serif';
  ctx.fillText(SITE_CONFIG.APP_NAME, 48, 66);

  ctx.save();
  ctx.textAlign = 'right';
  ctx.fillStyle = '#e07b4c';
  ctx.font = '700 16px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText('CRIMPFORGE.COM · UNLEVEL ALPHA', W - 48, 62);
  ctx.restore();

  ctx.fillStyle = '#aea69a';
  ctx.font = '500 18px ui-monospace, SFMono-Regular, monospace';
  const subTag =
    ms && ms.shotCount > 1
      ? ms.usedCount > 1 && Number.isFinite(ms.repeatabilityMm)
        ? `${ms.usedCount}-PHOTO AVERAGE (±${formatVal(ms.repeatabilityMm).toUpperCase()})`
        : `${ms.usedCount}/${ms.shotCount} PHOTOS USED`
      : '100% ON-DEVICE CALIBRATION';
  const handBanner = ms?.isBilateral
    ? `COMBINED SPEC SHEET (${ms.leftCount}L + ${ms.rightCount}R)`
    : `${hand === 'left' ? 'LEFT' : 'RIGHT'} HAND SPEC SHEET`;
  ctx.fillText(`${handBanner} · ${subTag}`, 48, 98, W - 96);

  // 4 finger stat cards
  const order = hand === 'left' ? ['pinky', 'ring', 'middle', 'index'] : ['index', 'middle', 'ring', 'pinky'];
  const cardW = 212;
  const cardGap = 18;
  const startX = 48;
  const cardY = 134;
  const cardH = 176;

  order.forEach((id, i) => {
    const meta = FINGER_META[id];
    const x = startX + i * (cardW + cardGap);

    ctx.fillStyle = '#22201d';
    ctx.strokeStyle = '#3a352f';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, cardY, cardW, cardH, 10);
    ctx.fill();
    ctx.stroke();

    // Top color bar
    ctx.fillStyle = meta.color;
    ctx.beginPath();
    ctx.roundRect(x, cardY, cardW, 5, [10, 10, 0, 0]);
    ctx.fill();

    ctx.fillStyle = '#d6cfc4';
    ctx.font = '700 18px system-ui, -apple-system, sans-serif';
    ctx.fillText(meta.label.toUpperCase(), x + 20, cardY + 38);

    ctx.fillStyle = meta.color;
    ctx.font = '700 34px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(formatVal(metrics.offsetsFromMiddleMm[id], true), x + 20, cardY + 90, cardW - 36);

    ctx.fillStyle = '#aea69a';
    ctx.font = '500 14px system-ui, -apple-system, sans-serif';
    ctx.fillText('Offset vs. Middle', x + 20, cardY + 114, cardW - 36);

    ctx.fillStyle = '#f4efe6';
    ctx.font = '600 16px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(`Width: ${formatVal(metrics.widthsMm[id])}`, x + 20, cardY + 150, cardW - 36);
  });

  // Stepped edge schematic in lower half
  const diagX = 48;
  const diagY = 342;
  const diagW = W - 96;
  const diagH = 204;

  ctx.fillStyle = '#1e1c19';
  ctx.strokeStyle = '#3a352f';
  ctx.beginPath();
  ctx.roundRect(diagX, diagY, diagW, diagH, 10);
  ctx.fill();
  ctx.stroke();

  const totalMm = order.reduce((s, id) => s + Math.max(10, metrics.widthsMm[id]), 0);
  const pxPerMm = Math.min(6.2, (diagW - 140) / totalMm);
  const baseLineY = diagY + 46;
  const botY = diagY + diagH - 26;
  let cx = diagX + (diagW - totalMm * pxPerMm) * 0.5;

  // Baseline dashed line
  ctx.save();
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = 'rgba(34,197,94,0.6)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(diagX + 24, baseLineY);
  ctx.lineTo(diagX + diagW - 24, baseLineY);
  ctx.stroke();
  ctx.restore();

  const maxOff = Math.max(...order.map((id) => metrics.offsetsFromMiddleMm[id]));
  const baseOff =
    metrics.offsetsFromLongestMm ||
    Object.fromEntries(order.map((id) => [id, metrics.offsetsFromMiddleMm[id] - maxOff]));
  const maxDropMm = Math.max(1, ...order.map((id) => Math.max(0, -baseOff[id])));
  const maxDropPx = Math.max(20, botY - baseLineY - 26);
  const dropScale = Math.min(3.5, pxPerMm * 0.65, maxDropPx / maxDropMm);

  order.forEach((id) => {
    const meta = FINGER_META[id];
    const bw = Math.max(10, metrics.widthsMm[id]) * pxPerMm;
    const drop = Math.max(0, -baseOff[id]) * dropScale;
    const ty = baseLineY + drop;

    ctx.fillStyle = `${meta.color}26`;
    ctx.fillRect(cx, ty, bw, botY - ty);
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, ty);
    ctx.lineTo(cx + bw, ty);
    ctx.stroke();

    ctx.fillStyle = '#f4efe6';
    ctx.font = '700 15px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(meta.short, cx + bw * 0.5, botY - 12);
    cx += bw;
  });

  // Footer
  ctx.textAlign = 'left';
  ctx.fillStyle = '#aea69a';
  ctx.font = '500 15px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(
    `Total 4-Finger Span: ${formatVal(metrics.totalSpanMm)}   ·   I–M: ${formatVal(metrics.centerSpacingMm.indexToMiddle)}   ·   M–R: ${formatVal(metrics.centerSpacingMm.middleToRing)}   ·   R–P: ${formatVal(metrics.centerSpacingMm.ringToPinky)}`,
    48,
    588,
    W - 96,
  );

  if (hasPerHand) {
    ctx.strokeStyle = '#3a352f';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(48, 608);
    ctx.lineTo(W - 48, 608);
    ctx.stroke();

    const fmtHandRow = (label, h) =>
      `${label} (${h.shotCount}): I ${formatVal(h.offsetsFromMiddleMm.index, true)} · M ${formatVal(h.offsetsFromMiddleMm.middle, true)} · R ${formatVal(h.offsetsFromMiddleMm.ring, true)} · P ${formatVal(h.offsetsFromMiddleMm.pinky, true)}   ·   Span ${formatVal(h.totalSpanMm)}`;

    ctx.fillStyle = '#d6cfc4';
    ctx.font = '500 14px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(fmtHandRow('Left Only ', ms.perHand.left), 48, 636, W - 96);
    ctx.fillText(fmtHandRow('Right Only', ms.perHand.right), 48, 662, W - 96);
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Could not encode PNG spec card'));
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = ms?.isBilateral ? `crimpforge-bilateral-${hand}-spec.png` : `crimpforge-${hand}-spec.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      resolve();
    }, 'image/png');
  });
}
