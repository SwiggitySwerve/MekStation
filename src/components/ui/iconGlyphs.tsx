import React from 'react';

import { crossedSwords } from './crossedSwords';

/** Every named drawing of the app, on a 24-unit grid with 2-unit strokes. AppIcon.RULES.md says what each name stands for. */
export const iconGlyphs = {
  mech: (
    <>
      <rect x="9" y="2" width="6" height="4" rx="1" />
      <rect x="6" y="7" width="12" height="8" rx="1" />
      <path d="M6 8H3v8h3M18 8h3v8h-3M8 15v7H5M16 15v7h3M9 10h6" />
    </>
  ),
  pilot: (
    <>
      <circle cx="12" cy="6" r="4" />
      <path d="M4 22v-3a8 8 0 0 1 16 0v3" />
    </>
  ),
  force: (
    <>
      <circle cx="12" cy="6" r="3" />
      <circle cx="4" cy="9" r="2" />
      <circle cx="20" cy="9" r="2" />
      <path d="M7 22v-5a5 5 0 0 1 10 0v5M2 20v-4a3 3 0 0 1 3-3M22 20v-4a3 3 0 0 0-3-3" />
    </>
  ),
  encounter: (
    <>
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="2" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </>
  ),
  folder: <path d="M2 6V3h7l3 3h10v15H2V6Z" />,
  document: (
    <>
      <path d="M5 2h10l5 5v15H5V2Z" />
      <path d="M15 2v6h5M8 12h9M8 16h7" />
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
  'panel-right': (
    <>
      <rect x="2" y="2" width="20" height="20" rx="2" />
      <path d="M16 2v20" />
    </>
  ),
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
  eye: (
    <>
      <path d="M2 12s4-8 10-8 10 8 10 8-4 8-10 8S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  flame: (
    <path d="M12 2c2 5-4 6-2 11 2-1 4-3 4-6 4 4 6 6 6 9a8 8 0 0 1-16 0c0-4 4-7 8-14Z" />
  ),
  swords: crossedSwords,
  roll: (
    <>
      <rect x="2.5" y="2.5" width="19" height="19" rx="4" />
      <g fill="currentColor" stroke="none">
        <circle cx="7.5" cy="7.5" r="1.65" />
        <circle cx="16.5" cy="7.5" r="1.65" />
        <circle cx="12" cy="12" r="1.65" />
        <circle cx="7.5" cy="16.5" r="1.65" />
        <circle cx="16.5" cy="16.5" r="1.65" />
      </g>
    </>
  ),
  'to-hit': (
    <>
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="5.5" />
      <circle cx="12" cy="12" r="1.75" fill="currentColor" stroke="none" />
    </>
  ),
  first: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="m9 8.5 3.5-2V18" />
    </>
  ),
  'indirect-fire': <path d="M2 17Q10-10 21 15m-6-2 6 3 1-7M8 21v-7h6v7" />,
  spotter: (
    <path d="M4 7h5v8H2zM15 7h5l2 8h-7zM9 10h6M2 15a3.5 3.5 0 0 0 7 0m6 0a3.5 3.5 0 0 0 7 0" />
  ),
  impact: <path d="m12 2 2 6 6-4-3 7 5 3-7 1 1 7-5-5-6 5 2-8-5-3 7-2 3-7Z" />,
  'arrow-up': <path d="M12 21V3m-7 7 7-7 7 7" />,
  'arrow-down': <path d="M12 3v18m-7-7 7 7 7-7" />,
  'arrow-left': <path d="M21 12H3m7-7-7 7 7 7" />,
  'arrow-right': <path d="M3 12h18m-7-7 7 7-7 7" />,
  'external-link': (
    <>
      <path d="M14 3h7v7m0-7L10 14" />
      <path d="M10 3H3v18h18v-7" />
    </>
  ),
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
  customizer: (
    <path d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437l1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008z" />
  ),
  compare: <path d="M12 2v20M9 6H3v12h6M15 6h6v12h-6" />,
  swap: <path d="M7 3 3 7l4 4M3 7h18M17 13l4 4-4 4M21 17H3" />,
  gameplay: (
    <path d="M7 6h10c3 0 4 3 5 10a3 3 0 0 1-5.5 1.5L15 15H9l-1.5 2.5A3 3 0 0 1 2 16C3 9 4 6 7 6ZM8 8.5v4M6 10.5h4M16 10.5h.01" />
  ),
  quick: <path d="M13 2 4 14h7l-1 8 10-13h-7l0-7Z" />,
  campaign: (
    <path d="M3 3v1.5M3 21v-6m0 0l2.77-.693a9 9 0 016.208.682l.108.054a9 9 0 006.086.71l3.114-.732a48.524 48.524 0 01-.005-10.499l-3.11.732a9 9 0 01-6.085-.711l-.108-.054a9 9 0 00-6.208-.682L3 4.5M3 15V4.5" />
  ),
  github: (
    <path
      d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
      fill="currentColor"
      stroke="none"
    />
  ),
  mission: (
    <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
  ),
  players: (
    <>
      <circle cx="8.5" cy="7" r="4" />
      <path d="M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M22 21v-2a5 5 0 0 0-4-4.9M16 3.2a4 4 0 0 1 0 7.6" />
    </>
  ),
  'add-person': (
    <>
      <circle cx="9" cy="7" r="4" />
      <path d="M2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M19 6v6M16 9h6" />
    </>
  ),
  money: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M15.5 8.5C15 7.4 13.7 7 12 7c-2 0-3.5.9-3.5 2.5S10 12 12 12s3.5.9 3.5 2.5S14 17 12 17c-1.7 0-3-.4-3.5-1.5M12 5v14" />
    </>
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
  star: (
    <path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21 7 14.2l-5-4.9 6.9-1L12 2Z" />
  ),
  award: (
    <>
      <circle cx="12" cy="8" r="6" />
      <path d="m8.5 13-1.5 9 5-3 5 3-1.5-9" />
    </>
  ),
  trophy: (
    <path d="M7 3h10v7a5 5 0 0 1-10 0V3ZM7 5H3v2a4 4 0 0 0 4 4M17 5h4v2a4 4 0 0 1-4 4M12 15v6M7 21h10" />
  ),
  draw: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M7.5 9.5h9M7.5 14.5h9" />
    </>
  ),
  concede: <path d="M4 22V3h17v11H4" />,
  wound: (
    <path d="M12 21S2 15 2 8.5A5.5 5.5 0 0 1 12 5.3 5.5 5.5 0 0 1 22 8.5C22 15 12 21 12 21Z" />
  ),
  shield: <path d="M12 2 4 5v6c0 5.5 3.5 9 8 11 4.5-2 8-5.5 8-11V5l-8-3Z" />,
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
  structure: (
    <path d="M12 2v2m0 0a2 2 0 012 2v1h2a1 1 0 011 1v3l2 1v6h-3v2h-2v-2h-4v2H8v-2H5v-6l2-1V8a1 1 0 011-1h2V6a2 2 0 012-2z" />
  ),
  engine: (
    <>
      <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
      <ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(30 12 12)" />
      <ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(150 12 12)" />
    </>
  ),
  equipment: (
    <>
      <path d="m12 2 9 5v10l-9 5-9-5V7l9-5Z" />
      <circle cx="12" cy="12" r="3.5" />
    </>
  ),
  criticals: (
    <>
      <rect x="4" y="2" width="16" height="20" rx="1" />
      <path d="M4 7h16M4 12h16M4 17h16" />
    </>
  ),
  weapon: <path d="M2 7h15v6H9l-2 6H3l2-6H2V7ZM17 10h5" />,
  cannon: (
    <>
      <path d="m3 13 16-8 2 4-12 6" />
      <circle cx="7" cy="17" r="4" />
    </>
  ),
  turret: <path d="M3 20h18M6 20v-5a5 5 0 0 1 10 0v5M15 12l7-4" />,
  bomb: (
    <>
      <circle cx="10" cy="14" r="8" />
      <path d="m16 8 3-3m0 0V2m0 3h3" />
    </>
  ),
  hand: (
    <path d="M7 11.5V14m0-2.5v-6a1.5 1.5 0 113 0m-3 6a1.5 1.5 0 00-3 0v2a7.5 7.5 0 0015 0v-5a1.5 1.5 0 00-3 0m-6-3V11m0-5.5v-1a1.5 1.5 0 013 0v1m0 0V11m0-5.5a1.5 1.5 0 013 0v3m0 0V11" />
  ),
  weight: (
    <>
      <circle cx="12" cy="5.5" r="3" />
      <path d="M6 9h12l3 12H3L6 9Z" />
    </>
  ),
  range: <path d="M2 5v14M22 5v14M5 12h14m-11-3-3 3 3 3m8-6 3 3-3 3" />,
  movement: (
    <>
      <circle cx="6" cy="18" r="2.5" />
      <path d="M8 16 18 6M11 6h7v7" />
    </>
  ),
  route: (
    <>
      <path d="M6 18h10.5a3 3 0 1 0 0-6h-9a3 3 0 1 1 0-6H20m-3-3 3 3-3 3" />
      <circle cx="5" cy="18" r="2.5" fill="currentColor" stroke="none" />
    </>
  ),
  jump: <path d="M2 18C6 2 16 2 21 17m-7-3 7 4 1-8" />,
  breach: (
    <path d="m4 3 8 3 8-3v8c0 4-4 8-8 10-4-2-8-6-8-10V3ZM14 4l-5 8h6l-4 8" />
  ),
  destroyed: (
    <path d="m3 4 7 3 2-5 3 6 6-3-3 7 4 4-7-1-3 7-2-7-8 3 5-7-4-7ZM10 10l4 4m0-4-4 4" />
  ),
  speed: <path d="M4 19a10 10 0 1 1 16 0M12 14l4-5M12 14h.01" />,
  'step-back': <path d="M10 5 3 12l7 7V5ZM10 12h11" />,
  'step-forward': <path d="m14 5 7 7-7 7V5ZM14 12H3" />,
  'skip-back': <path d="M3 3v18M20 3 6 12l14 9V3Z" />,
  restart: <path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" />,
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
  cover: (
    <>
      <path d="M2 12 7 3h10l5 9" opacity=".45" />
      <path d="m2 12 5 9h10l5-9" style={{ strokeWidth: 3 }} />
    </>
  ),
  terrain: (
    <path d="M1.7 19 9 5.7 13 13l3.5-6L23 19ZM6.5 10.4l2.3 1.2 2.6-1.5M13 13l1.4 2.4" />
  ),
  elevation: <path d="M4 19.5h5V15h5v-4.5h6M8 12.5v-8M5 7.5l3-3 3 3" />,
  'firing-arc': <path d="M12 21 4.5 8a15 15 0 0 1 15 0L12 21Z" />,
  objective: <path d="M5 21V3M5 4h13l-3.5 4.5L18 13H5" />,
  sensors: (
    <>
      <circle cx="12" cy="12" r="2" />
      <path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 16.2a6 6 0 0 0 0-8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 19.1a10 10 0 0 0 0-14.2" />
    </>
  ),
  'reset-view': <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v6h6M12 9v6M9 12h6" />,
  layers: <path d="m3 8 9-5 9 5-9 5-9-5ZM3 12l9 5 9-5M3 16l9 5 9-5" />,
  orbit: (
    <>
      <circle cx="12" cy="12" r="7" />
      <ellipse cx="12" cy="12" rx="11" ry="3" transform="rotate(-33 12 12)" />
    </>
  ),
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
  repair: (
    <path d="M21 6a6 6 0 0 1-8 7l-7 8-3-3 8-7a6 6 0 0 1 7-8l-4 4 3 3 4-4Z" />
  ),
  medical: <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6V3Z" />,
  missing: (
    <>
      <circle cx="12" cy="6" r="4" strokeDasharray="3 3" />
      <path d="M4 22v-3a8 8 0 0 1 16 0v3" strokeDasharray="3 3" />
    </>
  ),
  salvage: <path d="M12 2v5M8 7h8v4H8V7ZM12 11v3a4 4 0 1 1-4 4" />,
  contract: (
    <>
      <path d="M19 11V2H4v20h7M8 7h7M8 11h4" />
      <circle cx="17" cy="16" r="3" />
      <path d="m15.5 18.5-1 3.5 2.5-1.5 2.5 1.5-1-3.5" />
    </>
  ),
  purchase: (
    <>
      <path d="M2 3h3l3 12h11l3-9H6" />
      <circle cx="9" cy="20" r="1.5" />
      <circle cx="18" cy="20" r="1.5" />
    </>
  ),
  'money-in': (
    <>
      <circle cx="8" cy="15" r="6" />
      <path d="M8 13v4M18 2v8M14 6h8" />
    </>
  ),
  'money-out': (
    <>
      <circle cx="8" cy="15" r="6" />
      <path d="M8 13v4M14 6h8" />
    </>
  ),
  travel: (
    <>
      <path d="M12 2c4 3 5 7 5 11l-2 4H9l-2-4c0-4 1-8 5-11Z" />
      <path d="M7 12l-4 5v3l6-3M17 12l4 5v3l-6-3M12 20v2" />
      <circle cx="12" cy="9" r="1.5" />
    </>
  ),
  defeat: (
    <>
      <path d="M12 2 4 5v6c0 5.5 3.5 9 8 11 4.5-2 8-5.5 8-11V5l-8-3Z" />
      <path d="m13 3-3 6 4 3-3 9" />
    </>
  ),
  map: <path d="m2 5 7-2 6 2 7-2v16l-7 2-6-2-7 2V5ZM9 3v16m6-14v16" />,
  pin: <path d="m9 4 11 11m-9-9-4 5-4 1 9 9 1-4 5-4M7.5 16.5 3 21" />,
} satisfies Record<string, React.ReactNode>;
