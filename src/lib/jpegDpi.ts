export function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx < 0) return new Uint8Array(0);
  const b64 = dataUrl.slice(commaIdx + 1);
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Patches or inserts a JFIF APP0 header immediately after JPEG SOI (0xFF 0xD8)
 * so photo lab kiosks and government portals read exact DPI metadata (e.g., 300×300 DPI).
 */
export function setJpegDpi(jpegBytes: Uint8Array, dpi = 300): Uint8Array {
  if (jpegBytes.length < 2 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    return jpegBytes;
  }
  const safeDpi = Math.max(1, Math.min(65535, Math.round(dpi)));
  const hi = (safeDpi >> 8) & 0xff;
  const lo = safeDpi & 0xff;

  const hasJfif =
    jpegBytes.length >= 20 &&
    jpegBytes[2] === 0xff &&
    jpegBytes[3] === 0xe0 &&
    ((jpegBytes[4] << 8) | jpegBytes[5]) >= 16 &&
    jpegBytes[6] === 0x4a && // J
    jpegBytes[7] === 0x46 && // F
    jpegBytes[8] === 0x49 && // I
    jpegBytes[9] === 0x46 && // F
    jpegBytes[10] === 0x00;

  if (hasJfif) {
    const out = new Uint8Array(jpegBytes);
    out[13] = 0x01; // units: pixels per inch (DPI)
    out[14] = hi;
    out[15] = lo;
    out[16] = hi;
    out[17] = lo;
    return out;
  }

  // Insert a canonical 18-byte JFIF APP0 segment right after SOI (FF D8).
  const app0 = new Uint8Array([
    0xff, 0xe0, 0x00, 0x10,
    0x4a, 0x46, 0x49, 0x46, 0x00, // "JFIF\0"
    0x01, 0x01, // version 1.01
    0x01, // units: DPI
    hi, lo, // Xdensity
    hi, lo, // Ydensity
    0x00, 0x00, // no thumbnail
  ]);

  const out = new Uint8Array(jpegBytes.length + app0.length);
  out[0] = 0xff;
  out[1] = 0xd8;
  out.set(app0, 2);
  out.set(jpegBytes.subarray(2), 2 + app0.length);
  return out;
}

/**
 * Pads a valid JPEG to at least `minBytes` using standard JPEG COM (0xFF 0xFE) comment
 * segments right before EOI (0xFF 0xD9). Preserves pixel data and JFIF 300-DPI headers.
 */
export function padJpegToMinBytes(jpegBytes: Uint8Array, minBytes: number): Uint8Array {
  if (
    jpegBytes.length < 4 ||
    jpegBytes[0] !== 0xff ||
    jpegBytes[1] !== 0xd8 ||
    jpegBytes[jpegBytes.length - 2] !== 0xff ||
    jpegBytes[jpegBytes.length - 1] !== 0xd9 ||
    jpegBytes.length >= minBytes
  ) {
    return jpegBytes;
  }

  const needed = Math.ceil(minBytes - jpegBytes.length);
  const segments: Uint8Array[] = [];
  let remaining = needed;
  const markerPayload = 0x20; // benign ASCII space padding

  while (remaining > 0) {
    // Each COM segment adds 4 header bytes (FF FE lenHi lenLo) + payload bytes.
    const payloadLen = remaining <= 4 ? 0 : Math.min(65500, remaining - 4);
    const segLen = payloadLen + 2;
    const seg = new Uint8Array(payloadLen + 4);
    seg[0] = 0xff;
    seg[1] = 0xfe;
    seg[2] = (segLen >> 8) & 0xff;
    seg[3] = segLen & 0xff;
    seg.fill(markerPayload, 4);
    segments.push(seg);
    remaining -= seg.length;
  }

  const extra = segments.reduce((sum, s) => sum + s.length, 0);
  const out = new Uint8Array(jpegBytes.length + extra);
  const bodyEnd = jpegBytes.length - 2;
  out.set(jpegBytes.subarray(0, bodyEnd), 0);
  let pos = bodyEnd;
  for (const seg of segments) {
    out.set(seg, pos);
    pos += seg.length;
  }
  out[pos] = 0xff;
  out[pos + 1] = 0xd9;
  return out;
}

export function downloadJpegBytes(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "image/jpeg" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}
