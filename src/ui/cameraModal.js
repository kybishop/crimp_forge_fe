import { evaluateLiveCameraFrame } from '../cv/qualityScore.js';

/**
 * Guided mobile/desktop camera modal with:
 * - Live rear-camera stream (getUserMedia)
 * - Translucent ID-1 card & finger framing overlay
 * - Live gyroscope bubble level (DeviceOrientationEvent)
 * - Periodic (~450 ms) live frame quality coaching (Focus, Lighting/Glare, Contrast, Level)
 */

export class CameraModal {
  constructor(elements, onCapture) {
    this.el = elements;
    this.onCapture = onCapture;
    this.stream = null;
    this.orientationHandler = null;
    this.qualityTimer = null;
    this.currentTiltDeg = null;
    this._sessionId = 0;
    this._keyHandler = null;
    this._pagehideHandler = null;
    this._visibilityHandler = null;
    this._lastFocused = null;
    this._lastHudHtml = '';

    // Tiny reusable offscreen canvas for <6 ms live frame evaluation
    this.probeCanvas = document.createElement('canvas');
    this.probeCanvas.width = 320;
    this.probeCanvas.height = 240;
    this.probeCtx = this.probeCanvas.getContext('2d', { willReadFrequently: true });

    this.el.closeBtn.addEventListener('click', () => this.close());
    this.el.snapBtn.addEventListener('click', () => this.captureFrame());
    this.el.modal.addEventListener('click', (e) => {
      if (e.target === this.el.modal) this.close();
    });
  }

  async open() {
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.close();
    this._lastFocused = prevFocus;
    const sessionId = ++this._sessionId;
    this.currentTiltDeg = null;
    this.el.modal.hidden = false;
    document.body.style.overflow = 'hidden';
    this._setBackgroundInert(true);
    this.el.levelPill.hidden = true;
    this.el.statusText.textContent = 'Starting camera…';
    this.el.snapBtn.disabled = true;
    this.el.snapBtn.classList.remove('btn--ready');
    this._lastHudHtml = '';
    if (this.el.hudBadges) this.el.hudBadges.innerHTML = '';

    this._keyHandler = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
        return;
      }
      if (e.key === 'Tab') {
        const focusables = Array.from(
          this.el.modal.querySelectorAll(
            'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => !el.hidden && el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!this.el.modal.contains(document.activeElement)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    this._pagehideHandler = () => this.close();
    this._visibilityHandler = () => {
      if (document.hidden) this.close();
    };
    window.addEventListener('keydown', this._keyHandler);
    window.addEventListener('pagehide', this._pagehideHandler);
    document.addEventListener('visibilitychange', this._visibilityHandler);
    this.el.closeBtn?.focus();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.el.statusText.textContent = 'Live camera unavailable in this browser. Use Select Photos instead.';
      return;
    }

    // Request iOS motion permission if available (must happen in user gesture)
    this._startLevelSensor(sessionId);

    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      });
      if (sessionId !== this._sessionId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      this.el.video.srcObject = stream;
      await this.el.video.play();
      if (sessionId !== this._sessionId) {
        stream.getTracks().forEach((t) => t.stop());
        if (this.stream === stream) {
          this.stream = null;
          this.el.video.srcObject = null;
        }
        return;
      }
      this.el.snapBtn.disabled = false;
      this.el.statusText.textContent = 'Hold phone ~1.5 ft directly overhead. Frame card inside cyan box.';
      this._startLiveQualityLoop();
    } catch (err) {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        if (this.stream === stream) {
          this.stream = null;
          this.el.video.srcObject = null;
        }
      }
      if (sessionId !== this._sessionId) return;
      if (this.orientationHandler) {
        window.removeEventListener('deviceorientation', this.orientationHandler);
        this.orientationHandler = null;
      }
      this.el.levelPill.hidden = true;
      this.el.snapBtn.disabled = true;
      this.el.statusText.textContent = `Camera permission denied or unavailable (${err.name}). Use Select Photos instead.`;
    }
  }

  close() {
    this._sessionId += 1;
    this._stopLiveQualityLoop();
    if (this._keyHandler) {
      window.removeEventListener('keydown', this._keyHandler);
      this._keyHandler = null;
    }
    if (this._pagehideHandler) {
      window.removeEventListener('pagehide', this._pagehideHandler);
      this._pagehideHandler = null;
    }
    if (this._visibilityHandler) {
      document.removeEventListener('visibilitychange', this._visibilityHandler);
      this._visibilityHandler = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.el.video.srcObject = null;
    if (this.orientationHandler) {
      window.removeEventListener('deviceorientation', this.orientationHandler);
      this.orientationHandler = null;
    }
    this.el.levelPill.hidden = true;
    this.el.snapBtn.disabled = true;
    this.el.snapBtn.classList.remove('btn--ready');
    this._lastHudHtml = '';
    this.el.modal.hidden = true;
    document.body.style.overflow = '';
    this._setBackgroundInert(false);
    if (this._lastFocused && this._lastFocused.isConnected) {
      this._lastFocused.focus();
    }
    this._lastFocused = null;
  }

  _setBackgroundInert(inert) {
    document
      .querySelectorAll('header.site-header, main.main-content, footer.site-footer, #mobile-sticky-cta')
      .forEach((el) => {
        if ('inert' in el) el.inert = inert;
      });
  }

  captureFrame() {
    const video = this.el.video;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const maxDim = 1800;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    this.close();
    this.onCapture?.(canvas);
  }

  _startLiveQualityLoop() {
    this._stopLiveQualityLoop();
    const runProbe = () => {
      const video = this.el.video;
      if (!video || video.readyState < 2 || !video.videoWidth) return;

      const pw = this.probeCanvas.width;
      const ph = this.probeCanvas.height;
      this.probeCtx.drawImage(video, 0, 0, pw, ph);
      const rgba = this.probeCtx.getImageData(0, 0, pw, ph).data;

      const report = evaluateLiveCameraFrame(rgba, pw, ph, this.currentTiltDeg);
      this._renderLiveHud(report);
    };

    runProbe();
    this.qualityTimer = window.setInterval(runProbe, 450);
  }

  _stopLiveQualityLoop() {
    if (this.qualityTimer !== null) {
      clearInterval(this.qualityTimer);
      this.qualityTimer = null;
    }
  }

  _renderLiveHud(report) {
    if (!report) return;
    this.el.statusText.textContent = report.headline;
    this.el.snapBtn.classList.toggle('btn--ready', report.status === 'ready');

    if (this.el.hudBadges) {
      const html = report.badges.map((b) => `<span class="hud-chip hud-chip--${b.status}">${b.label}</span>`).join('');
      if (html !== this._lastHudHtml) {
        this._lastHudHtml = html;
        this.el.hudBadges.innerHTML = html;
      }
    }
  }

  async _startLevelSensor(sessionId) {
    if (typeof DeviceOrientationEvent === 'undefined') {
      this.el.levelPill.hidden = true;
      return;
    }

    try {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        const perm = await DeviceOrientationEvent.requestPermission();
        if (sessionId !== this._sessionId) return;
        if (perm !== 'granted') {
          this.el.levelPill.hidden = true;
          return;
        }
      }
    } catch {
      this.el.levelPill.hidden = true;
      return;
    }

    if (sessionId !== this._sessionId) return;
    this.orientationHandler = (ev) => {
      if (ev.beta === null || ev.gamma === null) return;
      if (this.el.levelPill.hidden) this.el.levelPill.hidden = false;
      // Fold signed beta relative to nearest horizontal plane (0 deg face-up or +/-180 deg face-down overhead)
      const signedBeta = Math.abs(ev.beta) > 90 ? (ev.beta > 0 ? ev.beta - 180 : ev.beta + 180) : ev.beta;
      // True 3D angle between screen normal and vertical: always in [0, 90] deg and immune to +/-90 deg gimbal-lock jitter
      const bRad = (ev.beta * Math.PI) / 180;
      const gRad = (ev.gamma * Math.PI) / 180;
      const tilt = (Math.acos(Math.min(1, Math.abs(Math.cos(bRad) * Math.cos(gRad)))) * 180) / Math.PI;
      this.currentTiltDeg = tilt;

      const dx = Math.max(-4.5, Math.min(4.5, (ev.gamma / 25) * 4.5));
      const dy = Math.max(-4.5, Math.min(4.5, (signedBeta / 25) * 4.5));
      this.el.levelDot.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;

      const level = tilt <= 4.5;
      this.el.levelPill.classList.toggle('level-pill--ok', level);
      this.el.levelText.textContent = level ? `Level ✓ (${tilt.toFixed(0)}°)` : `Tilt ${tilt.toFixed(0)}°`;
    };
    window.addEventListener('deviceorientation', this.orientationHandler);
  }
}
