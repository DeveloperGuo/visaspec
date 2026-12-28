export type CountryCode = "US" | "JP" | "EU" | "GB" | "CA" | "IN" | "CN" | "AU" | "DE";

const FLAG_BODIES: Record<CountryCode, string> = {
  US: `<rect width="24" height="16" fill="#fff"/>
    <path d="M0 0h24v1.85H0zm0 3.7h24v1.85H0zm0 3.7h24v1.85H0zm0 3.7h24v1.85H0zm0 3.7h24V16H0z" fill="#b22234"/>
    <rect width="10.4" height="9.25" fill="#3c3b6e"/>
    <g fill="#fff"><circle cx="2" cy="1.8" r=".6"/><circle cx="5.2" cy="1.8" r=".6"/><circle cx="8.4" cy="1.8" r=".6"/><circle cx="3.6" cy="3.6" r=".6"/><circle cx="6.8" cy="3.6" r=".6"/><circle cx="2" cy="5.4" r=".6"/><circle cx="5.2" cy="5.4" r=".6"/><circle cx="8.4" cy="5.4" r=".6"/><circle cx="3.6" cy="7.2" r=".6"/><circle cx="6.8" cy="7.2" r=".6"/></g>`,
  JP: `<rect width="24" height="16" fill="#fff"/>
    <circle cx="12" cy="8" r="4.6" fill="#bc002d"/>`,
  EU: `<rect width="24" height="16" fill="#003399"/>
    <g fill="#ffcc00"><circle cx="12" cy="3" r=".75"/><circle cx="14.5" cy="3.67" r=".75"/><circle cx="16.33" cy="5.5" r=".75"/><circle cx="17" cy="8" r=".75"/><circle cx="16.33" cy="10.5" r=".75"/><circle cx="14.5" cy="12.33" r=".75"/><circle cx="12" cy="13" r=".75"/><circle cx="9.5" cy="12.33" r=".75"/><circle cx="7.67" cy="10.5" r=".75"/><circle cx="7" cy="8" r=".75"/><circle cx="7.67" cy="5.5" r=".75"/><circle cx="9.5" cy="3.67" r=".75"/></g>`,
  GB: `<rect width="24" height="16" fill="#012169"/>
    <path d="M0 0l24 16M24 0L0 16" stroke="#fff" stroke-width="3.2"/>
    <path d="M0 0l24 16M24 0L0 16" stroke="#c8102e" stroke-width="1.6"/>
    <path d="M12 0v16M0 8h24" stroke="#fff" stroke-width="4.8"/>
    <path d="M12 0v16M0 8h24" stroke="#c8102e" stroke-width="2.8"/>`,
  CA: `<rect width="24" height="16" fill="#fff"/>
    <rect width="5.5" height="16" fill="#d80621"/>
    <rect x="18.5" width="5.5" height="16" fill="#d80621"/>
    <path d="M12 3.2l.95 2.4 1.65-.6-.5 2.1 1.7.2-.9 1.65.85 1.1-2.65-.15.2 2.4h-2.6l.2-2.4-2.65.15.85-1.1-.9-1.65 1.7-.2-.5-2.1 1.65.6z" fill="#d80621"/>`,
  IN: `<rect width="24" height="16" fill="#fff"/>
    <rect width="24" height="5.33" fill="#ff9933"/>
    <rect y="10.67" width="24" height="5.33" fill="#138808"/>
    <circle cx="12" cy="8" r="2.1" fill="none" stroke="#000080" stroke-width=".7"/>
    <circle cx="12" cy="8" r=".55" fill="#000080"/>`,
  CN: `<rect width="24" height="16" fill="#de2910"/>
    <g fill="#ffde00"><path d="M4.8 2.8l.7 2.15h2.25L5.92 6.28l.7 2.15L4.8 7.1 2.98 8.43l.7-2.15-1.83-1.33H4.1z"/><circle cx="9.6" cy="2.6" r=".6"/><circle cx="11.2" cy="4.2" r=".6"/><circle cx="11.1" cy="6.6" r=".6"/><circle cx="9.6" cy="8.2" r=".6"/></g>`,
  AU: `<rect width="24" height="16" fill="#00008b"/>
    <rect width="12" height="8" fill="#012169"/>
    <path d="M0 0l12 8M12 0L0 8" stroke="#fff" stroke-width="1.8"/>
    <path d="M0 0l12 8M12 0L0 8" stroke="#c8102e" stroke-width=".9"/>
    <path d="M6 0v8M0 4h12" stroke="#fff" stroke-width="2.5"/>
    <path d="M6 0v8M0 4h12" stroke="#c8102e" stroke-width="1.4"/>
    <g fill="#fff"><circle cx="6" cy="12" r="1.25"/><circle cx="17.8" cy="3.6" r=".75"/><circle cx="20.6" cy="6.4" r=".75"/><circle cx="17.8" cy="12.4" r=".8"/><circle cx="15.4" cy="7.2" r=".65"/><circle cx="19.1" cy="8.8" r=".48"/></g>`,
  DE: `<rect width="24" height="5.34" fill="#111111"/>
    <rect y="5.34" width="24" height="5.33" fill="#dd0000"/>
    <rect y="10.67" width="24" height="5.33" fill="#ffce00"/>`,
};

export function renderFlagSvg(code: CountryCode, size: "sm" | "lg" = "sm"): string {
  const body = FLAG_BODIES[code];
  const cls = size === "lg" ? "flag-svg flag-svg-lg" : "flag-svg";
  return `<svg class="${cls}" viewBox="0 0 24 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;
}
