import React from 'react';

// Two facets keep the blades silver on every background. A dark edge
// separates the blades where they cross.
const silverSword = (
  <g strokeWidth="1" className="stroke-slate-700">
    <path
      data-silver-blade=""
      className="fill-slate-300"
      d="M1.5 1.5 7 3l11 11-4 4L3 7Z"
    />
    <path
      className="fill-slate-50 stroke-none"
      d="M2.6 2.6 6.7 3.6 17 14l-1.6 1.6Z"
    />
    <path className="stroke-slate-400" strokeWidth="3" d="m16 16 5 5" />
    <path
      className="stroke-slate-100"
      strokeWidth="2"
      d="m12.5 18.5 6-6m1.5 9.5 2-2"
    />
  </g>
);

/** The app's one drawing of crossed swords, on the 24-unit icon grid. It has its own silver, not the text colour. */
export const crossedSwords = (
  <>
    <g transform="translate(24 0) scale(-1 1)">{silverSword}</g>
    {silverSword}
  </>
);
