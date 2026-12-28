import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const ROOT = path.resolve(import.meta.dirname, "..");
const DOCS_DIR = path.resolve(ROOT, "docs");
const DEFAULT_FIXTURES =
  "C:/Users/david/.gemini/antigravity/brain/04f8e651-6632-429f-b41b-675850977872/scratch/visaspec_fixtures";
const DEFAULT_OUT =
  "C:/Users/david/.gemini/antigravity/brain/04f8e651-6632-429f-b41b-675850977872/visaspec_qa";

function getArg(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) return path.resolve(process.argv[idx + 1]);
  return path.resolve(fallback);
}

const FIXTURES_DIR = getArg("--fixtures", DEFAULT_FIXTURES);
const OUT_DIR = getArg("--out", DEFAULT_OUT);
fs.mkdirSync(OUT_DIR, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".wasm": "application/wasm",
  ".tflite": "application/octet-stream",
  ".task": "application/octet-stream",
};

function loadRouteSpecs() {
  const specsSrc = fs.readFileSync(path.resolve(ROOT, "src/data/specs.ts"), "utf8");
  const re = /id:\s*"([^"]+)"[\s\S]*?slug:\s*"([^"]+)"/g;
  const routes = [{ route: "/", expectedId: "us-passport", type: "WebApplication" }];
  let m;
  while ((m = re.exec(specsSrc)) !== null) {
    routes.push({
      route: `/${m[2]}/`,
      expectedId: m[1],
      type: "SoftwareApplication",
    });
  }
  return routes;
}

const ROUTE_SPECS = loadRouteSpecs();

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
        let filePath = path.join(rootDir, decodeURIComponent(reqUrl.pathname));
        if (!filePath.startsWith(rootDir)) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }
        if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
          filePath = path.join(filePath, "index.html");
        }
        if (!fs.existsSync(filePath)) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function parseJpegBinary(buf) {
  if (buf.length < 4) throw new Error("JPEG buffer too short");
  const hasSOI = buf[0] === 0xff && buf[1] === 0xd8;
  const hasEOI = buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9;
  let dpiUnits = null;
  let xDpi = null;
  let yDpi = null;
  let width = null;
  let height = null;

  let i = 2;
  while (i + 3 < buf.length) {
    if (buf[i] !== 0xff) {
      i += 1;
      continue;
    }
    while (i < buf.length && buf[i] === 0xff) i += 1;
    if (i >= buf.length) break;
    const marker = buf[i];
    i += 1;
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;
    if (i + 1 >= buf.length) break;
    const segLen = buf.readUInt16BE(i);
    if (segLen < 2 || i + segLen > buf.length) break;

    if (marker === 0xe0 && segLen >= 16) {
      const ident = buf.toString("ascii", i + 2, i + 7);
      if (ident === "JFIF\0") {
        dpiUnits = buf[i + 9];
        xDpi = buf.readUInt16BE(i + 10);
        yDpi = buf.readUInt16BE(i + 12);
      }
    } else if (
      (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) &&
      segLen >= 7
    ) {
      height = buf.readUInt16BE(i + 3);
      width = buf.readUInt16BE(i + 5);
    }

    i += segLen;
  }

  return {
    hasSOI,
    hasEOI,
    dpiUnits,
    xDpi,
    yDpi,
    width,
    height,
    sizeKb: buf.length / 1024,
  };
}

async function readStreamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function captureDownload(page, selector) {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 15000 }),
    page.click(selector),
  ]);
  const stream = await download.createReadStream();
  const buf = await readStreamToBuffer(stream);
  return { filename: download.suggestedFilename(), buf };
}

async function checkSheetBorderWhite(page, jpegBuffer, outerRimPx = 16) {
  const b64 = jpegBuffer.toString("base64");
  return await page.evaluate(
    async ({ dataB64, rim }) => {
      const img = new Image();
      img.src = `data:image/jpeg;base64,${dataB64}`;
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
      });
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const w = c.width;
      const h = c.height;
      let nonWhite = 0;
      const checkPx = (x, y) => {
        const d = ctx.getImageData(x, y, 1, 1).data;
        if (d[0] < 245 || d[1] < 245 || d[2] < 245) nonWhite += 1;
      };
      for (let x = 0; x < w; x += 20) {
        checkPx(x, Math.min(rim, 10));
        checkPx(x, Math.max(h - rim, h - 10));
      }
      for (let y = 0; y < h; y += 20) {
        checkPx(Math.min(rim, 10), y);
        checkPx(Math.max(w - rim, w - 10), y);
      }
      return { w, h, nonWhiteEdgeSamples: nonWhite };
    },
    { dataB64: b64, rim: outerRimPx },
  );
}

async function checkBottomTorsoFlush(page, jpegBuffer) {
  const b64 = jpegBuffer.toString("base64");
  return await page.evaluate(async (dataB64) => {
    const img = new Image();
    img.src = `data:image/jpeg;base64,${dataB64}`;
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = rej;
    });
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const y = c.height - 3;
    const xStart = Math.floor(c.width * 0.25);
    const xEnd = Math.floor(c.width * 0.75);
    let nonWhite = 0;
    let total = 0;
    for (let x = xStart; x < xEnd; x += 4) {
      const d = ctx.getImageData(x, y, 1, 1).data;
      total += 1;
      if (d[0] < 235 || d[1] < 235 || d[2] < 235) nonWhite += 1;
    }
    return { nonWhite, total, ratio: total > 0 ? nonWhite / total : 0 };
  }, b64);
}

async function readComplianceRows(page) {
  return await page.$$eval("#compliance-list .check-row", (rows) =>
    rows.map((r) => ({
      status: r.getAttribute("data-status") || "",
      label: r.querySelector("strong")?.textContent?.trim() || "",
      detail: r.querySelector("p")?.textContent?.trim() || "",
    })),
  );
}

function assert(cond, msg, failures) {
  if (!cond) {
    failures.push(msg);
    console.error(`  [FAIL] ${msg}`);
  } else {
    console.log(`  [PASS] ${msg}`);
  }
}

async function launchBrowser() {
  const args = [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-webgl",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
    "--no-sandbox",
  ];
  try {
    return await chromium.launch({ channel: "chrome", headless: true, args });
  } catch (err) {
    console.warn(`Chrome launch failed (${err.message}); trying Edge fallback...`);
    return await chromium.launch({ channel: "msedge", headless: true, args });
  }
}

async function generateSyntheticPngs(page) {
  const makePng = async (w, h, color, noise = 0) => {
    const b64 = await page.evaluate(
      ({ width, height, fill, n }) => {
        const c = document.createElement("canvas");
        c.width = width;
        c.height = height;
        const ctx = c.getContext("2d");
        ctx.fillStyle = fill;
        ctx.fillRect(0, 0, width, height);
        if (n > 0) {
          const img = ctx.getImageData(0, 0, width, height);
          for (let i = 0; i < img.data.length; i += 4) {
            const v = Math.round(Math.sin(i * 0.01) * n);
            img.data[i] = Math.max(0, Math.min(255, img.data[i] + v));
            img.data[i + 1] = Math.max(0, Math.min(255, img.data[i + 1] + v));
            img.data[i + 2] = Math.max(0, Math.min(255, img.data[i + 2] + v));
          }
          ctx.putImageData(img, 0, 0);
        }
        return c.toDataURL("image/png").split(",")[1];
      },
      { width: w, height: h, fill: color, n: noise },
    );
    return Buffer.from(b64, "base64");
  };

  const noFacePath = path.join(OUT_DIR, "_tmp_no_face.png");
  const lowResPath = path.join(OUT_DIR, "_tmp_low_res.png");
  fs.writeFileSync(noFacePath, await makePng(800, 800, "#9ca3af", 0));
  fs.writeFileSync(lowResPath, await makePng(200, 200, "#d1d5db", 1));
  return { noFacePath, lowResPath };
}

async function run() {
  const failures = [];
  const { server, baseUrl } = await startStaticServer(DOCS_DIR);
  console.log(`Serving docs/ at ${baseUrl}`);
  console.log(`Fixtures dir: ${FIXTURES_DIR}`);
  console.log(`Output dir:   ${OUT_DIR}`);

  let browser;
  try {
    browser = await launchBrowser();

    // ------------------------------------------------------------------
    // Suite A — All 33 SSG Routes + SEO/GEO Integrity
    // ------------------------------------------------------------------
    console.log(`\n=== Suite A: All ${ROUTE_SPECS.length} SSG Routes + SEO/GEO Integrity ===`);
    assert(ROUTE_SPECS.length === 33, `Expected 33 SSG routes, got ${ROUTE_SPECS.length}`, failures);
    const contextA = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const pageA = await contextA.newPage();
    for (const item of ROUTE_SPECS) {
      const consoleErrors = [];
      const pageErrors = [];
      const onConsole = (m) => {
        if (m.type() === "error") consoleErrors.push(m.text());
      };
      const onPageErr = (e) => pageErrors.push(String(e));
      pageA.on("console", onConsole);
      pageA.on("pageerror", onPageErr);

      const resp = await pageA.goto(`${baseUrl}${item.route}`, { waitUntil: "domcontentloaded" });
      await pageA.waitForSelector("#spec-select", { timeout: 5000 });
      const selected = await pageA.$eval("#spec-select", (el) => el.value);
      const headingText = await pageA.$eval("#page-heading", (el) => el.textContent?.trim() || "");
      const hasDupPrefix = /\b([A-Z]{2})\s+\1\b/i.test(headingText);
      const bodyText = await pageA.evaluate(() => document.body.innerText || "");
      const hasPrototypeCopy =
        bodyText.includes("future $4.99") || bodyText.includes("DevTools");
      const ldJson = await pageA.$$eval('script[type="application/ld+json"]', (els) =>
        els.map((e) => {
          try {
            return JSON.parse(e.textContent || "{}");
          } catch {
            return null;
          }
        }),
      );
      pageA.off("console", onConsole);
      pageA.off("pageerror", onPageErr);

      const types = ldJson.filter(Boolean).map((j) => j["@type"]);
      const hasExpectedType = types.includes(item.type);
      const hasFaqIfCountry = item.route === "/" || types.includes("FAQPage");

      assert(
        resp?.status() === 200 &&
          selected === item.expectedId &&
          hasExpectedType &&
          hasFaqIfCountry &&
          !hasPrototypeCopy &&
          !hasDupPrefix &&
          consoleErrors.length === 0 &&
          pageErrors.length === 0,
        `${item.route} -> HTTP ${resp?.status()}, spec=${selected}, ld=${types.join("+")}, proto=${hasPrototypeCopy}, dup=${hasDupPrefix}, errs=${consoleErrors.length}/${pageErrors.length}`,
        failures,
      );
    }

    for (const extra of ["/sitemap.xml", "/robots.txt"]) {
      const resp = await pageA.goto(`${baseUrl}${extra}`);
      assert(resp?.status() === 200, `${extra} -> HTTP ${resp?.status()}`, failures);
    }
    await contextA.close();

    // ------------------------------------------------------------------
    // Suites B & C — Zero-Upload Privacy + Real MediaPipe E2E + Binary JPEG
    // ------------------------------------------------------------------
    console.log("\n=== Suites B & C: Privacy Audit + Real MediaPipe E2E + Binary JPEG ===");
    const findFixture = (stem) => {
      for (const ext of [".png", ".jpg", ".jpeg", ".webp"]) {
        const p = path.join(FIXTURES_DIR, `${stem}${ext}`);
        if (fs.existsSync(p)) return p;
      }
      return path.join(FIXTURES_DIR, `${stem}.png`);
    };
    const fixtures = {
      clean: findFixture("portrait_clean_window"),
      hoodie: findFixture("portrait_hoodie_tilted"),
      dim: findFixture("portrait_dim_shadow"),
    };
    for (const [k, fp] of Object.entries(fixtures)) {
      assert(fs.existsSync(fp), `Fixture exists (${k}): ${fp}`, failures);
    }

    const runs = [
      {
        name: "us-passport-clean",
        route: "/",
        fixture: fixtures.clean,
        expectedW: 600,
        expectedH: 600,
        maxKb: 240,
        testBothPackModes: true,
        auditPrivacy: true,
        expectCorePass: true,
      },
      {
        name: "japan-visa-clean",
        route: "/japan-visa-photo/",
        fixture: fixtures.clean,
        expectedW: 531,
        expectedH: 531,
        auditPrivacy: true,
        expectCorePass: true,
      },
      {
        name: "china-visa-clean",
        route: "/china-visa-photo/",
        fixture: fixtures.clean,
        expectedW: 420,
        expectedH: 560,
        minKb: 40,
        maxKb: 120,
        expectCorePass: true,
      },
      {
        name: "canada-passport-clean",
        route: "/canada-passport-photo/",
        fixture: fixtures.clean,
        expectedW: 591,
        expectedH: 827,
        expectCorePass: true,
        expectEdgeMarginWarn: true,
      },
      {
        name: "us-passport-hoodie",
        route: "/",
        fixture: fixtures.hoodie,
        expectedW: 600,
        expectedH: 600,
        maxKb: 240,
        expectTiltStraightened: true,
        expectCorePass: true,
      },
      {
        name: "us-passport-dim",
        route: "/",
        fixture: fixtures.dim,
        expectedW: 600,
        expectedH: 600,
        maxKb: 240,
        expectLightingWarn: true,
      },
    ];

    for (const runCfg of runs) {
      console.log(`\n--- Run: ${runCfg.name} (${runCfg.route}) ---`);
      const ctx = await browser.newContext({
        viewport: { width: 1280, height: 960 },
        acceptDownloads: true,
      });
      const page = await ctx.newPage();

      const requests = [];
      const modelResponses = [];
      const wasmResponses = [];
      const consoleErrors = [];
      const pageErrors = [];
      const consoleWarns = [];

      page.on("request", (req) => requests.push({ url: req.url(), method: req.method() }));
      page.on("response", (res) => {
        const u = res.url();
        if (u.endsWith(".task") || u.endsWith(".tflite") || u.endsWith(".onnx")) {
          modelResponses.push({ url: u, status: res.status() });
        }
        if (u.endsWith(".wasm")) {
          wasmResponses.push({ url: u, status: res.status() });
        }
      });
      page.on("console", (m) => {
        if (m.type() === "error") consoleErrors.push(m.text());
        else if (m.type() === "warning") consoleWarns.push(m.text());
      });
      page.on("pageerror", (e) => pageErrors.push(String(e)));

      await page.goto(`${baseUrl}${runCfg.route}`, { waitUntil: "domcontentloaded" });
      if (runCfg.name === "us-passport-clean") {
        const aiHiddenBefore = await page.$eval("#ai-bar", (e) => e.hidden);
        assert(aiHiddenBefore, "us-passport-clean: AI bar hidden in empty state", failures);
        await page.screenshot({ path: path.join(OUT_DIR, "desktop-1280x900-empty.png"), fullPage: true });
      }
      await page.setInputFiles("#file-input", runCfg.fixture);
      await page.waitForFunction(() => {
        const btn = document.getElementById("auto-fix-btn");
        const bar = document.getElementById("ai-bar");
        return bar && !bar.hidden && btn && !btn.disabled;
      }, { timeout: 10000 });

      await page.click("#auto-fix-btn");
      await page.waitForFunction(() => {
        const btn = document.getElementById("auto-fix-btn");
        const st = document.getElementById("ai-status")?.textContent || "";
        return btn && !btn.disabled && st.length > 0 && !st.includes("Running") && !st.includes("Loading");
      }, { timeout: 60000 });

      const aiStatus = await page.$eval("#ai-status", (e) => e.textContent?.trim() || "");
      const rotVal = await page.$eval("#rot-val", (e) => e.textContent?.trim() || "");
      const rows = await readComplianceRows(page);
      console.log(`  aiStatus: ${aiStatus}`);
      console.log(`  rotVal:   ${rotVal}`);
      for (const r of rows) {
        console.log(`  check [${r.status}] ${r.label}: ${r.detail}`);
      }

      assert(
        aiStatus.includes("All set!"),
        `${runCfg.name}: AI completed cleanly ("All set!")`,
        failures,
      );

      // Save preview canvas screenshot (with biometric guides)
      const previewEl = await page.$("#preview-canvas");
      if (previewEl) {
        await previewEl.screenshot({ path: path.join(OUT_DIR, `${runCfg.name}-preview.png`) });
      }
      if (runCfg.name === "us-passport-clean") {
        await page.screenshot({ path: path.join(OUT_DIR, "desktop-1280x900-active.png"), fullPage: true });
      }

      // Digital download + binary JPEG audit
      const dig = await captureDownload(page, "#dl-digital-btn");
      if (runCfg.name === "us-passport-clean") {
        const postVisible = await page.isVisible("#post-download-card");
        assert(postVisible, "us-passport-clean: post-download confirmation card appears", failures);
      }
      const digPath = path.join(OUT_DIR, `${runCfg.name}-digital.jpg`);
      fs.writeFileSync(digPath, dig.buf);
      const digMeta = parseJpegBinary(dig.buf);
      console.log(
        `  digital JPEG: ${digMeta.width}x${digMeta.height}, ${digMeta.sizeKb.toFixed(1)} KB, DPI=${digMeta.xDpi}x${digMeta.yDpi} (units=${digMeta.dpiUnits})`,
      );
      assert(digMeta.hasSOI && digMeta.hasEOI, `${runCfg.name}: digital JPEG has valid SOI/EOI`, failures);
      assert(
        digMeta.dpiUnits === 1 && digMeta.xDpi === 300 && digMeta.yDpi === 300,
        `${runCfg.name}: digital JPEG has 300x300 DPI JFIF header`,
        failures,
      );
      assert(
        digMeta.width === runCfg.expectedW && digMeta.height === runCfg.expectedH,
        `${runCfg.name}: digital JPEG dims ${digMeta.width}x${digMeta.height} === ${runCfg.expectedW}x${runCfg.expectedH}`,
        failures,
      );
      if (runCfg.maxKb !== undefined) {
        assert(
          digMeta.sizeKb <= runCfg.maxKb,
          `${runCfg.name}: digital JPEG size ${digMeta.sizeKb.toFixed(1)} KB <= ${runCfg.maxKb} KB`,
          failures,
        );
      }
      if (runCfg.minKb !== undefined) {
        assert(
          digMeta.sizeKb >= runCfg.minKb,
          `${runCfg.name}: digital JPEG size ${digMeta.sizeKb.toFixed(1)} KB >= ${runCfg.minKb} KB`,
          failures,
        );
      }

      // Verify shoulders/torso sit flush at bottom edge (no floating letterbox bar),
      // unless the fixture genuinely lacks lower-chest pixels for a tall spec like Canada 50x70mm.
      if (runCfg.expectEdgeMarginWarn) {
        const edgeRow = rows.find((r) => r.label === "Shoulder Edge Margin");
        assert(
          edgeRow?.status === "warn",
          `${runCfg.name}: Shoulder Edge Margin warned honestly (got ${edgeRow?.status}: ${edgeRow?.detail})`,
          failures,
        );
      } else {
        const bottomCheck = await checkBottomTorsoFlush(page, dig.buf);
        assert(
          bottomCheck.ratio >= 0.85,
          `${runCfg.name}: digital JPEG torso flush at bottom (${(bottomCheck.ratio * 100).toFixed(0)}% non-white)`,
          failures,
        );
      }

      // 4x6 safe_bleed print sheet download + binary JPEG + white border audit
      const sheetSafe = await captureDownload(page, "#dl-sheet-btn");
      const sheetSafePath = path.join(OUT_DIR, `${runCfg.name}-4x6-safe_bleed.jpg`);
      fs.writeFileSync(sheetSafePath, sheetSafe.buf);
      const safeMeta = parseJpegBinary(sheetSafe.buf);
      assert(
        safeMeta.hasSOI &&
          safeMeta.hasEOI &&
          safeMeta.dpiUnits === 1 &&
          safeMeta.xDpi === 300 &&
          safeMeta.yDpi === 300 &&
          safeMeta.width === 1800 &&
          safeMeta.height === 1200,
        `${runCfg.name}: 4x6 safe_bleed JPEG ${safeMeta.width}x${safeMeta.height} @ ${safeMeta.xDpi} DPI`,
        failures,
      );
      const borderCheck = await checkSheetBorderWhite(page, sheetSafe.buf, 16);
      assert(
        borderCheck.nonWhiteEdgeSamples === 0,
        `${runCfg.name}: 4x6 safe_bleed has clean white outer margin (${borderCheck.nonWhiteEdgeSamples} non-white samples)`,
        failures,
      );

      if (runCfg.testBothPackModes) {
        await page.click('[data-pack="max_pack"]');
        await page.waitForTimeout(150);
        const sheetMax = await captureDownload(page, "#dl-sheet-btn");
        fs.writeFileSync(path.join(OUT_DIR, `${runCfg.name}-4x6-max_pack.jpg`), sheetMax.buf);
        const maxMeta = parseJpegBinary(sheetMax.buf);
        assert(
          maxMeta.hasSOI && maxMeta.hasEOI && maxMeta.width === 1800 && maxMeta.height === 1200 && maxMeta.xDpi === 300,
          `${runCfg.name}: 4x6 max_pack JPEG ${maxMeta.width}x${maxMeta.height} @ ${maxMeta.xDpi} DPI`,
          failures,
        );
      }

      if (runCfg.name === "us-passport-clean") {
        // Test #country-filter
        await page.waitForSelector("#country-filter");
        await page.fill("#country-filter", "korea");
        const filteredInfo = await page.evaluate(() => {
          const chips = Array.from(document.querySelectorAll("#country-links .country-chip"));
          const visible = chips.filter((c) => !c.hidden);
          return {
            total: chips.length,
            visibleCount: visible.length,
            texts: visible.map((c) => c.textContent?.trim() || ""),
          };
        });
        assert(
          filteredInfo.total === 32 &&
            filteredInfo.visibleCount >= 1 &&
            filteredInfo.visibleCount < 5 &&
            filteredInfo.texts.some((t) => t.toLowerCase().includes("korea")),
          `us-passport-clean: #country-filter narrows 32 -> ${filteredInfo.visibleCount} (${filteredInfo.texts.join(", ")})`,
          failures,
        );
        await page.fill("#country-filter", "");
        const restoredCount = await page.evaluate(
          () => Array.from(document.querySelectorAll("#country-links .country-chip")).filter((c) => !c.hidden).length,
        );
        assert(restoredCount === 32, `us-passport-clean: clearing #country-filter restores 32 chips (got ${restoredCount})`, failures);

        // Test #auto-light-btn
        await page.waitForSelector("#auto-light-btn");
        await page.click("#auto-light-btn");
        await page.waitForTimeout(100);
        const lightStatus = await page.$eval("#ai-status", (e) => e.textContent?.trim() || "");
        assert(
          lightStatus.includes("Auto-balanced light"),
          `us-passport-clean: #auto-light-btn applied balance ("${lightStatus}")`,
          failures,
        );

        // Test #hd-bg-btn (MODNet HD 512px cutout)
        await page.waitForSelector("#hd-bg-btn");
        await page.click("#hd-bg-btn");
        await page.waitForFunction(() => {
          const btn = document.getElementById("hd-bg-btn");
          const st = document.getElementById("ai-status")?.textContent || "";
          return btn && !btn.disabled && st.length > 0 && !st.includes("Running HD");
        }, { timeout: 120000 });
        const hdStatus = await page.$eval("#ai-status", (e) => e.textContent?.trim() || "");
        assert(
          hdStatus.includes("HD hair cutout applied locally"),
          `us-passport-clean: MODNet HD cutout succeeded ("${hdStatus}")`,
          failures,
        );
        const hdDig = await captureDownload(page, "#dl-digital-btn");
        const hdDigPath = path.join(OUT_DIR, "us-passport-clean-hd-digital.jpg");
        fs.writeFileSync(hdDigPath, hdDig.buf);
        const hdMeta = parseJpegBinary(hdDig.buf);
        assert(
          hdMeta.hasSOI && hdMeta.hasEOI && hdMeta.width === 600 && hdMeta.height === 600 && hdMeta.xDpi === 300,
          `us-passport-clean: HD digital JPEG ${hdMeta.width}x${hdMeta.height} @ ${hdMeta.xDpi} DPI`,
          failures,
        );
      }

      if (runCfg.expectCorePass) {
        const byLabel = new Map(rows.map((r) => [r.label, r]));
        for (const reqLabel of [
          "Output Dimensions",
          "Head Height Ratio",
          "Eye Line Height",
          "Horizontal Centering",
          "Background Uniformity",
          "Digital File Size",
          "Neutral Expression",
          "Eyes Open",
          "Facing Straight Ahead",
        ]) {
          assert(
            byLabel.get(reqLabel)?.status === "pass",
            `${runCfg.name}: compliance "${reqLabel}" === pass (got ${byLabel.get(reqLabel)?.status}: ${byLabel.get(reqLabel)?.detail})`,
            failures,
          );
        }
      }

      if (runCfg.expectTiltStraightened) {
        const deg = parseFloat(rotVal);
        assert(
          Number.isFinite(deg) && Math.abs(deg) >= 1.5,
          `${runCfg.name}: tilt auto-straightened (rot=${rotVal})`,
          failures,
        );
      }

      if (runCfg.expectLightingWarn) {
        const lightRow = rows.find((r) => r.label === "Face Lighting & Shadows");
        assert(
          lightRow?.status === "warn",
          `${runCfg.name}: Face Lighting & Shadows warned (got ${lightRow?.status}: ${lightRow?.detail})`,
          failures,
        );
      }

      if (runCfg.auditPrivacy) {
        const mutating = requests.filter((r) => ["POST", "PUT", "PATCH"].includes(r.method));
        const externalRequests = requests.filter(
          (r) =>
            !r.url.startsWith(baseUrl) &&
            !r.url.startsWith("data:") &&
            !r.url.startsWith("blob:"),
        );
        const externalModels = modelResponses.filter((m) => !m.url.startsWith(baseUrl));
        const externalWasm = wasmResponses.filter((w) => !w.url.startsWith(baseUrl));
        assert(mutating.length === 0, `${runCfg.name}: 0 POST/PUT/PATCH requests`, failures);
        assert(
          externalRequests.length === 0,
          `${runCfg.name}: 0 external requests across entire flow (${externalRequests.map((x) => x.url).join(", ")})`,
          failures,
        );
        assert(
          modelResponses.length >= 2 &&
            modelResponses.every((m) => m.status === 200) &&
            externalModels.length === 0,
          `${runCfg.name}: all AI models loaded same-origin HTTP 200 (${modelResponses.map((m) => path.basename(m.url) + ":" + m.status).join(", ")})`,
          failures,
        );
        assert(
          wasmResponses.length >= 1 &&
            wasmResponses.every((w) => w.status === 200) &&
            externalWasm.length === 0,
          `${runCfg.name}: all WASM runtimes loaded same-origin HTTP 200 (${wasmResponses.map((w) => path.basename(w.url) + ":" + w.status).join(", ")})`,
          failures,
        );
      }

      assert(pageErrors.length === 0, `${runCfg.name}: 0 uncaught page errors`, failures);
      if (consoleErrors.length > 0) {
        console.log(`  [NOTE] console errors (${consoleErrors.length}): ${consoleErrors.join(" | ")}`);
      }
      if (consoleWarns.length > 0) {
        console.log(`  [NOTE] console warns: ${consoleWarns.length}`);
      }
      await ctx.close();
    }

    // ------------------------------------------------------------------
    // Suite D — Mobile Viewport (390x844) Layout, Sliders & Camera Modal
    // ------------------------------------------------------------------
    console.log("\n=== Suite D: Mobile Viewport (390x844), Sliders & Camera Modal ===");
    const ctxMob = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const pageMob = await ctxMob.newPage();
    const mobPageErrors = [];
    pageMob.on("pageerror", (e) => mobPageErrors.push(String(e)));

    await pageMob.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
    await pageMob.waitForSelector("#canvas-stage");
    const overflow = await pageMob.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    assert(
      overflow.scrollW <= overflow.innerW,
      `Mobile 390px zero horizontal overflow (${overflow.scrollW} <= ${overflow.innerW})`,
      failures,
    );

    await pageMob.setInputFiles("#file-input", fixtures.clean);
    await pageMob.waitForSelector("#zoom-slider");
    await pageMob.fill("#zoom-slider", "1.45");
    await pageMob.dispatchEvent("#zoom-slider", "input");
    await pageMob.fill("#rot-slider", "3.5");
    await pageMob.dispatchEvent("#rot-slider", "input");
    const zv = await pageMob.$eval("#zoom-val", (e) => e.textContent?.trim());
    const rv = await pageMob.$eval("#rot-val", (e) => e.textContent?.trim());
    assert(zv === "1.45×" && rv === "3.5°", `Mobile sliders update cleanly (zoom=${zv}, rot=${rv})`, failures);

    // Camera modal opens & degrades gracefully without webcam
    await pageMob.click("#open-camera-btn");
    const camVisible = await pageMob.isVisible("#camera-modal");
    await pageMob.waitForTimeout(400);
    const camStatus = await pageMob.$eval("#camera-status", (e) => e.textContent?.trim() || "");
    await pageMob.click("#camera-close-btn");
    const camClosed = !(await pageMob.isVisible("#camera-modal"));
    assert(camVisible && camClosed, `Camera modal opens & closes cleanly (status: ${camStatus})`, failures);

    // Screenshot mobile active layout for visual check
    await pageMob.screenshot({ path: path.join(OUT_DIR, "mobile-390x844-active.png"), fullPage: true });
    assert(mobPageErrors.length === 0, "Mobile suite 0 uncaught page errors", failures);
    await ctxMob.close();

    // ------------------------------------------------------------------
    // Suite E — Negative / Edge-Case Resilience
    // ------------------------------------------------------------------
    console.log("\n=== Suite E: Negative / Edge-Case Resilience ===");
    const ctxNeg = await browser.newContext({ viewport: { width: 1024, height: 800 } });
    const pageNeg = await ctxNeg.newPage();
    const negPageErrors = [];
    pageNeg.on("pageerror", (e) => negPageErrors.push(String(e)));

    await pageNeg.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
    const { noFacePath, lowResPath } = await generateSyntheticPngs(pageNeg);

    // No-face image
    await pageNeg.setInputFiles("#file-input", noFacePath);
    await pageNeg.waitForFunction(() => !document.getElementById("auto-fix-btn")?.disabled);
    await pageNeg.click("#auto-fix-btn");
    await pageNeg.waitForFunction(() => {
      const btn = document.getElementById("auto-fix-btn");
      const st = document.getElementById("ai-status")?.textContent || "";
      return btn && !btn.disabled && st.length > 0 && !st.includes("Running") && !st.includes("Loading");
    }, { timeout: 60000 });
    const noFaceStatus = await pageNeg.$eval("#ai-status", (e) => e.textContent?.trim() || "");
    assert(
      noFaceStatus.toLowerCase().includes("no face") || noFaceStatus.toLowerCase().includes("drag"),
      `No-face image handled gracefully ("${noFaceStatus}")`,
      failures,
    );

    // Tiny low-contrast image
    await pageNeg.setInputFiles("#file-input", lowResPath);
    await pageNeg.waitForTimeout(300);
    const lowRows = await readComplianceRows(pageNeg);
    const resRow = lowRows.find((r) => r.label === "Source Resolution");
    const sharpRow = lowRows.find((r) => r.label === "Focus & Sharpness");
    assert(
      resRow?.status === "warn",
      `Tiny 200x200 image triggers Source Resolution warn (got ${resRow?.status})`,
      failures,
    );
    assert(
      sharpRow?.status === "warn",
      `Flat low-contrast image triggers Focus & Sharpness warn (got ${sharpRow?.status})`,
      failures,
    );
    assert(negPageErrors.length === 0, "Negative suite 0 uncaught page errors", failures);

    // Clean up temp synthetic files
    fs.rmSync(noFacePath, { force: true });
    fs.rmSync(lowResPath, { force: true });
    await ctxNeg.close();
  } finally {
    if (browser) await browser.close();
    server.close();
  }

  console.log(`\n========================================`);
  if (failures.length > 0) {
    console.error(`E2E FAILED with ${failures.length} failure(s):`);
    for (const f of failures) console.error(`  - ${f}`);
    process.exitCode = 1;
  } else {
    console.log("ALL E2E SUITES PASSED!");
  }
}

run().catch((err) => {
  console.error("Fatal E2E error:", err);
  process.exit(1);
});
