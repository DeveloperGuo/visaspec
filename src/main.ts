import "./styles.css";
import { DOCUMENT_SPECS, SPEC_BY_ID, SPEC_BY_SLUG, type DocumentSpec } from "./data/specs";
import {
  DEFAULT_CROP,
  computeAutoCropFromLandmarks,
  computePrintSheetLayout,
  evaluateCompliance,
  type CropTransform,
  type FaceLandmarksSummary,
  type PrintPackMode,
} from "./lib/biometrics";
import {
  renderCutoutCanvas,
  segmentPortraitForeground,
  type BgFeatherMode,
  type PortraitMask,
} from "./lib/bgRemoval";
import {
  createSamplePortraitImage,
  drawBiometricOverlay,
  drawCroppedPhoto,
  drawWatermark,
  encodeJpegWithinBounds,
  renderPrintSheetCanvas,
  renderSinglePhotoCanvas,
} from "./lib/exporter";
import { detectFaceSummary } from "./lib/faceAlign";
import { downloadJpegBytes } from "./lib/jpegDpi";
import { measureCanvasQuality, type PhotoQualityMetrics } from "./lib/quality";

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
  packMode: PrintPackMode;
  bgBusy: boolean;
  autoFixBusy: boolean;
  showGuides: boolean;
  watermarkPreview: boolean;
  aiStatus: string;
  aiBusy: boolean;
  digitalBytes: Uint8Array | null;
  digitalSizeKb: number;
  quality: PhotoQualityMetrics | null;
  sheetBytes: Uint8Array | null;
  sheetPreviewUrl: string;
  sheetCount: number;
  cameraOpen: boolean;
  cameraFacing: "user" | "environment";
  cameraTimerSec: 0 | 3;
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

const initialSpec = resolveInitialSpec();

const state: AppState = {
  spec: initialSpec,
  image: null,
  crop: { ...DEFAULT_CROP },
  landmarks: null,
  portraitMask: null,
  cutoutCanvas: null,
  bgEnabled: false,
  bgFeather: "balanced",
  bgColorOverride: null,
  packMode: "safe_bleed",
  bgBusy: false,
  autoFixBusy: false,
  showGuides: true,
  watermarkPreview: false,
  aiStatus: "Tip: Snap a live photo with the camera guide or upload a selfie — zero uploads, runs 100% locally.",
  aiBusy: false,
  digitalBytes: null,
  digitalSizeKb: 0,
  quality: null,
  sheetBytes: null,
  sheetPreviewUrl: "",
  sheetCount: computePrintSheetLayout(initialSpec, 6, 4, 300, "safe_bleed").count,
  cameraOpen: false,
  cameraFacing: "user",
  cameraTimerSec: 0,
};

let exportTimer: number | null = null;
let activeStream: MediaStream | null = null;
let countdownHandle: number | null = null;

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

/**
 * Fast <4ms preview redraw used during touch drag & slider input for 60 FPS mobile feel.
 */
function renderPreviewOnly(): void {
  const previewCanvas = document.getElementById("preview-canvas") as HTMLCanvasElement | null;
  if (!previewCanvas) return;

  const source = getActiveSource();
  const bgColor = getActiveBgColor();
  const spec = state.spec;
  const maxW = 360;
  const aspect = spec.digitalHeightPx / spec.digitalWidthPx;
  const cw = aspect > 1 ? Math.round(maxW / aspect) : maxW;
  const ch = Math.round(cw * aspect);

  if (previewCanvas.width !== cw || previewCanvas.height !== ch) {
    previewCanvas.width = cw;
    previewCanvas.height = ch;
  }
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
    ctx.fillText("Tap Take Photo, Upload, or Try Sample", cw / 2, ch - 26);
  }
}

function rebuildExports(): void {
  if (exportTimer !== null) {
    window.clearTimeout(exportTimer);
    exportTimer = null;
  }
  const source = getActiveSource();
  const bgColor = getActiveBgColor();
  const spec = state.spec;
  const specWithBg: DocumentSpec = { ...spec, bgColor };

  if (source) {
    const singleCanvas = renderSinglePhotoCanvas(source, state.crop, specWithBg, {
      watermark: state.watermarkPreview,
    });
    const encoded = encodeJpegWithinBounds(singleCanvas, {
      minKb: spec.minKb,
      maxKb: spec.maxKb,
      dpi: 300,
    });
    state.digitalBytes = encoded.bytes;
    state.digitalSizeKb = encoded.sizeKb;
    state.quality = measureCanvasQuality(singleCanvas);

    const sheet = renderPrintSheetCanvas(source, state.crop, specWithBg, {
      watermark: state.watermarkPreview,
      packMode: state.packMode,
    });
    state.sheetBytes = sheet.bytes;
    state.sheetPreviewUrl = sheet.previewUrl;
    state.sheetCount = sheet.count;
  } else {
    state.digitalBytes = null;
    state.digitalSizeKb = 0;
    state.quality = null;
    state.sheetBytes = null;
    state.sheetPreviewUrl = "";
    state.sheetCount = computePrintSheetLayout(spec, 6, 4, 300, state.packMode).count;
  }

  renderBgControls();
  renderComplianceAndExport();
}

function scheduleExportRebuild(delayMs = 240): void {
  if (exportTimer !== null) {
    window.clearTimeout(exportTimer);
  }
  exportTimer = window.setTimeout(() => {
    exportTimer = null;
    rebuildExports();
  }, delayMs);
}

function refreshAllImmediate(): void {
  renderPreviewOnly();
  rebuildExports();
}

function flushPendingExports(): void {
  if (exportTimer !== null) {
    rebuildExports();
  }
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
        <span>Use Clean Studio Background${hasMask ? "" : " (run Auto-Fix or Remove BG)"}</span>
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
    refreshAllImmediate();
  });

  host.querySelectorAll<HTMLButtonElement>("[data-feather]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.feather as BgFeatherMode;
      state.bgFeather = mode;
      if (state.image && state.portraitMask) {
        state.cutoutCanvas = renderCutoutCanvas(
          state.image,
          state.portraitMask,
          mode,
          getActiveBgColor(),
        );
        state.bgEnabled = true;
      }
      refreshAllImmediate();
    });
  });

  host.querySelectorAll<HTMLButtonElement>("[data-bg-swatch]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const hit = BG_SWATCHES.find((s) => s.id === btn.dataset.bgSwatch);
      if (!hit) return;
      state.bgColorOverride = hit.color;
      if (state.image && state.portraitMask) {
        state.cutoutCanvas = renderCutoutCanvas(
          state.image,
          state.portraitMask,
          state.bgFeather,
          getActiveBgColor(),
        );
      }
      state.bgEnabled = true;
      refreshAllImmediate();
    });
  });
}

function renderSpecDetails(): void {
  const host = document.getElementById("spec-details");
  if (!host) return;
  const spec = state.spec;
  const safeLayout = computePrintSheetLayout(spec, 6, 4, 300, "safe_bleed");
  const maxLayout = computePrintSheetLayout(spec, 6, 4, 300, "max_pack");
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
            <tr><th>Digital Pixel Size</th><td>${spec.digitalWidthPx} × ${spec.digitalHeightPx} px (300 DPI)</td></tr>
            <tr><th>Head Height (Crown–Chin)</th><td>${spec.headMinPct}% – ${spec.headMaxPct}% of frame</td></tr>
            <tr><th>Eye Line (from bottom)</th><td>${spec.eyeMinPct}% – ${spec.eyeMaxPct}% of frame</td></tr>
            <tr><th>Background</th><td><span class="swatch" style="background:${spec.bgColor};"></span> ${esc(spec.bgLabel)}</td></tr>
            <tr><th>File Size Target</th><td>${esc(sizeCapText)}</td></tr>
            <tr><th>4×6" Sheet Packing</th><td><strong>${safeLayout.count}× safe bleed</strong> · ${maxLayout.count}× max pack</td></tr>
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
  const safeLayout = computePrintSheetLayout(spec, 6, 4, 300, "safe_bleed");
  const maxLayout = computePrintSheetLayout(spec, 6, 4, 300, "max_pack");
  const activeLayout = state.packMode === "safe_bleed" ? safeLayout : maxLayout;
  const capLabel =
    spec.minKb && spec.maxKb
      ? `${spec.minKb}–${spec.maxKb} KB`
      : spec.maxKb
        ? `≤ ${spec.maxKb} KB`
        : "300 DPI";

  summaryHost.innerHTML = `
    <div class="stat-box"><small>Print</small><strong>${esc(spec.sizeLabel)}</strong></div>
    <div class="stat-box"><small>Digital</small><strong>${spec.digitalWidthPx}×${spec.digitalHeightPx}px</strong></div>
    <div class="stat-box"><small>4×6" Sheet</small><strong>${activeLayout.count}× (${state.packMode === "safe_bleed" ? "Safe" : "Max"})</strong></div>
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
      quality: state.quality,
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
          <p>Tap <strong>Take Photo (Camera)</strong> for live biometric framing, upload a selfie, or click <strong>Try Sample</strong>.</p>
        </div>
      </div>
    `;
  }

  const ready = Boolean(state.digitalBytes);
  exportHost.innerHTML = `
    <div class="pack-toggle-wrap">
      <span class="bg-label">4×6" Print Layout</span>
      <div class="seg-group">
        <button type="button" class="seg-btn${state.packMode === "safe_bleed" ? " active" : ""}" data-pack="safe_bleed">
          Safe Bleed (${safeLayout.count}×)
        </button>
        <button type="button" class="seg-btn${state.packMode === "max_pack" ? " active" : ""}" data-pack="max_pack">
          Max Pack (${maxLayout.count}×)
        </button>
      </div>
      <small class="pack-hint">
        ${
          state.packMode === "safe_bleed"
            ? "Safe Bleed leaves ≥ 0.2\" border so CVS/Walgreens/Costco borderless overscan won't clip your photo undersized."
            : "Max Pack fills edge-to-edge — print strictly at 100% scale / \"No Crop\" or edges may be trimmed."
        }
      </small>
    </div>

    <div class="export-status">
      ${
        ready
          ? `<strong>Ready locally (300 DPI JFIF):</strong> Digital <code>${state.digitalSizeKb.toFixed(0)} KB</code> · 4×6" sheet <code>${state.sheetCount}× photos</code>`
          : `Load or snap a photo to unlock instant local 300-DPI exports.`
      }
    </div>
    <div class="export-btns">
      <button type="button" class="btn btn-primary" id="dl-digital-btn"${ready ? "" : " disabled"}>
        Download Digital Photo (JPG · 300 DPI)
      </button>
      <button type="button" class="btn btn-dark" id="dl-sheet-btn"${ready ? "" : " disabled"}>
        Download 4×6" Print Sheet (${state.sheetCount}× Photos)
      </button>
    </div>
    ${
      state.sheetPreviewUrl
        ? `<div class="sheet-preview-wrap">
            <img src="${state.sheetPreviewUrl}" alt="4x6 printable passport sheet preview" class="sheet-preview-img" />
            <small>Prints for ~$0.19–$0.39 at CVS, Walgreens, Costco, or Lawson/7-Eleven in Japan (100% scale).</small>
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

  exportHost.querySelectorAll<HTMLButtonElement>("[data-pack]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.packMode = btn.dataset.pack as PrintPackMode;
      rebuildExports();
    });
  });
  exportHost.querySelector("#dl-digital-btn")?.addEventListener("click", () => {
    flushPendingExports();
    if (!state.digitalBytes) return;
    downloadJpegBytes(state.digitalBytes, `visaspec-${spec.slug}-digital.jpg`);
  });
  exportHost.querySelector("#dl-sheet-btn")?.addEventListener("click", () => {
    flushPendingExports();
    if (!state.sheetBytes) return;
    downloadJpegBytes(state.sheetBytes, `visaspec-${spec.slug}-4x6-${state.packMode}.jpg`);
  });
  exportHost.querySelector<HTMLInputElement>("#wm-toggle-input")?.addEventListener("change", (ev) => {
    state.watermarkPreview = (ev.target as HTMLInputElement).checked;
    refreshAllImmediate();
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
  const busyAny = state.aiBusy || state.bgBusy || state.autoFixBusy;
  const autoFixBtn = document.getElementById("auto-fix-btn") as HTMLButtonElement | null;
  if (autoFixBtn) {
    autoFixBtn.disabled = busyAny || !state.image;
    autoFixBtn.textContent = state.autoFixBusy ? "Auto-fixing…" : "1-Tap Auto-Fix (AI)";
  }
  const alignBtn = document.getElementById("ai-align-btn") as HTMLButtonElement | null;
  if (alignBtn) {
    alignBtn.disabled = busyAny || !state.image;
    alignBtn.textContent = state.aiBusy ? "Aligning…" : "Align Only";
  }
  const bgBtn = document.getElementById("ai-bg-btn") as HTMLButtonElement | null;
  if (bgBtn) {
    bgBtn.disabled = busyAny || !state.image;
    bgBtn.textContent = state.bgBusy ? "Removing BG…" : state.cutoutCanvas ? "Re-run BG" : "BG Only";
  }
}

function setStatusText(msg: string): void {
  state.aiStatus = msg;
  const el = document.getElementById("ai-status");
  if (el) el.textContent = msg;
}

async function runAutoAlign(internal = false): Promise<{ landmarks: FaceLandmarksSummary | null; error?: string }> {
  if (!state.image || (!internal && state.aiBusy)) return { landmarks: null };
  state.aiBusy = true;
  setStatusText("Loading MediaPipe FaceLandmarker locally (first run caches ~3.6 MB)…");
  syncActionButtons();

  const res = await detectFaceSummary(state.image);
  state.aiBusy = false;
  if (!res.landmarks) {
    state.landmarks = null;
    if (!internal) {
      setStatusText(
        res.error === "no_face"
          ? "No face detected — try a clearer, well-lit front-facing photo (or drag manually)."
          : `Face align error: ${res.error ?? "unknown error"} — use manual drag & zoom.`,
      );
      refreshAllImmediate();
    }
    syncActionButtons();
    return res;
  }

  state.landmarks = res.landmarks;
  const imgW = state.image.naturalWidth || state.image.width;
  const imgH = state.image.naturalHeight || state.image.height;
  state.crop = computeAutoCropFromLandmarks(res.landmarks, imgW, imgH, state.spec);
  syncSliders();
  if (!internal) {
    setStatusText("Face aligned! Fine-tune by dragging or adjusting sliders if needed.");
    refreshAllImmediate();
  }
  syncActionButtons();
  return res;
}

async function runRemoveBackground(internal = false): Promise<{ ok: boolean; error?: string }> {
  if (!state.image || (!internal && state.bgBusy)) return { ok: false };
  state.bgBusy = true;
  setStatusText("Running on-device MediaPipe Portrait Segmenter (first run caches model)…");
  syncActionButtons();

  const res = await segmentPortraitForeground(state.image, state.landmarks);
  state.bgBusy = false;
  if (!res.mask) {
    if (!internal) {
      setStatusText(
        res.error === "empty_mask"
          ? "No portrait detected for background removal. Original photo kept safely."
          : `Background removal error: ${res.error ?? "unknown error"} — original photo kept safely.`,
      );
    }
    syncActionButtons();
    return { ok: false, error: res.error };
  }

  state.portraitMask = res.mask;
  state.cutoutCanvas = renderCutoutCanvas(
    state.image,
    res.mask,
    state.bgFeather,
    getActiveBgColor(),
  );
  state.bgEnabled = true;
  if (!internal) {
    setStatusText(`Clean studio backdrop applied locally (${res.mask.modelName})!`);
    refreshAllImmediate();
  }
  syncActionButtons();
  return { ok: true };
}

async function runOneTapAutoFix(): Promise<void> {
  if (!state.image || state.autoFixBusy) return;
  state.autoFixBusy = true;
  syncActionButtons();

  const alignRes = await runAutoAlign(true);
  const bgRes = await runRemoveBackground(true);

  state.autoFixBusy = false;
  if (alignRes.landmarks && bgRes.ok) {
    setStatusText("All set! Face aligned & clean studio backdrop applied locally.");
  } else if (alignRes.landmarks) {
    setStatusText(
      `Face aligned! Background removal skipped (${bgRes.error ?? "unavailable"}) — ensure a plain wall.`,
    );
  } else if (bgRes.ok) {
    setStatusText(
      alignRes.error === "no_face"
        ? "Clean backdrop applied! No face landmarks found — drag & zoom into the oval."
        : "Clean backdrop applied! Drag & zoom to fit the biometric guide oval.",
    );
  } else if (alignRes.error === "no_face") {
    setStatusText("No face detected — try a clearer front-facing photo (or drag manually).");
  } else {
    const detail = alignRes.error || bgRes.error || "unknown error";
    setStatusText(`AI model error: ${detail} — use manual drag, zoom, and guides.`);
  }
  syncActionButtons();
  refreshAllImmediate();
}

function handleNewImage(img: HTMLImageElement, label: string): void {
  state.image = img;
  state.landmarks = null;
  state.portraitMask = null;
  state.cutoutCanvas = null;
  state.bgEnabled = false;
  state.crop = { ...DEFAULT_CROP };
  syncSliders();
  setStatusText(
    `Loaded ${label} (${img.naturalWidth || img.width}×${img.naturalHeight || img.height} px) locally. Tap 1-Tap Auto-Fix (AI) or drag to frame.`,
  );
  syncActionButtons();
  refreshAllImmediate();
}

/* ---------- Live Camera Capture Modal ---------- */
function stopCameraStream(): void {
  if (countdownHandle !== null) {
    window.clearInterval(countdownHandle);
    countdownHandle = null;
  }
  if (activeStream) {
    activeStream.getTracks().forEach((t) => t.stop());
    activeStream = null;
  }
  const video = document.getElementById("camera-video") as HTMLVideoElement | null;
  if (video) {
    video.srcObject = null;
  }
}

function closeCameraModal(): void {
  stopCameraStream();
  state.cameraOpen = false;
  const modal = document.getElementById("camera-modal");
  if (modal) modal.hidden = true;
}

function drawCameraGuideOverlay(): void {
  const guide = document.getElementById("camera-guide-canvas") as HTMLCanvasElement | null;
  if (!guide) return;
  const spec = state.spec;
  const aspect = spec.digitalHeightPx / spec.digitalWidthPx;
  const w = 360;
  const h = Math.round(w * aspect);
  guide.width = w;
  guide.height = h;
  const ctx = guide.getContext("2d")!;
  ctx.clearRect(0, 0, w, h);
  drawBiometricOverlay(ctx, w, h, spec);
}

async function startCameraStream(): Promise<void> {
  stopCameraStream();
  const statusEl = document.getElementById("camera-status");
  const video = document.getElementById("camera-video") as HTMLVideoElement | null;
  if (!video) return;

  if (!navigator.mediaDevices?.getUserMedia) {
    if (statusEl) {
      statusEl.textContent = "Live camera is not supported in this browser. Close and use Upload Photo.";
    }
    return;
  }

  try {
    if (statusEl) statusEl.textContent = "Opening camera locally (zero upload)…";
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: state.cameraFacing },
        width: { ideal: 1920 },
        height: { ideal: 1440 },
      },
      audio: false,
    });
    activeStream = stream;
    video.srcObject = stream;
    video.classList.toggle("mirrored", state.cameraFacing === "user");
    await video.play();
    drawCameraGuideOverlay();
    if (statusEl) statusEl.textContent = "Center your face inside the oval, look straight ahead, and tap Capture.";
  } catch {
    if (statusEl) {
      statusEl.textContent = "Camera permission denied or unavailable. Close and use Upload Photo instead.";
    }
  }
}

function captureCameraFrame(): void {
  const video = document.getElementById("camera-video") as HTMLVideoElement | null;
  if (!video || !(video.videoWidth > 0) || !(video.videoHeight > 0)) return;

  const snap = document.createElement("canvas");
  snap.width = video.videoWidth;
  snap.height = video.videoHeight;
  const ctx = snap.getContext("2d")!;
  if (state.cameraFacing === "user") {
    ctx.translate(snap.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, 0, 0, snap.width, snap.height);

  const img = new Image();
  img.onload = () => {
    closeCameraModal();
    handleNewImage(img, "Camera Capture");
  };
  img.src = snap.toDataURL("image/jpeg", 0.95);
}

function triggerCameraShutter(): void {
  if (countdownHandle !== null) return;
  const statusEl = document.getElementById("camera-status");
  if (state.cameraTimerSec === 0) {
    captureCameraFrame();
    return;
  }
  let left = state.cameraTimerSec;
  if (statusEl) statusEl.textContent = `Hold still… capturing in ${left}`;
  countdownHandle = window.setInterval(() => {
    left -= 1;
    if (left <= 0) {
      window.clearInterval(countdownHandle!);
      countdownHandle = null;
      captureCameraFrame();
    } else if (statusEl) {
      statusEl.textContent = `Hold still… capturing in ${left}`;
    }
  }, 1000);
}

function openCameraModal(): void {
  state.cameraOpen = true;
  const modal = document.getElementById("camera-modal");
  if (modal) modal.hidden = false;
  void startCameraStream();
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
          Take a guided live photo or upload a selfie — auto-align, clean the background, and export a <strong>300-DPI ${esc(state.spec.sizeLabel)}</strong> JPEG + <strong>4×6" print sheet</strong> locally.
        </p>
      </section>

      <section class="studio-grid">
        <div class="panel studio-left">
          <div class="upload-bar">
            <button type="button" class="btn btn-primary" id="open-camera-btn">Take Photo (Camera)</button>
            <label class="btn file-btn">
              Upload Photo
              <input id="file-input" type="file" accept="image/*" hidden />
            </label>
            <button type="button" class="btn btn-quiet-pill" id="sample-btn">Try Sample</button>
          </div>

          <div class="ai-bar">
            <button type="button" class="btn btn-teal btn-autofix" id="auto-fix-btn" disabled>1-Tap Auto-Fix (AI)</button>
            <button type="button" class="btn btn-quiet" id="ai-align-btn" disabled>Align Only</button>
            <button type="button" class="btn btn-quiet" id="ai-bg-btn" disabled>BG Only</button>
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

    <!-- Live Camera Viewfinder Modal -->
    <div id="camera-modal" class="camera-modal" hidden role="dialog" aria-modal="true" aria-label="Live camera viewfinder">
      <div class="camera-card">
        <div class="camera-head">
          <strong>Live Biometric Camera</strong>
          <button type="button" id="camera-close-btn" class="camera-close-btn" aria-label="Close camera">×</button>
        </div>
        <div class="camera-stage">
          <video id="camera-video" class="camera-video" playsinline muted></video>
          <canvas id="camera-guide-canvas" class="camera-guide-canvas"></canvas>
        </div>
        <p id="camera-status" class="camera-status">Opening camera… Face a bright window; plain crew-neck shirt works cleanest.</p>
        <div class="camera-actions">
          <button type="button" class="btn btn-quiet" id="camera-flip-btn">Flip</button>
          <button type="button" class="btn btn-quiet" id="camera-timer-btn">Timer: Off</button>
          <button type="button" class="btn btn-primary" id="camera-capture-btn">Capture Photo</button>
        </div>
      </div>
    </div>

    <footer class="container footer">
      <strong>VisaSpec</strong> — Privacy-first passport &amp; visa photo formatter. All capture, alignment, background removal, and 300-DPI JFIF encoding run 100% locally inside your browser. Double-check current embassy rules before submitting official applications.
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
    refreshAllImmediate();
  });

  // Camera modal buttons
  root.querySelector("#open-camera-btn")?.addEventListener("click", openCameraModal);
  root.querySelector("#camera-close-btn")?.addEventListener("click", closeCameraModal);
  root.querySelector("#camera-capture-btn")?.addEventListener("click", triggerCameraShutter);
  root.querySelector("#camera-flip-btn")?.addEventListener("click", () => {
    state.cameraFacing = state.cameraFacing === "user" ? "environment" : "user";
    void startCameraStream();
  });
  root.querySelector("#camera-timer-btn")?.addEventListener("click", (ev) => {
    state.cameraTimerSec = state.cameraTimerSec === 0 ? 3 : 0;
    (ev.currentTarget as HTMLButtonElement).textContent =
      state.cameraTimerSec === 0 ? "Timer: Off" : "Timer: 3s";
  });

  window.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && state.cameraOpen) {
      closeCameraModal();
    }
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
      setStatusText("Could not read that image file. Try a JPEG or PNG.");
    };
    img.src = objectUrl;
  });

  // Sample portrait
  root.querySelector("#sample-btn")?.addEventListener("click", async () => {
    const sample = await createSamplePortraitImage();
    handleNewImage(sample, "Sample Studio Portrait (use a real selfie to test AI accuracy)");
  });

  // AI buttons
  root.querySelector("#auto-fix-btn")?.addEventListener("click", () => {
    void runOneTapAutoFix();
  });
  root.querySelector("#ai-align-btn")?.addEventListener("click", () => {
    void runAutoAlign(false);
  });
  root.querySelector("#ai-bg-btn")?.addEventListener("click", () => {
    void runRemoveBackground(false);
  });

  // 60 FPS sliders with debounced export rebuild
  root.querySelector<HTMLInputElement>("#zoom-slider")?.addEventListener("input", (ev) => {
    state.crop.zoom = Number((ev.target as HTMLInputElement).value);
    syncSliders();
    renderPreviewOnly();
    scheduleExportRebuild(240);
  });
  root.querySelector<HTMLInputElement>("#rot-slider")?.addEventListener("input", (ev) => {
    state.crop.rotationDeg = Number((ev.target as HTMLInputElement).value);
    syncSliders();
    renderPreviewOnly();
    scheduleExportRebuild(240);
  });

  // Guides & Reset
  root.querySelector<HTMLInputElement>("#guides-toggle")?.addEventListener("change", (ev) => {
    state.showGuides = (ev.target as HTMLInputElement).checked;
    renderPreviewOnly();
  });
  root.querySelector("#reset-crop-btn")?.addEventListener("click", () => {
    state.crop = { ...DEFAULT_CROP };
    syncSliders();
    refreshAllImmediate();
  });

  // 60 FPS pointer drag-to-pan (touch + mouse) with debounced export rebuild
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
    renderPreviewOnly();
    scheduleExportRebuild(240);
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    scheduleExportRebuild(100);
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
}

function bootstrap(): void {
  const root = document.getElementById("app");
  if (!root) throw new Error("Missing #app container.");
  renderShell(root);
  renderSpecDetails();
  refreshAllImmediate();
}

bootstrap();
