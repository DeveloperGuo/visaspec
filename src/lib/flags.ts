export type CountryCode =
  | "US"
  | "JP"
  | "EU"
  | "GB"
  | "CA"
  | "IN"
  | "CN"
  | "AU"
  | "DE"
  | "KR"
  | "TW"
  | "SG"
  | "VN"
  | "TH"
  | "MY"
  | "PH"
  | "HK"
  | "NZ"
  | "ID"
  | "AE"
  | "FR"
  | "IT"
  | "ES"
  | "CH"
  | "NL"
  | "IE"
  | "BR"
  | "MX";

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
  KR: `<rect width="24" height="16" fill="#fff"/>
    <path d="M12 4.4a3.6 3.6 0 0 1 0 7.2 1.8 1.8 0 0 1 0-3.6 1.8 1.8 0 0 0 0-3.6z" fill="#cd2e3a"/>
    <path d="M12 4.4a3.6 3.6 0 0 0 0 7.2 1.8 1.8 0 0 0 0-3.6 1.8 1.8 0 0 1 0-3.6z" fill="#0047a0"/>
    <g stroke="#111" stroke-width=".9"><path d="M4.2 3.3l2.2-1.4M4.8 4.2l2.2-1.4M5.4 5.1l2.2-1.4"/><path d="M16.4 13.7l2.2-1.4M17 12.8l2.2-1.4M17.6 11.9l2.2-1.4"/></g>
    <g stroke="#111" stroke-width=".9"><path d="M16.4 2.3l2.2 1.4M17 3.2l2.2 1.4M4.2 12.7l2.2 1.4M4.8 11.8l2.2 1.4"/></g>`,
  TW: `<rect width="24" height="16" fill="#fe0000"/>
    <rect width="12" height="8" fill="#000095"/>
    <circle cx="6" cy="4" r="1.9" fill="#fff"/>
    <circle cx="6" cy="4" r="1.2" fill="#000095"/>
    <circle cx="6" cy="4" r=".9" fill="#fff"/>`,
  SG: `<rect width="24" height="8" fill="#ef3340"/>
    <rect y="8" width="24" height="8" fill="#fff"/>
    <circle cx="5.2" cy="4" r="2.6" fill="#fff"/>
    <circle cx="6.2" cy="4" r="2.2" fill="#ef3340"/>
    <g fill="#fff"><circle cx="7.4" cy="2.6" r=".42"/><circle cx="8.6" cy="3.5" r=".42"/><circle cx="8.1" cy="4.9" r=".42"/><circle cx="6.7" cy="4.9" r=".42"/><circle cx="6.2" cy="3.5" r=".42"/></g>`,
  VN: `<rect width="24" height="16" fill="#da251d"/>
    <polygon points="12,3.4 13.2,7.1 17.1,7.1 13.9,9.4 15.1,13.1 12,10.8 8.9,13.1 10.1,9.4 6.9,7.1 10.8,7.1" fill="#ffff00"/>`,
  TH: `<rect width="24" height="16" fill="#a51931"/>
    <rect y="2.67" width="24" height="10.66" fill="#f4f5f8"/>
    <rect y="5.33" width="24" height="5.34" fill="#2d2a4a"/>`,
  MY: `<rect width="24" height="16" fill="#fff"/>
    <path d="M0 0h24v1.78H0zm0 3.56h24v1.78H0zm0 3.55h24v1.78H0zm0 3.56h24v1.78H0zm0 3.55h24V16H0z" fill="#cc0001"/>
    <rect width="12" height="8.89" fill="#010066"/>
    <circle cx="4.8" cy="4.45" r="2.6" fill="#ffcc00"/>
    <circle cx="5.7" cy="4.45" r="2.1" fill="#010066"/>
    <circle cx="7.9" cy="4.45" r="1.25" fill="#ffcc00"/>`,
  PH: `<rect width="24" height="8" fill="#0038a8"/>
    <rect y="8" width="24" height="8" fill="#ce1126"/>
    <polygon points="0,0 10.5,8 0,16" fill="#fff"/>
    <circle cx="3.7" cy="8" r="1.5" fill="#fcd116"/>
    <g fill="#fcd116"><circle cx="1.6" cy="2.6" r=".5"/><circle cx="1.6" cy="13.4" r=".5"/><circle cx="8" cy="8" r=".5"/></g>`,
  HK: `<rect width="24" height="16" fill="#de2910"/>
    <g fill="#fff" transform="translate(12 8)">
      <circle cy="-2.8" r="1.4"/><circle cx="2.66" cy="-.87" r="1.4"/><circle cx="1.65" cy="2.26" r="1.4"/><circle cx="-1.65" cy="2.26" r="1.4"/><circle cx="-2.66" cy="-.87" r="1.4"/>
    </g>
    <circle cx="12" cy="8" r=".9" fill="#de2910"/>`,
  NZ: `<rect width="24" height="16" fill="#00247d"/>
    <rect width="12" height="8" fill="#012169"/>
    <path d="M0 0l12 8M12 0L0 8" stroke="#fff" stroke-width="1.8"/>
    <path d="M0 0l12 8M12 0L0 8" stroke="#cc142b" stroke-width=".9"/>
    <path d="M6 0v8M0 4h12" stroke="#fff" stroke-width="2.5"/>
    <path d="M6 0v8M0 4h12" stroke="#cc142b" stroke-width="1.4"/>
    <g fill="#cc142b" stroke="#fff" stroke-width=".45"><circle cx="18" cy="3.5" r=".95"/><circle cx="20.6" cy="6.6" r=".85"/><circle cx="18" cy="12.2" r="1.05"/><circle cx="15.4" cy="7.2" r=".8"/></g>`,
  ID: `<rect width="24" height="8" fill="#ce1126"/>
    <rect y="8" width="24" height="8" fill="#fff"/>`,
  AE: `<rect width="24" height="5.34" fill="#00732f"/>
    <rect y="5.34" width="24" height="5.33" fill="#fff"/>
    <rect y="10.67" width="24" height="5.33" fill="#000"/>
    <rect width="6.2" height="16" fill="#ff0000"/>`,
  FR: `<rect width="8" height="16" fill="#002395"/>
    <rect x="8" width="8" height="16" fill="#fff"/>
    <rect x="16" width="8" height="16" fill="#ed2939"/>`,
  IT: `<rect width="8" height="16" fill="#009246"/>
    <rect x="8" width="8" height="16" fill="#fff"/>
    <rect x="16" width="8" height="16" fill="#ce2b37"/>`,
  ES: `<rect width="24" height="16" fill="#c60b1e"/>
    <rect y="4" width="24" height="8" fill="#ffc400"/>
    <rect x="4.5" y="6.2" width="2.8" height="3.6" rx=".7" fill="#c60b1e"/>`,
  CH: `<rect width="24" height="16" fill="#d52b1e"/>
    <rect x="10.4" y="3.2" width="3.2" height="9.6" fill="#fff"/>
    <rect x="7.2" y="6.4" width="9.6" height="3.2" fill="#fff"/>`,
  NL: `<rect width="24" height="5.34" fill="#ae1c28"/>
    <rect y="5.34" width="24" height="5.33" fill="#fff"/>
    <rect y="10.67" width="24" height="5.33" fill="#21468b"/>`,
  IE: `<rect width="8" height="16" fill="#169b62"/>
    <rect x="8" width="8" height="16" fill="#fff"/>
    <rect x="16" width="8" height="16" fill="#ff883e"/>`,
  BR: `<rect width="24" height="16" fill="#009c3b"/>
    <polygon points="12,2.2 21.4,8 12,13.8 2.6,8" fill="#ffdf00"/>
    <circle cx="12" cy="8" r="3.4" fill="#002776"/>
    <path d="M8.8 7.5a7.5 7.5 0 0 1 6.4 1.2" fill="none" stroke="#fff" stroke-width=".8"/>`,
  MX: `<rect width="8" height="16" fill="#006847"/>
    <rect x="8" width="8" height="16" fill="#fff"/>
    <rect x="16" width="8" height="16" fill="#ce1126"/>
    <circle cx="12" cy="8" r="1.8" fill="#8b5a2b"/>`,
};

export function renderFlagSvg(code: CountryCode, size: "sm" | "lg" = "sm"): string {
  const body = FLAG_BODIES[code];
  const cls = size === "lg" ? "flag-svg flag-svg-lg" : "flag-svg";
  return `<svg class="${cls}" viewBox="0 0 24 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;
}
