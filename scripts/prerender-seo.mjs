import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const DOCS_DIR = resolve(ROOT, "docs");
const SPECS_PATH = resolve(ROOT, "src/data/specs.ts");
const SITE_URL = (process.env.VITE_SITE_URL || "https://developerguo.github.io/visaspec").replace(/\/+$/, "");

function escHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function parseSpecsFromSource(source) {
  const specs = [];
  const blockRe =
    /id:\s*"([^"]+)"[\s\S]*?slug:\s*"([^"]+)"[\s\S]*?country:\s*"([^"]+)"[\s\S]*?documentName:\s*"([^"]+)"[\s\S]*?sizeLabel:\s*"([^"]+)"[\s\S]*?digitalWidthPx:\s*(\d+)[\s\S]*?digitalHeightPx:\s*(\d+)[\s\S]*?headMinPct:\s*(\d+)[\s\S]*?headMaxPct:\s*(\d+)[\s\S]*?eyeMinPct:\s*(\d+)[\s\S]*?eyeMaxPct:\s*(\d+)[\s\S]*?bgLabel:\s*"([^"]+)"/g;
  let m;
  while ((m = blockRe.exec(source)) !== null) {
    specs.push({
      id: m[1],
      slug: m[2],
      country: m[3],
      documentName: m[4],
      sizeLabel: m[5],
      digitalWidthPx: Number(m[6]),
      digitalHeightPx: Number(m[7]),
      headMinPct: Number(m[8]),
      headMaxPct: Number(m[9]),
      eyeMinPct: Number(m[10]),
      eyeMaxPct: Number(m[11]),
      bgLabel: m[12],
    });
  }
  return specs;
}

function main() {
  const indexPath = resolve(DOCS_DIR, "index.html");
  const baseHtml = readFileSync(indexPath, "utf8");
  const cssMatch = baseHtml.match(/href="\.\/(assets\/[^"]+\.css)"/);
  const jsMatch = baseHtml.match(/src="\.\/(assets\/[^"]+\.js)"/);
  if (!cssMatch || !jsMatch) {
    throw new Error("Could not locate Vite built assets in docs/index.html");
  }
  const cssAsset = cssMatch[1];
  const jsAsset = jsMatch[1];

  const specs = parseSpecsFromSource(readFileSync(SPECS_PATH, "utf8"));
  if (specs.length < 12) {
    throw new Error(`Expected 12 specs, parsed ${specs.length}`);
  }

  // Enhance root index.html
  const rootCanonical = `${SITE_URL}/`;
  const rootJsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "VisaSpec",
    applicationCategory: "UtilitiesApplication",
    operatingSystem: "Any (Web Browser)",
    url: rootCanonical,
    description:
      "100% on-device passport and visa photo formatter with MediaPipe face alignment, biometric compliance checks, and 300-DPI 4x6 print sheets for 12 country formats.",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  });
  const rootNoscript = `<noscript><main style="max-width:760px;margin:24px auto;padding:0 16px;font-family:system-ui,sans-serif;">
      <h1>VisaSpec — On-Device Passport &amp; Visa Photo Formatter</h1>
      <p>Format compliant passport &amp; visa photos 100% inside your browser with zero uploads.</p>
      <ul>${specs.map((s) => `<li><a href="${SITE_URL}/${s.slug}/">${escHtml(s.documentName)} (${escHtml(s.sizeLabel)})</a></li>`).join("")}</ul>
    </main></noscript>`;
  writeFileSync(
    indexPath,
    baseHtml
      .replace("</head>", `    <link rel="canonical" href="${rootCanonical}" />\n    <script type="application/ld+json">${rootJsonLd}</script>\n  </head>`)
      .replace('<div id="app"></div>', `<div id="app"></div>\n    ${rootNoscript}`),
    "utf8",
  );

  // Generate 12 dedicated country SSG pages
  for (const s of specs) {
    const outDir = resolve(DOCS_DIR, s.slug);
    mkdirSync(outDir, { recursive: true });
    const canonical = `${SITE_URL}/${s.slug}/`;
    const title = `${s.documentName} (${s.sizeLabel}) — On-Device Formatter | VisaSpec`;
    const desc = `Create a compliant ${s.documentName} (${s.sizeLabel}, ${s.digitalWidthPx}×${s.digitalHeightPx}px) 100% in your browser. Zero uploads, live head ${s.headMinPct}–${s.headMaxPct}% biometric guides, and printable 4×6 sheet.`;

    const appJsonLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: `${s.documentName} Formatter`,
      applicationCategory: "UtilitiesApplication",
      operatingSystem: "Any (Web Browser)",
      url: canonical,
      description: desc,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    });

    const faqJsonLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: `What are the exact ${s.documentName} dimensions?`,
          acceptedAnswer: {
            "@type": "Answer",
            text: `${s.sizeLabel} printed at 300 DPI (${s.digitalWidthPx}×${s.digitalHeightPx} px digital), head height ${s.headMinPct}–${s.headMaxPct}%, eye line ${s.eyeMinPct}–${s.eyeMaxPct}% from the bottom edge, and ${s.bgLabel} background.`,
          },
        },
        {
          "@type": "Question",
          name: `Is my ${s.documentName} photo uploaded to a server?`,
          acceptedAnswer: {
            "@type": "Answer",
            text: "No. VisaSpec processes your photo 100% locally inside your browser using HTML5 Canvas and on-device MediaPipe face landmarks.",
          },
        },
      ],
    });

    const noscript = `<noscript><main style="max-width:760px;margin:24px auto;padding:0 16px;font-family:system-ui,sans-serif;">
      <h1>${escHtml(s.documentName)} (${escHtml(s.sizeLabel)})</h1>
      <p>${escHtml(desc)}</p>
      <table>
        <tr><th>Physical Size</th><td>${escHtml(s.sizeLabel)}</td></tr>
        <tr><th>Digital Pixels</th><td>${s.digitalWidthPx}×${s.digitalHeightPx} px</td></tr>
        <tr><th>Head Ratio</th><td>${s.headMinPct}–${s.headMaxPct}%</td></tr>
        <tr><th>Eye Line (from bottom)</th><td>${s.eyeMinPct}–${s.eyeMaxPct}%</td></tr>
        <tr><th>Background</th><td>${escHtml(s.bgLabel)}</td></tr>
      </table>
      <p><a href="${SITE_URL}/">All 12 VisaSpec Formats</a></p>
    </main></noscript>`;

    const pageHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%231d4ed8'/%3E%3Ctext x='32' y='41' text-anchor='middle' font-family='system-ui,sans-serif' font-weight='800' font-size='28' fill='%23ffffff'%3EVS%3C/text%3E%3C/svg%3E" />
    <title>${escHtml(title)}</title>
    <meta name="description" content="${escHtml(desc)}" />
    <link rel="canonical" href="${canonical}" />
    <meta property="og:title" content="${escHtml(title)}" />
    <meta property="og:description" content="${escHtml(desc)}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${canonical}" />
    <script type="application/ld+json">${appJsonLd}</script>
    <script type="application/ld+json">${faqJsonLd}</script>
    <script>window.__VISASPEC_SLUG__=${JSON.stringify(s.slug)};</script>
    <script type="module" crossorigin src="../${jsAsset}"></script>
    <link rel="stylesheet" crossorigin href="../${cssAsset}">
  </head>
  <body style="background: #f6f7f9; color: #111827; margin: 0;">
    <div id="app"></div>
    ${noscript}
  </body>
</html>
`;
    writeFileSync(resolve(outDir, "index.html"), pageHtml, "utf8");
  }

  // Generate sitemap.xml and robots.txt
  const today = new Date().toISOString().slice(0, 10);
  const urls = [rootCanonical, ...specs.map((s) => `${SITE_URL}/${s.slug}/`)];
  writeFileSync(
    resolve(DOCS_DIR, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u, i) => `  <url>\n    <loc>${u}</loc>\n    <lastmod>${today}</lastmod>\n    <priority>${i === 0 ? "1.0" : "0.85"}</priority>\n  </url>`).join("\n")}
</urlset>
`,
    "utf8",
  );
  writeFileSync(
    resolve(DOCS_DIR, "robots.txt"),
    `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`,
    "utf8",
  );

  console.log(`Pre-rendered ${specs.length + 1} VisaSpec SEO/GEO pages + sitemap.xml + robots.txt`);
}

main();
