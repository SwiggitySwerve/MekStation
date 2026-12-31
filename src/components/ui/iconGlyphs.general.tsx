import React from 'react';

/** Drawings any screen can use: actions, navigation, state, views and playback. */
export const generalGlyphs = {
  computer: (
    <>
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M12 17v4M7 21h10" />
    </>
  ),
  folder: <path d="M2 6V3h7l3 3h10v15H2V6Z" />,
  document: (
    <>
      <path d="M5 2h10l5 5v15H5V2Z" />
      <path d="M15 2v6h5M8 12h9M8 16h7" />
    </>
  ),
  /** Two swatches, each with its words. */
  'map-key': <path d="M3 4h5v5H3ZM3 15h5v5H3ZM12 6.5h9M12 17.5h9" />,
  notebook: (
    <>
      <rect x="5" y="2" width="16" height="20" rx="2" />
      <path d="M2 7h6M2 12h6M2 17h6M12 7h5M12 12h5" />
    </>
  ),
  add: <path d="M12 2v20M2 12h20" />,
  remove: <path d="M2 12h20" />,
  close: <path d="m5 5 14 14M19 5 5 19" />,
  menu: <path d="M2 5h20M2 12h20M2 19h20" />,
  more: (
    <>
      <circle cx="4" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="20" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  save: (
    <>
      <path d="M4 2h13l5 5v15H2V2h2Z" />
      <path d="M7 2v7h10V2M7 22v-8h10v8" />
    </>
  ),
  list: (
    <>
      <path d="M8 4h14M8 12h14M8 20h14" />
      <circle cx="3" cy="4" r="1" fill="currentColor" stroke="none" />
      <circle cx="3" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="3" cy="20" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  category: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </>
  ),
  location: (
    <>
      <path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  'chevron-up': <path d="m5 15 7-7 7 7" />,
  'chevron-down': <path d="m5 9 7 7 7-7" />,
  'chevron-left': <path d="m15 5-7 7 7 7" />,
  'chevron-right': <path d="m9 5 7 7-7 7" />,
  'chevrons-left': <path d="m12 5-7 7 7 7m7-14-7 7 7 7" />,
  'chevrons-right': <path d="m5 5 7 7-7 7m7-14 7 7-7 7" />,
  'panel-right-close': (
    <>
      <rect x="2" y="2" width="20" height="20" rx="2" />
      <path d="M16 2v20m-9-14 4 4-4 4" />
    </>
  ),
  'panel-right-open': (
    <>
      <rect x="2" y="2" width="20" height="20" rx="2" />
      <path d="M16 2v20m-5-14-4 4 4 4" />
    </>
  ),
  check: <path d="m3 12 6 6L21 6" />,
  search: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="m15 15 7 7" />
    </>
  ),
  filter: (
    <>
      <path d="M3 5h18M6 12h12M10 19h4" />
      <circle cx="8" cy="5" r="2" fill="var(--surface-base)" />
      <circle cx="15" cy="12" r="2" fill="var(--surface-base)" />
    </>
  ),
  'media-eject': <path d="M3 15h18L12 4 3 15ZM3 20h18" />,
  download: (
    <>
      <path d="M12 2v13m-5-5 5 5 5-5M3 16v5h18v-5" />
    </>
  ),
  upload: (
    <>
      <path d="M12 15V2M7 7l5-5 5 5M3 16v5h18v-5" />
    </>
  ),
  trash: (
    <>
      <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="13" height="13" rx="2" />
      <path d="M16 8V3H3v13h5" />
    </>
  ),
  edit: (
    <>
      <path d="M16 3a2.83 2.83 0 0 1 4 4L7 20l-5 1 1-5L16 3ZM14 5l4 4" />
    </>
  ),
  settings: (
    <>
      <path d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z" />
      <path d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
    </>
  ),
  'thumb-down': (
    <path d="M17 14V2M9 18.1 10 14H4.2a2 2 0 0 1-1.9-2.6l2.3-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.8a2 2 0 0 0-1.8 1.1L12 22a3.1 3.1 0 0 1-3-3.9Z" />
  ),
  'thumb-up': (
    <path d="M7 10v12M15 5.9 14 10h5.8a2 2 0 0 1 1.9 2.6l-2.3 8a2 2 0 0 1-1.9 1.4H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.8a2 2 0 0 0 1.8-1.1L12 2a3.1 3.1 0 0 1 3 3.9Z" />
  ),
  sliders: <path d="M3 6h11M18 6h3M3 18h5M12 18h9M14 3v6M8 15v6" />,
  link: (
    <path d="M10 13a5 5 0 0 0 7 .1l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.1l-3 3a5 5 0 0 0 7 7l2-2" />
  ),
  unlink: (
    <>
      <path d="m9 15-3 3a2.83 2.83 0 0 1-4-4l3-3M15 9l3-3a2.83 2.83 0 0 1 4 4l-3 3" />
      <path d="M8 3v3M3 8h3M16 18v3M18 16h3" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 3" />
    </>
  ),
  silhouette: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 2.5a9.5 9.5 0 0 1 0 19Z" fill="currentColor" stroke="none" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s4-8 10-8 10 8 10 8-4 8-10 8S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  'arrow-up': <path d="M12 21V3m-7 7 7-7 7 7" />,
  'arrow-down': <path d="M12 3v18m-7-7 7 7 7-7" />,
  'arrow-left': <path d="M21 12H3m7-7-7 7 7 7" />,
  'arrow-right': <path d="M3 12h18m-7-7 7 7-7 7" />,
  info: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 11v6" />
      <circle cx="12" cy="7" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  warning: (
    <>
      <path d="m12 2 10 19H2L12 2Z" />
      <path d="M12 8v6" />
      <circle cx="12" cy="17" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  refresh: (
    <>
      <path d="M21 3v6h-6M3 21v-6h6" />
      <path d="M4 9a8 8 0 0 1 14-5l3 5M3 15l3 5a8 8 0 0 0 14-5" />
    </>
  ),
  undo: <path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" />,
  redo: <path d="m15 14 5-5-5-5m5 5H9a5 5 0 0 0 0 10h3" />,
  loader: (
    <>
      <circle cx="12" cy="12" r="9" opacity=".25" />
      <path d="M12 3a9 9 0 0 1 9 9" />
    </>
  ),
  play: <path d="m6 3 15 9-15 9V3Z" />,
  pause: (
    <>
      <path d="M7 3v18M17 3v18" />
    </>
  ),
  stop: <rect x="4" y="4" width="16" height="16" rx="1" />,
  'skip-forward': (
    <>
      <path d="M21 3v18M4 3l14 9-14 9V3Z" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="10" width="16" height="12" rx="2" />
      <path d="M8 10V6a4 4 0 0 1 8 0v4" />
    </>
  ),
  unlock: (
    <>
      <rect x="4" y="10" width="16" height="12" rx="2" />
      <path d="M8 10V6a4 4 0 0 1 8 0" />
    </>
  ),
  home: <path d="M2 12 12 2l10 10M5 9v12h5v-6h4v6h5V9" />,
  book: (
    <path d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" />
  ),
  compare: <path d="M12 2v20M9 6H3v12h6M15 6h6v12h-6" />,
  swap: <path d="M7 3 3 7l4 4M3 7h18M17 13l4 4-4 4M21 17H3" />,
  github: (
    <path
      d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
      fill="currentColor"
      stroke="none"
    />
  ),
  calendar: (
    <>
      <rect x="3" y="4" width="18" height="17" rx="2" />
      <path d="M3 10h18M8 2v4M16 2v4" />
    </>
  ),
  inbox: <path d="M2 13h6l2 3h4l2-3h6M6 4h12l4 9v7H2v-7L6 4Z" />,
  share: (
    <>
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="m8.7 10.6 6.6-4.2M8.7 13.4l6.6 4.2" />
    </>
  ),
  network: (
    <path d="M2 9a15 15 0 0 1 20 0M5.5 13a10 10 0 0 1 13 0M9 16.5a5 5 0 0 1 6 0M12 20h.01" />
  ),
  appearance: (
    <>
      <path d="M12 2a10 10 0 1 0 0 20c2 0 2.5-1.5 1.5-3s0-3 2-3H18a4 4 0 0 0 4-4c0-5.5-4.5-10-10-10Z" />
      <circle cx="7" cy="11" r="1" fill="currentColor" stroke="none" />
      <circle cx="10" cy="7" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="7" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  table: <path d="M3 4h18v16H3V4ZM3 9.3h18M3 14.7h18M9 4v16" />,
  chart: <path d="M3 21h18M6 21v-8M12 21V4M18 21V9" />,
  print: (
    <>
      <path d="M6 9V2h12v7M6 18H2V9h20v9h-4" />
      <rect x="6" y="14" width="12" height="8" />
    </>
  ),
  'zoom-in': (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="m15 15 7 7M7 10h6M10 7v6" />
    </>
  ),
  'zoom-out': (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="m15 15 7 7M7 10h6" />
    </>
  ),
  fullscreen: <path d="M14 3h7v7M21 3l-6.5 6.5M10 21H3v-7M3 21l6.5-6.5" />,
  'fullscreen-exit': <path d="M21 10h-7V3m0 7 7-7M3 14h7v7m0-7-7 7" />,
  help: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4" />
      <circle cx="12" cy="17.5" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  error: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="m15 9-6 6M9 9l6 6" />
    </>
  ),
  'check-circle': (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="m7.5 12 3 3 6-6" />
    </>
  ),
  circle: <circle cx="12" cy="12" r="9" />,
  unavailable: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="m5 5 14 14" />
    </>
  ),
  power: <path d="M6 6a9 9 0 1 0 12 0M12 2v10" />,
  'sign-out': <path d="M10 3H4v18h6M9 12h12m-5-5 5 5-5 5" />,
  // A unit, and an arrow back to it.
  respawn: (
    <>
      <path d="M3 18V9a4 4 0 0 1 4-4h2M6.5 2.5 9 5 6.5 7.5" />
      {/* The figure of `mech`, smaller, with its strokes as heavy. */}
      <g transform="translate(7 4) scale(0.75)" strokeWidth={2.6}>
        <rect x="9" y="2" width="6" height="4" rx="1" />
        <rect x="6" y="7" width="12" height="8" rx="1" />
        <path d="M6 8H3v8h3M18 8h3v8h-3M8 15v7H5M16 15v7h3M9 10h6" />
      </g>
    </>
  ),
  'location-plus': (
    <>
      <path d="M12 22s-8-7-8-12a8 8 0 0 1 16 0c0 5-8 12-8 12Z" />
      <path d="M12 7v6M9 10h6" />
    </>
  ),
  flask: (
    <path d="M9 3h6M10 3v6L4.7 18a2 2 0 0 0 1.7 3h11.2a2 2 0 0 0 1.7-3L14 9V3M7.2 14h9.6" />
  ),
  'shield-check': (
    <>
      <path d="M12 2 4 5v6c0 5.5 3.5 9 8 11 4.5-2 8-5.5 8-11V5l-8-3Z" />
      <path d="m8.5 12 2.5 2.5 4.5-5" />
    </>
  ),
  'shield-alert': (
    <>
      <path d="M12 2 4 5v6c0 5.5 3.5 9 8 11 4.5-2 8-5.5 8-11V5l-8-3Z" />
      <path d="M12 7.5v5" />
      <circle cx="12" cy="16" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  /** A folded map and a turning arrow: another map of the same kind. */
  'map-renew': (
    <path d="M9 18l-1-.5L2 20V5l6-2.5 7 3 6-2.5v6M8 2.5v15M15 5.5v4M21 15a4 4 0 1 0 .2 3.500M21.500 12.500v3h-3" />
  ),
  speed: <path d="M4 19a10 10 0 1 1 16 0M12 14l4-5M12 14h.01" />,
  'step-back': <path d="M10 5 3 12l7 7V5ZM10 12h11" />,
  'step-forward': <path d="m14 5 7 7-7 7V5ZM14 12H3" />,
  'skip-back': <path d="M3 3v18M20 3 6 12l14 9V3Z" />,
  restart: <path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" />,
  rewind: (
    <path
      fill="currentColor"
      stroke="none"
      fillRule="evenodd"
      d="M2 12L11 4V20ZM12 12L22 4V20Z"
    />
  ),
  replay: <path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5M10 9v6l5-3-5-3Z" />,
  loop: (
    <path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3" />
  ),
  'hold-at-end': <path d="M3 12h10M9 7l5 5-5 5M18 5v14M21 5v14" />,
  isometric: <path d="m12 3 9 5-9 5-9-5 9-5ZM21 8v7l-9 6-9-6V8M12 13v8" />,
  'top-down': (
    <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3ZM8 8.5h8M8 12h8M8 15.5h8" />
  ),
  tabletop: (
    <path d="M7 6h10l4 5-4 5H7l-4-5 4-5ZM3 11v3l4 5h10l4-5v-3M7 16v3M17 16v3" />
  ),
  compass: (
    <>
      <circle cx="12" cy="12" r="9" strokeOpacity="0.45" />
      <path d="M12 4.5 15 12H9l3-7.5Z" fill="currentColor" />
      <path d="M12 19.5 9 12h6l-3 7.5Z" strokeOpacity="0.6" />
    </>
  ),
  'rotate-left': <path d="M9 7H4V2M4.6 7.8A8 8 0 1 1 6 18.5" />,
  'rotate-right': <path d="M15 7h5V2M19.4 7.8A8 8 0 1 0 18 18.5" />,
  'reset-view': (
    <>
      <path d="M3 8V3h5m8 0h5v5m0 8v5h-5M8 21H3v-5" />
      <polygon points="12,7 16.5,9.5 16.5,14.5 12,17 7.5,14.5 7.5,9.5" />
    </>
  ),
  contours: (
    <path d="M2 20C5 9 8 4 12 4s7 5 10 16H2ZM6 16c2 1.5 4 .5 6 .5s4 1 6-.5M8.5 10.5c1.500 1 2.500.3 3.500.3s2.500.7 3.500-.3" />
  ),
  layers: <path d="m3 8 9-5 9 5-9 5-9-5ZM3 12l9 5 9-5M3 16l9 5 9-5" />,
  minimap: (
    <>
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <rect
        x="11"
        y="11"
        width="8"
        height="6"
        rx="1"
        fill="currentColor"
        stroke="none"
      />
    </>
  ),
  map: <path d="m2 5 7-2 6 2 7-2v16l-7 2-6-2-7 2V5ZM9 3v16m6-14v16" />,
  pin: <path d="m9 4 11 11m-9-9-4 5-4 1 9 9 1-4 5-4M7.5 16.5 3 21" />,
  'time-up': (
    <path d="M4 2h16M4 22h16M6 2v4l6 6 6-6V2M6 22v-4l6-6 6 6v4M9 19h6" />
  ),
  'sign-in': (
    <path d="M15 21h4a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-4M3 12h12m-5-5 5 5-5 5" />
  ),
} satisfies Record<string, React.ReactNode>;
