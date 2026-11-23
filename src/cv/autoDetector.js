import { detectCardQuad } from './cardDetector.js';
import { detectRulerEdge } from './rulerDetector.js';

/**
 * Automatically classifies whether a photo uses a standard ISO ID-1 card (aspect 1.586:1)
 * or a ruler (long strip with aspect >= 2.5 AND verified periodic millimeter tick marks).
 * Requiring verified tick periodicity prevents table edges, desk seams, and cutting-board
 * juice grooves from hijacking Auto-Detect as fake rulers.
 */
export function detectCalibrationAuto(srcRgba, srcW, srcH, targetRulerDistMm = 100) {
  const card = detectCardQuad(srcRgba, srcW, srcH);
  const ruler = detectRulerEdge(srcRgba, srcW, srcH, targetRulerDistMm);

  // Strong ruler signature: elongated strip (aspect >= 2.5, unlike a 1.586 card)
  // AND verified periodic metric tick marks (10x/5x/1x autocorrelation + tick walker lock)
  const isVerifiedTickRuler =
    ruler.edgeDetected &&
    ruler.scaleDetected &&
    ruler.scaleConfidence >= 0.32 &&
    ruler.tickLockRate >= 0.55 &&
    ruler.aspect >= 2.5;

  if (isVerifiedTickRuler) {
    return {
      mode: 'ruler',
      autoSelected: true,
      card,
      ruler,
    };
  }

  if (card.detected) {
    return {
      mode: 'card',
      autoSelected: true,
      card,
      ruler,
    };
  }

  // Only fall back to a tickless ruler if no card was found AND a ruler edge with decent tick confidence exists
  if (ruler.edgeDetected && ruler.scaleDetected && ruler.aspect >= 2.4) {
    return {
      mode: 'ruler',
      autoSelected: true,
      card,
      ruler,
    };
  }

  return {
    mode: 'card',
    autoSelected: false,
    card,
    ruler,
  };
}
