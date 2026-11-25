/**
 * Local-dev-only IndexedDB persistence for uploaded photos and marker edits.
 * Strictly disabled outside localhost/127.0.0.1 so production stays 100% ephemeral.
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const DB_NAME = 'crimpforge_dev_state_v1';
const STORE_NAME = 'session';
const SESSION_KEY = 'current';

export function isLocalDevHost() {
  return (
    typeof globalThis.window !== 'undefined' &&
    typeof globalThis.indexedDB !== 'undefined' &&
    LOCAL_HOSTS.has(globalThis.window.location?.hostname || '')
  );
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = globalThis.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function canvasToBlob(canvas) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.92);
  });
}

export async function saveDevSession(shots, activeShotId, viewMode) {
  if (!isLocalDevHost()) return;
  const realShots = shots.filter((s) => !s.isDemo && s.sourceCanvas);
  if (!realShots.length) {
    await clearDevSession();
    return;
  }

  try {
    const serialized = [];
    for (const shot of realShots) {
      const blob = await canvasToBlob(shot.sourceCanvas);
      if (!blob) continue;
      serialized.push({
        imageBlob: blob,
        focalLength35mm: shot.focalLength35mm,
        hand: shot.hand,
        handAuto: shot.handAuto,
        baselineAngleDeg: shot.baselineAngleDeg,
        cardCornersPx: shot.calibration?.cornersPx || null,
        calibrationManuallyEdited: shot.calibrationManuallyEdited,
        fingers: shot.fingers,
        fingersManuallyEdited: shot.fingersManuallyEdited,
        wasActive: shot.id === activeShotId,
      });
    }

    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ viewMode, shots: serialized }, SESSION_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal dev convenience
  }
}

export async function loadDevSession() {
  if (!isLocalDevHost()) return null;
  try {
    const db = await openDb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(SESSION_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function clearDevSession() {
  if (!isLocalDevHost()) return;
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(SESSION_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal dev convenience
  }
}
