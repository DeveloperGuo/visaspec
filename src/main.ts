import "./styles.css";
import { DOCUMENT_SPECS, SPEC_BY_ID, SPEC_BY_SLUG, type DocumentSpec } from "./data/specs";
import {
  DEFAULT_CROP,
  computeAutoCropFromLandmarks,
  computePrintSheetLayout,
  evaluateCompliance,
  type CropTransform,
  type FaceLandmarksSummary,
} from "./lib/biometrics";
import {
  createSamplePortraitImage,
  drawBiometricOverlay,
  drawCroppedPhoto,
  drawWatermark,
  encodeJpegWithinBounds,
  renderPrintSheetCanvas,
  renderSinglePhotoCanvas,
} from "./lib/exporter";
import {
  renderCutoutCanvas,
  segmentPortraitForeground,
  type BgFeatherMode,
  type PortraitMask,
} from "./lib/bgRemoval";
import { detectFaceSummary } from "./lib/faceAlign";

declare global {
  interface Window {
    __VISASPEC_SLUG__?: string;
  }
}

interface AppState {
  spec: DocumentSpec;
  image: HTMLImageElement | null;
  crop: CropTransform;
  landmarks: FaceLandmarksSummary | null;
  portraitMask: PortraitMask | null;
  cutoutCanvas: HTMLCanvasElement | null;
  bgEnabled: boolean;
  bgFeather: BgFeatherMode;
  bgColorOverride: string | null;
  bgBusy: boolean;
  showGuides: boolean;
  watermarkPreview: boolean;
  aiStatus: string;
  aiBusy: boolean;
  digitalDataUrl: string;
  digitalSizeKb: number;
  sheetDataUrl: string;
  sheetCount: number;
}

const SSG_SLUG = typeof window !== "undefined" ? window.__VISASPEC_SLUG__ : undefined;

function resolveInitialSpec(): DocumentSpec {
  if (SSG_SLUG) {
    const bySlug = SPEC_BY_SLUG.get(SSG_SLUG);
    if (bySlug) return bySlug;
  }
  if (typeof window !== "undefined") {
    const param = new URLSearchParams(window.location.search).get("spec")?.trim();
    if (param) {
      return SPEC_BY_ID.get(param) ?? SPEC_BY_SLUG.get(param) ?? DOCUMENT_SPECS[0];
    }
  }
  return DOCUMENT_SPECS[0];
}

const BG_SWATCHES: ReadonlyArray<{ id: string; label: string; color: string | null }> = [
  { id: "spec", label: "Spec", color: null },
  { id: "white", label: "White", color: "#FFFFFF" },
  { id: "grey", label: "Light Grey", color: "#F3F4F6" },
  { id: "blue", label: "Light Blue", color: "#E8F1FA" },
];

const state: AppState = {
  spec: resolveInitialSpec(),
  image: null,
  crop: { ...DEFAULT_CROP },
  landmarks: null,
  portraitMask: null,
  cutoutCanvas: null,
  bgEnabled: false,
  bgFeather: "balanced",
  bgColorOverride: null,
  bgBusy: false,
  showGuides: true,
  watermarkPreview: false,
  aiStatus: "Tip: Load your photo (or try the sample portrait) — zero uploads, runs 100% locally.",
  aiBusy: false,
  digitalDataUrl: "",
  digitalSizeKb: 0,
  sheetDataUrl: "",
  sheetCount: computePrintSheetLayout(resolveInitialSpec()).count,
};

function getActiveSource(): HTMLImageElement | HTMLCanvasElement | null {
  if (state.bgEnabled && state.cutoutCanvas) {
    return state.cutoutCanvas;
  }
  return state.image;
}

function getActiveBgColor(): string {
  return state.bgColorOverride ?? state.spec.bgColor;
}

function getActiveBgLabel(): string {
  if (!state.bgColorOverride) return state.spec.bgLabel;
  const hit = BG_SWATCHES.find((s) => s.color === state.bgColorOverride);
  return hit ? hit.label : state.bgColorOverride;
}

function esc(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function getRelativeSpecHref(slug: string): string {
  return SSG_SLUG ? `../${slug}/` : `./${slug}/`;
}

function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function refreshExportsAndPreview(): void {
  const previewCanvas = document.getElementById("preview-canvas") as HTMLCanvasElement | null;
  const source = getActiveSource();
  const bgColor = getActiveBgColor();
  const spec = state.spec;
  const specWithBg: DocumentSpec = { ...spec, bgColor };

  if (previewCanvas) {
    const maxW = 360;
    const aspect = spec.digitalHeightPx / spec.digitalWidthPx;
    const cw = aspect > 1 ? Math.round(maxW / aspect) : maxW;
    const ch = Math.round(cw * aspect);
    previewCanvas.width = cw;
    previewCanvas.height = ch;
    const ctx = previewCanvas.getContext("2d")!;

    if (source) {
      drawCroppedPhoto(ctx, source, cw, ch, state.crop, bgColor);
      if (state.watermarkPreview) {
        drawWatermark(ctx, cw, ch);
      }
      if (state.showGuides) {
        drawBiometricOverlay(ctx, cw, ch, spec);
      }
    } else {
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, cw, ch);
      drawBiometricOverlay(ctx, cw, ch, spec);
      ctx.fillStyle = "#6b7280";
      ctx.font = "600 13px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Upload a photo or tap Try Sample", cw / 2, ch - 26);
    }
  }

  if (source) {
    const singleCanvas = renderSinglePhotoCanvas(source, state.crop, specWithBg, {
      watermark: state.watermarkPreview,
    });
    const encoded = encodeJpegWithinBounds(singleCanvas, {
      minKb: spec.minKb,
      maxKb: spec.maxKb,
    });
    state.digitalDataUrl = encoded.dataUrl;
    state.digitalSizeKb = encoded.sizeKb;

    const sheet = renderPrintSheetCanvas(source, state.crop, specWithBg, {
      watermark: state.watermarkPreview,
    });
    state.sheetDataUrl = sheet.canvas.toDataURL("image/jpeg", 0.9);
    state.sheetCount = sheet.count;
  } else {
    state.digitalDataUrl = "";
    state.digitalSizeKb = 0;
    state.sheetDataUrl = "";
    state.sheetCount = computePrintSheetLayout(spec).count;
  }

  renderBgControls();
  renderComplianceAndExport();
}

function renderBgControls(): void {
  const host = document.getElementById("bg-controls");
  if (!host) return;
  if (!state.image) {
    host.hidden = true;
    return;
  }
  host.hidden = false;
  const hasMask = Boolean(state.cutoutCanvas);
  host.innerHTML = `
    <div class="bg-controls-head">
      <label class="guide-toggle">
        <input type="checkbox" id="bg-enable-toggle"${state.bgEnabled ? " checked" : ""}${hasMask ? "" : " disabled"} />
        <span>Use Clean Studio Background${hasMask ? "" : " (run Remove BG first)"}</span>
      </label>
    </div>
    ${
      hasMask
        ? `<div class="bg-controls-row">
            <div class="bg-group">
              <span class="bg-label">Edge</span>
              <div class="seg-group">
                ${(["tight", "balanced", "soft"] as const)
                  .map(
                    (m) =>
                      `<button type="button" class="seg-btn${state.bgFeather === m ? " active" : ""}" data-feather="${m}">${m[0].toUpperCase()}${m.slice(1)}</button>`,
                  )
                  .join("")}
              </div>
            </div>
            <div class="bg-group">
              <span class="bg-label">Backdrop</span>
              <div class="swatch-group">
                ${BG_SWATCHES.map((s) => {
                  const active = state.bgColorOverride === s.color;
                  const swatchHex = s.color ?? state.spec.bgColor;
                  return `<button type="button" class="swatch-btn${active ? " active" : ""}" data-bg-swatch="${s.id}" title="${esc(s.label)}">
                    <span class="swatch-dot" style="background:${swatchHex};"></span>
                    <span>${esc(s.label)}</span>
                  </button>`;
                }).join("")}
              </div>
            </div>
          </div>`
        : ""
    }
  `;

  host.querySelector<HTMLInputElement>("#bg-enable-toggle")?.addEventListener("change", (ev) => {
    state.bgEnabled = (ev.target as HTMLInputElement).checked;
    refreshExportsAndPreview();
  });

  host.querySelectorAll<HTMLButtonElement>("[data-feather]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.feather as BgFeatherMode;
      state.bgFeather = mode;
      if (state.image && state.portraitMask) {
        state.cutoutCanvas = renderCutoutCanvas(state.image, state.portraitMask, mode);
        state.bgEnabled = true;
      }
      refreshExportsAndPreview();
    });
  });

  host.querySelectorAll<HTMLButtonElement>("[data-bg-swatch]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const hit = BG_SWATCHES.find((s) => s.id === btn.dataset.bgSwatch);
      if (!hit) return;
      state.bgColorOverride = hit.color;
      state.bgEnabled = true;
      refreshExportsAndPreview();
    });
  });
}

function renderSpecDetails(): void {
  const host = document.getElementById("spec-details");
  if (!host) return;
  const spec = state.spec;
  const layout = computePrintSheetLayout(spec);
  const sizeCapText =
    spec.minKb && spec.maxKb
      ? `${spec.minKb}–${spec.maxKb} KB`
      : spec.maxKb
        ? `≤ ${spec.maxKb} KB`
        : spec.minKb
          ? `≥ ${spec.minKb} KB`
          : "Standard JPEG";

  host.innerHTML = `
    <div class="details-grid">
      <div class="panel">
        <h2>${esc(spec.flag)} ${esc(spec.documentName)} Official Specs</h2>
        <table class="spec-table">
          <tbody>
            <tr><th>Physical Print Size</th><td>${esc(spec.sizeLabel)}</td></tr>
            <tr><th>Digital Pixel Size</th><td>${spec.digitalWidthPx} × ${spec.digitalHeightPx} px</td></tr>
            <tr><th>Head Height (Crown–Chin)</th><td>${spec.headMinPct}% – ${spec.headMaxPct}% of frame</td></tr>
            <tr><th>Eye Line (from bottom)</th><td>${spec.eyeMinPct}% – ${spec.eyeMaxPct}% of frame</td></tr>
            <tr><th>Background</th><td><span class="swatch" style="background:${spec.bgColor};"></span> ${esc(spec.bgLabel)}</td></tr>
            <tr><th>File Size Target</th><td>${esc(sizeCapText)}</td></tr>
            <tr><th>4×6" Sheet Packing</th><td><strong>${layout.count}× copies</strong> @ 300 DPI</td></tr>
          </tbody>
        </table>
      </div>

      <div class="panel">
        <h2>Top Rejection Traps to Avoid</h2>
        <ul class="notes-list">
          ${spec.notes.map((n) => `<li>${esc(n)}</li>`).join("")}
        </ul>
        <h3 class="faq-heading">Quick FAQ</h3>
        <div class="faq-list">
          ${spec.faqs.map((f) => `<div class="faq-item"><strong>${esc(f.q)}</strong><p>${esc(f.a)}</p></div>`).join("")}
        </div>
      </div>
    </div>

    <div class="panel directory-panel">
      <h3>All 12 Supported Passport &amp; Visa Formats</h3>
      <div class="country-links">
        ${DOCUMENT_SPECS.map(
          (s) =>
            `<a class="country-chip${s.id === spec.id ? " active" : ""}" href="${esc(getRelativeSpecHref(s.slug))}">${esc(s.flag)} ${esc(s.shortLabel)}</a>`,
        ).join("")}
      </div>
    </div>
  `;
}

function renderComplianceAndExport(): void {
  const summaryHost = document.getElementById("spec-summary-strip");
  const checksHost = document.getElementById("compliance-list");
  const exportHost = document.getElementById("export-box");
  if (!summaryHost || !checksHost || !exportHost) return;

  const spec = state.spec;
  const layout = computePrintSheetLayout(spec);
  const capLabel =
    spec.minKb && spec.maxKb
      ? `${spec.minKb}–${spec.maxKb} KB`
      : spec.maxKb
        ? `≤ ${spec.maxKb} KB`
        : "JPEG";

  summaryHost.innerHTML = `
    <div class="stat-box"><small>Print</small><strong>${esc(spec.sizeLabel)}</strong></div>
    <div class="stat-box"><small>Digital</small><strong>${spec.digitalWidthPx}×${spec.digitalHeightPx}px</strong></div>
    <div class="stat-box"><small>4×6" Sheet</small><strong>${layout.count}× copies</strong></div>
    <div class="stat-box"><small>Cap</small><strong>${esc(capLabel)}</strong></div>
  `;

  if (state.image) {
    const checks = evaluateCompliance({
      crop: state.crop,
      imgW: state.image.naturalWidth || state.image.width,
      imgH: state.image.naturalHeight || state.image.height,
      spec,
      landmarks: state.landmarks,
      estimatedKb: state.digitalSizeKb,
      bgRemoved: state.bgEnabled && Boolean(state.cutoutCanvas),
      bgColorLabel: getActiveBgLabel(),
    });
    checksHost.innerHTML = checks
      .map(
        (c) => `
          <div class="check-row" data-status="${c.status}">
            <span class="check-dot" aria-hidden="true">${c.status === "pass" ? "✓" : c.status === "warn" ? "!" : "×"}</span>
            <div>
              <strong>${esc(c.label)}</strong>
              <p>${esc(c.detail)}</p>
            </div>
          </div>
        `,
      )
      .join("");
  } else {
    checksHost.innerHTML = `
      <div class="check-row" data-status="warn">
        <span class="check-dot" aria-hidden="true">!</span>
        <div>
          <strong>Waiting for a photo</strong>
          <p>Upload a front-facing portrait in good light, or click <strong>Try Sample Portrait</strong> to test instant auto-alignment &amp; export.</p>
        </div>
      </div>
    `;
  }

  const ready = Boolean(state.digitalDataUrl);
  exportHost.innerHTML = `
    <div class="export-status">
      ${
        ready
          ? `<strong>Ready locally:</strong> Digital JPEG <code>${state.digitalSizeKb.toFixed(0)} KB</code> · 4×6" sheet <code>${state.sheetCount}× photos @ 300 DPI</code>`
          : `Load a photo above to unlock instant local JPEG &amp; 4×6" sheet exports.`
      }
    </div>
    <div class="export-btns">
      <button type="button" class="btn btn-primary" id="dl-digital-btn"${ready ? "" : " disabled"}>
        Download Digital Photo (JPG)
      </button>
      <button type="button" class="btn btn-dark" id="dl-sheet-btn"${ready ? "" : " disabled"}>
        Download 4×6" Print Sheet (${state.sheetCount}× Photos)
      </button>
    </div>
    ${
      state.sheetDataUrl
        ? `<div class="sheet-preview-wrap">
            <img src="${state.sheetDataUrl}" alt="4x6 printable passport sheet preview" class="sheet-preview-img" />
            <small>Print at <strong>100% scale (no fit-to-page)</strong> on 4×6" photo paper at CVS, Walgreens, Costco, or Lawson/7-Eleven (~$0.19–$0.39).</small>
          </div>`
        : ""
    }
    <label class="wm-toggle">
      <input type="checkbox" id="wm-toggle-input"${state.watermarkPreview ? " checked" : ""} />
      <span>Preview watermark (future $4.99 paid-export demo)</span>
    </label>
    <p class="privacy-note">
      No hidden $5.95 guarantee upsells. Verify in DevTools Network tab: <strong>0 photo bytes uploaded</strong>.
    </p>
  `;

  exportHost.querySelector("#dl-digital-btn")?.addEventListener("click", () => {
    if (!state.digitalDataUrl) return;
    downloadDataUrl(state.digitalDataUrl, `visaspec-${spec.slug}-digital.jpg`);
  });
  exportHost.querySelector("#dl-sheet-btn")?.addEventListener("click", () => {
    if (!state.sheetDataUrl) return;
    downloadDataUrl(state.sheetDataUrl, `visaspec-${spec.slug}-4x6-sheet.jpg`);
  });
  exportHost.querySelector<HTMLInputElement>("#wm-toggle-input")?.addEventListener("change", (ev) => {
    state.watermarkPreview = (ev.target as HTMLInputElement).checked;
    refreshExportsAndPreview();
  });
}

function syncSliders(): void {
  const z = document.getElementById("zoom-slider") as HTMLInputElement | null;
  const r = document.getElementById("rot-slider") as HTMLInputElement | null;
  const zv = document.getElementById("zoom-val");
  const rv = document.getElementById("rot-val");
  if (z) z.value = String(state.crop.zoom);
  if (r) r.value = String(state.crop.rotationDeg);
  if (zv) zv.textContent = `${state.crop.zoom.toFixed(2)}×`;
  if (rv) rv.textContent = `${state.crop.rotationDeg.toFixed(1)}°`;
}

function syncActionButtons(): void {
  const alignBtn = document.getElementById("ai-align-btn") as HTMLButtonElement | null;
  if (alignBtn) {
    alignBtn.disabled = state.aiBusy || !state.image;
    alignBtn.textContent = state.aiBusy ? "Aligning face…" : "Auto-Align Face (AI)";
  }
  const bgBtn = document.getElementById("ai-bg-btn") as HTMLButtonElement | null;
  if (bgBtn) {
    bgBtn.disabled = state.bgBusy || !state.image;
    bgBtn.textContent = state.bgBusy
      ? "Removing BG…"
      : state.cutoutCanvas
        ? "Re-run BG (AI)"
        : "Remove Background (AI)";
  }
}

function setAiStatus(msg: string, busy = false): void {
  state.aiStatus = msg;
  state.aiBusy = busy;
  const el = document.getElementById("ai-status");
  if (el) el.textContent = msg;
  syncActionButtons();
}

async function runRemoveBackground(): Promise<void> {
  if (!state.image || state.bgBusy) return;
  state.bgBusy = true;
  const el = document.getElementById("ai-status");
  if (el) el.textContent = "Loading on-device MediaPipe Portrait Segmenter (first run caches model locally)…";
  syncActionButtons();

  const mask = await segmentPortraitForeground(state.image);
  state.bgBusy = false;
  if (!mask) {
    if (el) el.textContent = "Background removal could not run (offline or blocked CDN). Original photo kept safely.";
    syncActionButtons();
    return;
  }
  state.portraitMask = mask;
  state.cutoutCanvas = renderCutoutCanvas(state.image, mask, state.bgFeather);
  state.bgEnabled = true;
  if (el) {
    el.textContent = `Studio background applied locally (${mask.modelName})! Adjust Edge softness or Backdrop below.`;
  }
  syncActionButtons();
  refreshExportsAndPreview();
}

async function runAutoAlign(): Promise<void> {
  if (!state.image || state.aiBusy) return;
  setAiStatus("Loading MediaPipe FaceLandmarker locally (first run downloads ~3.6 MB model)…", true);
  const landmarks = await detectFaceSummary(state.image);
  if (!landmarks) {
    state.landmarks = null;
    setAiStatus(
      "Could not auto-detect face (offline, blocked CDN, or angle too sharp). Drag & zoom manually using the guide oval.",
      false,
    );
    refreshExportsAndPreview();
    return;
  }
  state.landmarks = landmarks;
  const imgW = state.image.naturalWidth || state.image.width;
  const imgH = state.image.naturalHeight || state.image.height;
  state.crop = computeAutoCropFromLandmarks(landmarks, imgW, imgH, state.spec);
  syncSliders();
  setAiStatus("Aligned! Fine-tune by dragging or adjusting zoom/rotation if needed.", false);
  refreshExportsAndPreview();
}

function handleNewImage(img: HTMLImageElement, label: string): void {
  state.image = img;
  state.landmarks = null;
  state.portraitMask = null;
  state.cutoutCanvas = null;
  state.bgEnabled = false;
  state.crop = { ...DEFAULT_CROP };
  syncSliders();
  setAiStatus(
    `Loaded ${label} (${img.naturalWidth || img.width}×${img.naturalHeight || img.height} px) locally. Tap Auto-Align Face or Remove Background.`,
    false,
  );
  refreshExportsAndPreview();
}

function renderShell(root: HTMLElement): void {
  root.innerHTML = `
    <header class="topbar">
      <div class="topbar-inner">
        <a class="brand" href="${SSG_SLUG ? "../" : "./"}">
          <span class="brand-mark">VS</span>
          <span>VisaSpec</span>
        </a>
        <span class="privacy-badge">100% On-Device · Zero Upload</span>
        <select id="spec-select" class="spec-select" aria-label="Choose document specification">
          ${DOCUMENT_SPECS.map(
            (s) =>
              `<option value="${esc(s.id)}"${s.id === state.spec.id ? " selected" : ""}>${esc(s.flag)} ${esc(s.shortLabel)}</option>`,
          ).join("")}
        </select>
      </div>
    </header>

    <main class="container">
      <section class="hero">
        <h1 id="page-heading">${esc(state.spec.flag)} ${esc(state.spec.documentName)} Formatter</h1>
        <p class="hero-sub">
          Crop, auto-align, check biometric ratios, and export a <strong>${esc(state.spec.sizeLabel)}</strong> digital JPEG plus a <strong>300-DPI 4×6" print sheet</strong> — your face photo never leaves your browser.
        </p>
      </section>

      <section class="studio-grid">
        <div class="panel studio-left">
          <div class="upload-bar">
            <label class="btn btn-primary file-btn">
              Upload / Take Photo
              <input id="file-input" type="file" accept="image/*" hidden />
            </label>
            <button type="button" class="btn" id="sample-btn">Try Sample Portrait</button>
            <button type="button" class="btn btn-teal" id="ai-align-btn" disabled>Auto-Align Face (AI)</button>
            <button type="button" class="btn btn-bg" id="ai-bg-btn" disabled>Remove Background (AI)</button>
          </div>

          <p id="ai-status" class="ai-status">${esc(state.aiStatus)}</p>

          <div class="canvas-stage">
            <canvas id="preview-canvas" class="preview-canvas"></canvas>
          </div>

          <div id="bg-controls" class="bg-controls" hidden></div>

          <div class="controls-grid">
            <label class="slider-row">
              <span>Zoom <strong id="zoom-val">1.00×</strong></span>
              <input id="zoom-slider" type="range" min="0.8" max="3" step="0.01" value="1" />
            </label>
            <label class="slider-row">
              <span>Straighten <strong id="rot-val">0.0°</strong></span>
              <input id="rot-slider" type="range" min="-15" max="15" step="0.5" value="0" />
            </label>
          </div>

          <div class="stage-footer">
            <label class="guide-toggle">
              <input id="guides-toggle" type="checkbox" checked />
              <span>Show biometric guide oval</span>
            </label>
            <button type="button" class="btn btn-quiet" id="reset-crop-btn">Reset crop</button>
          </div>
        </div>

        <div class="studio-right">
          <div class="panel">
            <div id="spec-summary-strip" class="summary-strip"></div>
            <h2 class="panel-title">Live Compliance Check</h2>
            <div id="compliance-list" class="compliance-list"></div>
          </div>

          <div class="panel" id="export-box"></div>
        </div>
      </section>

      <section id="spec-details" class="details-section"></section>
    </main>

    <footer class="container footer">
      <strong>VisaSpec</strong> — Privacy-first passport &amp; visa photo formatter. All image processing (crop, MediaPipe FaceLandmarker alignment, and portrait background removal) executes locally inside your browser. Double-check current embassy rules before submitting official applications.
    </footer>
  `;

  // Spec switcher
  root.querySelector<HTMLSelectElement>("#spec-select")?.addEventListener("change", (ev) => {
    const id = (ev.target as HTMLSelectElement).value;
    const next = SPEC_BY_ID.get(id);
    if (!next) return;
    state.spec = next;
    state.bgColorOverride = null;
    const h1 = document.getElementById("page-heading");
    if (h1) h1.textContent = `${next.flag} ${next.documentName} Formatter`;
    if (state.landmarks && state.image) {
      state.crop = computeAutoCropFromLandmarks(
        state.landmarks,
        state.image.naturalWidth || state.image.width,
        state.image.naturalHeight || state.image.height,
        next,
      );
      syncSliders();
    }
    if (!SSG_SLUG && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("spec", next.slug);
      window.history.replaceState(null, "", url.toString());
    }
    renderSpecDetails();
    refreshExportsAndPreview();
  });

  // File upload
  root.querySelector<HTMLInputElement>("#file-input")?.addEventListener("change", (ev) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      handleNewImage(img, file.name);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setAiStatus("Could not read that image file. Try a JPEG or PNG.", false);
    };
    img.src = objectUrl;
  });

  // Sample portrait
  root.querySelector("#sample-btn")?.addEventListener("click", async () => {
    const sample = await createSamplePortraitImage();
    handleNewImage(sample, "Sample Studio Portrait");
  });

  // MediaPipe Auto-Align & Background Removal
  root.querySelector("#ai-align-btn")?.addEventListener("click", () => {
    void runAutoAlign();
  });
  root.querySelector("#ai-bg-btn")?.addEventListener("click", () => {
    void runRemoveBackground();
  });

  // Sliders
  root.querySelector<HTMLInputElement>("#zoom-slider")?.addEventListener("input", (ev) => {
    state.crop.zoom = Number((ev.target as HTMLInputElement).value);
    syncSliders();
    refreshExportsAndPreview();
  });
  root.querySelector<HTMLInputElement>("#rot-slider")?.addEventListener("input", (ev) => {
    state.crop.rotationDeg = Number((ev.target as HTMLInputElement).value);
    syncSliders();
    refreshExportsAndPreview();
  });

  // Guides & Reset
  root.querySelector<HTMLInputElement>("#guides-toggle")?.addEventListener("change", (ev) => {
    state.showGuides = (ev.target as HTMLInputElement).checked;
    refreshExportsAndPreview();
  });
  root.querySelector("#reset-crop-btn")?.addEventListener("click", () => {
    state.crop = { ...DEFAULT_CROP };
    syncSliders();
    refreshExportsAndPreview();
  });

  // Pointer drag-to-pan (touch + mouse)
  const canvas = root.querySelector<HTMLCanvasElement>("#preview-canvas")!;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  canvas.addEventListener("pointerdown", (ev) => {
    if (!state.image) return;
    dragging = true;
    lastX = ev.clientX;
    lastY = ev.clientY;
    canvas.setPointerCapture(ev.pointerId);
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!dragging || !state.image) return;
    const rect = canvas.getBoundingClientRect();
    const dx = ev.clientX - lastX;
    const dy = ev.clientY - lastY;
    lastX = ev.clientX;
    lastY = ev.clientY;
    state.crop.offsetX = Math.max(-1.2, Math.min(1.2, state.crop.offsetX + dx / Math.max(1, rect.width)));
    state.crop.offsetY = Math.max(-1.2, Math.min(1.2, state.crop.offsetY + dy / Math.max(1, rect.height)));
    refreshExportsAndPreview();
  });
  const endDrag = () => {
    dragging = false;
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
}

function bootstrap(): void {
  const root = document.getElementById("app");
  if (!root) throw new Error("Missing #app container.");
  renderShell(root);
  renderSpecDetails();
  refreshExportsAndPreview();
}

bootstrap();
