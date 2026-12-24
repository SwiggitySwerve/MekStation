/**
 * Where the gallery cuts a body whose section is lost, for bodies that are
 * split to suit. fitGalleryCuts() in ../gallery/cuts.ts and the template in
 * miniatureHierarchy/bodySegmentation.ts own both numbers and export neither.
 */

/** A lost side torso comes off at this share of the body's whole width from
 * the middle (bodySegmentation.ts). */
export const SIDE_CUT_SHARE = 0.16;

/** A lost head comes off this far below the eye paint. It is the gallery's
 * minimum: cuts.ts takes the half height of the source row's cockpit where that
 * is more, so this holds only for rows with one of at most 4. */
export const HEAD_DROP = 4;
