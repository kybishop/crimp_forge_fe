/**
 * Pure multi-shot measurement aggregation, outlier detection, and repeatability analysis.
 * Combines 1–5 photos of the same hand using quality-weighted averaging (1 / err^2)
 * with Huber outlier downweighting when >= 3 shots are present.
 */

export const RECOMMENDED_SHOTS = 3;
export const MAX_SHOTS = 5;
export const OUTLIER_THRESHOLD_MM = 2.5;

const FINGER_IDS = ['index', 'middle', 'ring', 'pinky'];
const NON_MID_IDS = ['index', 'ring', 'pinky'];

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);
}

function stdDev(values) {
  if (values.length < 2) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) * (v - mean), 0) / values.length;
  return Math.sqrt(variance);
}

function gradeFromError(errMm) {
  if (errMm <= 0.9) return { grade: 'great', gradeLabel: 'Great' };
  if (errMm <= 1.6) return { grade: 'good', gradeLabel: 'Good' };
  if (errMm <= 2.4) return { grade: 'fair', gradeLabel: 'Fair' };
  return { grade: 'poor', gradeLabel: 'Retake or Verify' };
}

/**
 * Combines metrics from 1..N captured shots into a consensus spec sheet + repeatability report.
 * Each shot item should provide: { id, hand, metrics, qualityReport }.
 */
export function combineShotMetrics(shots, preferredHand = null) {
  const validShots = (shots || []).filter((s) => s && s.metrics);
  if (!validShots.length) return null;

  // Determine consensus hand side (prefer majority; break ties using preferredHand or first shot)
  let rightCnt = 0;
  let leftCnt = 0;
  for (const s of validShots) {
    if (s.hand === 'left') leftCnt++;
    else rightCnt++;
  }
  let consensusHand = rightCnt === leftCnt ? preferredHand || validShots[0].hand || 'right' : rightCnt > leftCnt ? 'right' : 'left';

  // If preferredHand explicitly matches at least one shot and counts are tied or only 1 shot
  if (validShots.length === 1) {
    consensusHand = validShots[0].hand || preferredHand || 'right';
  }

  // Single-shot fast path
  if (validShots.length === 1) {
    const s = validShots[0];
    const singleErr = s.qualityReport?.estimatedErrorMm ?? 1.2;
    const { grade, gradeLabel } = s.qualityReport || gradeFromError(singleErr);
    return {
      ...s.metrics,
      multiShot: {
        shotCount: 1,
        usedCount: 1,
        recommendedShots: RECOMMENDED_SHOTS,
        hand: consensusHand,
        repeatabilityMm: null,
        perFingerSpreadMm: null,
        spanSpreadMm: null,
        combinedErrorMm: Number(singleErr.toFixed(1)),
        grade,
        gradeLabel,
        hasOutliers: false,
        hasHandMismatch: false,
        topTip:
          s.qualityReport?.topTip ||
          'Add 2 more photos (3 total) after lifting & re-setting your hand to cut pose error by ~40%.',
        shotStatuses: [
          {
            id: s.id,
            index: 0,
            included: true,
            handMismatch: false,
            isOutlier: false,
            outlierDiffMm: 0,
            weight: 1,
            estimatedErrorMm: singleErr,
          },
        ],
      },
    };
  }

  // Multi-shot (>= 2): flag hand mismatches first
  const statuses = validShots.map((s, idx) => {
    const handMismatch = (s.hand || 'right') !== consensusHand;
    const estErr = s.qualityReport?.estimatedErrorMm ?? 1.2;
    const baseWeight = handMismatch ? 0 : 1 / Math.max(0.5, estErr) ** 2;
    return {
      shot: s,
      id: s.id,
      index: idx,
      included: !handMismatch,
      handMismatch,
      isOutlier: false,
      outlierDiffMm: 0,
      weight: baseWeight,
      estimatedErrorMm: estErr,
    };
  });

  const matched = statuses.filter((st) => st.included);
  if (!matched.length) {
    // Fallback if somehow none matched
    return combineShotMetrics([validShots[0]], validShots[0].hand);
  }

  // Outlier detection & gentle Huber downweighting when >= 3 hand-matched shots exist
  if (matched.length >= 3) {
    const medians = {};
    for (const fId of NON_MID_IDS) {
      medians[fId] = median(matched.map((st) => st.shot.metrics.offsetsFromMiddleMm[fId]));
    }

    for (const st of matched) {
      let maxDev = 0;
      for (const fId of NON_MID_IDS) {
        const dev = Math.abs(st.shot.metrics.offsetsFromMiddleMm[fId] - medians[fId]);
        if (dev > maxDev) maxDev = dev;
      }
      st.outlierDiffMm = Number(maxDev.toFixed(1));
      if (maxDev > OUTLIER_THRESHOLD_MM) {
        st.isOutlier = true;
        // Huber-style quadratic attenuation prevents one bumped shot from dragging the average
        const atten = Math.max(0.08, (OUTLIER_THRESHOLD_MM / maxDev) ** 2);
        st.weight *= atten;
      }
    }
  }

  // Normalize weights across matched shots
  const wSum = matched.reduce((s, st) => s + st.weight, 0) || 1;
  let wSqSum = 0;
  for (const st of matched) {
    st.weight /= wSum;
    wSqSum += st.weight * st.weight;
  }
  const nEff = Math.max(1, 1 / Math.max(1e-6, wSqSum));

  const wMean = (getter) => matched.reduce((acc, st) => acc + st.weight * getter(st.shot.metrics), 0);

  const offsetsFromMiddleMm = {
    index: wMean((m) => m.offsetsFromMiddleMm.index),
    middle: 0,
    ring: wMean((m) => m.offsetsFromMiddleMm.ring),
    pinky: wMean((m) => m.offsetsFromMiddleMm.pinky),
  };

  const maxOffset = Math.max(
    offsetsFromMiddleMm.index,
    offsetsFromMiddleMm.middle,
    offsetsFromMiddleMm.ring,
    offsetsFromMiddleMm.pinky,
  );
  const offsetsFromLongestMm = {};
  for (const id of FINGER_IDS) {
    offsetsFromLongestMm[id] = offsetsFromMiddleMm[id] - maxOffset;
  }

  const widthsMm = {};
  for (const id of FINGER_IDS) {
    widthsMm[id] = wMean((m) => m.widthsMm[id]);
  }

  const centerSpacingMm = {
    indexToMiddle: wMean((m) => m.centerSpacingMm.indexToMiddle),
    middleToRing: wMean((m) => m.centerSpacingMm.middleToRing),
    ringToPinky: wMean((m) => m.centerSpacingMm.ringToPinky),
  };

  const totalSpanMm = wMean((m) => m.totalSpanMm);
  const cameraHeightMm = wMean((m) => m.cameraHeightMm);
  const fingerHeightMm = Math.round(wMean((m) => m.fingerHeightMm));
  const parallaxPct = wMean((m) => m.parallaxPct);

  // Measure real cross-shot repeatability (use non-outlier shots when >= 2 remain)
  const inliers = matched.filter((st) => !st.isOutlier);
  const spreadPool = inliers.length >= 2 ? inliers : matched;

  const perFingerSpreadMm = {
    index: stdDev(spreadPool.map((st) => st.shot.metrics.offsetsFromMiddleMm.index)),
    middle: 0,
    ring: stdDev(spreadPool.map((st) => st.shot.metrics.offsetsFromMiddleMm.ring)),
    pinky: stdDev(spreadPool.map((st) => st.shot.metrics.offsetsFromMiddleMm.pinky)),
  };
  const spanSpreadMm = stdDev(spreadPool.map((st) => st.shot.metrics.totalSpanMm));

  // RMS spread across index, ring, pinky offsets
  const repeatabilityMm = Math.sqrt(
    (perFingerSpreadMm.index ** 2 + perFingerSpreadMm.ring ** 2 + perFingerSpreadMm.pinky ** 2) / 3,
  );

  // Combined error estimate: reduced per-shot uncertainty + observed cross-shot spread
  const avgSingleErr = matched.reduce((acc, st) => acc + st.weight * st.estimatedErrorMm, 0);
  const combinedErrorRaw = Math.hypot(avgSingleErr / Math.sqrt(nEff), repeatabilityMm * 0.55);
  const combinedErrorMm = Number(Math.max(0.3, Math.min(4.0, combinedErrorRaw)).toFixed(1));
  const { grade, gradeLabel } = gradeFromError(combinedErrorMm);

  const hasHandMismatch = statuses.some((st) => st.handMismatch);
  const outlierList = statuses.filter((st) => st.isOutlier);
  const hasOutliers = outlierList.length > 0;

  let topTip;
  if (hasHandMismatch) {
    const mmIdx = statuses.find((st) => st.handMismatch).index + 1;
    topTip = `Shot ${mmIdx} was detected as the opposite hand (excluded from average) — click it above to toggle Right/Left or remove it.`;
  } else if (hasOutliers) {
    const o = outlierList[0];
    topTip = `Shot ${o.index + 1} differs by ${o.outlierDiffMm.toFixed(1)} mm from the others (downweighted automatically) — click it to inspect or remove.`;
  } else if (matched.length < RECOMMENDED_SHOTS) {
    topTip = `${matched.length}-photo average active (±${repeatabilityMm.toFixed(1)} mm spread). Add 1 more photo (${RECOMMENDED_SHOTS} total) to verify repeatability and catch any outlier.`;
  } else if (repeatabilityMm <= 1.0) {
    topTip = `${matched.length}-photo consensus locked in (±${repeatabilityMm.toFixed(1)} mm repeatability) — measurements are well within your target tolerance.`;
  } else {
    topTip = `${matched.length}-photo average active (±${repeatabilityMm.toFixed(1)} mm spread) — click through shots above to verify markers or re-shoot keeping the back of your hand level.`;
  }

  return {
    projected: matched[0].shot.metrics.projected,
    offsetsFromMiddleMm,
    offsetsFromLongestMm,
    widthsMm,
    centerSpacingMm,
    totalSpanMm,
    cameraHeightMm,
    fingerHeightMm,
    baselineAngleDeg: 0,
    parallaxPct,
    multiShot: {
      shotCount: validShots.length,
      usedCount: matched.length,
      recommendedShots: RECOMMENDED_SHOTS,
      hand: consensusHand,
      repeatabilityMm: Number(repeatabilityMm.toFixed(2)),
      perFingerSpreadMm: {
        index: Number(perFingerSpreadMm.index.toFixed(2)),
        middle: 0,
        ring: Number(perFingerSpreadMm.ring.toFixed(2)),
        pinky: Number(perFingerSpreadMm.pinky.toFixed(2)),
      },
      spanSpreadMm: Number(spanSpreadMm.toFixed(2)),
      combinedErrorMm,
      grade,
      gradeLabel,
      hasOutliers,
      hasHandMismatch,
      topTip,
      shotStatuses: statuses.map(({ shot, ...rest }) => rest),
    },
  };
}
