/**
 * MekStation emblem and original vector lettering for navigation.
 *
 * The wordmark is hand-built on a 20-unit cap grid with 4-unit strokes and a
 * chamfered top-left / bottom-right corner motif taken from the hex badge.
 * "MEK" uses the badge cyan and "STATION" follows the theme text colour, so
 * the mark reads on every dark theme without a framing block.
 *
 * @spec openspec/changes/compact-battle-header/specs/app-navigation/spec.md
 */
import React from 'react';

import { MekStationIcon } from './icons/NavigationIcons';

/** Cyan sampled from the badge outline in /icons/icon-128x128.png. */
const BADGE_CYAN = '#62f6ee';

const WORDMARK_WIDTH = 159.5;
const WORDMARK_HEIGHT = 20;

const MEK_PATH =
  'M0 20L0 3L3 0L6 0L9 6L12 0L15 0L18 3L18 20L14 20L14 7L10.5 14L7.5 14L4 7L4 20Z' +
  'M21 3L24 0L34 0L34 4L25 4L25 8L32 8L32 12L25 12L25 16L34 16L34 20L21 20Z' +
  'M37 3L40 0L41 0L41 8L46.5 0L51.5 0L45 10L52 20L47 20L41 11.5L41 20L37 20Z';

const STATION_PATH =
  'M57.5 0L68.5 0L68.5 4L58.5 4L58.5 8L65.5 8L68.5 11L68.5 17L65.5 20L54.5 20L54.5 16L64.5 16L64.5 12L57.5 12L54.5 9L54.5 3Z' +
  'M71.5 3L74.5 0L85.5 0L85.5 4L80.5 4L80.5 20L76.5 20L76.5 4L71.5 4Z' +
  'M86.5 20L86.5 6L92.5 0L95.5 0L101.5 6L101.5 20L97.5 20L97.5 14L90.5 14L90.5 20Z' +
  'M90.5 10L97.5 10L97.5 7.7L94.8 5L93.2 5L90.5 7.7Z' +
  'M102.5 3L105.5 0L116.5 0L116.5 4L111.5 4L111.5 20L107.5 20L107.5 4L102.5 4Z' +
  'M119.5 3L122.5 0L123.5 0L123.5 20L119.5 20Z' +
  'M129.5 0L141.5 0L141.5 17L138.5 20L126.5 20L126.5 3Z' +
  'M130.5 4L137.5 4L137.5 16L130.5 16Z' +
  'M144.5 3L147.5 0L149.5 0L155.5 10.5L155.5 0L159.5 0L159.5 17L156.5 20L154.5 20L148.5 9.5L148.5 20L144.5 20Z';

/** The editor already has a named hamburger button. Its brand yields space
 * to the editor commands on a phone, then shows the emblem before the wordmark. */
export function MekStationBrand({
  editor = false,
}: {
  readonly editor?: boolean;
}): React.ReactElement {
  return (
    <span
      className={`text-text-theme-primary items-center gap-[6px] ${editor ? 'hidden md:flex' : 'flex'}`}
    >
      <MekStationIcon size={40} className="shrink-0" decorative />
      <svg
        viewBox={`0 0 ${WORDMARK_WIDTH} ${WORDMARK_HEIGHT}`}
        aria-hidden="true"
        focusable="false"
        data-testid="mekstation-wordmark"
        className={`h-[14px] w-auto shrink-0 ${editor ? 'hidden lg:block' : ''}`}
        shapeRendering="geometricPrecision"
      >
        <path d={MEK_PATH} fill={BADGE_CYAN} />
        <path d={STATION_PATH} fill="currentColor" fillRule="evenodd" />
      </svg>
      {!editor && <span className="sr-only">MekStation</span>}
    </span>
  );
}
