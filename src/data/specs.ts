import type { CountryCode } from "../lib/flags";

export interface DocumentSpec {
  id: string;
  slug: string;
  country: string;
  countryCode: CountryCode;
  documentName: string;
  shortLabel: string;
  flag: string;
  widthMm: number;
  heightMm: number;
  sizeLabel: string;
  digitalWidthPx: number;
  digitalHeightPx: number;
  printDpi: number;
  /** Minimum head height (crown to chin) as % of total image height. */
  headMinPct: number;
  /** Maximum head height (crown to chin) as % of total image height. */
  headMaxPct: number;
  /** Minimum eye line height measured from the BOTTOM edge as % of total image height. */
  eyeMinPct: number;
  /** Maximum eye line height measured from the BOTTOM edge as % of total image height. */
  eyeMaxPct: number;
  bgColor: string;
  bgLabel: string;
  minKb?: number;
  maxKb?: number;
  notes: string[];
  faqs: Array<{ q: string; a: string }>;
}

export const DOCUMENT_SPECS: readonly DocumentSpec[] = [
  {
    id: "us-passport",
    slug: "us-passport-photo",
    country: "United States",
    countryCode: "US",
    documentName: "US Passport Photo",
    shortLabel: "US Passport (2×2\")",
    flag: "🇺🇸",
    widthMm: 50.8,
    heightMm: 50.8,
    sizeLabel: "2×2 in (51×51 mm)",
    digitalWidthPx: 600,
    digitalHeightPx: 600,
    printDpi: 300,
    headMinPct: 50,
    headMaxPct: 69,
    eyeMinPct: 56,
    eyeMaxPct: 69,
    bgColor: "#FFFFFF",
    bgLabel: "Plain White",
    maxKb: 240,
    notes: [
      "No eyeglasses allowed (strict US State Dept rule).",
      "Taken within the last 6 months with a neutral expression.",
      "Print on matte or glossy photo paper — avoid heavy shadows behind ears.",
    ],
    faqs: [
      {
        q: "What size is a US passport photo?",
        a: "2×2 inches (51×51 mm), with head height between 1 and 1⅜ inches (50–69% of total height) and eyes 56–69% from the bottom edge.",
      },
      {
        q: "How many US passport photos fit on a 4×6 print sheet?",
        a: "Choose 2× Safe Bleed (extra white margin so borderless kiosk printers won't trim your photo undersized) or 6× Max Pack (full 6-up 2×2 inch grid printed at 100% scale / No Crop).",
      },
    ],
  },
  {
    id: "us-visa-ds160",
    slug: "us-visa-ds160-photo",
    country: "United States",
    countryCode: "US",
    documentName: "US Visa (DS-160) Photo",
    shortLabel: "US Visa DS-160",
    flag: "🇺🇸",
    widthMm: 50.8,
    heightMm: 50.8,
    sizeLabel: "2×2 in (51×51 mm)",
    digitalWidthPx: 600,
    digitalHeightPx: 600,
    printDpi: 300,
    headMinPct: 50,
    headMaxPct: 69,
    eyeMinPct: 56,
    eyeMaxPct: 69,
    bgColor: "#FFFFFF",
    bgLabel: "Plain White",
    maxKb: 240,
    notes: [
      "Strict 240 KB maximum JPEG file size on the CEAC DS-160 portal.",
      "Square 1:1 aspect ratio between 600×600 px and 1200×1200 px.",
      "Zero eyeglasses, hats, or digital retouching that alters facial features.",
    ],
    faqs: [
      {
        q: "Why does DS-160 reject my photo for file size?",
        a: "The CEAC DS-160 upload portal strictly rejects JPEGs over 240 KB. VisaSpec automatically compresses quality to stay safely under 240 KB without losing facial sharpness.",
      },
    ],
  },
  {
    id: "dv-lottery",
    slug: "dv-lottery-photo",
    country: "United States",
    countryCode: "US",
    documentName: "US DV Lottery (Green Card) Photo",
    shortLabel: "DV Lottery (2×2\")",
    flag: "🇺🇸",
    widthMm: 50.8,
    heightMm: 50.8,
    sizeLabel: "2×2 in (51×51 mm)",
    digitalWidthPx: 600,
    digitalHeightPx: 600,
    printDpi: 300,
    headMinPct: 50,
    headMaxPct: 69,
    eyeMinPct: 56,
    eyeMaxPct: 69,
    bgColor: "#FFFFFF",
    bgLabel: "Plain White",
    maxKb: 240,
    notes: [
      "Exact 600×600 px square JPEG under 240 KB (sRGB color space).",
      "Do NOT reuse a photo from a previous year's DV Lottery entry.",
      "No glasses, uniforms, or headphones.",
    ],
    faqs: [
      {
        q: "What are the exact DV Lottery digital photo dimensions?",
        a: "600×600 pixels square JPEG, 240 KB maximum, head height 50–69% of image height, and eyes 56–69% from the bottom edge.",
      },
    ],
  },
  {
    id: "japan-visa",
    slug: "japan-visa-photo",
    country: "Japan",
    countryCode: "JP",
    documentName: "Japan Visa Photo",
    shortLabel: "Japan Visa (45×45)",
    flag: "🇯🇵",
    widthMm: 45,
    heightMm: 45,
    sizeLabel: "45×45 mm (1.77×1.77 in)",
    digitalWidthPx: 531,
    digitalHeightPx: 531,
    printDpi: 300,
    headMinPct: 70,
    headMaxPct: 80,
    eyeMinPct: 55,
    eyeMaxPct: 68,
    bgColor: "#FFFFFF",
    bgLabel: "Plain White",
    notes: [
      "Square 45×45 mm — NOT the US 2×2 inch (51×51 mm) size.",
      "Tighter head framing (32–36 mm, ~70–80% of height) than US passports.",
      "Plain white or light unpatterned background with even lighting.",
    ],
    faqs: [
      {
        q: "Can I use a US 2×2 passport photo for a Japan visa?",
        a: "Usually consulates ask for 45×45 mm (some US consulates accept 2×2 in). Exporting a true 45×45 mm tile on a 4×6 sheet ensures exact compliance everywhere.",
      },
    ],
  },
  {
    id: "japan-passport",
    slug: "japan-passport-photo",
    country: "Japan",
    countryCode: "JP",
    documentName: "Japan Passport Photo",
    shortLabel: "Japan Passport (35×45)",
    flag: "🇯🇵",
    widthMm: 35,
    heightMm: 45,
    sizeLabel: "35×45 mm",
    digitalWidthPx: 413,
    digitalHeightPx: 531,
    printDpi: 300,
    headMinPct: 71,
    headMaxPct: 80,
    eyeMinPct: 56,
    eyeMaxPct: 68,
    bgColor: "#FFFFFF",
    bgLabel: "Plain White / Light",
    notes: [
      "Head height must measure 32–36 mm (71–80% of the 45 mm frame).",
      "Keep at least 2–6 mm margin above the top of the hair.",
      "Avoid thick-rimmed glasses, bangs covering eyes, or patterned collars.",
    ],
    faqs: [
      {
        q: "How many 35×45 mm Japan passport photos fit on a 4×6 sheet?",
        a: "Eight 35×45 mm copies fit cleanly on a standard 4×6 inch photo sheet at 300 DPI.",
      },
    ],
  },
  {
    id: "schengen-visa",
    slug: "schengen-visa-photo",
    country: "Schengen Area",
    countryCode: "EU",
    documentName: "Schengen Visa Photo",
    shortLabel: "Schengen (35×45)",
    flag: "🇪🇺",
    widthMm: 35,
    heightMm: 45,
    sizeLabel: "35×45 mm",
    digitalWidthPx: 413,
    digitalHeightPx: 531,
    printDpi: 300,
    headMinPct: 70,
    headMaxPct: 80,
    eyeMinPct: 55,
    eyeMaxPct: 68,
    bgColor: "#F7F8FA",
    bgLabel: "Light Grey / Off-White",
    notes: [
      "Face must cover 70–80% of total photo height (32–36 mm).",
      "Neutral expression with mouth closed — no teeth showing.",
      "Light grey or off-white plain background with zero shadows.",
    ],
    faqs: [
      {
        q: "What background color is best for a Schengen visa photo?",
        a: "A uniform light grey or off-white background (#F7F8FA) with zero wall shadows or patterns.",
      },
    ],
  },
  {
    id: "uk-passport",
    slug: "uk-passport-photo",
    country: "United Kingdom",
    countryCode: "GB",
    documentName: "UK Passport Photo",
    shortLabel: "UK Passport (35×45)",
    flag: "🇬🇧",
    widthMm: 35,
    heightMm: 45,
    sizeLabel: "35×45 mm",
    digitalWidthPx: 600,
    digitalHeightPx: 750,
    printDpi: 300,
    headMinPct: 65,
    headMaxPct: 75,
    eyeMinPct: 55,
    eyeMaxPct: 68,
    bgColor: "#F3F4F6",
    bgLabel: "Plain Light Grey / Cream",
    minKb: 50,
    maxKb: 10240,
    notes: [
      "Digital uploads require at least 600×750 px and between 50 KB and 10 MB.",
      "Plain cream or light grey background — NOT stark glowing studio white.",
      "No glare on face, no hair across eyes, and no shadows on the wall.",
    ],
    faqs: [
      {
        q: "What is the minimum file size for a UK online passport photo?",
        a: "HM Passport Office requires at least 50 KB (max 10 MB) and minimum 600×750 pixels.",
      },
    ],
  },
  {
    id: "canada-passport",
    slug: "canada-passport-photo",
    country: "Canada",
    countryCode: "CA",
    documentName: "Canada Passport Photo",
    shortLabel: "Canada (50×70)",
    flag: "🇨🇦",
    widthMm: 50,
    heightMm: 70,
    sizeLabel: "50×70 mm (2×2¾ in)",
    digitalWidthPx: 591,
    digitalHeightPx: 827,
    printDpi: 300,
    headMinPct: 44,
    headMaxPct: 51,
    eyeMinPct: 54,
    eyeMaxPct: 66,
    bgColor: "#FFFFFF",
    bgLabel: "Plain White",
    notes: [
      "Canada's unique 50×70 mm frame is taller and includes more shoulders than US/EU specs.",
      "Face length (chin to crown) must strictly be 31–36 mm (44–51% of height).",
      "Note: physical paper applications in Canada require studio name/date stamp on the back.",
    ],
    faqs: [
      {
        q: "Why is a Canada passport photo face ratio smaller?",
        a: "Because the frame is 70 mm tall while the head stays 31–36 mm — roughly 44–51% of total photo height.",
      },
    ],
  },
  {
    id: "india-oci-visa",
    slug: "india-oci-visa-photo",
    country: "India",
    countryCode: "IN",
    documentName: "India OCI / e-Visa Photo",
    shortLabel: "India OCI / e-Visa",
    flag: "🇮🇳",
    widthMm: 50.8,
    heightMm: 50.8,
    sizeLabel: "2×2 in (51×51 mm)",
    digitalWidthPx: 600,
    digitalHeightPx: 600,
    printDpi: 300,
    headMinPct: 50,
    headMaxPct: 69,
    eyeMinPct: 56,
    eyeMaxPct: 69,
    bgColor: "#FFFFFF",
    bgLabel: "Plain White",
    maxKb: 1000,
    notes: [
      "Strict 1:1 square aspect ratio between 350×350 px and 1000×1000 px.",
      "JPEG format under 1 MB (1000 KB) for India e-Visa and OCI portals.",
      "Avoid borders, rounded corners, or tinted backgrounds.",
    ],
    faqs: [
      {
        q: "Why does the India e-Visa portal reject photos?",
        a: "Non-square crops or files over 1 MB are the top two rejection causes. VisaSpec exports exact 600×600 px JPEGs well under 1 MB.",
      },
    ],
  },
  {
    id: "china-visa",
    slug: "china-visa-photo",
    country: "China",
    countryCode: "CN",
    documentName: "China Visa (COVA) Photo",
    shortLabel: "China Visa (33×48)",
    flag: "🇨🇳",
    widthMm: 33,
    heightMm: 48,
    sizeLabel: "33×48 mm",
    digitalWidthPx: 420,
    digitalHeightPx: 560,
    printDpi: 300,
    headMinPct: 58,
    headMaxPct: 70,
    eyeMinPct: 54,
    eyeMaxPct: 68,
    bgColor: "#FFFFFF",
    bgLabel: "Pure White",
    minKb: 40,
    maxKb: 120,
    notes: [
      "COVA digital portal strictly enforces 40–120 KB JPEG file size.",
      "Width 354–420 px × height 472–560 px (33×48 mm printed).",
      "Do NOT wear white shirts (blends into white background), jewelry, or glasses.",
    ],
    faqs: [
      {
        q: "What file size does the China COVA visa portal accept?",
        a: "Exactly 40 KB to 120 KB in JPEG format. Our binary-search encoder targets that exact window automatically.",
      },
    ],
  },
  {
    id: "australia-passport",
    slug: "australia-passport-photo",
    country: "Australia",
    countryCode: "AU",
    documentName: "Australia Passport Photo",
    shortLabel: "Australia (35×45)",
    flag: "🇦🇺",
    widthMm: 35,
    heightMm: 45,
    sizeLabel: "35×45 mm",
    digitalWidthPx: 1200,
    digitalHeightPx: 1543,
    printDpi: 300,
    headMinPct: 71,
    headMaxPct: 80,
    eyeMinPct: 55,
    eyeMaxPct: 68,
    bgColor: "#FFFFFF",
    bgLabel: "Plain White / Light Grey",
    notes: [
      "High-resolution digital crop (1200×1543 px) suitable for crisp 300-DPI printing.",
      "Crown-to-chin height must fall between 32 mm and 36 mm (71–80%).",
      "No glasses, smiling, or shadows anywhere on the face or backdrop.",
    ],
    faqs: [
      {
        q: "What is the required head size for an Australian passport photo?",
        a: "32–36 mm from crown to chin inside a 35×45 mm frame (71–80% of photo height).",
      },
    ],
  },
  {
    id: "eu-id-card",
    slug: "eu-id-card-photo",
    country: "European Union",
    countryCode: "DE",
    documentName: "EU / Germany ID Card Photo",
    shortLabel: "EU / Germany ID (35×45)",
    flag: "🇩🇪",
    widthMm: 35,
    heightMm: 45,
    sizeLabel: "35×45 mm",
    digitalWidthPx: 413,
    digitalHeightPx: 531,
    printDpi: 300,
    headMinPct: 71,
    headMaxPct: 80,
    eyeMinPct: 55,
    eyeMaxPct: 68,
    bgColor: "#F5F6F8",
    bgLabel: "Uniform Light Grey",
    notes: [
      "Strict biometric oval alignment (face 32–36 mm high, centered horizontally).",
      "Neutral expression with eyes open and looking straight into the lens.",
      "Light uniform grey background with strong head-to-wall contrast.",
    ],
    faqs: [
      {
        q: "Are Schengen Visa and EU ID card photo sizes identical?",
        a: "Both use 35×45 mm with a light neutral grey background and 32–36 mm biometric head height.",
      },
    ],
  },
];

export const SPEC_BY_ID = new Map<string, DocumentSpec>(
  DOCUMENT_SPECS.map((s) => [s.id, s]),
);

export const SPEC_BY_SLUG = new Map<string, DocumentSpec>(
  DOCUMENT_SPECS.map((s) => [s.slug, s]),
);
