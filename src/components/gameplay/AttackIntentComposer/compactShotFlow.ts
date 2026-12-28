import type {
  IHexCoordinate,
  IToHitModifier,
  IWeaponStatus,
} from '@/types/gameplay';

import { isOperationalWeaponStatus } from '@/utils/gameplay/combatProjection';
import { hasGunneryAptitude } from '@/utils/gameplay/naturalAptitude';
import { isBaseModifier } from '@/utils/gameplay/toHit/calculationAudit.modifiers';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';

import type { ICompactShooting } from '../compactBattle/useBattleShots';
import type { IWeaponPaletteRow } from './composer.types';

import { recordSheetWeaponLocationLabels } from '../recordSheetLiveFacts';
import { unaimedMount } from '../unaimedMount';
import { weaponDisplayName } from '../weaponDisplayName';

/** A mount the player can aim at a unit now. */
export function readyMount(w: IWeaponStatus): boolean {
  return (
    isOperationalWeaponStatus(w) &&
    !w.firedThisTurn &&
    !unaimedMount(w.id, w.name)
  );
}

export interface IRankedTarget {
  readonly id: string;
  readonly number?: number;
  readonly hex: IHexCoordinate;
  readonly distance: number;
  readonly need: number;
  readonly chance: number;
}

/** The same enemy is selectable directly on the field or in this list.
 * On equal odds show closer enemies first, keeping the roster order on ties. */
export function rankTargets(
  shooting: Pick<ICompactShooting, 'choices'> &
    Partial<Pick<ICompactShooting, 'targetNumbers' | 'context'>>,
): readonly IRankedTarget[] {
  const aptitude = hasGunneryAptitude(shooting.context?.unit?.abilities);
  return Array.from(shooting.choices, ([id, { combat, option }]) => ({
    id,
    number: shooting.targetNumbers?.get(id),
    hex: combat.hex,
    distance: combat.distance,
    need: option.toHitNumber,
    chance: getTwoD6HitProbability(option.toHitNumber, aptitude),
  }))
    .filter((t) => t.chance > 0)
    .sort((a, b) => b.chance - a.chance || a.distance - b.distance);
}

export function weaponStamp(
  row: IWeaponPaletteRow,
  rows: readonly IWeaponPaletteRow[],
  quad: boolean,
): {
  readonly name: string;
  readonly part: string;
  readonly full: string;
  readonly label: string;
} {
  const loc = recordSheetWeaponLocationLabels(row.location, quad);
  const matches = rows.filter(
    (w) => w.location === row.location && w.weaponName === row.weaponName,
  );
  const number = matches.length > 1 ? ' ' + (matches.indexOf(row) + 1) : '';
  const name = weaponDisplayName(row.weaponName);
  return {
    name,
    part: loc.short + number,
    full: loc.full + number,
    label: row.weaponName + ' · ' + loc.full + number,
  };
}

export function signedModifier(m: IToHitModifier): string {
  return (isBaseModifier(m) || m.value < 0 ? '' : '+') + String(m.value);
}
