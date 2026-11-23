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
    this.currentMode = 'card';
    this.currentTiltDeg = null;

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

  async open(mode = 'card') {
    this.currentMode = mode;
    this.currentTiltDeg = null;
    this.el.modal.hidden = false;
    this.el.statusText.textContent = 'Starting camera…';
    this.el.guideCard.hidden = mode !== 'card';
    this.el.guideRuler.hidden = mode !== 'ruler';
    this.el.snapBtn.classList.remove('btn--ready');
    if (this.el.hudBadges) this.el.hudBadges.innerHTML = '';

    // Request iOS motion permission if available (must happen in user gesture)
    this._startLevelSensor();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.el.statusText.textContent = 'Live camera unavailable in this browser — use Upload Photo instead.';
      return;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      });
      this.el.video.srcObject = this.stream;
      await this.el.video.play();
      this.el.statusText.textContent =
        mode === 'card'
          ? 'Hold phone ~45 cm directly overhead. Align card inside cyan frame.'
          : 'Hold phone ~45 cm directly overhead. Align ruler along cyan line.';
      this._startLiveQualityLoop();
    } catch (err) {
      this.el.statusText.textContent = `Camera permission denied or unavailable (${err.name}). Use Upload Photo instead.`;
    }
  }

  close() {
    this._stopLiveQualityLoop();
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.el.video.srcObject = null;
    if (this.orientationHandler) {
      window.removeEventListener('deviceorientation', this.orientationHandler);
      this.orientationHandler = null;
    }
    this.el.snapBtn.classList.remove('btn--ready');
    this.el.modal.hidden = true;
  }

  captureFrame() {
    const video = this.el.video;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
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

      const report = evaluateLiveCameraFrame(rgba, pw, ph, this.currentMode, this.currentTiltDeg);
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
      this.el.hudBadges.innerHTML = report.badges
        .map(
          (b) =>
            `<span class="hud-chip hud-chip--${b.status}">${b.label}</span>`,
        )
        .join('');
    }
  }

  async _startLevelSensor() {
    if (typeof DeviceOrientationEvent === 'undefined') {
      this.el.levelPill.hidden = true;
      return;
    }

    try {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        const perm = await DeviceOrientationEvent.requestPermission();
        if (perm !== 'granted') {
          this.el.levelPill.hidden = true;
          return;
        }
      }
    } catch {
      this.el.levelPill.hidden = true;
      return;
    }

    this.el.levelPill.hidden = false;
    this.orientationHandler = (ev) => {
      if (ev.beta === null || ev.gamma === null) return;
      const beta = Math.min(Math.abs(ev.beta), Math.abs(180 - Math.abs(ev.beta)));
      const gamma = Math.abs(ev.gamma);
      const tilt = Math.hypot(beta, gamma);
      this.currentTiltDeg = tilt;

      const dx = Math.max(-16, Math.min(16, (ev.gamma / 25) * 16));
      const dy = Math.max(-16, Math.min(16, (ev.beta / 25) * 16));
      this.el.levelDot.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;

      const level = tilt <= 4.5;
      this.el.levelPill.classList.toggle('level-pill--ok', level);
      this.el.levelText.textContent = level ? `Level ✓ (${tilt.toFixed(0)}°)` : `Tilt ${tilt.toFixed(0)}°`;
    };
    window.addEventListener('deviceorientation', this.orientationHandler);
  }
}
