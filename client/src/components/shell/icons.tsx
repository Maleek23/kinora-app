/** Tab and action icons from the Darkroom prototype (docs/design/prototype). 24px grid, 1.7 stroke. */
const base = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

export const IconHome = () => (
  <svg {...base}><path d="M4 11 12 4.5 20 11v8.5a.5.5 0 0 1-.5.5H15v-5.5H9V20H4.5a.5.5 0 0 1-.5-.5z" /></svg>
);

/** Looks: a contact sheet of frames. */
export const IconLooks = () => (
  <svg {...base}>
    <rect x="4" y="4" width="7" height="9" rx="1.5" />
    <rect x="13" y="4" width="7" height="6" rx="1.5" />
    <rect x="4" y="15" width="7" height="5" rx="1.5" />
    <rect x="13" y="12" width="7" height="8" rx="1.5" />
  </svg>
);

/** Create: an aperture ring with a plus. */
export const IconCreate = () => (
  <svg {...base}>
    <circle cx="12" cy="12" r="8.7" />
    <path d="M12 8.2v7.6M8.2 12h7.6" strokeWidth={2.3} />
    <path d="M12 3.3l1.5 2.4M20.3 9.2l-2.7.7M18.3 18.2l-2-1.9M8.6 20.5l.8-2.8M3.5 13.8l2.8-.7M5.9 5.3l1.9 2.1" opacity={0.75} />
  </svg>
);

export const IconLibrary = () => (
  <svg {...base}>
    <rect x="4" y="7" width="16" height="13" rx="2" />
    <path d="M7 4.5h10M6 7V5.8M18 7V5.8" />
    <path d="m4 16 4.5-4 4 3.5 2.5-2 5 3.5" />
  </svg>
);

export const IconMe = () => (
  <svg {...base}>
    <circle cx="12" cy="8.5" r="3.6" />
    <path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6" />
  </svg>
);

export const IconSearch = () => (
  <svg {...base}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>
);

export const IconBell = () => (
  <svg {...base}>
    <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z" />
    <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
  </svg>
);

export const IconClose = () => (
  <svg {...base}><path d="M6 6l12 12M18 6 6 18" /></svg>
);
