// The icons of the app Stroje, for the server (src/app.ts) and the clients (src/client): line icons on a 24 px grid
// after Lucide (ISC licence), and one filled emblem per machine in its own colour (.m-<id> in static/stroje.css).
const LINE = {
  prehlad: `<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>`,
  stroj: `<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>`,
  proces: `<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>`,
  disk: `<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5M3 12a9 3 0 0 0 18 0"/>`,
  tokeny: `<path d="M5 20v-9M12 20V4M19 20v-6"/>`,
  proxy: `<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>`,
  web: `<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20"/>`,
  zaloha: `<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>`,
  uloha: `<path d="m12 3 9 5-9 5-9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5"/>`,
  pozor: `<path d="m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3M12 9v4M12 17h.01"/>`,
  dobre: `<circle cx="12" cy="12" r="10"/><path d="m8.5 12 2.5 2.5 4.5-5"/>`,
  obnov: `<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5"/>`,
  ucet: `<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>`,
  hladaj: `<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>`,
  dalej: `<path d="m9 18 6-6-6-6"/>`,
  von: `<path d="M7 7h10v10M7 17 17 7"/>`,
};
export type Line = keyof typeof LINE;
export const line = (name: Line, cls = "") =>
  `<svg class="ic${cls ? ` ${cls}` : ""}" viewBox="0 0 24 24" aria-hidden="true">${LINE[name]}</svg>`;

const EMBLEMS: Record<string, string> = {
  asus: `<path d="M13.5 2 4 14h6.5L9.5 22 20 9.5h-7z"/>`, // the strong one
  x270: `<path d="M5.5 4h13A1.5 1.5 0 0 1 20 5.5V16H4V5.5A1.5 1.5 0 0 1 5.5 4M1.5 17.5h21V19a1.5 1.5 0 0 1-1.5 1.5H3A1.5 1.5 0 0 1 1.5 19z"/>`, // the notebook
  dell: `<path d="M9 5.2 21 2v13.5a3.3 3.3 0 1 1-2.4-3.2V7.6l-7.2 1.9v8.9A3.3 3.3 0 1 1 9 15.2z"/>`, // the songbook
  e540: `<path d="M12 3 1 8.6l11 5.6 8.6-4.4V16H23V8.6zM5 12.6v4.2C5 18.9 8.1 21 12 21s7-2.1 7-4.2v-4.2l-7 3.6z"/>`, // the school's
  hp: `<path fill-rule="evenodd" d="M3 3h18v5H3zm2.5 1.8v1.4H8V4.8zM3 9.5h18v5H3zm2.5 1.8v1.4H8v-1.4zM3 16h18v5H3zm2.5 1.8v1.4H8v-1.4z"/>`, // the web server
  vps: `<path d="M6.8 20a5.3 5.3 0 0 1-.7-10.5A6.6 6.6 0 0 1 18.8 11 4.6 4.6 0 0 1 18.2 20z"/>`, // in the cloud
};
export const emblem = (id: string) => `<svg class="em m-${id}" viewBox="0 0 24 24" aria-hidden="true">${EMBLEMS[id] ?? EMBLEMS.hp}</svg>`;
/** The emblem on a plate in the machine's colour, for the head of a machine. */
export const plate = (id: string) => `<span class="plate m-${id}">${emblem(id)}</span>`;
