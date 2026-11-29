// Branded preloader markup. Pure markup (no hooks) so it paints with the very first HTML, before any script runs.
// Lifecycle (minimum display time, once per session, exit) lives in RouteTransitions; styles live in globals.css.
// The logo sits in the middle of two rings of medical icons that orbit at different speeds; every icon is counter-rotated
// so it stays upright. An ECG line draws under the logo and a thin bar fills while the minimum display time runs.

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const ICONS = {
  stethoscope: (
    <g {...stroke}>
      <path d="M6 3v6a4 4 0 0 0 8 0V3" />
      <path d="M10 13v2a5 5 0 0 0 10 0v-2" />
      <circle cx="20" cy="11" r="2" />
    </g>
  ),
  pill: (
    <g {...stroke} transform="rotate(-45 12 12)">
      <rect x="3" y="8" width="18" height="8" rx="4" />
      <path d="M12 8v8" />
    </g>
  ),
  shield: (
    <g {...stroke}>
      <path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z" />
      <path d="M12 9v6M9 12h6" />
    </g>
  ),
  dna: (
    <g {...stroke}>
      <path d="M7 3c0 6 10 6 10 12s-10 6-10 6" />
      <path d="M17 3c0 6-10 6-10 12s10 6 10 6" />
      <path d="M8.6 7h6.8M8.6 17h6.8M7.8 12h8.4" />
    </g>
  ),
  cross: (
    <g {...stroke}>
      <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z" />
    </g>
  ),
  pulse: (
    <g {...stroke}>
      <path d="M2 12h5l2-5 4 10 2-5h7" />
    </g>
  ),
  syringe: (
    <g {...stroke}>
      <path d="M15 4l5 5M17.5 6.5L8 16l-2.5.5.5-2.5 9.5-9.5" />
      <path d="M3 21l3-3M12 9l3 3M9.5 11.5l3 3" />
    </g>
  ),
  heart: (
    <g {...stroke}>
      <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
    </g>
  ),
} as const;

type IconName = keyof typeof ICONS;

const OUTER: IconName[] = ["stethoscope", "pill", "shield", "dna", "syringe", "heart"];
const INNER: IconName[] = ["cross", "pulse", "heart", "pill"];

function Ring({ icons, className }: { icons: IconName[]; className: string }) {
  return (
    <div className={`pl-ring ${className}`}>
      {icons.map((name, i) => (
        <span key={name} className="pl-slot" style={{ ["--a" as string]: `${(360 / icons.length) * i}deg` }}>
          <svg className="pl-icon" viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true">
            {ICONS[name]}
          </svg>
        </span>
      ))}
    </div>
  );
}

export function Preloader() {
  return (
    <div className="site-preloader" role="status" aria-live="polite">
      <span className="visually-hidden">Loading</span>
      <span className="pl-particles" aria-hidden="true">
        {Array.from({ length: 16 }, (_, i) => (
          <i key={i} style={{ ["--i" as string]: i }} />
        ))}
      </span>
      <div className="site-preloader-inner" aria-hidden="true">
        <div className="pl-stage">
          <span className="pl-halo" />
          <span className="pl-wave" />
          <span className="pl-wave pl-wave-2" />
          <Ring icons={OUTER} className="pl-ring-outer" />
          <Ring icons={INNER} className="pl-ring-inner" />
          <span className="site-preloader-logo">
            <img src="/brand/health-arabia-logo.png" alt="" width={272} height={48} />
          </span>
        </div>
        <svg className="pl-ecg" viewBox="0 0 240 40" width="240" height="40" aria-hidden="true">
          <path className="pl-ecg-base" d="M0 20h70l8-12 10 26 10-34 10 28 8-8h118" />
          <path className="pl-ecg-line" d="M0 20h70l8-12 10 26 10-34 10 28 8-8h118" pathLength={1} />
        </svg>
        <span className="site-preloader-bar" />
      </div>
    </div>
  );
}

// Navigation progress bar shown between pages when a navigation is slow (see RouteTransitions and globals.css).
// Decorative only: it never covers the page, takes clicks or takes focus.
export function RouteVeil() {
  return (
    <div className="route-veil" aria-hidden="true">
      <span className="route-veil-bar" />
    </div>
  );
}

// Runs before the first paint (the preloader markup follows it, so __plStart is when the logo first shows): later visits in the same session skip the preloader; `?preloader=1` always shows it.
// The "seen" flag is written by RouteTransitions when the preloader lifts (key "ha-preloader-seen" in sessionStorage).
// Before this check existed, every full page load (refresh, typed URL, login redirect) showed the preloader again.
export const PRELOADER_GATE_SCRIPT =
  'window.__plStart=performance.now();try{var d=document.documentElement,q=location.search;if(/[?&]preloader=0/.test(q)||(!/[?&]preloader=1/.test(q)&&sessionStorage.getItem("ha-preloader-seen"))){d.setAttribute("data-preloader","skip")}}catch(e){}';
