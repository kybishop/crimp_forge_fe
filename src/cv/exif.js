/**
 * Zero-dependency JPEG EXIF reader.
 * Extracts Orientation (0x0112) and FocalLengthIn35mmFilm (0xA405) / FocalLength (0x920A)
 * locally from an ArrayBuffer to improve parallax distance estimation.
 */

export function parseJpegExif(arrayBuffer) {
  const result = {
    orientation: 1,
    focalLengthIn35mm: null,
    focalLengthMm: null,
  };

  if (!arrayBuffer || arrayBuffer.byteLength < 12) {
    return result;
  }

  const view = new DataView(arrayBuffer);
  // Check JPEG SOI marker 0xFFD8
  if (view.getUint16(0, false) !== 0xffd8) {
    return result;
  }

  let offset = 2;
  const maxLen = view.byteLength;

  while (offset + 2 <= maxLen) {
    // Skip legal 0xFF fill bytes preceding a marker
    if (view.getUint8(offset) !== 0xff) {
      break;
    }
    while (offset < maxLen && view.getUint8(offset) === 0xff) {
      offset++;
    }
    if (offset >= maxLen) break;

    const markerByte = view.getUint8(offset++);
    const marker = 0xff00 | markerByte;

    // SOS (0xFFDA) or EOI (0xFFD9): stop scanning metadata
    if (marker === 0xffda || marker === 0xffd9) {
      break;
    }

    // Standalone markers without a length field (TEM 0xFF01, RST0..RST7 0xFFD0..0xFFD7, SOI 0xFFD8)
    if (markerByte === 0x00 || markerByte === 0x01 || (markerByte >= 0xd0 && markerByte <= 0xd8)) {
      continue;
    }

    if (offset + 2 > maxLen) break;
    const segmentLen = view.getUint16(offset, false);
    if (segmentLen < 2 || offset + segmentLen > maxLen) {
      break;
    }

    // APP1 marker (0xFFE1)
    if (marker === 0xffe1 && segmentLen >= 14) {
      const exifHeader =
        view.getUint32(offset + 2, false) === 0x45786966 && // "Exif"
        view.getUint16(offset + 6, false) === 0x0000;

      if (exifHeader) {
        parseTiff(view, offset + 8, offset + segmentLen, result);
        break;
      }
    }

    offset += segmentLen;
  }

  return result;
}

function parseTiff(view, tiffStart, segmentEnd, result) {
  if (tiffStart + 8 > segmentEnd) return;

  const byteOrder = view.getUint16(tiffStart, false);
  let littleEndian;
  if (byteOrder === 0x4949) {
    littleEndian = true; // "II"
  } else if (byteOrder === 0x4d4d) {
    littleEndian = false; // "MM"
  } else {
    return;
  }

  if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002a) {
    return;
  }

  const firstIfdOffset = view.getUint32(tiffStart + 4, littleEndian);
  const ifd0Start = tiffStart + firstIfdOffset;
  if (ifd0Start + 2 > segmentEnd) return;

  const exifIfdOffset = readIfd(view, tiffStart, ifd0Start, segmentEnd, littleEndian, result);
  if (exifIfdOffset !== null) {
    const exifStart = tiffStart + exifIfdOffset;
    if (exifStart + 2 <= segmentEnd) {
      readIfd(view, tiffStart, exifStart, segmentEnd, littleEndian, result);
    }
  }
}

function readIfd(view, tiffStart, ifdStart, segmentEnd, littleEndian, result) {
  let exifPointer = null;
  const numEntries = view.getUint16(ifdStart, littleEndian);

  for (let i = 0; i < numEntries; i++) {
    const entryOffset = ifdStart + 2 + i * 12;
    if (entryOffset + 12 > segmentEnd) break;

    const tag = view.getUint16(entryOffset, littleEndian);
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const count = view.getUint32(entryOffset + 4, littleEndian);

    // Orientation (0x0112, SHORT)
    if (tag === 0x0112 && type === 3 && count === 1) {
      const val = view.getUint16(entryOffset + 8, littleEndian);
      if (val >= 1 && val <= 8) {
        result.orientation = val;
      }
    }

    // ExifIFDPointer (0x8769, LONG)
    if (tag === 0x8769 && type === 4 && count === 1) {
      exifPointer = view.getUint32(entryOffset + 8, littleEndian);
    }

    // FocalLengthIn35mmFilm (0xA405, SHORT)
    if (tag === 0xa405 && type === 3 && count === 1) {
      const val = view.getUint16(entryOffset + 8, littleEndian);
      if (val >= 10 && val <= 400) {
        result.focalLengthIn35mm = val;
      }
    }

    // FocalLength (0x920A, RATIONAL)
    if (tag === 0x920a && type === 5 && count === 1) {
      const valOffset = tiffStart + view.getUint32(entryOffset + 8, littleEndian);
      if (valOffset + 8 <= segmentEnd) {
        const num = view.getUint32(valOffset, littleEndian);
        const den = view.getUint32(valOffset + 4, littleEndian);
        if (den > 0) {
          const fl = num / den;
          if (fl > 0.5 && fl < 500) {
            result.focalLengthMm = fl;
          }
        }
      }
    }
  }

  return exifPointer;
}
