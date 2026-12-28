import { describe, expect, it } from "vitest";
import { DOCUMENT_SPECS, SPEC_BY_ID, SPEC_BY_SLUG } from "../src/data/specs";
import { renderFlagSvg } from "../src/lib/flags";

describe("document specs registry", () => {
  it("contains 12 unique international document specs with valid slugs and SVG flags", () => {
    expect(DOCUMENT_SPECS.length).toBe(12);
    expect(SPEC_BY_ID.size).toBe(12);
    expect(SPEC_BY_SLUG.size).toBe(12);

    for (const s of DOCUMENT_SPECS) {
      expect(s.slug).toMatch(/^[a-z0-9-]+$/);
      expect(s.countryCode).toMatch(/^[A-Z]{2}$/);
      expect(renderFlagSvg(s.countryCode)).toContain("<svg");
      expect(s.widthMm).toBeGreaterThan(20);
      expect(s.heightMm).toBeGreaterThan(20);
      expect(s.digitalWidthPx).toBeGreaterThanOrEqual(350);
      expect(s.digitalHeightPx).toBeGreaterThanOrEqual(350);
      expect(s.headMinPct).toBeLessThan(s.headMaxPct);
      expect(s.eyeMinPct).toBeLessThan(s.eyeMaxPct);
      expect(s.notes.length).toBeGreaterThan(0);
      expect(s.faqs.length).toBeGreaterThan(0);
    }
  });

  it("encodes strict portal byte limits for US DS-160, DV Lottery, UK, and China", () => {
    expect(SPEC_BY_ID.get("us-visa-ds160")?.maxKb).toBe(240);
    expect(SPEC_BY_ID.get("dv-lottery")?.maxKb).toBe(240);
    expect(SPEC_BY_ID.get("uk-passport")?.minKb).toBe(50);
    expect(SPEC_BY_ID.get("china-visa")?.minKb).toBe(40);
    expect(SPEC_BY_ID.get("china-visa")?.maxKb).toBe(120);
  });
});
