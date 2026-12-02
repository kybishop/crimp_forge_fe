/**
 * Pure multi-shot measurement aggregation, outlier detection, and repeatability analysis.
 * Combines 1–12 photos (single hand or bilateral Left + Right average) using quality-weighted
 * averaging (1 / err^2) with Huber outlier downweighting when >= 3 shots are present.
 */

export const RECOMMENDED_SHOTS = 3;
export const MAX_SHOTS = 12;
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

function finiteOr(val, fallback) {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function hasFiniteShotMetrics(m) {
  if (!m || !m.offsetsFromMiddleMm || !m.widthsMm || !m.centerSpacingMm) return false;
  return (
    Number.isFinite(m.offsetsFromMiddleMm.index) &&
    Number.isFinite(m.offsetsFromMiddleMm.ring) &&
    Number.isFinite(m.offsetsFromMiddleMm.pinky) &&
    Number.isFinite(m.widthsMm.index) &&
    Number.isFinite(m.widthsMm.middle) &&
    Number.isFinite(m.widthsMm.ring) &&
    Number.isFinite(m.widthsMm.pinky) &&
    Number.isFinite(m.centerSpacingMm.indexToMiddle) &&
    Number.isFinite(m.centerSpacingMm.middleToRing) &&
    Number.isFinite(m.centerSpacingMm.ringToPinky) &&
    Number.isFinite(m.totalSpanMm)
  );
}

function averageTwoHandGroups(left, right) {
  const offsetsFromMiddleMm = {
    index: (left.offsetsFromMiddleMm.index + right.offsetsFromMiddleMm.index) * 0.5,
    middle: 0,
    ring: (left.offsetsFromMiddleMm.ring + right.offsetsFromMiddleMm.ring) * 0.5,
    pinky: (left.offsetsFromMiddleMm.pinky + right.offsetsFromMiddleMm.pinky) * 0.5,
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
    widthsMm[id] = (left.widthsMm[id] + right.widthsMm[id]) * 0.5;
  }
  const centerSpacingMm = {
    indexToMiddle: (left.centerSpacingMm.indexToMiddle + right.centerSpacingMm.indexToMiddle) * 0.5,
    middleToRing: (left.centerSpacingMm.middleToRing + right.centerSpacingMm.middleToRing) * 0.5,
    ringToPinky: (left.centerSpacingMm.ringToPinky + right.centerSpacingMm.ringToPinky) * 0.5,
  };
  const totalSpanMm = (left.totalSpanMm + right.totalSpanMm) * 0.5;
  return {
    offsetsFromMiddleMm,
    offsetsFromLongestMm,
    widthsMm,
    centerSpacingMm,
    totalSpanMm,
  };
}

function pooledWithinHandStdDev(groups, getter) {
  let sumSq = 0;
  let totalCount = 0;
  for (const group of groups) {
    if (group.length < 2) continue;
    const vals = group.map(getter);
    const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
    for (const v of vals) sumSq += (v - mean) * (v - mean);
    totalCount += vals.length;
  }
  return totalCount >= 2 ? Math.sqrt(sumSq / totalCount) : 0;
}

function gradeFromError(errMm) {
  if (errMm <= 1.1) return { grade: 'great', gradeLabel: 'Great' };
  if (errMm <= 1.8) return { grade: 'good', gradeLabel: 'Good' };
  if (errMm <= 3.0) return { grade: 'fair', gradeLabel: 'Fair' };
  return { grade: 'poor', gradeLabel: 'Retake or Verify' };
}

function aggregateWeightedGroup(group) {
  const wSum = group.reduce((s, st) => s + st.weight, 0) || 1;
  const wMean = (getter) => group.reduce((acc, st) => acc + (st.weight / wSum) * getter(st.shot.metrics), 0);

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

  return {
    shotCount: group.length,
    offsetsFromMiddleMm,
    offsetsFromLongestMm,
    widthsMm,
    centerSpacingMm,
    totalSpanMm,
  };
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
  let consensusHand =
    rightCnt === leftCnt ? preferredHand || validShots[0].hand || 'right' : rightCnt > leftCnt ? 'right' : 'left';

  // If preferredHand explicitly matches at least one shot and counts are tied or only 1 shot
  if (validShots.length === 1) {
    consensusHand = validShots[0].hand || preferredHand || 'right';
  }

  // Single-shot fast path
  if (validShots.length === 1) {
    const s = validShots[0];
    const metricsFinite = hasFiniteShotMetrics(s.metrics);
    const isUnreliable = Boolean(s.qualityReport?.unreliable) || !metricsFinite;
    const singleErr = finiteOr(s.qualityReport?.estimatedErrorMm, isUnreliable ? 8.0 : 1.2);
    const { grade, gradeLabel } = isUnreliable
      ? { grade: 'poor', gradeLabel: 'Low Confidence' }
      : s.qualityReport || gradeFromError(singleErr);
    return {
      ...s.metrics,
      multiShot: {
        shotCount: 1,
        usedCount: isUnreliable ? 0 : 1,
        recommendedShots: RECOMMENDED_SHOTS,
        hand: consensusHand,
        isBilateral: false,
        leftCount: isUnreliable ? 0 : consensusHand === 'left' ? 1 : 0,
        rightCount: isUnreliable ? 0 : consensusHand === 'right' ? 1 : 0,
        perHand: null,
        repeatabilityMm: null,
        perFingerSpreadMm: null,
        spanSpreadMm: null,
        combinedErrorMm: Number(singleErr.toFixed(1)),
        grade,
        gradeLabel,
        unreliable: isUnreliable,
        unreliableReasons: s.qualityReport?.unreliableReasons || [],
        hasOutliers: false,
        hasHandMismatch: false,
        hasUnreliableShots: isUnreliable,
        topTip:
          s.qualityReport?.topTip ||
          'Add 2 more photos (3 total) after lifting & re-setting your hand to cut pose error by ~40%.',
        shotStatuses: [
          {
            id: s.id,
            index: 0,
            included: !isUnreliable,
            unreliable: isUnreliable,
            handMismatch: false,
            isOutlier: false,
            outlierDiffMm: 0,
            weight: isUnreliable ? 0 : 1,
            estimatedErrorMm: singleErr,
          },
        ],
      },
    };
  }

  // Multi-shot (>= 2): average all reliable shots across Left and/or Right hands
  // (every shot maps fingers to anatomical index/middle/ring/pinky IDs)
  const reliablePool = validShots.filter((s) => !s.qualityReport?.unreliable && hasFiniteShotMetrics(s.metrics));
  let rCnt = 0;
  let lCnt = 0;
  for (const s of reliablePool) {
    if (s.hand === 'left') lCnt++;
    else rCnt++;
  }
  const isBilateral = rCnt > 0 && lCnt > 0;
  if (reliablePool.length > 0) {
    consensusHand = isBilateral
      ? preferredHand || (rCnt === lCnt ? reliablePool[0].hand || 'right' : rCnt > lCnt ? 'right' : 'left')
      : rCnt > 0
        ? 'right'
        : 'left';
  }

  const statuses = validShots.map((s, idx) => {
    const isUnreliable = Boolean(s.qualityReport?.unreliable) || !hasFiniteShotMetrics(s.metrics);
    const estErr = finiteOr(s.qualityReport?.estimatedErrorMm, isUnreliable ? 8.0 : 1.2);
    const baseWeight = isUnreliable ? 0 : 1 / Math.max(0.5, estErr) ** 2;
    return {
      shot: s,
      id: s.id,
      index: idx,
      included: !isUnreliable,
      unreliable: isUnreliable,
      handMismatch: false,
      isOutlier: false,
      outlierDiffMm: 0,
      weight: baseWeight,
      estimatedErrorMm: estErr,
    };
  });

  const matched = statuses.filter((st) => st.included);
  if (!matched.length) {
    // Every shot in the session is unreliable -> return first shot's metrics with unreliable flag set
    const s0 = validShots[0];
    const allReasons = Array.from(new Set(validShots.flatMap((s) => s.qualityReport?.unreliableReasons || [])));
    return {
      ...s0.metrics,
      multiShot: {
        shotCount: validShots.length,
        usedCount: 0,
        recommendedShots: RECOMMENDED_SHOTS,
        hand: consensusHand,
        isBilateral: false,
        leftCount: 0,
        rightCount: 0,
        perHand: null,
        repeatabilityMm: null,
        perFingerSpreadMm: null,
        spanSpreadMm: null,
        combinedErrorMm: Number(finiteOr(s0.qualityReport?.estimatedErrorMm, 5.0).toFixed(1)),
        grade: 'poor',
        gradeLabel: 'Low Confidence',
        unreliable: true,
        unreliableReasons: allReasons.length ? allReasons : ['Could not reliably detect a card and 4 fingers.'],
        hasOutliers: false,
        hasHandMismatch: false,
        hasUnreliableShots: true,
        topTip:
          s0.qualityReport?.topTip ||
          'None of the selected photos could be reliably detected. Retake or drag handles manually.',
        shotStatuses: statuses.map(({ shot, ...rest }) => rest),
      },
    };
  }

  // If only 1 reliable shot remained after excluding unreliable ones, pass through its metrics cleanly
  const hasUnreliableShots = statuses.some((st) => st.unreliable);
  const hasHandMismatch = false;
  if (matched.length === 1) {
    const only = matched[0];
    only.weight = 1;
    const singleErr = only.estimatedErrorMm;
    const { grade, gradeLabel } = only.shot.qualityReport || gradeFromError(singleErr);
    let topTip = only.shot.qualityReport?.topTip || '1 valid photo used.';
    if (hasUnreliableShots) {
      const badNums = statuses
        .filter((st) => st.unreliable)
        .map((st) => `Shot ${st.index + 1}`)
        .join(', ');
      topTip = `${badNums} failed detection and was excluded from the result. Remove it or drag its handles manually.`;
    }
    return {
      ...only.shot.metrics,
      multiShot: {
        shotCount: validShots.length,
        usedCount: 1,
        recommendedShots: RECOMMENDED_SHOTS,
        hand: only.shot.hand || consensusHand,
        isBilateral: false,
        leftCount: (only.shot.hand || consensusHand) === 'left' ? 1 : 0,
        rightCount: (only.shot.hand || consensusHand) === 'right' ? 1 : 0,
        perHand: null,
        repeatabilityMm: null,
        perFingerSpreadMm: null,
        spanSpreadMm: null,
        combinedErrorMm: Number(singleErr.toFixed(1)),
        grade,
        gradeLabel,
        unreliable: false,
        unreliableReasons: [],
        hasOutliers: false,
        hasHandMismatch,
        hasUnreliableShots,
        topTip,
        shotStatuses: statuses.map(({ shot, ...rest }) => rest),
      },
    };
  }

  // Outlier detection & gentle Huber downweighting:
  // Run per hand group when bilateral so genuine Left vs. Right asymmetry never causes false outliers
  const applyGroupOutliers = (group) => {
    if (group.length < 3) return;
    const medians = {};
    for (const fId of NON_MID_IDS) {
      medians[fId] = median(group.map((st) => st.shot.metrics.offsetsFromMiddleMm[fId]));
    }
    const devs = group.map((st) => {
      let maxDev = 0;
      for (const fId of NON_MID_IDS) {
        const dev = Math.abs(st.shot.metrics.offsetsFromMiddleMm[fId] - medians[fId]);
        if (dev > maxDev) maxDev = dev;
      }
      return maxDev;
    });
    // Never flag every shot in a group as an outlier if all exceed threshold
    if (!devs.some((d) => d <= OUTLIER_THRESHOLD_MM)) return;

    group.forEach((st, i) => {
      const maxDev = devs[i];
      st.outlierDiffMm = Number(maxDev.toFixed(1));
      if (maxDev > OUTLIER_THRESHOLD_MM) {
        st.isOutlier = true;
        // Huber-style quadratic attenuation prevents one bumped shot from dragging the average
        const atten = Math.max(0.08, (OUTLIER_THRESHOLD_MM / maxDev) ** 2);
        st.weight *= atten;
      }
    });
  };

  const rightMatched = matched.filter((st) => st.shot.hand !== 'left');
  const leftMatched = matched.filter((st) => st.shot.hand === 'left');

  if (isBilateral) {
    applyGroupOutliers(rightMatched);
    applyGroupOutliers(leftMatched);
  } else {
    applyGroupOutliers(matched);
  }

  // Normalize weights across matched shots
  const wSum = matched.reduce((s, st) => s + st.weight, 0) || 1;
  let wSqSum = 0;
  for (const st of matched) {
    st.weight /= wSum;
    wSqSum += st.weight * st.weight;
  }
  const nEff = Math.max(1, 1 / Math.max(1e-6, wSqSum));

  const perHand = isBilateral
    ? {
        left: aggregateWeightedGroup(leftMatched),
        right: aggregateWeightedGroup(rightMatched),
      }
    : null;
  // For bilateral sets, match buildCombinedMetricsFromSavedSpec by averaging Left & Right 50/50
  const combined = isBilateral ? averageTwoHandGroups(perHand.left, perHand.right) : aggregateWeightedGroup(matched);
  const { offsetsFromMiddleMm, offsetsFromLongestMm, widthsMm, centerSpacingMm, totalSpanMm } = combined;

  const wMean = (getter) => matched.reduce((acc, st) => acc + st.weight * finiteOr(getter(st.shot.metrics), 0), 0);
  const cameraHeightMm = wMean((m) => m.cameraHeightMm);
  const fingerHeightMm = Math.round(wMean((m) => m.fingerHeightMm));
  const parallaxPct = wMean((m) => m.parallaxPct);

  // Measure real cross-shot repeatability:
  // When bilateral, compute pooled within-hand spread so genuine L/R anatomical asymmetry never inflates error.
  let perFingerSpreadMm;
  let spanSpreadMm;
  let hasWithinHandRepeatability = true;
  if (isBilateral) {
    const leftInliers = leftMatched.filter((st) => !st.isOutlier);
    const rightInliers = rightMatched.filter((st) => !st.isOutlier);
    const spreadGroups = [
      leftInliers.length >= 2 ? leftInliers : leftMatched,
      rightInliers.length >= 2 ? rightInliers : rightMatched,
    ];
    hasWithinHandRepeatability = spreadGroups.some((g) => g.length >= 2);
    perFingerSpreadMm = {
      index: pooledWithinHandStdDev(spreadGroups, (st) => st.shot.metrics.offsetsFromMiddleMm.index),
      middle: 0,
      ring: pooledWithinHandStdDev(spreadGroups, (st) => st.shot.metrics.offsetsFromMiddleMm.ring),
      pinky: pooledWithinHandStdDev(spreadGroups, (st) => st.shot.metrics.offsetsFromMiddleMm.pinky),
    };
    spanSpreadMm = pooledWithinHandStdDev(spreadGroups, (st) => st.shot.metrics.totalSpanMm);
  } else {
    const inliers = matched.filter((st) => !st.isOutlier);
    const spreadPool = inliers.length >= 2 ? inliers : matched;
    perFingerSpreadMm = {
      index: stdDev(spreadPool.map((st) => st.shot.metrics.offsetsFromMiddleMm.index)),
      middle: 0,
      ring: stdDev(spreadPool.map((st) => st.shot.metrics.offsetsFromMiddleMm.ring)),
      pinky: stdDev(spreadPool.map((st) => st.shot.metrics.offsetsFromMiddleMm.pinky)),
    };
    spanSpreadMm = stdDev(spreadPool.map((st) => st.shot.metrics.totalSpanMm));
  }

  // RMS spread across index, ring, pinky offsets
  const repeatabilityMm = Math.sqrt(
    (perFingerSpreadMm.index ** 2 + perFingerSpreadMm.ring ** 2 + perFingerSpreadMm.pinky ** 2) / 3,
  );

  // Combined error estimate: reduced per-shot uncertainty + observed within-hand cross-shot spread
  const avgSingleErr = matched.reduce((acc, st) => acc + st.weight * st.estimatedErrorMm, 0);
  const effectiveDenom = isBilateral
    ? Math.sqrt(Math.max(1, Math.min(leftMatched.length, rightMatched.length)))
    : Math.sqrt(nEff);
  const combinedErrorRaw = Math.hypot(
    avgSingleErr / effectiveDenom,
    hasWithinHandRepeatability ? repeatabilityMm * 0.55 : 0,
  );
  const combinedErrorMm = Number(Math.max(0.3, Math.min(4.0, combinedErrorRaw)).toFixed(1));
  const { grade, gradeLabel } = gradeFromError(combinedErrorMm);

  const outlierList = statuses.filter((st) => st.isOutlier);
  const hasOutliers = outlierList.length > 0;

  const bilateralTag = isBilateral ? ' Left & Right' : '';
  let topTip;
  if (hasUnreliableShots) {
    const badNums = statuses
      .filter((st) => st.unreliable)
      .map((st) => `Shot ${st.index + 1}`)
      .join(', ');
    topTip = `${badNums} had low confidence and was excluded from the average (${matched.length} good photos averaged). Remove it or drag its handles manually.`;
  } else if (hasOutliers) {
    const o = outlierList[0];
    topTip = `Shot ${o.index + 1} differs by ${o.outlierDiffMm.toFixed(1)} mm from the others (downweighted automatically). Click it to inspect or remove.`;
  } else if (matched.length < RECOMMENDED_SHOTS) {
    const spreadNote = hasWithinHandRepeatability ? ` (±${repeatabilityMm.toFixed(1)} mm spread)` : '';
    topTip = `${matched.length}-photo${bilateralTag} average active${spreadNote}. Add 1 more photo (${RECOMMENDED_SHOTS} total) to verify repeatability and catch any outlier.`;
  } else if (repeatabilityMm <= 1.0) {
    topTip = `${matched.length}-photo${bilateralTag} consensus locked in (±${repeatabilityMm.toFixed(1)} mm ${isBilateral ? 'bilateral spread' : 'repeatability'}). Measurements are well within your target tolerance.`;
  } else if (isBilateral) {
    topTip = `${matched.length}-photo Left & Right average active (±${repeatabilityMm.toFixed(1)} mm bilateral spread across ${lCnt}L + ${rCnt}R). Your custom block uses your individual Left and Right hand profiles.`;
  } else {
    topTip = `${matched.length}-photo average active (±${repeatabilityMm.toFixed(1)} mm spread). Click through shots above to verify markers or re-shoot keeping the back of your hand level.`;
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
      isBilateral,
      leftCount: lCnt,
      rightCount: rCnt,
      perHand,
      repeatabilityMm: hasWithinHandRepeatability ? Number(repeatabilityMm.toFixed(2)) : null,
      perFingerSpreadMm: hasWithinHandRepeatability
        ? {
            index: Number(perFingerSpreadMm.index.toFixed(2)),
            middle: 0,
            ring: Number(perFingerSpreadMm.ring.toFixed(2)),
            pinky: Number(perFingerSpreadMm.pinky.toFixed(2)),
          }
        : null,
      spanSpreadMm: hasWithinHandRepeatability ? Number(spanSpreadMm.toFixed(2)) : null,
      combinedErrorMm,
      grade,
      gradeLabel,
      unreliable: false,
      unreliableReasons: [],
      hasOutliers,
      hasHandMismatch,
      hasUnreliableShots,
      topTip,
      shotStatuses: statuses.map(({ shot, ...rest }) => rest),
    },
  };
}
