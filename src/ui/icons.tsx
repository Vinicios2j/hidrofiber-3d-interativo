/** Ícones SVG próprios (traço simples), sem bibliotecas externas. */
const base = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

export const IconReset = () => (
  <svg {...base}>
    <path d="M3 12a9 9 0 1 0 3-6.7" />
    <path d="M3 4v5h5" />
  </svg>
);
export const IconExpand = () => (
  <svg {...base}>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </svg>
);
export const IconShrink = () => (
  <svg {...base}>
    <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
  </svg>
);
export const IconWater = () => (
  <svg {...base}>
    <path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" />
  </svg>
);
export const IconPause = () => (
  <svg {...base}>
    <path d="M9 5v14M15 5v14" />
  </svg>
);
export const IconDrain = () => (
  <svg {...base}>
    <path d="M12 4v12M7 11l5 5 5-5M5 20h14" />
  </svg>
);
export const IconMinus = () => (
  <svg {...base}>
    <path d="M5 12h14" />
  </svg>
);
export const IconPlus = () => (
  <svg {...base}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const IconSwap = () => (
  <svg {...base}>
    <path d="M7 7h11l-3-3M17 17H6l3 3" />
  </svg>
);
export const IconPerson = () => (
  <svg {...base}>
    <circle cx="12" cy="7" r="3" />
    <path d="M5 21c0-4 3-7 7-7s7 3 7 7" />
  </svg>
);

export const IconBubbles = () => (
  <svg {...base}>
    <circle cx="8" cy="15" r="4" />
    <circle cx="16" cy="8" r="2.6" />
    <circle cx="17.5" cy="16.5" r="1.6" />
  </svg>
);
