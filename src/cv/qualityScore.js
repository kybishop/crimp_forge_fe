/**
 * Physics-backed photo quality diagnostics, millimeter uncertainty estimation (±X.X mm),
 * and fast (<8 ms) live camera frame evaluation for guided overhead capture.
 */

export function evaluatePhotoQuality({
  calibration,
  metrics,
  cardInfo = null,
  rulerInfo = null,
  fingerInfo = null,
  manuallyAdjusted = false,
  calibrationManuallyEdited = null,
  fingersManuallyEdited = null,
  hasExifFocal = false,
  baselineAngleDeg = 0,
}) {
  if (!calibration || !metrics) {
    return null;
  }

  const calibEdited = calibrationManuallyEdited !== null ? Boolean(calibrationManuallyEdited) : Boolean(manuallyAdjusted);
  const fingersEdited = fingersManuallyEdited !== null ? Boolean(fingersManuallyEdited) : Boolean(manuallyAdjusted);

  const checks = [];
  const unreliableReasons = [];
  const pxPerMm = calibration.pxPerMmApprox || 4;
  const camMm = calibration.cameraHeightMm || 350;
  const dz = metrics.fingerHeightMm || 0;

  // 1. Resolution & Calibration Lock
  const resErrMm = Math.min(2.0, 1.4 / Math.max(1.0, pxPerMm));
  let lockErrMm = 0.25;
  let lockStatus = 'ok';
  let lockValue = `${pxPerMm.toFixed(1)} px/mm`;
  let lockTip = 'Crisp pixel density and clean calibration lock.';

  if (calibEdited) {
    lockErrMm = Math.max(0.25, resErrMm * 1.1);
    lockValue = `${pxPerMm.toFixed(1)} px/mm · Verified`;
    lockTip = 'Calibration handles manually verified with magnifier.';
  } else if (calibration.mode === 'card') {
    const conf = cardInfo?.confidence || 0;
    const aspectErr = cardInfo?.aspectErrorPct || 0;
    if (!cardInfo?.detected || conf < 0.4) {
      lockErrMm = 3.5;
      lockStatus = 'bad';
      lockValue = 'Card not found';
      lockTip = 'Drag the 4 blue corners onto your card edges, or use a card that contrasts with the table.';
      unreliableReasons.push('Could not lock onto a card or ruler in this photo.');
    } else if (aspectErr > 12 || pxPerMm < 3.2) {
      lockErrMm = 0.9;
      lockStatus = 'warn';
      lockValue = `${pxPerMm.toFixed(1)} px/mm`;
      lockTip =
        aspectErr > 12
          ? 'Card looks heavily skewed or non-standard: verify all 4 corners match a standard ID-1 card.'
          : 'Card appears small in frame: move slightly closer (around ~1.5 ft) using your normal 1× camera.';
    } else {
      lockErrMm = 0.3;
      lockValue = `${pxPerMm.toFixed(1)} px/mm · Card locked`;
    }
  } else {
    const lockRate = rulerInfo?.tickLockRate || 0;
    const scaleOk = Boolean(rulerInfo?.scaleDetected);
    if (!rulerInfo?.edgeDetected) {
      lockErrMm = 3.5;
      lockStatus = 'bad';
      lockValue = 'Edge not found';
      lockTip = 'Align A & B manually along the ruler edge on two known tick marks.';
      unreliableReasons.push('Could not detect a ruler edge in this photo.');
    } else if (!scaleOk || lockRate < 0.65) {
      lockErrMm = 1.4;
      lockStatus = 'warn';
      lockValue = `${pxPerMm.toFixed(1)} px/mm · Check A–B`;
      lockTip = 'Tick marks were partially obscured: double-check A & B against exact ruler numbers.';
    } else {
      lockErrMm = 0.35;
      lockValue = `${pxPerMm.toFixed(1)} px/mm · ${Math.round(lockRate * 100)}% tick lock`;
    }
  }

  checks.push({
    id: 'calibration',
    label: 'Scale & Lock',
    status: lockStatus,
    value: lockValue,
    tip: lockTip,
  });

  // 2. Camera Tilt & Perspective Foreshortening
  let tiltErrMm = 0.2;
  let tiltStatus = 'ok';
  let tiltValue = 'Flat overhead';
  let tiltTip = 'Minimal perspective distortion.';

  if (calibration.mode === 'ruler') {
    const forePct = Math.abs(rulerInfo?.foreshorteningPct || 0);
    // Sideways tilt on a 1D ruler cannot be un-warped in 2D (unlike a 4-corner card)
    tiltErrMm = (forePct / 100) * 8.5;
    if (forePct >= 16) {
      tiltStatus = 'bad';
      tiltValue = `${forePct.toFixed(0)}% foreshortening`;
      tiltTip = 'Noticeable sideways camera tilt: hold phone parallel to the table, or use a Card for 2D perspective un-warping.';
    } else if (forePct >= 6) {
      tiltStatus = 'warn';
      tiltValue = `${forePct.toFixed(0)}% foreshortening`;
      tiltTip = 'Mild sideways tilt across the ruler. Shooting flatter overhead (or using a Card) tightens accuracy.';
    } else if (rulerInfo?.scaleDetected) {
      tiltValue = `${forePct.toFixed(1)}% skew (flat)`;
    } else {
      tiltValue = '1D ruler scale';
      tiltTip = 'Rulers measure scale along one axis: keep your camera parallel to the table.';
    }
  } else {
    const skew = calibration.skewRatio || 1;
    const skewPct = (skew - 1) * 100;
    // Card homography fixes table-plane tilt completely; only secondary knuckle parallax remains
    tiltErrMm = (skew - 1) * 5.5;
    if (skew >= 1.24 && !calibEdited) {
      tiltStatus = 'bad';
      tiltValue = `${skewPct.toFixed(0)}% perspective`;
      tiltTip = 'Extreme perspective tilt: hold the camera flat overhead, or verify the blue corners are on a real card.';
      unreliableReasons.push(`Extreme perspective distortion (${skewPct.toFixed(0)}%): camera was not overhead or wrong rectangle detected.`);
    } else if (skew >= 1.18) {
      tiltStatus = 'warn';
      tiltValue = `${skewPct.toFixed(0)}% perspective`;
      tiltTip = 'Steep camera angle: homography un-warps the table, but holding the phone flatter reduces knuckle parallax.';
    } else if (skew >= 1.07) {
      tiltValue = `${skewPct.toFixed(0)}% un-warped`;
      tiltTip = 'Mild perspective tilt cleanly un-warped via card homography.';
    } else {
      tiltValue = 'Nearly flat ✓';
    }
  }

  checks.push({
    id: 'tilt',
    label: 'Camera Angle',
    status: tiltStatus,
    value: tiltValue,
    tip: tiltTip,
  });

  // 3. Camera Distance & Parallax Sensitivity
  const dzUncertaintyMm = dz > 0 ? (hasExifFocal ? 3.5 : 5.0) : 1.0;
  // Error contribution on typical ~25 mm vertical offsets
  const parallaxErrMm = (dzUncertaintyMm / Math.max(150, camMm)) * 28;
  const camCm = Math.round(camMm / 10);
  let parStatus = 'ok';
  let parValue = `~${camCm} cm height`;
  let parTip = hasExifFocal
    ? 'Good overhead height with EXIF lens calibration.'
    : 'Good overhead height for low parallax sensitivity.';

  if (camMm < 240 && dz > 0) {
    parStatus = 'warn';
    parValue = `Close (~${camCm} cm)`;
    parTip = 'Phone was fairly close to your hand. Stepping back to ~1.5 ft with your normal 1× camera cuts parallax error in half.';
  } else if (camMm > 950) {
    parStatus = 'warn';
    parValue = `Far (~${camCm} cm)`;
    parTip = 'Phone looks quite far away. Move slightly closer so finger details stay sharp.';
  }

  checks.push({
    id: 'parallax',
    label: 'Distance / Parallax',
    status: parStatus,
    value: parValue,
    tip: parTip,
  });

  // 4. Contrast & Focus Sharpness
  const labContrast = fingerInfo?.labContrast ?? 30;
  const edgeSharp =
    calibration.mode === 'card'
      ? (cardInfo?.edgeSharpness ?? 35)
      : (rulerInfo?.edgeSharpness ?? 35);

  let contrastErrMm = 0.15;
  let contrastStatus = 'ok';
  let contrastValue = 'Crisp edges';
  let contrastTip = 'Clean separation between fingers, reference, and background.';

  if (!fingerInfo?.detected && !fingersEdited) {
    contrastErrMm = 4.2;
    contrastStatus = 'bad';
    contrastValue = 'Fingers not found';
    contrastTip = 'Could not detect 4 fingers below the card or ruler. Retake on a plain surface or drag the 4 colored markers manually.';
    unreliableReasons.push('Could not detect your 4 fingers below the card or ruler.');
  } else if (labContrast > 0 && labContrast < 16) {
    contrastErrMm = 1.2;
    contrastStatus = 'warn';
    contrastValue = 'Low hand contrast';
    contrastTip = 'Skin tone is close to the table color. Placing your hand on white paper improves auto-detection.';
  } else if (edgeSharp > 0 && edgeSharp < 18) {
    contrastErrMm = 1.0;
    contrastStatus = 'warn';
    contrastValue = 'Slightly soft focus';
    contrastTip = 'Edges look a bit soft: tap to focus on your fingers and hold steady.';
  }

  checks.push({
    id: 'contrast',
    label: 'Contrast & Focus',
    status: contrastStatus,
    value: contrastValue,
    tip: contrastTip,
  });

  // 5. Anatomy & Hand Alignment Sanity
  const spanMm = metrics.totalSpanMm || 0;
  const off = metrics.offsetsFromMiddleMm || { index: 0, middle: 0, ring: 0, pinky: 0 };
  const wid = metrics.widthsMm || { index: 18, middle: 20, ring: 18, pinky: 15 };
  const creaseDeg = fingerInfo?.handCreaseAngleDeg || 0;
  const residualHandTilt = Math.abs(creaseDeg - baselineAngleDeg);
  let sanityErrMm = 0;
  let sanityStatus = 'ok';
  let sanityValue = 'Looks natural ✓';
  let sanityTip = 'Span and finger proportions match typical adult hands.';

  // Allow slightly higher positive Index/Ring offset when the hand is clearly rotated (so baseline trim can fix it)
  const posLimit = residualHandTilt >= 5 && Math.abs(creaseDeg) <= 15 ? 6.5 : 4.5;
  const maxAbsOff = Math.max(Math.abs(off.index), Math.abs(off.ring), Math.abs(off.pinky));
  const minW = Math.min(wid.index, wid.middle, wid.ring, wid.pinky);
  const maxW = Math.max(wid.index, wid.middle, wid.ring, wid.pinky);
  const degenerateShape =
    maxAbsOff < 1.5 ||
    off.pinky > 2.0 ||
    off.pinky < -45.0 ||
    off.index > posLimit ||
    off.ring > posLimit ||
    minW < 7.0 ||
    maxW > 34.0;

  // Check that detected fingers actually sit underneath the reference card/ruler (not far off to the side or bottom)
  const midProj = metrics.projected?.middle;
  const refW = calibration.refWidthMm || 85.6;
  const handOutOfZone =
    Boolean(midProj?.peak) &&
    (midProj.peak.x < -15 ||
      midProj.peak.x > refW + 18 ||
      (Number.isFinite(midProj.distFromRefMm) && (midProj.distFromRefMm < -3 || midProj.distFromRefMm > 60)));

  if (!fingerInfo?.detected && !fingersEdited) {
    sanityErrMm = 3.5;
    sanityStatus = 'bad';
    sanityValue = 'Not verified';
    sanityTip = 'Showing placeholder handles because 4 fingers were not detected.';
  } else if (spanMm < 46 || spanMm > 116) {
    sanityErrMm = 3.5;
    sanityStatus = 'bad';
    sanityValue = `Span ${spanMm.toFixed(0)} mm?`;
    sanityTip =
      calibration.mode === 'ruler'
        ? 'Total 4-finger span looks unusual: verify A–B distance and mm vs. inches!'
        : 'Total 4-finger span looks unusual: verify the blue corners match a standard ID-1 card.';
    unreliableReasons.push(`Measured 4-finger span (${spanMm.toFixed(0)} mm) is outside normal human range.`);
  } else if (degenerateShape && !fingersEdited) {
    sanityErrMm = 3.2;
    sanityStatus = 'bad';
    sanityValue = 'Unusual proportions';
    sanityTip = 'Detected finger offsets do not look like a normal 4-finger hand. Verify markers or retake.';
    unreliableReasons.push('Detected finger proportions do not match a normal 4-finger hand.');
  } else if (handOutOfZone && !fingersEdited) {
    sanityErrMm = 3.2;
    sanityStatus = 'bad';
    sanityValue = 'Not below reference';
    sanityTip = 'Detected fingers are far away from the card/ruler edge. Verify markers or retake with fingers ~1 cm below the reference.';
    unreliableReasons.push('Detected fingers are not positioned beneath the card or ruler.');
  } else if (residualHandTilt >= 4.5 && Math.abs(creaseDeg) <= 15) {
    sanityErrMm = Math.min(1.4, Math.sin((residualHandTilt * Math.PI) / 180) * 24);
    sanityStatus = 'warn';
    sanityValue = `Hand angled ~${Math.round(residualHandTilt)}°`;
    sanityTip = `Your fingers look tilted ~${creaseDeg > 0 ? '+' : ''}${creaseDeg.toFixed(0)}° relative to the green baseline. Try the Hand Baseline Angle Trim slider if needed.`;
  }

  checks.push({
    id: 'sanity',
    label: 'Hand Alignment',
    status: sanityStatus,
    value: sanityValue,
    tip: sanityTip,
  });

  // Combine physical error terms in quadrature
  const combinedMm = Math.hypot(resErrMm, lockErrMm, tiltErrMm, parallaxErrMm, contrastErrMm, sanityErrMm);
  const unreliable = unreliableReasons.length > 0;
  const estimatedErrorMm = Math.max(
    unreliable ? 4.5 : 0.4,
    Math.min(8.0, Math.round(combinedMm * 10) / 10),
  );

  const badCount = checks.filter((c) => c.status === 'bad').length;
  const warnCount = checks.filter((c) => c.status === 'warn').length;

  let grade = 'great';
  let gradeLabel = 'Great';
  if (unreliable || badCount > 0 || estimatedErrorMm > 3.0) {
    grade = 'poor';
    gradeLabel = unreliable ? 'Low Confidence' : 'Retake or Verify';
  } else if (estimatedErrorMm > 1.8 || warnCount >= 2) {
    grade = 'fair';
    gradeLabel = 'Fair';
  } else if (estimatedErrorMm > 1.1 || warnCount === 1) {
    grade = 'good';
    gradeLabel = 'Good';
  }

  // Pick the highest-priority actionable tip (bad before warn)
  const firstIssue =
    checks.find((c) => c.status === 'bad') || checks.find((c) => c.status === 'warn') || null;
  const topTip = firstIssue
    ? `${firstIssue.label}: ${firstIssue.tip}`
    : 'Clean overhead photo: measurements should be within your target tolerance.';

  return {
    estimatedErrorMm,
    grade,
    gradeLabel,
    unreliable,
    unreliableReasons,
    topTip,
    checks,
  };
}

/**
 * Ultra-fast (<6 ms) live camera frame quality analyzer for Guided Overhead Capture.
 * Runs periodically on a downscaled (e.g. 320x240) preview frame to coach the user
 * on focus, lighting/glare, framing contrast, and phone level before snapping.
 */
export function evaluateLiveCameraFrame(rgba, w, h, tiltDeg = null) {
  const n = w * h;
  const gray = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    gray[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  }

  // Central measurement ROI (where card/ruler + fingers sit inside the guides)
  const x0 = Math.floor(w * 0.16);
  const x1 = Math.floor(w * 0.84);
  const y0 = Math.floor(h * 0.16);
  const y1 = Math.floor(h * 0.86);

  // 1. Lighting & Glare
  let lumSum = 0;
  let clipped = 0;
  let pixCount = 0;
  let lapSum = 0;
  let lapSqSum = 0;

  for (let y = y0 + 1; y < y1 - 1; y++) {
    const row = y * w;
    for (let x = x0 + 1; x < x1 - 1; x++) {
      const idx = row + x;
      const g = gray[idx];
      lumSum += g;
      if (g >= 246) clipped++;

      // 4-neighbor Laplacian for sharpness / focus
      const lap = Math.abs(4 * g - gray[idx - 1] - gray[idx + 1] - gray[idx - w] - gray[idx + w]);
      lapSum += lap;
      lapSqSum += lap * lap;
      pixCount++;
    }
  }

  const meanLum = lumSum / Math.max(1, pixCount);
  const glareFrac = clipped / Math.max(1, pixCount);
  const meanLap = lapSum / Math.max(1, pixCount);
  const lapVar = lapSqSum / Math.max(1, pixCount) - meanLap * meanLap;

  // Lighting check
  let lightStatus = 'ok';
  let lightLabel = 'Lighting ✓';
  let lightTip = null;
  if (meanLum < 52) {
    lightStatus = 'bad';
    lightLabel = 'Too Dark';
    lightTip = 'Move into brighter light so edges and fingers are clear.';
  } else if (meanLum > 238 || glareFrac > 0.38) {
    lightStatus = 'warn';
    lightLabel = 'Glare';
    lightTip = 'Bright glare detected: shift slightly to avoid reflections.';
  }

  // Sharpness / Focus check
  let focusStatus = 'ok';
  let focusLabel = 'Focus ✓';
  let focusTip = null;
  if (lapVar < 28) {
    focusStatus = 'bad';
    focusLabel = 'Blurry';
    focusTip = 'Hold phone steady and let the camera focus.';
  } else if (lapVar < 65) {
    focusStatus = 'warn';
    focusLabel = 'Soft Focus';
    focusTip = 'Hold slightly steadier for sharper edges.';
  }

  // 2. Framing / Reference Contrast inside the upper guide region
  // Compare average brightness inside the upper card/ruler zone vs outer border
  const refY0 = Math.floor(h * 0.22);
  const refY1 = Math.floor(h * 0.48);
  const refX0 = Math.floor(w * 0.24);
  const refX1 = Math.floor(w * 0.76);

  let refLum = 0;
  let refCnt = 0;
  let refEdges = 0;
  for (let y = refY0; y < refY1; y += 2) {
    for (let x = refX0; x < refX1; x += 2) {
      const idx = y * w + x;
      refLum += gray[idx];
      if (Math.abs(gray[idx] - gray[idx - 1]) > 14 || Math.abs(gray[idx] - gray[idx - w]) > 14) {
        refEdges++;
      }
      refCnt++;
    }
  }
  refLum /= Math.max(1, refCnt);

  // Outer left/right margins for table background
  let bgLum = 0;
  let bgCnt = 0;
  for (let y = refY0; y < Math.floor(h * 0.65); y += 3) {
    for (let x = 4; x < Math.floor(w * 0.12); x += 2) {
      bgLum += gray[y * w + x];
      bgCnt++;
    }
    for (let x = Math.floor(w * 0.88); x < w - 4; x += 2) {
      bgLum += gray[y * w + x];
      bgCnt++;
    }
  }
  bgLum /= Math.max(1, bgCnt);

  const refContrast = Math.abs(refLum - bgLum);
  const refEdgeDensity = refEdges / Math.max(1, refCnt);

  let frameStatus = 'ok';
  let frameLabel = 'Reference ✓';
  let frameTip = null;
  if (refContrast < 14 && refEdgeDensity < 0.08) {
    frameStatus = 'warn';
    frameLabel = 'Low Contrast';
    frameTip = 'Place a contrasting card or ruler inside the cyan guide box.';
  }

  // 3. Phone Level (Gyroscope)
  const badges = [
    { id: 'focus', label: focusLabel, status: focusStatus },
    { id: 'light', label: lightLabel, status: lightStatus },
    { id: 'frame', label: frameLabel, status: frameStatus },
  ];

  let levelTip = null;
  if (tiltDeg !== null && Number.isFinite(tiltDeg)) {
    let levelStatus = 'ok';
    let levelLabel = `Level ✓ (${tiltDeg.toFixed(0)}°)`;
    if (tiltDeg > 10) {
      levelStatus = 'bad';
      levelLabel = `Tilted ${tiltDeg.toFixed(0)}°`;
      levelTip = `Phone tilted ${tiltDeg.toFixed(0)}°: hold flat parallel to the table.`;
    } else if (tiltDeg > 4.5) {
      levelStatus = 'warn';
      levelLabel = `Tilt ${tiltDeg.toFixed(0)}°`;
      levelTip = `Slight ${tiltDeg.toFixed(0)}° tilt: level phone for best accuracy.`;
    }
    badges.push({ id: 'level', label: levelLabel, status: levelStatus });
  }

  const hasBad = badges.some((b) => b.status === 'bad');
  const hasWarn = badges.some((b) => b.status === 'warn');
  const status = hasBad ? 'poor' : hasWarn ? 'adjust' : 'ready';

  const headline =
    levelTip ||
    focusTip ||
    lightTip ||
    frameTip ||
    'Looks sharp & level. Ready to capture ✓';

  return {
    status,
    headline,
    badges,
  };
}
