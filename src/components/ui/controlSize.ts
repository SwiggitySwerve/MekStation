/**
 * The one touch rule of the app: 44 px for touch and on a phone-sized screen,
 * 32 px with a mouse from 768 px. Buttons, icon buttons and compact fields all
 * take it from here, so they line up in one row.
 */
export const CONTROL_HEIGHT = 'min-h-[44px] md:pointer-fine:min-h-8';

/** The same rule for a square control. */
export const CONTROL_SQUARE =
  'h-[44px] w-[44px] md:pointer-fine:h-8 md:pointer-fine:w-8';
