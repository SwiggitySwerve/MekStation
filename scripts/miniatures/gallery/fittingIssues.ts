/**
 * The one rule for a variant fitting beside a gun without a good place. A
 * fitting answers only for what it changes: it is refused for an issue which
 * the plain build of the variant does not have, and for any against a gun,
 * tool or seat of its own.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';

export enum StockGapKind {
  /** No connection point holds the gun. */
  Missing = 'missing',
  /** A reviewed pair on one point. */
  Shared = 'shared',
  /** The roster cannot draw the weapon: no style, or no facing. */
  Withheld = 'withheld',
  /** Two guns run into each other at their table sizes. */
  Collision = 'collision',
  /** Armor or another gun stands in front of the muzzle. */
  Blocked = 'blocked',
  /** The gun hits the mech when the waist turns. */
  Twist = 'twist',
  /** A corner of the gun's back stands in the air. */
  Back = 'back',
}

/** The kinds which only a check against the drawn mech can find. */
export const CONTACT_KINDS = [
  StockGapKind.Collision,
  StockGapKind.Blocked,
  StockGapKind.Twist,
  StockGapKind.Back,
] as const;

/** The gaps a gun can have: no place, into another gun, a covered muzzle,
 * into the mech when the waist turns, or a back which stands in the air. */
export const isGunGap = (issue: string): boolean =>
  [StockGapKind.Missing, ...CONTACT_KINDS].some((k) =>
    issue.startsWith(k + ':'),
  );

/** Whether the issue names one of these guns, tools or seats. */
function names(issue: string, parts: readonly string[]): boolean {
  return issue
    .slice(issue.indexOf(':') + 1)
    .split('/')
    .some((at) =>
      parts.some(
        (p) => at === p || at.startsWith(p + '[') || at.startsWith(p + '@'),
      ),
    );
}

/** The issues which name none of these parts. */
export const besides = (
  issues: readonly string[],
  parts: readonly string[],
): string[] => issues.filter((issue) => !names(issue, parts));

const gapsOnly = (issues: readonly string[], own: readonly string[]) =>
  issues.every((issue) => isGunGap(issue) && !names(issue, own));

/** What a print with other guns carries on to a fitting which takes its whole
 * body: the gaps of those guns, never a twist or a fault of the body. */
export const donorGaps = (issues: readonly string[]): string[] =>
  issues.filter((issue) => isGunGap(issue) && !issue.startsWith('twist:'));

export interface IFittingGate {
  /** The fitted build's issues, or the plain ones where none were judged. */
  readonly fitted: Readonly<Record<MountLevel, readonly string[]>>;
  /** The guns, tools and seats of the last build which was accepted. */
  readonly own: readonly string[];
  /** Judge one level of a fitted build and keep its issues if it passes. */
  allows(
    level: MountLevel,
    issues: readonly string[],
    own: readonly string[],
    plain?: readonly string[],
  ): boolean;
}

/** One gate serves one attempt. Without a plain build any issue refuses. */
export function fittingGate(
  studio: readonly string[] = [],
  board: readonly string[] = [],
): IFittingGate {
  const fitted = { studio, board };
  let held: readonly string[] = [];
  return {
    fitted,
    get own() {
      return held;
    },
    allows(
      level,
      issues,
      own,
      plain = level === MountLevel.Studio ? studio : board,
    ) {
      if (
        issues.some((issue) => !plain.includes(issue)) ||
        !gapsOnly(issues, own)
      )
        return false;
      fitted[level] = issues;
      held = own;
      return true;
    },
  };
}

/** The same rule for a written record, which keeps the fitted issues only. */
export function keepsOnlyGaps(
  variant: {
    readonly clear: boolean;
    readonly studio: readonly string[];
    readonly board: readonly string[];
  },
  own: readonly string[] = [],
): boolean {
  const issues = [...variant.studio, ...variant.board];
  return variant.clear === !issues.length && gapsOnly(issues, own);
}

/** The guns of a build which have a place; the build reports the others. */
export function placedGuns<T extends { readonly instanceId: string }>(
  weapons: readonly T[],
  issues: readonly string[],
): T[] {
  return weapons.filter((w) => !issues.includes('missing:' + w.instanceId));
}
