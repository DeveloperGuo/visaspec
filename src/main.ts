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
import { runModnetMatting } from "./lib/hdMatting";
import {
  createSamplePortraitImage,
  drawBiometricOverlay,
  drawCroppedPhoto,
  encodeJpegWithinBounds,
  renderPrintSheetCanvas,
  renderSinglePhotoCanvas,
} from "./lib/exporter";
import { detectFaceSummary, detectLiveVideoFrame } from "./lib/faceAlign";
import { renderFlagSvg } from "./lib/flags";
import { downloadJpegBytes } from "./lib/jpegDpi";
import {
  computeAutoLightAdjustment,
  measureCanvasQuality,
  type PhotoQualityMetrics,
} from "./lib/quality";

const TIP_URL = (import.meta.env.VITE_TIP_URL as string | undefined)?.trim() || "";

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
  hdBusy: boolean;
  autoFixBusy: boolean;
  showGuides: boolean;
  compareOriginal: boolean;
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
  cameraAutoCapture: boolean;
  lastSavedFilename: string;
}

const ICONS = {
  brand: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="12" cy="10.5" r="2.6"/><path d="M7.5 17.5a4.5 4.5 0 0 1 9 0"/></svg>`,
  lock: `<svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`,
  camera: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>`,
  upload: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  drop: `<svg class="icon icon-lg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  sparkle: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3z"/></svg>`,
  download: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  printer: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>`,
};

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
  hdBusy: false,
  autoFixBusy: false,
  showGuides: true,
  compareOriginal: false,
  aiStatus: "",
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
  cameraAutoCapture: false,
  lastSavedFilename: "",
};

let exportTimer: number | null = null;
let activeStream: MediaStream | null = null;
let countdownHandle: number | null = null;
let cameraRafHandle: number | null = null;
let cameraLastDetectMs = 0;
let cameraDetectInFlight = false;
let cameraGreenSinceMs: number | null = null;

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
  if (state.compareOriginal && state.image) {
    return state.image;
  }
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

function syncStudioVisibility(): void {
  const hasImage = Boolean(state.image);
  const stage = document.getElementById("canvas-stage");
  const dropEmpty = document.getElementById("drop-empty");
  const previewCanvas = document.getElementById("preview-canvas");
  const aiBar = document.getElementById("ai-bar");
  const aiStatus = document.getElementById("ai-status");
  const studioControls = document.getElementById("studio-controls");
  const exportPanel = document.getElementById("export-box");
  const compareBtn = document.getElementById("compare-original-btn");
  const uploadLabel = document.getElementById("upload-btn-text");

  stage?.classList.toggle("empty-stage", !hasImage);
  if (dropEmpty) dropEmpty.hidden = hasImage;
  if (previewCanvas) previewCanvas.hidden = !hasImage;
  if (aiBar) aiBar.hidden = !hasImage;
  if (aiStatus) aiStatus.hidden = !state.aiStatus;
  if (studioControls) studioControls.hidden = !hasImage;
  if (exportPanel) exportPanel.hidden = !hasImage;
  if (compareBtn) compareBtn.hidden = !(state.bgEnabled && state.cutoutCanvas);
  if (uploadLabel) uploadLabel.textContent = hasImage ? "Replace Photo" : "Upload Photo";
}

/**
 * Fast <4ms preview redraw used during drag & slider input for 60 FPS mobile feel.
 */
function renderPreviewOnly(): void {
  syncStudioVisibility();
  const previewCanvas = document.getElementById("preview-canvas") as HTMLCanvasElement | null;
  if (!previewCanvas || !state.image) return;

  const source = getActiveSource();
  if (!source) return;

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

  const drawCrop = state.compareOriginal ? DEFAULT_CROP : state.crop;
  drawCroppedPhoto(ctx, source, cw, ch, drawCrop, bgColor);
  if (state.showGuides && !state.compareOriginal) {
    drawBiometricOverlay(ctx, cw, ch, spec);
  }
}

function rebuildExports(): void {
  if (exportTimer !== null) {
    window.clearTimeout(exportTimer);
    exportTimer = null;
  }
  const exportSource =
    state.bgEnabled && state.cutoutCanvas ? state.cutoutCanvas : state.image;
  const bgColor = getActiveBgColor();
  const spec = state.spec;
  const specWithBg: DocumentSpec = { ...spec, bgColor };

  if (exportSource) {
    const singleCanvas = renderSinglePhotoCanvas(exportSource, state.crop, specWithBg);
    const encoded = encodeJpegWithinBounds(singleCanvas, {
      minKb: spec.minKb,
      maxKb: spec.maxKb,
      dpi: 300,
    });
    state.digitalBytes = encoded.bytes;
    state.digitalSizeKb = encoded.sizeKb;
    state.quality = measureCanvasQuality(singleCanvas);

    const sheet = renderPrintSheetCanvas(exportSource, state.crop, specWithBg, {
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
  const hasMask = Boolean(state.cutoutCanvas);
  if (!hasMask) {
    host.hidden = true;
    return;
  }
  host.hidden = false;
  host.innerHTML = `
    <div class="bg-controls-head">
      <label class="guide-toggle">
        <input type="checkbox" id="bg-enable-toggle"${state.bgEnabled ? " checked" : ""} />
        <span>Clean studio background</span>
      </label>
      <button type="button" class="btn btn-quiet" id="hd-bg-btn"${state.hdBusy || state.bgBusy || state.aiBusy || state.autoFixBusy ? " disabled" : ""}>${state.hdBusy ? "Running HD…" : state.portraitMask?.modelName.startsWith("MODNet") ? "Re-run HD (512px)" : "HD Cutout (512px)"}</button>
    </div>
    <div class="bg-controls-row">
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
    </div>
  `;

  host.querySelector<HTMLInputElement>("#bg-enable-toggle")?.addEventListener("change", (ev) => {
    state.bgEnabled = (ev.target as HTMLInputElement).checked;
    refreshAllImmediate();
  });

  host.querySelector<HTMLButtonElement>("#hd-bg-btn")?.addEventListener("click", () => {
    void runHdBackground();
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
        <h2 class="heading-with-flag">${renderFlagSvg(spec.countryCode)} <span>${esc(spec.documentName)} Official Specs</span></h2>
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
      <div class="directory-head">
        <h3>All ${DOCUMENT_SPECS.length} Supported Passport &amp; Visa Formats</h3>
        <input id="country-filter" class="country-filter" type="search" placeholder="Filter country or doc…" aria-label="Filter supported countries and documents" />
      </div>
      <div class="country-links" id="country-links">
        ${DOCUMENT_SPECS.map(
          (s) =>
            `<a class="country-chip${s.id === spec.id ? " active" : ""}" data-search="${esc(`${s.country} ${s.documentName} ${s.shortLabel} ${s.sizeLabel}`.toLowerCase())}" href="${esc(getRelativeSpecHref(s.slug))}">${renderFlagSvg(s.countryCode)} <span>${esc(s.shortLabel)}</span></a>`,
        ).join("")}
      </div>
    </div>
  `;

  host.querySelector<HTMLInputElement>("#country-filter")?.addEventListener("input", (ev) => {
    const q = (ev.target as HTMLInputElement).value.trim().toLowerCase();
    host.querySelectorAll<HTMLAnchorElement>("#country-links .country-chip").forEach((chip) => {
      const hay = chip.dataset.search ?? "";
      chip.hidden = q.length > 0 && !hay.includes(q);
    });
  });
}

function renderComplianceAndExport(): void {
  const summaryHost = document.getElementById("spec-summary-strip");
  const titleHost = document.getElementById("right-panel-title");
  const bannerHost = document.getElementById("compliance-banner");
  const checksHost = document.getElementById("compliance-list");
  const exportHost = document.getElementById("export-box");
  if (!summaryHost || !titleHost || !bannerHost || !checksHost || !exportHost) return;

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
    <div class="stat-box"><small>Print Size</small><strong>${esc(spec.sizeLabel)}</strong></div>
    <div class="stat-box"><small>Digital</small><strong>${spec.digitalWidthPx}×${spec.digitalHeightPx}px</strong></div>
    <div class="stat-box"><small>4×6" Sheet</small><strong>${activeLayout.count}× (${state.packMode === "safe_bleed" ? "Safe" : "Max"})</strong></div>
    <div class="stat-box"><small>File Cap</small><strong>${esc(capLabel)}</strong></div>
  `;

  if (!state.image) {
    titleHost.textContent = "How It Works";
    bannerHost.hidden = true;
    checksHost.innerHTML = `
      <ol class="how-steps">
        <li class="how-step">
          <span class="how-num">1</span>
          <div>
            <strong>Upload or snap a portrait</strong>
            <span>Face a bright window evenly, neutral expression, no glasses. Runs strictly in your browser.</span>
          </div>
        </li>
        <li class="how-step">
          <span class="how-num">2</span>
          <div>
            <strong>Tap 1-Tap Auto-Fix (AI)</strong>
            <span>Straightens tilt, frames crown-to-chin, swaps messy walls for a clean studio backdrop, and verifies pose &amp; expression.</span>
          </div>
        </li>
        <li class="how-step">
          <span class="how-num">3</span>
          <div>
            <strong>Download digital &amp; 4×6" print</strong>
            <span>Exports an exact 300-DPI JPEG for portals plus a printable 4×6" sheet for ~$0.19–$0.39 at CVS, Walgreens, or Costco.</span>
          </div>
        </li>
      </ol>
    `;
    exportHost.hidden = true;
    exportHost.innerHTML = "";
    return;
  }

  titleHost.textContent = "Live Compliance Check";
  exportHost.hidden = false;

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

  const failCount = checks.filter((c) => c.status === "fail").length;
  const warnCount = checks.filter((c) => c.status === "warn").length;
  bannerHost.hidden = false;
  if (failCount > 0) {
    bannerHost.dataset.state = "fail";
    bannerHost.textContent = `${failCount} critical issue${failCount === 1 ? "" : "s"} to fix before exporting`;
  } else if (warnCount > 0) {
    bannerHost.dataset.state = "warn";
    bannerHost.textContent = `${warnCount} item${warnCount === 1 ? "" : "s"} to review · ${checks.length - warnCount}/${checks.length} passed`;
  } else {
    bannerHost.dataset.state = "pass";
    bannerHost.textContent = `All ${checks.length} checks passed — ready to export`;
  }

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
            ? "Safe Bleed leaves ≥ 0.2\" border so borderless kiosk printers won't trim your photo undersized."
            : "Max Pack fills the full sheet — print strictly at 100% scale / \"No Crop\"."
        }
      </small>
    </div>

    <div class="export-status">
      <strong>Ready (300 DPI):</strong> Digital <code>${state.digitalSizeKb.toFixed(0)} KB</code> · 4×6" sheet <code>${state.sheetCount}× photos</code>
    </div>
    <div class="export-btns">
      <button type="button" class="btn btn-primary" id="dl-digital-btn"${ready ? "" : " disabled"}>
        ${ICONS.download}
        <span>Download Digital Photo (JPG)</span>
      </button>
      <button type="button" class="btn btn-dark" id="dl-sheet-btn"${ready ? "" : " disabled"}>
        ${ICONS.printer}
        <span>Download 4×6" Print Sheet (${state.sheetCount}×)</span>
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
    <p class="privacy-note">
      ${ICONS.lock}
      <span><strong>100% free &amp; private</strong> — all AI processing happens locally on your device. Zero photo uploads.</span>
    </p>
    <div id="post-download-card" class="post-download-card"${state.lastSavedFilename ? "" : " hidden"}>
      <strong>Saved <code>${esc(state.lastSavedFilename)}</code></strong>
      <p>Print the 4×6" sheet at <strong>100% scale / No Crop</strong> (CVS, Walgreens, Costco, or konbini ~$0.25), or upload the digital JPG directly to your portal.</p>
      ${
        TIP_URL
          ? `<a class="btn btn-quiet tip-btn" href="${esc(TIP_URL)}" target="_blank" rel="noopener noreferrer">Saved ~$16 vs. a photo booth? Leave a $3 tip</a>`
          : ""
      }
    </div>
  `;

  exportHost.querySelectorAll<HTMLButtonElement>("[data-pack]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.packMode = btn.dataset.pack as PrintPackMode;
      rebuildExports();
    });
  });
  const handleDownload = (bytes: Uint8Array | null, filename: string) => {
    flushPendingExports();
    if (!bytes) return;
    downloadJpegBytes(bytes, filename);
    state.lastSavedFilename = filename;
    renderComplianceAndExport();
  };
  exportHost.querySelector("#dl-digital-btn")?.addEventListener("click", () => {
    handleDownload(state.digitalBytes, `visaspec-${spec.slug}-digital.jpg`);
  });
  exportHost.querySelector("#dl-sheet-btn")?.addEventListener("click", () => {
    handleDownload(state.sheetBytes, `visaspec-${spec.slug}-4x6-${state.packMode}.jpg`);
  });
}

function syncSliders(): void {
  const z = document.getElementById("zoom-slider") as HTMLInputElement | null;
  const r = document.getElementById("rot-slider") as HTMLInputElement | null;
  const e = document.getElementById("exp-slider") as HTMLInputElement | null;
  const w = document.getElementById("warm-slider") as HTMLInputElement | null;
  const zv = document.getElementById("zoom-val");
  const rv = document.getElementById("rot-val");
  const ev = document.getElementById("exp-val");
  const wv = document.getElementById("warm-val");
  const exp = state.crop.exposure ?? 0;
  const warm = state.crop.warmth ?? 0;
  if (z) z.value = String(state.crop.zoom);
  if (r) r.value = String(state.crop.rotationDeg);
  if (e) e.value = String(exp);
  if (w) w.value = String(warm);
  if (zv) zv.textContent = `${state.crop.zoom.toFixed(2)}×`;
  if (rv) rv.textContent = `${state.crop.rotationDeg.toFixed(1)}°`;
  if (ev) ev.textContent = `${exp > 0 ? "+" : ""}${exp}%`;
  if (wv) wv.textContent = `${warm > 0 ? "+" : ""}${warm}`;
}

function syncActionButtons(): void {
  const busyAny = state.aiBusy || state.bgBusy || state.hdBusy || state.autoFixBusy;
  const autoFixBtn = document.getElementById("auto-fix-btn") as HTMLButtonElement | null;
  if (autoFixBtn) {
    autoFixBtn.disabled = busyAny || !state.image;
    autoFixBtn.innerHTML = `${ICONS.sparkle}<span>${state.autoFixBusy ? "Auto-fixing…" : "1-Tap Auto-Fix (AI)"}</span>`;
  }
  const alignBtn = document.getElementById("ai-align-btn") as HTMLButtonElement | null;
  if (alignBtn) {
    alignBtn.disabled = busyAny || !state.image;
    alignBtn.textContent = state.aiBusy ? "Aligning…" : "Align";
  }
  const bgBtn = document.getElementById("ai-bg-btn") as HTMLButtonElement | null;
  if (bgBtn) {
    bgBtn.disabled = busyAny || !state.image;
    bgBtn.textContent = state.bgBusy ? "Removing…" : state.cutoutCanvas ? "Re-run BG" : "Remove BG";
  }
  const aiHdBtn = document.getElementById("ai-hd-bg-btn") as HTMLButtonElement | null;
  if (aiHdBtn) {
    aiHdBtn.disabled = busyAny || !state.image;
    aiHdBtn.textContent = state.hdBusy ? "HD…" : "HD BG";
  }
  const hdBtn = document.getElementById("hd-bg-btn") as HTMLButtonElement | null;
  if (hdBtn) {
    hdBtn.disabled = busyAny || !state.image;
    hdBtn.textContent = state.hdBusy
      ? "Running HD…"
      : state.portraitMask?.modelName.startsWith("MODNet")
        ? "Re-run HD (512px)"
        : "HD Cutout (512px)";
  }
}

function setStatusText(msg: string): void {
  state.aiStatus = msg;
  const el = document.getElementById("ai-status");
  if (el) {
    el.textContent = msg;
    el.hidden = !msg;
  }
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
  state.crop = {
    ...computeAutoCropFromLandmarks(res.landmarks, imgW, imgH, state.spec),
    exposure: state.crop.exposure ?? 0,
    warmth: state.crop.warmth ?? 0,
  };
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
  setStatusText("Running on-device Portrait Segmenter (first run caches model)…");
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
    setStatusText("Clean studio backdrop applied locally!");
    refreshAllImmediate();
  }
  syncActionButtons();
  return { ok: true };
}

async function runHdBackground(): Promise<{ ok: boolean; error?: string }> {
  if (!state.image || state.hdBusy) return { ok: false };
  state.hdBusy = true;
  setStatusText("Running HD Hair Cutout (MODNet 512px locally — first run loads ~6.3 MB model)…");
  syncActionButtons();

  const res = await runModnetMatting(state.image, state.landmarks);
  state.hdBusy = false;
  if (!res.mask) {
    setStatusText(
      res.error === "empty_mask"
        ? "MODNet returned an empty mask — previous cutout kept safely."
        : `HD cutout error: ${res.error ?? "unknown error"} — previous cutout kept safely.`,
    );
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
  setStatusText(`HD hair cutout applied locally (${res.mask.modelName})!`);
  refreshAllImmediate();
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
  state.compareOriginal = false;
  state.lastSavedFilename = "";
  state.crop = { ...DEFAULT_CROP };
  syncSliders();
  setStatusText(
    `Loaded ${label} (${img.naturalWidth || img.width}×${img.naturalHeight || img.height} px) locally. Tap 1-Tap Auto-Fix (AI) to align and clean the background.`,
  );
  syncActionButtons();
  refreshAllImmediate();
}

function isHeicFile(file: File): boolean {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return (
    name.endsWith(".heic") ||
    name.endsWith(".heif") ||
    type === "image/heic" ||
    type === "image/heif"
  );
}

async function loadImageFile(file: File): Promise<void> {
  const heic = isHeicFile(file);
  if (!heic && !file.type.startsWith("image/")) {
    setStatusText("Please select a JPEG, PNG, WebP, or HEIC image file.");
    return;
  }

  let blobToLoad: Blob = file;
  if (heic) {
    setStatusText(`Converting ${file.name} (HEIC → JPEG) locally in your browser…`);
    try {
      const mod = (await import("heic2any")) as {
        default?: (opts: { blob: Blob; toType: string; quality: number }) => Promise<Blob | Blob[]>;
      };
      const heic2any = mod.default;
      if (typeof heic2any !== "function") {
        throw new Error("HEIC converter unavailable.");
      }
      const converted = await heic2any({
        blob: file,
        toType: "image/jpeg",
        quality: 0.92,
      });
      blobToLoad = Array.isArray(converted) ? converted[0] : converted;
    } catch (err) {
      setStatusText(
        `Could not convert HEIC locally (${err instanceof Error ? err.message : "unknown error"}). Try exporting as JPEG first.`,
      );
      return;
    }
  }

  const objectUrl = URL.createObjectURL(blobToLoad);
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
}

/* ---------- Live Camera Capture Modal ---------- */
function stopCameraStream(): void {
  if (cameraRafHandle !== null) {
    window.cancelAnimationFrame(cameraRafHandle);
    cameraRafHandle = null;
  }
  cameraGreenSinceMs = null;
  cameraLastDetectMs = 0;
  cameraDetectInFlight = false;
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

function drawCameraGuideOverlay(ovalColor?: string): void {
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
  drawBiometricOverlay(ctx, w, h, spec, { ovalColor });
}

function runCameraCoachingLoop(): void {
  const step = (now: number) => {
    if (!activeStream || !state.cameraOpen) return;
    const video = document.getElementById("camera-video") as HTMLVideoElement | null;
    const statusEl = document.getElementById("camera-status");
    if (video && video.readyState >= 2 && !cameraDetectInFlight && now - cameraLastDetectMs >= 165) {
      cameraLastDetectMs = now;
      cameraDetectInFlight = true;
      void detectLiveVideoFrame(video, now)
        .then((res) => {
          if (!activeStream || !state.cameraOpen) return;
          const lm = res.landmarks;
          if (!lm) {
            cameraGreenSinceMs = null;
            drawCameraGuideOverlay("#f59e0b");
            if (statusEl && countdownHandle === null) {
              statusEl.textContent = "Center your face inside the oval";
            }
            return;
          }
          const spec = state.spec;
          const fToC = Math.max(0.05, lm.chin.y - lm.forehead.y);
          const headPct = Math.min(1, fToC * 1.48) * 100;
          const cx = (lm.leftEye.x + lm.rightEye.x) / 2;
          const rollDeg = Math.abs(
            (Math.atan2(lm.rightEye.y - lm.leftEye.y, lm.rightEye.x - lm.leftEye.x) * 180) / Math.PI,
          );
          const yawAbs = Math.abs(lm.pose?.yawDeg ?? 0);
          const neutral =
            (lm.expression?.smileScore ?? 0) < 0.35 &&
            (lm.expression?.jawOpenScore ?? 0) < 0.22 &&
            (lm.expression?.eyeBlinkScore ?? 0) < 0.45;

          let cue = "Perfect — hold still…";
          let compliant = false;
          if (headPct < spec.headMinPct - 4) {
            cue = "Move closer";
          } else if (headPct > spec.headMaxPct + 4) {
            cue = "Step back";
          } else if (Math.abs(cx - 0.5) > 0.08) {
            cue = "Center your face";
          } else if (rollDeg > 4.5) {
            cue = "Level your head";
          } else if (yawAbs > 10) {
            cue = "Look straight ahead";
          } else if (!neutral) {
            cue = "Relax expression, keep eyes open";
          } else {
            compliant = true;
          }

          drawCameraGuideOverlay(compliant ? "#10b981" : "#f59e0b");
          if (statusEl && countdownHandle === null) {
            statusEl.textContent = cue;
          }

          if (compliant) {
            if (cameraGreenSinceMs === null) {
              cameraGreenSinceMs = performance.now();
            } else if (
              state.cameraAutoCapture &&
              countdownHandle === null &&
              performance.now() - cameraGreenSinceMs >= 800
            ) {
              cameraGreenSinceMs = null;
              captureCameraFrame();
            }
          } else {
            cameraGreenSinceMs = null;
          }
        })
        .finally(() => {
          cameraDetectInFlight = false;
        });
    }
    cameraRafHandle = window.requestAnimationFrame(step);
  };
  cameraRafHandle = window.requestAnimationFrame(step);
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
    drawCameraGuideOverlay("#f59e0b");
    if (statusEl) {
      statusEl.textContent = "Center your face inside the oval, look straight ahead, and tap Capture.";
    }
    runCameraCoachingLoop();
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
        <div class="brand-group">
          <a class="brand" href="${SSG_SLUG ? "../" : "./"}">
            <span class="brand-mark">${ICONS.brand}</span>
            <span>VisaSpec</span>
          </a>
          <span class="privacy-badge">${ICONS.lock}<span>On-Device · Zero Upload</span></span>
        </div>
        <select id="spec-select" class="spec-select" aria-label="Choose document specification">
          ${DOCUMENT_SPECS.map(
            (s) =>
              `<option value="${esc(s.id)}"${s.id === state.spec.id ? " selected" : ""}>${esc(s.shortLabel)}</option>`,
          ).join("")}
        </select>
      </div>
    </header>

    <main class="container">
      <section class="hero">
        <h1 id="page-heading" class="hero-heading">${renderFlagSvg(state.spec.countryCode, "lg")} <span>${esc(state.spec.documentName)} Formatter</span></h1>
        <p class="hero-sub">
          Free, private passport &amp; visa photos that never leave your device. Auto-align, remove messy backgrounds, check compliance, and export a <strong>300-DPI ${esc(state.spec.sizeLabel)}</strong> JPEG + <strong>4×6" print sheet</strong>.
        </p>
      </section>

      <section class="studio-grid">
        <div class="studio-left-col">
        <div class="panel studio-left">
          <div class="upload-bar">
            <label class="btn btn-primary file-btn">
              ${ICONS.upload}
              <span id="upload-btn-text">Upload Photo</span>
              <input id="file-input" type="file" accept="image/*,.heic,.heif" hidden />
            </label>
            <button type="button" class="btn" id="open-camera-btn">
              ${ICONS.camera}
              <span>Take Photo</span>
            </button>
          </div>

          <div class="ai-bar" id="ai-bar" hidden>
            <button type="button" class="btn btn-teal btn-autofix" id="auto-fix-btn" disabled>
              ${ICONS.sparkle}
              <span>1-Tap Auto-Fix (AI)</span>
            </button>
            <button type="button" class="btn btn-quiet" id="ai-align-btn" disabled>Align</button>
            <button type="button" class="btn btn-quiet" id="ai-bg-btn" disabled>Remove BG</button>
            <button type="button" class="btn btn-quiet" id="ai-hd-bg-btn" disabled title="Higher-detail 512px MODNet hair matting (runs locally)">HD BG</button>
          </div>

          <p id="ai-status" class="ai-status" hidden></p>

          <div id="canvas-stage" class="canvas-stage empty-stage">
            <div id="drop-empty" class="drop-empty">
              <span class="drop-icon-circle">${ICONS.drop}</span>
              <strong>Drop your selfie here</strong>
              <p>Or tap Upload Photo / Take Photo above. Processed 100% locally in your browser.</p>
              <button type="button" class="btn-link" id="sample-btn">Try sample portrait</button>
              <div class="drop-tips">
                <span class="drop-tip-pill">Face a window</span>
                <span class="drop-tip-pill">Neutral expression</span>
                <span class="drop-tip-pill">No glasses</span>
              </div>
            </div>
            <canvas id="preview-canvas" class="preview-canvas" hidden></canvas>
          </div>

          <div id="studio-controls" class="studio-controls" hidden>
            <div id="bg-controls" class="bg-controls" hidden></div>

            <div class="tune-section">
              <div class="tune-head">
                <span class="bg-label">Fine-Tune Framing &amp; Light</span>
                <div class="tune-head-actions">
                  <button type="button" class="btn btn-quiet" id="auto-light-btn">Auto-Light</button>
                  <button type="button" class="btn btn-quiet" id="reset-crop-btn">Reset</button>
                </div>
              </div>
              <div class="controls-grid">
                <label class="slider-row">
                  <span class="slider-row-top"><span>Zoom</span><strong id="zoom-val">1.00×</strong></span>
                  <input id="zoom-slider" type="range" min="0.8" max="3" step="0.01" value="1" />
                </label>
                <label class="slider-row">
                  <span class="slider-row-top"><span>Straighten</span><strong id="rot-val">0.0°</strong></span>
                  <input id="rot-slider" type="range" min="-15" max="15" step="0.5" value="0" />
                </label>
                <label class="slider-row">
                  <span class="slider-row-top"><span>Exposure</span><strong id="exp-val">0%</strong></span>
                  <input id="exp-slider" type="range" min="-15" max="25" step="1" value="0" />
                </label>
                <label class="slider-row">
                  <span class="slider-row-top"><span>Warmth</span><strong id="warm-val">0</strong></span>
                  <input id="warm-slider" type="range" min="-15" max="20" step="1" value="0" />
                </label>
              </div>
            </div>

            <div class="stage-footer">
              <label class="guide-toggle">
                <input id="guides-toggle" type="checkbox" checked />
                <span>Show biometric guide oval</span>
              </label>
              <button type="button" class="btn btn-quiet compare-btn" id="compare-original-btn" hidden>
                Hold to Compare
              </button>
            </div>
          </div>
        </div>
        <div class="panel export-panel" id="export-box" hidden></div>
        </div>

        <div class="studio-right">
          <div class="panel">
            <div id="spec-summary-strip" class="summary-strip"></div>
            <h2 class="panel-title" id="right-panel-title">How It Works</h2>
            <div id="compliance-banner" class="compliance-banner" hidden></div>
            <div id="compliance-list" class="compliance-list"></div>
          </div>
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
          <button type="button" class="btn btn-quiet" id="camera-auto-btn">Auto-Snap: Off</button>
          <button type="button" class="btn btn-primary" id="camera-capture-btn">Capture Photo</button>
        </div>
      </div>
    </div>

    <footer class="container footer">
      <strong>VisaSpec</strong> — Privacy-first passport &amp; visa photo formatter. All capture, alignment, background removal, and 300-DPI encoding run 100% locally inside your browser. Double-check current embassy rules before submitting official applications.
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
    if (h1) h1.innerHTML = `${renderFlagSvg(next.countryCode, "lg")} <span>${esc(next.documentName)} Formatter</span>`;
    if (state.landmarks && state.image) {
      state.crop = {
        ...computeAutoCropFromLandmarks(
          state.landmarks,
          state.image.naturalWidth || state.image.width,
          state.image.naturalHeight || state.image.height,
          next,
        ),
        exposure: state.crop.exposure ?? 0,
        warmth: state.crop.warmth ?? 0,
      };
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
  root.querySelector("#camera-auto-btn")?.addEventListener("click", (ev) => {
    state.cameraAutoCapture = !state.cameraAutoCapture;
    cameraGreenSinceMs = null;
    const btn = ev.currentTarget as HTMLButtonElement;
    btn.textContent = state.cameraAutoCapture ? "Auto-Snap: On" : "Auto-Snap: Off";
    btn.classList.toggle("active", state.cameraAutoCapture);
  });

  window.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && state.cameraOpen) {
      closeCameraModal();
    }
  });

  // File upload + drag-and-drop stage
  const fileInput = root.querySelector<HTMLInputElement>("#file-input")!;
  fileInput.addEventListener("change", (ev) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (file) void loadImageFile(file);
  });

  const stage = root.querySelector<HTMLDivElement>("#canvas-stage")!;
  stage.addEventListener("click", (ev) => {
    if (state.image) return;
    if ((ev.target as HTMLElement).closest("#sample-btn")) return;
    fileInput.click();
  });
  stage.addEventListener("dragover", (ev) => {
    ev.preventDefault();
    stage.classList.add("drag-over");
  });
  stage.addEventListener("dragleave", () => {
    stage.classList.remove("drag-over");
  });
  stage.addEventListener("drop", (ev) => {
    ev.preventDefault();
    stage.classList.remove("drag-over");
    const file = ev.dataTransfer?.files?.[0];
    if (file) void loadImageFile(file);
  });

  // Sample portrait
  root.querySelector("#sample-btn")?.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    const sample = await createSamplePortraitImage();
    handleNewImage(sample, "Sample portrait");
    setStatusText("Sample portrait loaded — run 1-Tap Auto-Fix or upload your own photo.");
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
  root.querySelector("#ai-hd-bg-btn")?.addEventListener("click", () => {
    void runHdBackground();
  });

  // Hold to compare original
  const compareBtn = root.querySelector<HTMLButtonElement>("#compare-original-btn")!;
  const startCompare = () => {
    if (!state.cutoutCanvas) return;
    state.compareOriginal = true;
    compareBtn.classList.add("comparing");
    renderPreviewOnly();
  };
  const stopCompare = () => {
    if (!state.compareOriginal) return;
    state.compareOriginal = false;
    compareBtn.classList.remove("comparing");
    renderPreviewOnly();
  };
  compareBtn.addEventListener("pointerdown", startCompare);
  compareBtn.addEventListener("pointerup", stopCompare);
  compareBtn.addEventListener("pointerleave", stopCompare);
  compareBtn.addEventListener("pointercancel", stopCompare);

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
  root.querySelector<HTMLInputElement>("#exp-slider")?.addEventListener("input", (ev) => {
    state.crop.exposure = Number((ev.target as HTMLInputElement).value);
    syncSliders();
    renderPreviewOnly();
    scheduleExportRebuild(240);
  });
  root.querySelector<HTMLInputElement>("#warm-slider")?.addEventListener("input", (ev) => {
    state.crop.warmth = Number((ev.target as HTMLInputElement).value);
    syncSliders();
    renderPreviewOnly();
    scheduleExportRebuild(240);
  });

  // Guides & Reset
  root.querySelector<HTMLInputElement>("#guides-toggle")?.addEventListener("change", (ev) => {
    state.showGuides = (ev.target as HTMLInputElement).checked;
    renderPreviewOnly();
  });
  root.querySelector("#auto-light-btn")?.addEventListener("click", () => {
    if (!state.image) return;
    const src = state.bgEnabled && state.cutoutCanvas ? state.cutoutCanvas : state.image;
    const specWithBg: DocumentSpec = { ...state.spec, bgColor: getActiveBgColor() };
    const neutralCanvas = renderSinglePhotoCanvas(
      src,
      { ...state.crop, exposure: 0, warmth: 0 },
      specWithBg,
    );
    const baseMetrics = measureCanvasQuality(neutralCanvas) ?? state.quality;
    if (!baseMetrics) return;
    const adj = computeAutoLightAdjustment(baseMetrics);
    state.crop.exposure = adj.exposure;
    state.crop.warmth = adj.warmth;
    syncSliders();
    setStatusText(
      `Auto-balanced light (exposure ${adj.exposure > 0 ? "+" : ""}${adj.exposure}%, warmth ${adj.warmth > 0 ? "+" : ""}${adj.warmth}).`,
    );
    refreshAllImmediate();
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
    if (!state.image || state.compareOriginal) return;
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
