/** The enemy units of a contract battle, sized to the units the player sends. */
import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { Faction, getRAT, selectUnitsFromRAT } from '@/constants/scenario/rats';
import { OPFOR_BV_TOLERANCE } from '@/services/generators/OpForGeneratorService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { Era } from '@/types/temporal/Era';

import { stableStringHash } from './materializeCampaignMissionEncounter.forceUnits';

/** A faction not listed fields the general table. */
const TABLES: Readonly<Record<string, Faction>> = {
  Steiner: Faction.LYRAN_COMMONWEALTH,
  Davion: Faction.FEDERATED_SUNS,
  Kurita: Faction.DRACONIS_COMBINE,
  Wolf: Faction.CLAN_WOLF,
  'Jade Falcon': Faction.CLAN_WOLF,
  'Ghost Bear': Faction.CLAN_WOLF,
};

/** Forces drawn before the one closest to the wanted strength is taken. */
const DRAWS = 40;
/** The enemy may outnumber the player by this many units, up to a company. */
const EXTRA_UNITS = 2;
const MAX_UNITS = 12;

export function selectBattleOpponents({
  battle,
  playerBV,
  playerUnits,
  seed,
}: {
  readonly battle: Pick<IContractBattle, 'id' | 'enemy' | 'strengthPercent'>;
  readonly playerBV: number;
  readonly playerUnits: number;
  readonly seed: string;
}): readonly { readonly unitRef: string; readonly bv: number }[] {
  const target = (playerBV * battle.strengthPercent) / 100;
  const table = getRAT(
    TABLES[battle.enemy] ?? Faction.PIRATES,
    Era.CLAN_INVASION,
  );
  const random = new SeededRandom(stableStringHash(`${seed}:${battle.id}`));
  const draws = Array.from({ length: DRAWS }, () =>
    selectUnitsFromRAT(table, target, {
      maxUnits: Math.min(playerUnits + EXTRA_UNITS, MAX_UNITS),
      bvTolerance: OPFOR_BV_TOLERANCE,
      randomFn: () => random.next(),
    }),
  );
  const miss = (units: (typeof draws)[number]): number =>
    Math.abs(units.reduce((sum, { bv }) => sum + bv, 0) - target);
  const best = draws.reduce((a, b) => (miss(b) < miss(a) ? b : a));
  // A force too weak for any unit in the table meets the lightest one there is.
  const force = best.length
    ? best
    : [
        [
          ...table.entries,
          ...getRAT(Faction.PIRATES, Era.CLAN_INVASION).entries,
        ].reduce((a, b) => (b.bv < a.bv ? b : a)),
      ];
  return force.map(({ sourceUnitId, bv }) => ({ unitRef: sourceUnitId, bv }));
}
