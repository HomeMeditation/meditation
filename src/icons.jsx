// Іконки тонкими лініями в стилі SF Symbols
const S = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' };
const label15 = (x) => <text x={x} y="15.6" textAnchor="middle" fontSize="6.6" fontWeight="600" fill="currentColor" stroke="none" fontFamily="-apple-system,BlinkMacSystemFont,sans-serif">15</text>;

const P = {
  sync: <g {...S} strokeWidth="1.7"><path d="M4.6 10.2A7.6 7.6 0 0 1 18.4 7.4" /><path d="M18.9 3.6v4.1h-4.1" /><path d="M19.4 13.8A7.6 7.6 0 0 1 5.6 16.6" /><path d="M5.1 20.4v-4.1h4.1" /></g>,
  note: <g {...S} strokeWidth="1.7"><path d="M9 17.5V6.2l10-2.2v11.3" /><circle cx="6.6" cy="17.6" r="2.4" /><circle cx="16.6" cy="15.4" r="2.4" /></g>,
  photo: <g {...S} strokeWidth="1.7"><rect x="3.5" y="5" width="17" height="14" rx="3.2" /><circle cx="9" cy="10" r="1.6" /><path d="M4 16.8l4.6-4 3.2 2.6 3.4-3.6 4.6 4.6" /></g>,
  gear: <g {...S} strokeWidth="1.6"><path d="M9.46 5.26 L9.65 2.38 L14.35 2.38 L14.54 5.26 L14.97 5.44 L17.14 3.54 L20.46 6.86 L18.56 9.03 L18.74 9.46 L21.62 9.65 L21.62 14.35 L18.74 14.54 L18.56 14.97 L20.46 17.14 L17.14 20.46 L14.97 18.56 L14.54 18.74 L14.35 21.62 L9.65 21.62 L9.46 18.74 L9.03 18.56 L6.86 20.46 L3.54 17.14 L5.44 14.97 L5.26 14.54 L2.38 14.35 L2.38 9.65 L5.26 9.46 L5.44 9.03 L3.54 6.86 L6.86 3.54 L9.03 5.44Z" /><circle cx="12" cy="12" r="3.3" /></g>,
  check: <path d="M5.5 12.5l4.2 4.2L18.5 8" {...S} strokeWidth="2" />,
  down: <g {...S} strokeWidth="1.6"><circle cx="12" cy="12" r="9" /><path d="M12 7.6v8.2M8.6 12.6 12 16l3.4-3.4" /></g>,
  done: <><circle cx="12" cy="12" r="9" fill="currentColor" opacity=".2" /><path d="M8.2 12.3l2.6 2.6 5-5.2" {...S} strokeWidth="1.8" /></>,
  play: <path d="M8 5.6v12.8a1.1 1.1 0 0 0 1.7.94l10.2-6.4a1.1 1.1 0 0 0 0-1.88L9.7 4.66A1.1 1.1 0 0 0 8 5.6z" fill="currentColor" />,
  pause: <g fill="currentColor"><rect x="6.5" y="5" width="3.8" height="14" rx="1.2" /><rect x="13.7" y="5" width="3.8" height="14" rx="1.2" /></g>,
  back15: <><g {...S} strokeWidth="1.6"><path d="M12 4.2a8 8 0 1 1-7.6 5.5" /><path d="M12 1.6 9.2 4.2 12 6.8" /></g>{label15(12)}</>,
  fwd15: <><g {...S} strokeWidth="1.6"><path d="M12 4.2a8 8 0 1 0 7.6 5.5" /><path d="M12 1.6l2.8 2.6L12 6.8" /></g>{label15(12)}</>,
  x: <path d="M7 7l10 10M17 7 7 17" {...S} strokeWidth="1.8" />,
  share: <g {...S} strokeWidth="1.7"><path d="M12 3.5v11M8.4 7 12 3.5 15.6 7" /><path d="M8 10.5H7a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1" /></g>,
  trash: <g {...S} strokeWidth="1.7"><path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.9 11.4a2 2 0 0 0 2 1.8h5.2a2 2 0 0 0 2-1.8L17.5 7" /><path d="M10.2 11v5.2M13.8 11v5.2" /></g>,
  cloud: <g {...S} strokeWidth="1.7"><path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.6A3.8 3.8 0 0 1 17.2 18.5" /><path d="M12 11.5v8M9 16.8l3 3 3-3" /></g>,
  repeat: <g {...S} strokeWidth="1.7"><path d="M17 3.5l3 3-3 3" /><path d="M4 11.5v-1a4 4 0 0 1 4-4h12" /><path d="M7 20.5l-3-3 3-3" /><path d="M20 12.5v1a4 4 0 0 1-4 4H4" /></g>,
  stop: <rect x="9" y="9" width="6" height="6" rx="1.2" fill="currentColor" />,
  alert: <g {...S} strokeWidth="2"><path d="M12 7.5v6" /><path d="M12 17.2v.1" /></g>,
  timer: <g {...S} strokeWidth="1.7"><circle cx="12" cy="13.2" r="7.6" /><path d="M12 9v4.4l2.8 1.8" /><path d="M9.6 2.8h4.8M12 2.8v2.8" /></g>,
  moon: <path d="M19.2 14.6A7.8 7.8 0 0 1 9.4 4.8a7.8 7.8 0 1 0 9.8 9.8z" {...S} strokeWidth="1.7" />,
  edit: <g {...S} strokeWidth="1.7"><path d="M4.5 19.5l1-4.2L15.8 5a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.7 18.5z" /><path d="M13.8 7l3.2 3.2" /></g>,
  plus: <path d="M12 5.5v13M5.5 12h13" {...S} strokeWidth="1.9" />,
  bell: <g {...S} strokeWidth="1.7"><path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5z" /><path d="M10.2 20.2a2 2 0 0 0 3.6 0" /></g>,
  up: <path d="M7 14.5l5-5 5 5" {...S} strokeWidth="1.8" />,
  chev: <path d="M9.5 6.5l5.5 5.5-5.5 5.5" {...S} strokeWidth="1.8" />,
};

export const Icon = ({ n, className, style }) => (
  <svg viewBox="0 0 24 24" className={className} style={style} aria-hidden="true">{P[n]}</svg>
);

// Лише вміст іконки, без <svg>: для нижньої панелі, де SVG з анімацією свій
export const iconPath = (n) => P[n];
