/**
 * Which roster units would die in the air of a contract battle, and why
 * (MegaMek 48fcb2f64 PlanetaryConditions.java:622-693). Read before the player
 * chooses and again at launch.
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IEnvironmentalConditions } from '@/types/gameplay';

import { airRefusal, isAirless } from '@/types/unit/CombatUnitFamily';

import { battleSetup } from '../encounter/buildEncounterFromScenario';
import { readUnitDesign } from '../maxState/readUnitDesign';

export type BattleAir = Pick<IEnvironmentalConditions, 'atmosphere' | 'taint'>;

/** The battle's air when some unit could die in it. */
export const harmfulBattleAir = (
  battle: IContractBattle | undefined,
): BattleAir | undefined =>
  harmfulAir(battle && battleSetup(battle).mapConfig.conditions);

/** Why each unit cannot go, by unit id. */
export type AirRefusals = ReadonlyMap<string, string>;

export const NO_AIR_REFUSALS: AirRefusals = new Map();

/** The air when some unit could die in it. */
export function harmfulAir(air: BattleAir | undefined): BattleAir | undefined {
  return air && (air.taint || isAirless(air.atmosphere))
    ? { atmosphere: air.atmosphere, taint: air.taint }
    : undefined;
}

/** The air a design cannot fight in; the rule comes with the battle engine. */
export async function designAirRefusal(
  unit: Parameters<typeof readUnitDesign>[0],
  air: BattleAir,
): Promise<string | undefined> {
  const [{ airDoom }, design] = await Promise.all([
    import('@/engine/adapters/CompendiumAdapter.air'),
    readUnitDesign(unit),
  ]);
  return design ? airRefusal(airDoom(design as IFullUnit), air) : undefined;
}

export async function readAirRefusals(
  units: readonly Pick<
    IRosterUnitProjection,
    'unitId' | 'unitRef' | 'sourceVersion'
  >[],
  air: BattleAir | undefined,
): Promise<AirRefusals> {
  if (!air) return NO_AIR_REFUSALS;
  const rows = await Promise.all(
    units.map(async ({ unitId, unitRef, sourceVersion }) => {
      const why =
        unitRef && (await designAirRefusal({ unitRef, sourceVersion }, air));
      return why ? [[unitId, `C${why.slice(1)}.`] as const] : [];
    }),
  );
  return new Map(rows.flat());
}
