/**
 * Facing picker tables shared by the grid and dial layouts, so the world
 * compass names and arrow glyphs have one owner.
 */
import { HEX6_LABELS } from '@/lib/battle-session/facingRules';
import { Facing } from '@/types/gameplay';

/** World compass name of each facing, shared by every picker layout. */
export const FACING_LABELS: Readonly<Record<Facing, string>> = {
  [Facing.North]: HEX6_LABELS[Facing.North],
  [Facing.Northeast]: HEX6_LABELS[Facing.Northeast],
  [Facing.Southeast]: HEX6_LABELS[Facing.Southeast],
  [Facing.South]: HEX6_LABELS[Facing.South],
  [Facing.Southwest]: HEX6_LABELS[Facing.Southwest],
  [Facing.Northwest]: HEX6_LABELS[Facing.Northwest],
};

/** The six facings in clockwise order from north. */
export const FACING_ORDER: readonly Facing[] = [
  Facing.North,
  Facing.Northeast,
  Facing.Southeast,
  Facing.South,
  Facing.Southwest,
  Facing.Northwest,
];

/** 24px glyph paths for the grid layout's fixed compass arrows. */
export const FACING_ARROW_PATHS = {
  north: 'M12 19V5m-5 5 5-5 5 5',
  northwest: 'M18 18 6 6m0 6V6h6',
  northeast: 'M6 18 18 6M12 6h6v6',
  southwest: 'M18 6 6 18m6 0H6v-6',
  southeast: 'M6 6 18 18h-6m6 0v-6',
  south: 'M12 5v14m5-5-5 5-5-5',
} as const;
