import { describe, expect, it } from "vitest";
import { setJpegDpi } from "../src/lib/jpegDpi";

describe("setJpegDpi", () => {
  it("patches an existing 72 DPI JFIF APP0 header to 300 DPI", () => {
    const sample = new Uint8Array([
      0xff, 0xd8, // SOI
      0xff, 0xe0, 0x00, 0x10, // APP0 len=16
      0x4a, 0x46, 0x49, 0x46, 0x00, // JFIF\0
      0x01, 0x01, // v1.01
      0x01, // DPI
      0x00, 0x48, // X = 72
      0x00, 0x48, // Y = 72
      0x00, 0x00, // thumb
      0xff, 0xd9, // EOI
    ]);
    const out = setJpegDpi(sample, 300);
    expect(out.length).toBe(sample.length);
    expect(out[13]).toBe(1);
    expect((out[14] << 8) | out[15]).toBe(300);
    expect((out[16] << 8) | out[17]).toBe(300);
    // Original buffer untouched
    expect((sample[14] << 8) | sample[15]).toBe(72);
  });

  it("inserts a 300 DPI JFIF APP0 header when missing", () => {
    const raw = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x02, 0xff, 0xd9]);
    const out = setJpegDpi(raw, 300);
    expect(out.length).toBe(raw.length + 18);
    expect(out[2]).toBe(0xff);
    expect(out[3]).toBe(0xe0);
    expect(out[13]).toBe(1);
    expect((out[14] << 8) | out[15]).toBe(300);
    expect((out[16] << 8) | out[17]).toBe(300);
    expect(out[20]).toBe(0xff);
    expect(out[21]).toBe(0xdb);
  });

  it("returns non-JPEG input unchanged", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    expect(setJpegDpi(png, 300)).toBe(png);
  });
});
