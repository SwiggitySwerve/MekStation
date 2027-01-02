import React from 'react';

import { crossedSwords } from './crossedSwords';

const bankLeft = (
  <>
    <path d="M21 9Q16 2 4 5m3-3L3 5l4 4" />
    <path
      transform="translate(13 15) rotate(-35)"
      fill="currentColor"
      stroke="none"
      d="M0-8Q1.5-7 1.5-3L8 1v2L1.5 1v4L4 7v1L0 7l-4 1V7l2.5-2V1L-8 3V1l6.5-4Q-1.5-7 0-8Z"
    />
  </>
);

const turnMapRight = (
  <>
    <path d="M2 7.25 12 2l10 5.25-10 5.25Z" />
    <path d="M2 14q6 10 19 2.5m-5.7-1.1 5.7 1.1-1.8 5.4" />
  </>
);

/** Drawings of a battle: attacks, damage, movement, unit parts and the ground. */
export const battleGlyphs = {
  'opposing-mark': <path d="M12 1 23 12 12 23 1 12Z" fill="currentColor" />,
  'allied-mark': <circle cx="12" cy="12" r="10" fill="currentColor" />,
  encounter: (
    <path d="m8 3 4.3 2.5v5L8 13l-4.3-2.5v-5L8 3ZM16 11l4.3 2.5v5L16 21l-4.3-2.5v-5L16 11Z" />
  ),
  aim: (
    <>
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="2" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </>
  ),
  flame: (
    <path d="M12 2c2 5-4 6-2 10.5 2-1 4-3 4-5.5 4 3.6 5.5 5.4 5.5 8a7.5 7.5 0 0 1-15 0c0-4 3.5-6.5 7.5-13Z" />
  ),
  smoke: (
    <path d="M7 20h9.5a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 6.7 11 4.6 4.6 0 0 0 7 20ZM9 7c-1.5-1.5 1.5-2.5 0-4.5M14 6c-1.2-1.2 1.2-2 0-3.5" />
  ),
  swords: crossedSwords,
  'battle-orders': (
    <path d="M14 7l4-4 3-.5-.5 3L16 10m-6 4-4 4m-2-4 6 6m-3-3-4 4M3 3l3 .5L18 16l-2 2L3.5 6 3 3Zm11 17 6-6m-3 3 4 4" />
  ),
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
  'direct-fire': (
    <>
      <path d="M2 12h13m-4-4 4 4-4 4" />
      <circle cx="19.5" cy="12" r="2.5" />
    </>
  ),
  'turn-map-left': (
    <g transform="translate(24 0) scale(-1 1)">{turnMapRight}</g>
  ),
  'turn-map-right': turnMapRight,
  'hold-position': (
    <>
      <path d="M3.5 7 12 2l8.5 5v10L12 22l-8.5-5Z" />
      <path d="m8 12 2.75 2.75L16 9.5" strokeWidth="2.4" />
    </>
  ),
  'hold-fire': <path d="M2 7h15v6H9l-2 6H3l2-6H2V7ZM17 10h5M3 22 21 2" />,
  // A fist struck through, as `hold-fire` strikes a weapon through.
  'no-melee': (
    <path d="M10 5h9a3 3 0 0 1 3 3v7a4 4 0 0 1-4 4h-6a5 5 0 0 1-5-5V8a3 3 0 0 1 3-3ZM12 5v6M17 5v6M7 11h15M3 22 21 2" />
  ),
  'end-turn': <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4 7 7 0 0 0 20 14.5Z" />,
  spotter: (
    <path d="M4 7h5v8H2zM15 7h5l2 8h-7zM9 10h6M2 15a3.5 3.5 0 0 0 7 0m6 0a3.5 3.5 0 0 0 7 0" />
  ),
  searchlight: (
    <path d="M10 5a7 7 0 0 0 0 14c1.6-4 1.6-10 0-14ZM16 8l5-2M16 12h6M16 16l5 2" />
  ),
  impact: <path d="m12 2 2 6 6-4-3 7 5 3-7 1 1 7-5-5-6 5 2-8-5-3 7-2 3-7Z" />,
  quick: <path d="M13 2 4 14h7l-1 8 10-13h-7l0-7Z" />,
  'undo-critical': (
    <>
      <path d="M4 3v6h6M4 9a9 9 0 1 1-.2 7" />
      <path d="m14 5-5 8h4l-2 6 6-9h-4z" />
    </>
  ),
  concede: <path d="M4 22V3h17v11H4" />,
  wound: (
    <path d="M12 21S2 15 2 8.5A5.5 5.5 0 0 1 12 5.3 5.5 5.5 0 0 1 22 8.5C22 15 12 21 12 21Z" />
  ),
  shield: <path d="M12 2 4 5v6c0 5.5 3.5 9 8 11 4.5-2 8-5.5 8-11V5l-8-3Z" />,
  structure: (
    <path d="M4 21v-5h5v5H4ZM15 21v-5h5v5h-5ZM9.5 8V3h5v5h-5ZM12 8v4M6.5 16v-4h11v4" />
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
  armament: (
    <path d="M2 11l6-3 4 8H2ZM9 10l11-6 2 4-11 6M11 6l4 8M15 4l4 8M2 20h13" />
  ),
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
  mine: (
    <g fill="currentColor" stroke="none">
      <rect x="1" y="14" width="22" height="7" rx="3" />
      <rect x="5.5" y="9" width="13" height="3.5" rx="1" />
      <rect x="10" y="5" width="4" height="3" />
    </g>
  ),
  tunnel: <path d="M3 21V11a9 9 0 0118 0v10zM8 21v-8a4 4 0 018 0v8" />,
  'tunnel-in': <path d="M3 21V11a9 9 0 0118 0v10M12 8v12m-4-4 4 4 4-4" />,
  'tunnel-out': <path d="M3 21V11a9 9 0 0118 0v10M12 21V9m-4 4 4-4 4 4" />,
  jam: <path d="M2 7h11v5H8l-1.5 6H3l1.2-6H2V7ZM16 6.5l6 6m0-6-6 6" />,
  shock: <path d="M2 4v16M22 4v16M4 12h4l2-6 4 12 2-6h4" />,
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
  objective: (
    <>
      <circle cx="11" cy="13" r="9" />
      <circle cx="11" cy="13" r="5" />
      <path d="m11 13 9-9m-4 4V4l4-3v3h3l-3 4z" />
    </>
  ),
  sensors: (
    <>
      <circle cx="12" cy="12" r="2" />
      <path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 16.2a6 6 0 0 0 0-8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 19.1a10 10 0 0 0 0-14.2" />
    </>
  ),
  orbit: (
    <>
      <circle cx="12" cy="12" r="7" />
      <ellipse cx="12" cy="12" rx="11" ry="3" transform="rotate(-33 12 12)" />
    </>
  ),
  ammo: (
    <path d="M4 19V8l3-5 3 5v11zM4 10h6M14 19V8l3-5 3 5v11zM14 10h6M3 22h18" />
  ),
  'ammo-explosion': (
    <>
      <path d="M8 22V13c0-3 2-4 4-6 2 2 4 3 4 6v9H8ZM8 17h8" />
      <path d="M12 1v2M5 4l2 2M19 4l-2 2M2 11h2M22 11h-2" />
    </>
  ),
  unconscious: <path d="M3 9h10L3 21h10M14 3h7l-7 8h7" />,
  crippled: <path d="M5 3h14M7 3l3 12h4l3-12M8.5 9h7M12 15v7" />,
  ejected: (
    <>
      <path d="M2 10a10 8 0 0 1 20 0H2ZM3 10l8 9M21 10l-8 9" />
      <circle cx="12" cy="20" r="2" />
    </>
  ),
  aborted: <path d="M8 2h8l6 6v8l-6 6H8l-6-6V8l6-6ZM8 12h8" />,
  fall: (
    <path d="M2 21h20M9 3l6 4-6 10-6-4 6-10ZM16 4c4 2 5 6 5 11m-3-2 3 3 2-4" />
  ),
  aircraft: (
    <path d="M12 2c1.5 1.5 2 3.5 2 6l8 6v2l-8-2.5V18l3 2v1.5l-5-1-5 1V20l3-2v-4.5L2 16v-2l8-6c0-2.5.5-4.5 2-6Z" />
  ),
  'flight-left': bankLeft,
  'flight-right': <g transform="translate(24 0) scale(-1 1)">{bankLeft}</g>,
  crash: <path d="M2 21h20M3 3l9 9m0-6 1 7-7-1M12 17l-2-2m6 2 1-4m2 4 3-2" />,
  landed: <path d="M2 21h20M3 6l14 9 4 1-2-4-9-3-3-5M3 6l1 5 5 3" />,
  skid: <path d="M2 13c5 0 4-7 9-7h10m-4-4 4 4-4 4M2 21c5 0 4-7 9-7h7" />,
  sideslip: <path d="M3 5v14M7 8v8M11 12h11m-5-5 5 5-5 5" />,
  bogged: (
    <path d="M12 2v9m-4-4 4 4 4-4M2 16q2.5-3 5 0t5 0 5 0 5 0M2 21q2.5-3 5 0t5 0 5 0 5 0" />
  ),
  backwards: <path d="M6 8l6-6 6 6H6Zm6 4v10m-5-5 5 5 5-5" />,
  'partly-backwards': <path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4M7 12h10" />,
  sprint: <path d="m3 5 6 7-6 7m7-14 6 7-6 7m7-14 4 7-4 7" />,
  'stand-up': <path d="M12 16V3m-6 6 6-6 6 6M4 21h16" />,
  'go-prone': (
    <>
      <circle cx="4.5" cy="13" r="2.5" />
      <path d="M9 13.5h6l6 2M3 20h18M14 3v5m-3-3 3 3 3-3" />
    </>
  ),
  // The same upright unit twice; only the arms change.
  'arm-flip': (
    <path d="M11 3h2M9 7h6v7H9zM9 14v7M15 14v7M9 8H4v10m-3-3 3 3 3-3M15 8h5v10m-3-3 3 3 3-3" />
  ),
  'arm-forward': (
    <path d="M11 3h2M9 7h6v7H9zM9 14v7M15 14v7M9 12H4V2m-3 3 3-3 3 3M15 12h5V2m-3 3 3-3 3 3" />
  ),
  burst: <path d="M4 7h10M8 12h12M4 17h10" />,
  slug: <path d="M5 8h7a7 4 0 0 1 0 8H5Z" />,
  cluster: (
    <g fill="currentColor" stroke="none">
      <circle cx="5" cy="12" r="2.2" />
      <circle cx="12" cy="6" r="2.2" />
      <circle cx="12" cy="18" r="2.2" />
      <circle cx="19" cy="9" r="2.2" />
      <circle cx="19" cy="16" r="2.2" />
    </g>
  ),
  pulse: <path d="M2 12h3m4 0h3m4 0h6M18 8l4 4-4 4" />,
  'short-missile': <path d="M8 10h6l5 2-5 2H8zM8 10 5 7v10l3-3" />,
  'long-missile': <path d="M5 10h12l5 2-5 2H5zM5 10 2 7v10l3-3m4-4v4" />,
  // A magnet: the pod draws the missiles in. A crosshair is `aim`.
  homing: (
    <path d="M4 3h5v9a3 3 0 0 0 6 0V3h5v9a8 8 0 0 1-16 0V3ZM4 7.5h5M15 7.5h5" />
  ),
  haywire: <path d="M12 12a2 2 0 1 1 2 2 4 4 0 1 1 4-4 6 6 0 1 1-6-6h8" />,
  nemesis: <path d="M4 20 14 10m-6 0h6v6M20 4l-4 4M4 4l4 4" />,
  ecm: <path d="M3 9q4.5-5 9 0t9 0M3 17q4.5-5 9 0t9 0M4 21 20 3" />,
  'hull-down': (
    <>
      <path d="M6 13V9.5h12V13M9.5 9.5v-6h5v6" />
      <path d="M2 13h20v8H2ZM2 17h20M12 13v4M7 17v4m10-4v4" />
    </>
  ),
  evade: <path d="M4 21l6-5-5-5 9-2 6-6m-6.5 0H20v6.5" />,
  'careful-stand': <path d="M12 16V3m-6 6 6-6 6 6M4 21h4m8 0h4M10 21h4" />,
  turn: <path d="M4 13a8 8 0 0 1 16 0m-4-1 4 4 3-5M9 17l3-4 3 4H9Z" />,
  swarm: (
    <>
      <circle cx="12" cy="12" r="4" />
      <g fill="currentColor" stroke="none">
        <circle cx="12" cy="3" r="2" />
        <circle cx="20" cy="9" r="2" />
        <circle cx="17" cy="20" r="2" />
        <circle cx="6" cy="19" r="2" />
        <circle cx="4" cy="8" r="2" />
      </g>
    </>
  ),
  'shake-off': (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 7V2m-3 3 3-3 3 3M17 15l4 3m-4 1 4-1-1-4M7 15l-4 3m1-4-1 4 4 1" />
    </>
  ),
  motive: (
    <>
      <rect x="2" y="8" width="20" height="10" rx="5" />
      <circle cx="7" cy="13" r="1.5" />
      <circle cx="17" cy="13" r="1.5" />
    </>
  ),
  immobilized: (
    <path d="M12 8v13M8 11h8M3 14a9 7 0 0 0 18 0M12 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />
  ),
  punch: (
    <path d="M10 5h9a3 3 0 0 1 3 3v7a4 4 0 0 1-4 4h-6a5 5 0 0 1-5-5V8a3 3 0 0 1 3-3ZM12 5v6M17 5v6M7 11h15M1 8h2M1 15h2" />
  ),
  kick: <path d="M7 2h7v10l6 3a3 3 0 0 1 2 3v2H7V2ZM7 16h7M2 7h2M1 12h3" />,
  charge: <path d="M2 12h11M9 7l5 5-5 5M2 6h4M2 18h4M19 2v20M22 6v12" />,
  'death-from-above': (
    <path d="M12 2v11m-5-5 5 5 5-5M3 21h18M5 17l-3-2M19 17l3-2" />
  ),
  push: <path d="M3 4v16M7 12h9m-4-4 4 4-4 4M20 4v3M20 10.5v3M20 17v3" />,
  trip: <path d="M2 21h20M14 2 9 17M2 10l5 1M22 15h-8m3-3-3 3 3 3" />,
  grapple: (
    <path d="M9 3a6 6 0 0 0 0 12h3M15 21a6 6 0 0 0 0-12h-3M13 3H9M11 21h4" />
  ),
  'damage-transfer': <path d="M12 3H4v18h8M8 12h13m-5-5-5 5 5 5" />,
  intercepted: (
    <>
      <path d="M3 21 14 10m-1-5 6-2-2 6-3 1-1-1V5ZM3 17v4h4" />
      <path d="m16 15 5 5m0-5-5 5" />
    </>
  ),
  'game-over': (
    <>
      <path d="M4 22V3h16v11H4" />
      <path
        d="M4 3h5.333v3.667H4ZM14.667 3H20v3.667h-5.333ZM9.333 6.667h5.334v3.666H9.333ZM4 10.333h5.333V14H4ZM14.667 10.333H20V14h-5.333Z"
        fill="currentColor"
        stroke="none"
      />
    </>
  ),
  'objective-missed': (
    <path d="M5 21V3M5 4h13l-3.5 4.5L18 13H5M15 16l6 6m0-6-6 6" />
  ),
  rescued: (
    <>
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="4" />
      <path d="m5 5 4.2 4.2M19 5l-4.2 4.2M5 19l4.2-4.2M19 19l-4.2-4.2" />
    </>
  ),
  'focus-fire': (
    <>
      <path d="M2 2l6 6m0-4v4H4M22 2l-6 6m0-4v4h4M12 22v-7m-3 3 3-3 3 3" />
      <circle cx="12" cy="11" r="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  overkill: (
    <path d="m9 1 1.5 5L15 3l-2 5 4 2-5 1 1 5-4-3.5L5 16l1-5.5-4-2L7 7l2-6ZM18 13l.8 2.7 2.7-.7-1.5 2.5 2 1.5-2.7.5-.3 2.5-2-2-2 1.5.5-2.7" />
  ),
  'last-stand': (
    <>
      <circle cx="12" cy="6" r="3" />
      <path d="M12 9v7m-4-4h8M9 21l3-5 3 5M3 5v14M21 5v14" />
    </>
  ),
} satisfies Record<string, React.ReactNode>;
