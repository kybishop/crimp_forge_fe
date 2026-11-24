/**
 * MeasureMyCrimp configuration & physical constants.
 * All image processing runs 100% locally in the browser; no photos are uploaded.
 */

export const CARD = {
  /** ISO/IEC 7810 ID-1 standard card width in millimeters */
  WIDTH_MM: 85.60,
  /** ISO/IEC 7810 ID-1 standard card height in millimeters */
  HEIGHT_MM: 53.98,
  /** Exact aspect ratio (width / height) */
  ASPECT_RATIO: 85.60 / 53.98,
  /** Standard rounded corner radius in millimeters */
  CORNER_RADIUS_MM: 3.18,
  /** Standard thickness in millimeters */
  THICKNESS_MM: 0.76,
};

export const RULER_DEFAULTS = {
  DISTANCE_MM: 100,
  DISTANCE_IN: 4,
};

/**
 * Parallax compensation presets (approximate Z-height of visible finger tops
 * above the table/card plane when photographed overhead).
 */
export const PARALLAX_PRESETS = {
  'half-crimp': {
    id: 'half-crimp',
    label: 'Half-Crimp (Curled)',
    heightMm: 16,
    description: 'Fingers curled ~90° with the back of your hand kept flat & level (shorter fingers may hover slightly).',
  },
  'full-crimp': {
    id: 'full-crimp',
    label: 'Full-Crimp (High Knuckles)',
    heightMm: 20,
    description: 'Tighter crimp where PIP knuckles sit higher above the table.',
  },
  'open-hand': {
    id: 'open-hand',
    label: 'Open / Drag',
    heightMm: 10,
    description: 'More extended fingers with lower profile above the surface.',
  },
  flat: {
    id: 'flat',
    label: 'Flat Hand (0 mm)',
    heightMm: 0,
    description: 'Fingers resting flat on the surface (no Z-height parallax offset).',
  },
};

/** Default smartphone main-camera 35mm-equivalent focal length when EXIF is unavailable */
export const DEFAULT_FOCAL_LENGTH_35MM = 26;

export const FINGER_META = {
  index: { id: 'index', label: 'Index', short: 'I', color: '#38bdf8' },
  middle: { id: 'middle', label: 'Middle', short: 'M', color: '#22c55e' },
  ring: { id: 'ring', label: 'Ring', short: 'R', color: '#f59e0b' },
  pinky: { id: 'pinky', label: 'Pinky', short: 'P', color: '#f43f5e' },
};

/**
 * Monetization & analytics configuration.
 * Flip ADS_ENABLED to true and wire your ad network script (AdSense / Carbon / EthicalAds)
 * in index.html when ready to monetize. Ad containers stay hidden until enabled.
 */
export const SITE_CONFIG = {
  APP_NAME: 'MeasureMyCrimp',
  APP_VERSION: '1.0.0',
  ADS_ENABLED: false,
  /** 'none' | 'plausible' | 'ga4' | 'custom' */
  ANALYTICS_PROVIDER: 'none',
  DEBUG_ANALYTICS: false,
};
