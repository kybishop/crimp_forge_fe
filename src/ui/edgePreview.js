import { FINGER_META } from '../config.js';

/**
 * Renders a crisp, live-scaled inline SVG preview of a custom ergonomic climbing edge
 * stepped to the user's exact measured finger offsets and widths.
 */

export function renderEdgePreviewSvg(container, metrics, hand = 'right') {
  if (!container || !metrics) return;

  const order = hand === 'left' ? ['pinky', 'ring', 'middle', 'index'] : ['index', 'middle', 'ring', 'pinky'];
  const offsets = metrics.offsetsFromMiddleMm;
  const widths = metrics.widthsMm;

  if (!offsets || !widths || order.some((id) => !Number.isFinite(offsets[id]) || !Number.isFinite(widths[id]))) {
    container.innerHTML =
      '<p class="edge-preview-empty">Adjust the blue card corners and colored finger markers above to preview your 1:1 edge profile.</p>';
    return;
  }

  const totalW = order.reduce((s, id) => s + Math.max(10, widths[id]), 0);
  const maxStepDown = Math.max(12, ...order.map((id) => Math.max(0, -offsets[id])));
  const maxStepUp = Math.max(0, ...order.map((id) => Math.max(0, offsets[id])));

  // SVG coordinate system in mm with clean padding
  const padX = 14;
  const padTop = 26 + maxStepUp;
  const padBot = 30;
  const blockDepth = 20; // Standard 20 mm edge depth
  const svgW = totalW + padX * 2;
  const svgH = padTop + maxStepDown + blockDepth + padBot;

  const fmt = (mm, signed = false) => {
    if (Math.abs(mm) < 0.05) return '0.0mm';
    return `${signed && mm > 0 ? '+' : ''}${mm.toFixed(1)}mm`;
  };

  let curX = padX;
  const segments = order.map((id) => {
    const w = Math.max(10, widths[id]);
    const off = offsets[id]; // negative = stepped downward from middle
    const topY = padTop - off; // middle (0) sits at padTop; pinky (-21) sits at padTop + 21
    const seg = { id, x: curX, w, topY, off, meta: FINGER_META[id] };
    curX += w;
    return seg;
  });

  // Build stepped outer wood-block path (rounded ergonomic edge contour)
  const blockBotY = padTop + maxStepDown + blockDepth;
  let blockPath = `M ${padX - 3} ${blockBotY} L ${padX - 3} ${segments[0].topY + 2}`;
  segments.forEach((s, i) => {
    const x0 = i === 0 ? s.x - 3 : s.x;
    const x1 = i === segments.length - 1 ? s.x + s.w + 3 : s.x + s.w;
    blockPath += ` L ${x0} ${s.topY} L ${x1} ${s.topY}`;
  });
  blockPath += ` L ${padX + totalW + 3} ${blockBotY} Z`;

  const fingerElements = segments
    .map((s) => {
      const cx = s.x + s.w * 0.5;
      const offStr = fmt(s.off, true);
      const widStr = fmt(s.w);

      // Fit label sizes cleanly inside each finger column so narrow Pinky bars never overflow
      const offFont = Math.max(2.6, Math.min(3.7, (s.w - 2.0) / Math.max(1, offStr.length * 0.62)));
      const pillW = Math.min(s.w - 0.8, offStr.length * offFont * 0.62 + 2.2);
      const pillH = offFont + 2.2;
      const pillY = s.topY - pillH - 2.0;
      const labelFont = Math.max(2.8, Math.min(4.2, (s.w - 2.2) / Math.max(1, s.meta.label.length * 0.58)));
      const widFont = Math.max(2.7, Math.min(3.7, (s.w - 1.4) / Math.max(1, widStr.length * 0.62)));

      return `
        <g>
          <rect
            x="${s.x.toFixed(2)}"
            y="${s.topY.toFixed(2)}"
            width="${s.w.toFixed(2)}"
            height="${(blockBotY - s.topY).toFixed(2)}"
            fill="${s.meta.color}"
            fill-opacity="0.16"
            stroke="${s.meta.color}"
            stroke-width="0.65"
          />
          <line
            x1="${s.x.toFixed(2)}"
            y1="${s.topY.toFixed(2)}"
            x2="${(s.x + s.w).toFixed(2)}"
            y2="${s.topY.toFixed(2)}"
            stroke="${s.meta.color}"
            stroke-width="1.8"
          />
          <line
            x1="${cx.toFixed(2)}"
            y1="${padTop.toFixed(2)}"
            x2="${cx.toFixed(2)}"
            y2="${s.topY.toFixed(2)}"
            stroke="${s.meta.color}"
            stroke-width="0.6"
            stroke-dasharray="1.4 1.2"
          />
          <rect
            x="${(cx - pillW * 0.5).toFixed(2)}"
            y="${pillY.toFixed(2)}"
            width="${pillW.toFixed(2)}"
            height="${pillH.toFixed(2)}"
            rx="1.2"
            fill="#181715"
            fill-opacity="0.94"
          />
          <text
            x="${cx.toFixed(2)}"
            y="${(pillY + pillH * 0.5 + offFont * 0.34).toFixed(2)}"
            text-anchor="middle"
            fill="${s.meta.color}"
            font-size="${offFont.toFixed(2)}"
            font-weight="700"
            font-family="ui-monospace, SFMono-Regular, monospace"
          >${offStr}</text>
          <text
            x="${cx.toFixed(2)}"
            y="${(blockBotY - 5.5).toFixed(2)}"
            text-anchor="middle"
            fill="#f4efe6"
            font-size="${labelFont.toFixed(2)}"
            font-weight="700"
            font-family="system-ui, -apple-system, sans-serif"
          >${s.meta.label}</text>
          <text
            x="${cx.toFixed(2)}"
            y="${(blockBotY + 6.5).toFixed(2)}"
            text-anchor="middle"
            fill="#aea69a"
            font-size="${widFont.toFixed(2)}"
            font-family="ui-monospace, SFMono-Regular, monospace"
          >${widStr}</text>
        </g>
      `;
    })
    .join('');

  const handLabel = metrics.multiShot?.isBilateral
    ? `Left & Right Avg · ${hand === 'left' ? 'Left' : 'Right'} Layout`
    : `${hand === 'left' ? 'Left' : 'Right'} Hand`;
  const spanCaption = `Total 4-Finger Span: ${fmt(metrics.totalSpanMm)} (${handLabel})`;
  const spanCaptionXml = spanCaption.replace(/&/g, '&amp;');

  container.innerHTML = `
    <svg
      viewBox="0 0 ${svgW.toFixed(1)} ${svgH.toFixed(1)}"
      class="edge-preview-svg"
      role="img"
      aria-label="Scaled ergonomic climbing edge profile matching measured finger offsets"
    >
      <defs>
        <linearGradient id="edgeWoodGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#312d28" />
          <stop offset="100%" stop-color="#1e1c19" />
        </linearGradient>
      </defs>

      <!-- Middle-finger 0.0 baseline -->
      <line
        x1="${(padX - 6).toFixed(1)}"
        y1="${padTop.toFixed(1)}"
        x2="${(padX + totalW + 6).toFixed(1)}"
        y2="${padTop.toFixed(1)}"
        stroke="#22c55e"
        stroke-opacity="0.55"
        stroke-width="0.6"
        stroke-dasharray="2.2 1.8"
      />
      <text
        x="${(padX - 5).toFixed(1)}"
        y="${(padTop - 2.5).toFixed(1)}"
        fill="#22c55e"
        font-size="3.4"
        font-family="ui-monospace, SFMono-Regular, monospace"
      >0.0 BASELINE</text>

      <!-- Ergonomic block body -->
      <path d="${blockPath}" fill="url(#edgeWoodGrad)" stroke="#534c44" stroke-width="0.7" />

      ${fingerElements}

      <!-- Total span dimension line -->
      <line
        x1="${padX.toFixed(1)}"
        y1="${(blockBotY + 14).toFixed(1)}"
        x2="${(padX + totalW).toFixed(1)}"
        y2="${(blockBotY + 14).toFixed(1)}"
        stroke="#aea69a"
        stroke-width="0.6"
      />
      <line x1="${padX.toFixed(1)}" y1="${(blockBotY + 11.5).toFixed(1)}" x2="${padX.toFixed(1)}" y2="${(blockBotY + 16.5).toFixed(1)}" stroke="#aea69a" stroke-width="0.6" />
      <line x1="${(padX + totalW).toFixed(1)}" y1="${(blockBotY + 11.5).toFixed(1)}" x2="${(padX + totalW).toFixed(1)}" y2="${(blockBotY + 16.5).toFixed(1)}" stroke="#aea69a" stroke-width="0.6" />
      <text
        x="${(padX + totalW * 0.5).toFixed(1)}"
        y="${(blockBotY + 21).toFixed(1)}"
        text-anchor="middle"
        fill="#f4efe6"
        font-size="${Math.min(4.2, (svgW - 8) / (spanCaption.length * 0.62)).toFixed(2)}"
        font-weight="600"
        font-family="ui-monospace, SFMono-Regular, monospace"
      >${spanCaptionXml}</text>
    </svg>
  `;
}
