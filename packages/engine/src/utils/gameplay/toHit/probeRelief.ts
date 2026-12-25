/**
 * The to-hit relief of "Active Probes See Through Woods" (MegaMek
 * `tacops_bap`, TO:AR 6th p.97), MegaMek 48fcb2f64a1b
 * ComputeTerrainMods.java:311-336 and :400-409: -1 on a shot that runs
 * through woods, or at a target standing in woods, when the shooter or a
 * unit of its C3 network has a probe that reaches the target with no enemy
 * ECM on the line. The one owner for the preview, the declaration, the
 * computer and the simulator. It covers indirect fire, whose woods are those
 * on the spotter's line while the probe still measures from the shooter.
 */
import type {
  IGameState,
  IToHitModifierDetail,
  IUnitGameState,
} from '@/types/gameplay';
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import { TerrainType } from '@/types/gameplay/TerrainTypes';

import type { ILOSInterveningTerrainEffect } from '../lineOfSight';

import { hydrateC3NetworkStateFromGameState } from '../c3Network/stateHydration';
import { electronicWarfareFromUnits } from '../electronicWarfare/fromUnits';
import { probeRange } from '../electronicWarfare/probe';
import { isLineUnderECM } from '../electronicWarfare/status';
import { weaponAttackDistance } from '../weaponAttackDistance';

const isWoods = (terrain: TerrainType): boolean =>
  terrain === TerrainType.LightWoods || terrain === TerrainType.HeavyWoods;

export interface IProbeReliefShot {
  /** The battle as it stands; the rule is read from it. */
  readonly state: IGameState;
  readonly attackerId: string;
  readonly targetId: string;
  /** What the line of the shot passes through; empty without a line. */
  readonly interveningEffects: readonly ILOSInterveningTerrainEffect[];
  /** The target's own hex. */
  readonly targetTerrain: readonly ITerrainFeature[];
  /** Slots the simulator holds beside its state. */
  readonly manifestsByUnit?: ReadonlyMap<string, CriticalSlotManifest>;
}

/** The C3 units linked with the attacker (Game.getC3NetworkMembers). */
function c3Mates(
  state: IGameState,
  attackerId: string,
  manifestsByUnit: IProbeReliefShot['manifestsByUnit'],
): readonly IUnitGameState[] {
  const network = hydrateC3NetworkStateFromGameState(
    state,
    manifestsByUnit,
  )?.networks.find(({ members }) =>
    members.some(({ entityId }) => entityId === attackerId),
  );
  const linked = (network?.members ?? []).filter(
    (member) => member.operational && !member.ecmDisrupted,
  );
  const own = linked.find(({ entityId }) => entityId === attackerId);
  if (!own) return [];
  return linked.flatMap(({ entityId }) => {
    // `cutFrom`: enemy ECM or a lost master parts the two.
    const lent = entityId !== attackerId && !own.cutFrom?.includes(entityId);
    const unit = lent ? state.units[entityId] : undefined;
    return unit ? [unit] : [];
  });
}

export function probeWoodsRelief({
  state,
  attackerId,
  targetId,
  interveningEffects,
  targetTerrain,
  manifestsByUnit,
}: IProbeReliefShot): IToHitModifierDetail | null {
  if (!state.probesSeeThroughWoods || state.electromagneticInterference) {
    return null;
  }
  const attacker = state.units[attackerId];
  const target = state.units[targetId];
  if (!attacker || !target) return null;
  const woods =
    interveningEffects.some(({ terrain }) => isWoods(terrain)) ||
    targetTerrain.some(({ type }) => isWoods(type));
  if (!woods) return null;

  const ew = electronicWarfareFromUnits(state.units);
  const reachesTarget = (unit: IUnitGameState): boolean => {
    const range = probeRange(unit);
    return (
      range > 0 &&
      range >= weaponAttackDistance(unit, target) &&
      !unit.iNarcPods?.some((pod) => pod.podType === 'ecm') &&
      !isLineUnderECM(
        unit.position,
        unit.side,
        target.position,
        ew,
        state.ecmLineEndsOnly,
      )
    );
  };
  const own = reachesTarget(attacker);
  if (!own && !c3Mates(state, attackerId, manifestsByUnit).some(reachesTarget))
    return null;

  const name = own ? 'Active Probe' : 'Active Probe (C3)';
  return {
    name,
    value: -1,
    source: 'equipment',
    description: `${name}: -1 against woods`,
  };
}
