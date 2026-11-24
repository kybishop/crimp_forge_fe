import { CARD, FINGER_META } from '../config.js';
import { projectPoint, warpRegionToMetric } from '../cv/homography.js';

/**
 * High-DPI interactive canvas editor with:
 * - Draggable card corners / ruler ticks
 * - Draggable finger peak & width-edge handles
 * - Perspective-rectified top-down metric grid view
 * - Touch/mouse 3x precision magnifier loupe while dragging
 */

const CORNER_LABELS = ['TL', 'TR', 'BR', 'BL'];

export class CanvasEditor {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;

    this.sourceCanvas = null; // Full-res decoded photo
    this.sourceRgba = null;
    this.sourceW = 0;
    this.sourceH = 0;

    this.viewMode = 'original'; // 'original' | 'rectified'
    this.unit = 'mm';
    this.showSilhouette = true;

    this.calibration = null;
    this.fingers = null;
    this.metrics = null;
    this.silhouetteImg = [];

    this.rectifiedCache = null;

    this.displayScale = 1;
    this.offsetX = 0;
    this.offsetY = 0;

    this.dragTarget = null;
    this.activePointerId = null;
    this.dragStartPos = null;
    this.dragMoved = false;
    this.pointerCanvasPos = null;

    this._bindEvents();
  }

  _clearRectifiedCache() {
    if (this.rectifiedCache?.canvas) {
      this.rectifiedCache.canvas.width = 0;
      this.rectifiedCache.canvas.height = 0;
    }
    this.rectifiedCache = null;
    this.rectifiedMeta = null;
  }

  clear() {
    this.sourceCanvas = null;
    this.sourceRgba = null;
    this.sourceW = 0;
    this.sourceH = 0;
    this.calibration = null;
    this.fingers = null;
    this.metrics = null;
    this.silhouetteImg = [];
    this._clearRectifiedCache();
    this.dragTarget = null;
    this.activePointerId = null;
    this.dragStartPos = null;
    this.dragMoved = false;
    this.pointerCanvasPos = null;
    if (this.ctx) {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  setImage(sourceCanvas, sourceRgba, { render = true } = {}) {
    this.sourceCanvas = sourceCanvas;
    this.sourceRgba = sourceRgba;
    this.sourceW = sourceCanvas.width;
    this.sourceH = sourceCanvas.height;
    this.dragTarget = null;
    this.activePointerId = null;
    this.dragStartPos = null;
    this.dragMoved = false;
    this.pointerCanvasPos = null;
    this.canvas.style.cursor = 'default';
    this._clearRectifiedCache();
    if (render) {
      this.resizeAndRender();
    }
  }

  setState({ calibration, fingers, metrics, silhouetteImg, viewMode, unit }, { render = true } = {}) {
    const calibChanged = calibration !== undefined && calibration !== this.calibration;
    if (calibration !== undefined) this.calibration = calibration;
    if (fingers !== undefined) this.fingers = fingers;
    if (metrics !== undefined) this.metrics = metrics;
    if (silhouetteImg !== undefined) this.silhouetteImg = silhouetteImg;
    if (viewMode !== undefined) this.viewMode = viewMode;
    if (unit !== undefined) this.unit = unit;

    if (calibChanged) {
      this._clearRectifiedCache();
    }
    if (render) {
      this.render();
    }
  }

  resizeAndRender() {
    if (!this.sourceCanvas) return;
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const cssW = Math.max(280, Math.floor(rect.width));
    const aspect = this.viewMode === 'rectified' ? 1.15 : this.sourceH / this.sourceW;
    const maxH = Math.min(720, Math.max(360, window.innerHeight * 0.68));
    let cssH = Math.round(cssW * aspect);
    if (cssH > maxH) cssH = Math.round(maxH);

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.dpr = dpr;
    this.cssW = cssW;
    this.cssH = cssH;

    this.render();
  }

  _bindEvents() {
    this.canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
    window.addEventListener('pointermove', (e) => this._onPointerMove(e));
    window.addEventListener('pointerup', (e) => this._onPointerUp(e));
    window.addEventListener('pointercancel', (e) => this._onPointerUp(e));
    window.addEventListener('resize', () => this.resizeAndRender());
  }

  _eventToCssPos(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  _imgToCss(p) {
    return {
      x: this.offsetX + p.x * this.displayScale,
      y: this.offsetY + p.y * this.displayScale,
    };
  }

  _cssToImg(p) {
    return {
      x: (p.x - this.offsetX) / this.displayScale,
      y: (p.y - this.offsetY) / this.displayScale,
    };
  }

  _getHandlesInCss() {
    const handles = [];
    if (!this.calibration) return handles;

    if (this.viewMode === 'rectified') {
      // Only finger handles are editable in rectified view (or switch to original for card corners)
      return this._getRectifiedFingerHandles();
    }

    // 1. Calibration handles (Card corners or Ruler ticks)
    if (this.calibration.mode === 'card' && this.calibration.cornersPx) {
      this.calibration.cornersPx.forEach((pt, idx) => {
        const c = this._imgToCss(pt);
        handles.push({
          type: 'card-corner',
          index: idx,
          x: c.x,
          y: c.y,
          radius: 18,
          color: '#38bdf8',
          label: CORNER_LABELS[idx],
        });
      });
    } else if (this.calibration.mode === 'ruler' && this.calibration.rulerPtsPx) {
      this.calibration.rulerPtsPx.forEach((pt, idx) => {
        const c = this._imgToCss(pt);
        handles.push({
          type: 'ruler-pt',
          index: idx,
          x: c.x,
          y: c.y,
          radius: 18,
          color: '#38bdf8',
          label: idx === 0 ? 'A' : 'B',
        });
      });
    }

    // 2. Finger peak & width handles
    if (this.fingers) {
      for (const id of ['index', 'middle', 'ring', 'pinky']) {
        const f = this.fingers[id];
        if (!f) continue;
        const meta = FINGER_META[id];
        const peakCss = this._imgToCss(f.imgPeak);
        const leftCss = this._imgToCss(f.imgLeft);
        const rightCss = this._imgToCss(f.imgRight);

        handles.push({
          type: 'finger-peak',
          fingerId: id,
          x: peakCss.x,
          y: peakCss.y,
          radius: 16,
          color: meta.color,
          label: meta.short,
        });
        handles.push({
          type: 'finger-edge',
          fingerId: id,
          side: 'left',
          x: leftCss.x,
          y: leftCss.y,
          radius: 11,
          color: meta.color,
        });
        handles.push({
          type: 'finger-edge',
          fingerId: id,
          side: 'right',
          x: rightCss.x,
          y: rightCss.y,
          radius: 11,
          color: meta.color,
        });
      }
    }

    return handles;
  }

  _getRectifiedFingerHandles() {
    if (!this.fingers || !this.calibration || !this.rectifiedMeta) return [];
    const handles = [];
    const { mmToCss } = this.rectifiedMeta;

    for (const id of ['index', 'middle', 'ring', 'pinky']) {
      const f = this.fingers[id];
      if (!f) continue;
      const meta = FINGER_META[id];
      const mmPeak = projectPoint(this.calibration.H, f.imgPeak.x, f.imgPeak.y);
      const mmLeft = projectPoint(this.calibration.H, f.imgLeft.x, f.imgLeft.y);
      const mmRight = projectPoint(this.calibration.H, f.imgRight.x, f.imgRight.y);

      const p = mmToCss(mmPeak.x, mmPeak.y);
      const l = mmToCss(mmLeft.x, mmLeft.y);
      const r = mmToCss(mmRight.x, mmRight.y);

      handles.push({
        type: 'finger-peak',
        fingerId: id,
        x: p.x,
        y: p.y,
        radius: 16,
        color: meta.color,
        label: meta.short,
      });
      handles.push({
        type: 'finger-edge',
        fingerId: id,
        side: 'left',
        x: l.x,
        y: l.y,
        radius: 11,
        color: meta.color,
      });
      handles.push({
        type: 'finger-edge',
        fingerId: id,
        side: 'right',
        x: r.x,
        y: r.y,
        radius: 11,
        color: meta.color,
      });
    }
    return handles;
  }

  _hitTest(cssPos, extraSlop = 6) {
    const handles = this._getHandlesInCss();
    // Prefer peaks & corners over smaller edge ticks when close
    let best = null;
    let bestDist = Infinity;
    for (const h of handles) {
      const d = Math.hypot(cssPos.x - h.x, cssPos.y - h.y);
      const hitR = h.radius + extraSlop;
      if (d <= hitR) {
        const bias = h.type === 'finger-edge' ? 6 : 0;
        if (d + bias < bestDist) {
          bestDist = d + bias;
          best = h;
        }
      }
    }
    return best;
  }

  _onPointerDown(e) {
    if (!this.sourceCanvas || this.dragTarget) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const pos = this._eventToCssPos(e);
    const hit = this._hitTest(pos, e.pointerType === 'touch' ? 14 : 6);
    if (!hit) return;

    e.preventDefault();
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic/non-capturable pointer events
    }
    this.dragTarget = hit;
    this.activePointerId = e.pointerId;
    this.dragStartPos = pos;
    this.dragMoved = false;
    this.pointerCanvasPos = pos;
    this.canvas.style.cursor = 'grabbing';
    this.render();
  }

  _onPointerMove(e) {
    if (!this.sourceCanvas) return;
    const pos = this._eventToCssPos(e);

    if (!this.dragTarget) {
      const hit = this._hitTest(pos, 4);
      this.canvas.style.cursor = hit ? 'grab' : 'default';
      return;
    }

    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;

    e.preventDefault();
    if (!this.dragMoved && this.dragStartPos) {
      if (Math.hypot(pos.x - this.dragStartPos.x, pos.y - this.dragStartPos.y) < 1.5) return;
      this.dragMoved = true;
    }
    this.pointerCanvasPos = pos;

    let imgPt;
    if (this.viewMode === 'rectified' && this.rectifiedMeta) {
      const mmPt = this.rectifiedMeta.cssToMm(pos.x, pos.y);
      imgPt = projectPoint(this.calibration.Hinv, mmPt.x, mmPt.y);
    } else {
      imgPt = this._cssToImg(pos);
    }

    // Clamp to image bounds
    imgPt.x = Math.max(0, Math.min(this.sourceW - 1, imgPt.x));
    imgPt.y = Math.max(0, Math.min(this.sourceH - 1, imgPt.y));

    if (this.dragTarget.type === 'card-corner') {
      const prevCalib = this.calibration;
      const next = this.calibration.cornersPx.map((p, i) =>
        i === this.dragTarget.index ? imgPt : { ...p },
      );
      this.callbacks.onCardCornersChange?.(next, false);
      if (this.calibration && this.calibration !== prevCalib && this.calibration.cornersPx?.length) {
        this.dragTarget.index = this._nearestPointIndex(this.calibration.cornersPx, imgPt);
      }
    } else if (this.dragTarget.type === 'ruler-pt') {
      const prevCalib = this.calibration;
      const next = this.calibration.rulerPtsPx.map((p, i) =>
        i === this.dragTarget.index ? imgPt : { ...p },
      );
      this.callbacks.onRulerPtsChange?.(next, false);
      if (this.calibration && this.calibration !== prevCalib && this.calibration.rulerPtsPx?.length) {
        this.dragTarget.index = this._nearestPointIndex(this.calibration.rulerPtsPx, imgPt);
      }
    } else if (this.dragTarget.type === 'finger-peak') {
      const id = this.dragTarget.fingerId;
      const f = this.fingers[id];
      const dx = imgPt.x - f.imgPeak.x;
      const dy = imgPt.y - f.imgPeak.y;
      const updated = {
        ...f,
        imgPeak: imgPt,
        imgLeft: { x: f.imgLeft.x + dx, y: f.imgLeft.y + dy },
        imgRight: { x: f.imgRight.x + dx, y: f.imgRight.y + dy },
      };
      this.callbacks.onFingerChange?.(id, updated);
    } else if (this.dragTarget.type === 'finger-edge') {
      const id = this.dragTarget.fingerId;
      const f = this.fingers[id];
      // Constrain edge drag to finger's horizontal axis in metric space
      const mmPeak = projectPoint(this.calibration.H, f.imgPeak.x, f.imgPeak.y);
      const mmDrag = projectPoint(this.calibration.H, imgPt.x, imgPt.y);
      const clampedImg = projectPoint(this.calibration.Hinv, mmDrag.x, mmPeak.y);
      const updated = { ...f };
      if (this.dragTarget.side === 'left') {
        updated.imgLeft = clampedImg;
      } else {
        updated.imgRight = clampedImg;
      }
      this.callbacks.onFingerChange?.(id, updated);
    }

    this.render();
  }

  _nearestPointIndex(points, target) {
    let bestIdx = 0;
    let bestD2 = Infinity;
    for (let i = 0; i < points.length; i++) {
      const dx = points[i].x - target.x;
      const dy = points[i].y - target.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  _onPointerUp(e) {
    if (!this.dragTarget) return;
    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
    const pointerId = this.activePointerId;
    const finished = this.dragTarget;
    const wasMoved = this.dragMoved;
    this.dragTarget = null;
    this.activePointerId = null;
    this.dragStartPos = null;
    this.dragMoved = false;
    this.pointerCanvasPos = null;
    this.canvas.style.cursor = 'default';

    if (pointerId !== null) {
      try {
        if (this.canvas.hasPointerCapture?.(pointerId)) {
          this.canvas.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore if capture was already released
      }
    }

    if (wasMoved) {
      if (finished.type === 'card-corner' && this.calibration?.cornersPx) {
        this.callbacks.onCardCornersChange?.(this.calibration.cornersPx, true);
      } else if (finished.type === 'ruler-pt' && this.calibration?.rulerPtsPx) {
        this.callbacks.onRulerPtsChange?.(this.calibration.rulerPtsPx, true);
      }
    }

    this.render();
  }

  render() {
    if (!this.sourceCanvas || !this.ctx) return;
    const ctx = this.ctx;
    const dpr = this.dpr || 1;
    const w = this.cssW || this.canvas.width;
    const h = this.cssH || this.canvas.height;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, w, h);

    if (this.viewMode === 'rectified' && this.calibration) {
      this._renderRectifiedView(ctx, w, h);
    } else {
      this._renderOriginalView(ctx, w, h);
    }

    // Draw precision 3x magnifier loupe while dragging
    if (this.dragTarget && this.pointerCanvasPos) {
      this._renderLoupe(ctx, w, h);
    }

    ctx.restore();
  }

  _renderOriginalView(ctx, cssW, cssH) {
    const scale = Math.min(cssW / this.sourceW, cssH / this.sourceH);
    const drawW = this.sourceW * scale;
    const drawH = this.sourceH * scale;
    const ox = (cssW - drawW) * 0.5;
    const oy = (cssH - drawH) * 0.5;

    this.displayScale = scale;
    this.offsetX = ox;
    this.offsetY = oy;

    ctx.drawImage(this.sourceCanvas, ox, oy, drawW, drawH);

    if (!this.calibration) return;

    // 1. Detected silhouette preview (subtle dashed line)
    if (this.showSilhouette && this.silhouetteImg && this.silhouetteImg.length > 2) {
      ctx.save();
      ctx.beginPath();
      this.silhouetteImg.forEach((p, idx) => {
        const c = this._imgToCss(p);
        if (idx === 0) ctx.moveTo(c.x, c.y);
        else ctx.lineTo(c.x, c.y);
      });
      ctx.strokeStyle = 'rgba(244, 242, 238, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Finger overlays (baseline, drop lines, width bars, handles)
    if (this.fingers && this.metrics) {
      this._drawFingersOriginal(ctx);
    }

    // 3. Calibration overlay drawn on top so A/B ruler ticks and card corners are never occluded
    if (this.calibration.mode === 'card' && this.calibration.cornersPx) {
      this._drawCardOverlay(ctx);
    } else if (this.calibration.mode === 'ruler' && this.calibration.rulerPtsPx) {
      this._drawRulerOverlay(ctx);
    }
  }

  _drawCardOverlay(ctx) {
    const pts = this.calibration.cornersPx.map((p) => this._imgToCss(p));

    ctx.save();
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.10)';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Draw subtle center label on card (compact when card is small in viewport)
    const cardCssW = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    const mid = {
      x: (pts[0].x + pts[1].x + pts[2].x + pts[3].x) * 0.25,
      y: (pts[0].y + pts[1].y + pts[2].y + pts[3].y) * 0.25,
    };
    const cardLabel = cardCssW < 175 ? '85.6×54.0' : 'ID-1 · 85.6 × 54.0 mm';
    this._drawBadge(ctx, mid.x, mid.y, cardLabel, '#0c2738', '#7dd3fc', cardCssW < 175 ? 10 : 11);

    // Draw 4 draggable corner handles
    pts.forEach((p, idx) => {
      const active = this.dragTarget?.type === 'card-corner' && this.dragTarget.index === idx;
      this._drawHandle(ctx, p.x, p.y, active ? 11 : 9, '#38bdf8', CORNER_LABELS[idx], active);
    });
    ctx.restore();
  }

  _drawRulerOverlay(ctx) {
    const [a, b] = this.calibration.rulerPtsPx.map((p) => this._imgToCss(p));
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;

    ctx.save();
    // Extended faint sighting line across the entire canvas so even a 0.5° tilt mismatch against the ruler is obvious
    ctx.beginPath();
    ctx.moveTo(a.x - ux * 1200, a.y - uy * 1200);
    ctx.lineTo(b.x + ux * 1200, b.y + uy * 1200);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Place ruler badge slightly above & toward the right third so it doesn't sit directly over the middle finger
    const badgeX = a.x + dx * 0.68;
    const badgeY = a.y + dy * 0.68 - 28;
    const distLabel =
      this.unit === 'in'
        ? `${(this.calibration.knownDistMm / 25.4).toFixed(2)} in`
        : `${this.calibration.knownDistMm.toFixed(1)} mm`;
    const tiltLabel = `${angleDeg >= 0 ? '+' : ''}${angleDeg.toFixed(1)}°`;
    this._drawBadge(ctx, badgeX, badgeY, `Ruler · ${distLabel} · ${tiltLabel}`, '#0c2738', '#7dd3fc');

    [a, b].forEach((p, idx) => {
      const active = this.dragTarget?.type === 'ruler-pt' && this.dragTarget.index === idx;
      this._drawHandle(ctx, p.x, p.y, active ? 11 : 9, '#38bdf8', idx === 0 ? 'A' : 'B', active);
    });
    ctx.restore();
  }

  _drawFingersOriginal(ctx) {
    const ids = ['index', 'middle', 'ring', 'pinky'];
    const proj = this.metrics.projected;
    const midRaw = proj.middle.rawPeak;
    const rad = ((this.metrics.baselineAngleDeg || 0) * Math.PI) / 180;
    const cosB = Math.cos(rad);
    const sinB = Math.sin(rad);

    // Draw dashed reference line through middle finger along the active baseline angle
    const allRawX = ids.flatMap((id) => [
      projectPoint(this.calibration.H, this.fingers[id].imgLeft.x, this.fingers[id].imgLeft.y).x,
      projectPoint(this.calibration.H, this.fingers[id].imgRight.x, this.fingers[id].imgRight.y).x,
    ]);
    const minDx = Math.min(...allRawX) - midRaw.x - 10;
    const maxDx = Math.max(...allRawX) - midRaw.x + 10;

    const baseL = this._imgToCss(
      projectPoint(this.calibration.Hinv, midRaw.x + minDx * cosB, midRaw.y + minDx * sinB),
    );
    const baseR = this._imgToCss(
      projectPoint(this.calibration.Hinv, midRaw.x + maxDx * cosB, midRaw.y + maxDx * sinB),
    );

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(baseL.x, baseL.y);
    ctx.lineTo(baseR.x, baseR.y);
    ctx.strokeStyle = 'rgba(34, 197, 94, 0.9)';
    ctx.lineWidth = 1.7;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const id of ids) {
      const f = this.fingers[id];
      const meta = FINGER_META[id];
      const peakCss = this._imgToCss(f.imgPeak);
      const leftCss = this._imgToCss(f.imgLeft);
      const rightCss = this._imgToCss(f.imgRight);

      // Project finger peak perpendicularly onto the (possibly trimmed) green baseline
      const dx = proj[id].rawPeak.x - midRaw.x;
      const dy = proj[id].rawPeak.y - midRaw.y;
      const along = dx * cosB + dy * sinB;
      const basePt = this._imgToCss(
        projectPoint(this.calibration.Hinv, midRaw.x + along * cosB, midRaw.y + along * sinB),
      );

      // Perpendicular offset drop-line from baseline to peak
      ctx.beginPath();
      ctx.moveTo(basePt.x, basePt.y);
      ctx.lineTo(peakCss.x, peakCss.y);
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Horizontal finger width bar
      ctx.beginPath();
      ctx.moveTo(leftCss.x, leftCss.y);
      ctx.lineTo(rightCss.x, rightCss.y);
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Small width end diamonds
      this._drawDiamond(ctx, leftCss.x, leftCss.y, 4.5, meta.color);
      this._drawDiamond(ctx, rightCss.x, rightCss.y, 4.5, meta.color);

      // Peak draggable handle
      const active = this.dragTarget?.type === 'finger-peak' && this.dragTarget.fingerId === id;
      this._drawHandle(ctx, peakCss.x, peakCss.y, active ? 11 : 9, meta.color, meta.short, active);
    }

    // Draw offset badges in a second pass with smart staggering so pills never collide
    // when the hand is shot from the ideal ~45 cm overhead distance
    const peakPositions = ids.map((id) => ({ id, p: this._imgToCss(this.fingers[id].imgPeak) }));
    const minSepPx = Math.min(
      Math.abs(peakPositions[1].p.x - peakPositions[0].p.x),
      Math.abs(peakPositions[2].p.x - peakPositions[1].p.x),
      Math.abs(peakPositions[3].p.x - peakPositions[2].p.x),
    );
    const compact = minSepPx < 58;

    // Check whether Middle finger is touching the ruler edge (if so, put 0.0 below M so it won't collide with the ruler badge)
    const midRefGapMm = this.metrics.projected.middle.distFromRefMm;
    const middleTouchesRef = this.calibration.mode === 'ruler' && midRefGapMm < 6;

    for (const { id, p } of peakPositions) {
      const meta = FINGER_META[id];
      const offMm = this.metrics.offsetsFromMiddleMm[id];
      const offText = this._fmt(offMm, true, compact);
      // Place Middle (0.0) cleanly ABOVE the green baseline unless touching a ruler directly above it
      let badgeY = id === 'middle' && !middleTouchesRef ? p.y - 23 : p.y + 23;
      if (compact && id === 'pinky') {
        badgeY = p.y + 25;
      }
      this._drawBadge(ctx, p.x, badgeY, offText, '#11161d', meta.color, compact ? 10 : 11);
    }

    ctx.restore();
  }

  _ensureRectifiedCanvas() {
    if (this.rectifiedCache) return this.rectifiedCache;

    const minX = -22;
    const maxX = Math.max(108, (this.calibration.refWidthMm || CARD.WIDTH_MM) + 22);
    const minY = this.calibration.mode === 'card' ? -10 : CARD.HEIGHT_MM - 26;
    const maxY = 148;
    const spanX = Math.max(1, maxX - minX);
    const pxPerMm = Math.min(5, 1600 / spanX);
    const outW = Math.min(1600, Math.max(1, Math.round(spanX * pxPerMm)));
    const outH = Math.max(1, Math.round((maxY - minY) * pxPerMm));

    const warped = warpRegionToMetric(
      this.sourceRgba,
      this.sourceW,
      this.sourceH,
      this.calibration.Hinv,
      minX,
      minY,
      outW,
      outH,
      pxPerMm,
    );

    const off = document.createElement('canvas');
    off.width = outW;
    off.height = outH;
    const octx = off.getContext('2d');
    octx.putImageData(new ImageData(warped, outW, outH), 0, 0);

    this.rectifiedCache = { canvas: off, minX, minY, maxX, maxY, outW, outH, pxPerMm };
    return this.rectifiedCache;
  }

  _renderRectifiedView(ctx, cssW, cssH) {
    const cache = this._ensureRectifiedCanvas();
    const scale = Math.min(cssW / cache.outW, cssH / cache.outH);
    const drawW = cache.outW * scale;
    const drawH = cache.outH * scale;
    const ox = (cssW - drawW) * 0.5;
    const oy = (cssH - drawH) * 0.5;

    const mmToCss = (mx, my) => ({
      x: ox + (mx - cache.minX) * cache.pxPerMm * scale,
      y: oy + (my - cache.minY) * cache.pxPerMm * scale,
    });
    const cssToMm = (cx, cy) => ({
      x: cache.minX + (cx - ox) / (cache.pxPerMm * scale),
      y: cache.minY + (cy - oy) / (cache.pxPerMm * scale),
    });
    this.rectifiedMeta = { mmToCss, cssToMm, ox, oy, drawW, drawH, scale };

    ctx.drawImage(cache.canvas, ox, oy, drawW, drawH);

    // Draw crisp 10 mm metric grid overlay
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.20)';
    ctx.lineWidth = 1;
    for (let mx = Math.ceil(cache.minX / 10) * 10; mx <= cache.maxX; mx += 10) {
      const p0 = mmToCss(mx, cache.minY);
      const p1 = mmToCss(mx, cache.maxY);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    for (let my = Math.ceil(cache.minY / 10) * 10; my <= cache.maxY; my += 10) {
      const p0 = mmToCss(cache.minX, my);
      const p1 = mmToCss(cache.maxX, my);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }

    // Highlight rectified card footprint
    if (this.calibration.mode === 'card') {
      const tl = mmToCss(0, 0);
      const br = mmToCss(CARD.WIDTH_MM, CARD.HEIGHT_MM);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
    } else {
      const r0 = mmToCss(0, this.calibration.refLineYmm);
      const r1 = mmToCss(this.calibration.refWidthMm, this.calibration.refLineYmm);
      ctx.beginPath();
      ctx.moveTo(r0.x, r0.y);
      ctx.lineTo(r1.x, r1.y);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // Draw fingers in rectified coordinates
    if (this.fingers && this.metrics) {
      const ids = ['index', 'middle', 'ring', 'pinky'];
      const midRaw = this.metrics.projected.middle.rawPeak;
      const rad = ((this.metrics.baselineAngleDeg || 0) * Math.PI) / 180;
      const cosB = Math.cos(rad);
      const sinB = Math.sin(rad);

      const minDx = cache.minX + 5 - midRaw.x;
      const maxDx = cache.maxX - 5 - midRaw.x;
      const bL = mmToCss(midRaw.x + minDx * cosB, midRaw.y + minDx * sinB);
      const bR = mmToCss(midRaw.x + maxDx * cosB, midRaw.y + maxDx * sinB);

      ctx.beginPath();
      ctx.moveTo(bL.x, bL.y);
      ctx.lineTo(bR.x, bR.y);
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.9)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      for (const id of ids) {
        const f = this.fingers[id];
        const meta = FINGER_META[id];
        const mmP = projectPoint(this.calibration.H, f.imgPeak.x, f.imgPeak.y);
        const mmL = projectPoint(this.calibration.H, f.imgLeft.x, f.imgLeft.y);
        const mmR = projectPoint(this.calibration.H, f.imgRight.x, f.imgRight.y);

        const dx = mmP.x - midRaw.x;
        const dy = mmP.y - midRaw.y;
        const along = dx * cosB + dy * sinB;

        const p = mmToCss(mmP.x, mmP.y);
        const l = mmToCss(mmL.x, mmL.y);
        const r = mmToCss(mmR.x, mmR.y);
        const b = mmToCss(midRaw.x + along * cosB, midRaw.y + along * sinB);

        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(p.x, p.y);
        ctx.strokeStyle = meta.color;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(l.x, l.y);
        ctx.lineTo(r.x, r.y);
        ctx.strokeStyle = meta.color;
        ctx.lineWidth = 2;
        ctx.stroke();

        this._drawDiamond(ctx, l.x, l.y, 4.5, meta.color);
        this._drawDiamond(ctx, r.x, r.y, 4.5, meta.color);

        const active = this.dragTarget?.type === 'finger-peak' && this.dragTarget.fingerId === id;
        this._drawHandle(ctx, p.x, p.y, active ? 11 : 9, meta.color, meta.short, active);
        const badgeY = id === 'middle' ? p.y - 23 : p.y + 23;
        this._drawBadge(ctx, p.x, badgeY, this._fmt(this.metrics.offsetsFromMiddleMm[id], true), '#11161d', meta.color);
      }
    }

    // Small metric scale indicator in corner
    this._drawBadge(ctx, ox + 78, oy + 20, 'Grid: 10 mm squares', '#0d1117', '#cbd5e1');
    ctx.restore();
  }

  _renderLoupe(ctx, cssW, cssH) {
    const pos = this.pointerCanvasPos;
    const radius = 64;
    const zoom = 2.8;

    // Position loupe cleanly above the finger/cursor (or to the side if near top)
    let lx = pos.x;
    let ly = pos.y - radius - 38;
    if (ly - radius < 8) {
      ly = pos.y + radius + 38;
    }
    lx = Math.max(radius + 10, Math.min(cssW - radius - 10, lx));
    ly = Math.max(radius + 10, Math.min(cssH - radius - 10, ly));

    ctx.save();
    ctx.beginPath();
    ctx.arc(lx, ly, radius, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = '#0d1117';
    ctx.fill();
    ctx.clip();

    if (this.viewMode === 'original') {
      const imgPt = this._cssToImg(pos);
      const srcRad = radius / (this.displayScale * zoom);
      this._drawClampedLoupeImage(ctx, this.sourceCanvas, imgPt.x, imgPt.y, srcRad, lx, ly, radius);
    } else if (this.rectifiedCache && this.rectifiedMeta) {
      const mmPt = this.rectifiedMeta.cssToMm(pos.x, pos.y);
      const u = (mmPt.x - this.rectifiedCache.minX) * this.rectifiedCache.pxPerMm;
      const v = (mmPt.y - this.rectifiedCache.minY) * this.rectifiedCache.pxPerMm;
      const srcRad = radius / (this.rectifiedMeta.scale * zoom);
      this._drawClampedLoupeImage(ctx, this.rectifiedCache.canvas, u, v, srcRad, lx, ly, radius);
    }

    // Precision crosshair inside loupe
    const accent = this.dragTarget.color || '#38bdf8';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(lx - 18, ly);
    ctx.lineTo(lx - 4, ly);
    ctx.moveTo(lx + 4, ly);
    ctx.lineTo(lx + 18, ly);
    ctx.moveTo(lx, ly - 18);
    ctx.lineTo(lx, ly - 4);
    ctx.moveTo(lx, ly + 4);
    ctx.lineTo(lx, ly + 18);
    ctx.stroke();
    ctx.restore();

    // Outer ring
    ctx.save();
    ctx.beginPath();
    ctx.arc(lx, ly, radius, 0, Math.PI * 2);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }

  _drawClampedLoupeImage(ctx, srcCanvas, cx, cy, srcRad, lx, ly, radius) {
    if (!srcCanvas || srcRad <= 0) return;
    const reqX0 = cx - srcRad;
    const reqY0 = cy - srcRad;
    const reqSpan = srcRad * 2;
    const sx0 = Math.max(0, reqX0);
    const sy0 = Math.max(0, reqY0);
    const sx1 = Math.min(srcCanvas.width, reqX0 + reqSpan);
    const sy1 = Math.min(srcCanvas.height, reqY0 + reqSpan);
    const sw = sx1 - sx0;
    const sh = sy1 - sy0;
    if (sw <= 0 || sh <= 0) return;

    const dstScale = (radius * 2) / reqSpan;
    const dx = lx - radius + (sx0 - reqX0) * dstScale;
    const dy = ly - radius + (sy0 - reqY0) * dstScale;
    ctx.drawImage(srcCanvas, sx0, sy0, sw, sh, dx, dy, sw * dstScale, sh * dstScale);
  }

  _drawHandle(ctx, x, y, r, color, label, active) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r + (active ? 3 : 0), 0, Math.PI * 2);
    ctx.fillStyle = active ? color : 'rgba(13, 17, 23, 0.88)';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = active ? 3 : 2.2;
    ctx.stroke();

    if (label) {
      ctx.fillStyle = active ? '#0d1117' : '#f4f2ee';
      ctx.font = '700 10px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x, y + 0.5);
    }
    ctx.restore();
  }

  _drawDiamond(ctx, x, y, r, color) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
    ctx.fillStyle = '#0d1117';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();
  }

  _drawBadge(ctx, x, y, text, bg, fg, fontSize = 11) {
    ctx.save();
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, monospace`;
    const tw = ctx.measureText(text).width;
    const padX = fontSize < 11 ? 5 : 6;
    const bh = fontSize < 11 ? 18 : 20;
    const bw = tw + padX * 2;
    const bx = x - bw * 0.5;
    const by = y - bh * 0.5;

    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 5);
    ctx.fillStyle = bg;
    ctx.globalAlpha = 0.9;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = fg;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 0.5);
    ctx.restore();
  }

  _fmt(valMm, signed = false, compact = false) {
    const val = this.unit === 'in' ? valMm / 25.4 : valMm;
    const dec = this.unit === 'in' ? 2 : 1;
    const unitStr = this.unit === 'in' ? '"' : compact ? '' : ' mm';
    const eps = this.unit === 'in' ? 0.005 : 0.05;
    if (Math.abs(val) < eps) return `0.${'0'.repeat(dec)}${unitStr}`;
    const prefix = signed && val > 0 ? '+' : '';
    return `${prefix}${val.toFixed(dec)}${unitStr}`;
  }
}
