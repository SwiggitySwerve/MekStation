/**
 * Display names for tabletop overhead tags: the chassis name players say
 * aloud ("Wasp", "Stinger", "Wolverine") instead of the model code, with a
 * stable per-side ordinal when one side fields the same design twice.
 *
 * Callers pass only tokens the viewer can see (`isTokenVisibleToViewer`), so
 * ordinals never count hidden or last-known contacts.
 */
import type { GameSide } from '@/types/gameplay';

import { slotOfUnit } from '@/utils/gameplay/spareUnits';

/** One visible unit's identity for its tag. */
export interface ILabelNameInput {
  readonly unitId: string;
  readonly name: string;
  /** The design alone, where `name` also tells the pilot. */
  readonly designName?: string;
  readonly designation: string;
  readonly side: GameSide;
  /** Marked "AI": the computer plays it for its side. */
  readonly playedBy?: 'computer';
}

export interface ILabelName {
  /** Chassis and role without the duplicate number or computer mark. */
  readonly base: string;
  /** "Wasp", "Wasp 2" or "Wasp (AI)" — the tag text at full size. */
  readonly full: string;
  /** Mark a clipped chassis before the ordinal and computer mark ("Wolv… 2 (AI)"), if crowded. */
  readonly short: string;
  /** The unit's own full name for accessible text ("Wasp WSP-1A"). */
  readonly accessible: string;
  /** 1-based ordinal among same-design units on the side, or null. */
  readonly ordinal: number | null;
}

/** Keep the map's number and computer mark in a narrow battle control. */
export function compactMapName(tag: ILabelName): string {
  return tag.full.length <= 12 ? tag.full : tag.short;
}

const MAX_FULL_CHARS = 18;
const SHORT_CHARS = 4;

// The gun and its carriages share a chassis and model code. Dropping the
// entire suffix would make a loader look like the gun it supplies.
const carriageNames: ReadonlyMap<string, string> = new Map([
  ['Ammunition Carriage', 'Ammo'],
  ['Ammunition Loader Carriage', 'Loader'],
  ['Drone Command Carriage', 'Drone Cmd'],
  ['Support Carriage', 'Support'],
]);

/** A word that is a model code rather than part of the chassis name. */
function isModelCodeWord(word: string): boolean {
  return /\d/.test(word) || /^[A-Z]{1,4}-/.test(word) || /^\(.*\)$/.test(word);
}

/** "Wasp WSP-1A" → "Wasp"; "Schrek PPC Carrier" stays whole. */
export function shortDisplayName(name: string, designation: string): string {
  const artillery =
    /^Mobile Long Tom Artillery LT-MOB-\S+(?: \(([^)]+)\))?/.exec(name);
  if (artillery) {
    const role = carriageNames.get(artillery[1]);
    return role ? `Long Tom ${role}` : 'Long Tom';
  }
  const words = name.trim().split(/\s+/).filter(Boolean);
  const chassis: string[] = [];
  for (const word of words) {
    if (isModelCodeWord(word)) break;
    chassis.push(word);
  }
  let base = chassis.join(' ');
  if (base === 'Demolisher II Heavy Tank') return 'Demolisher II';
  if (base.length === 0) base = designation.trim() || name.trim();
  if (base.length > MAX_FULL_CHARS) {
    base = `${base.slice(0, MAX_FULL_CHARS - 1).trimEnd()}…`;
  }
  return base;
}

function abbreviate(base: string): string {
  const compact = base.replace(/…$/, '');
  return compact.length <= SHORT_CHARS
    ? compact
    : compact.slice(0, SHORT_CHARS).trimEnd() + '…';
}

/**
 * Names for every input, keyed by unit id. Same-design units on one side
 * are numbered by unit id order, which is independent of token array order
 * and of the camera, so a tag keeps its number as units move. A sandbox unit
 * and its spares are one place and share its number.
 */
export function deriveLabelNames(
  inputs: readonly ILabelNameInput[],
): ReadonlyMap<string, ILabelName> {
  const groups = new Map<string, ILabelNameInput[]>();
  const bases = new Map<string, string>();
  for (const input of inputs) {
    const base = shortDisplayName(
      input.designName ?? input.name,
      input.designation,
    );
    bases.set(input.unitId, base);
    const key = `${input.side}\u0000${base.toLowerCase()}`;
    const group = groups.get(key);
    if (group) group.push(input);
    else groups.set(key, [input]);
  }

  const names = new Map<string, ILabelName>();
  for (const group of Array.from(groups.values())) {
    const places = [
      ...new Set(group.map(({ unitId }) => slotOfUnit(unitId))),
    ].sort();
    group.forEach((input) => {
      const base = bases.get(input.unitId) ?? input.name;
      const ordinal =
        places.length > 1 ? places.indexOf(slotOfUnit(input.unitId)) + 1 : null;
      const suffix =
        (ordinal === null ? '' : ` ${ordinal}`) +
        (input.playedBy ? ' (AI)' : '');
      names.set(input.unitId, {
        base,
        full: `${base}${suffix}`,
        short: `${abbreviate(base)}${suffix}`,
        accessible: input.name.trim() || base,
        ordinal,
      });
    });
  }
  return names;
}
