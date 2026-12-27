import type { IApplyAttackInput } from '@/engine/InteractiveSession.actions';
import type { IWeapon } from '@/simulation/ai/types';
import type {
  ICombatRangeHex,
  IGameState,
  IGameSession,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';

import { Facing } from '@/types/gameplay';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { resolveAttackerTorsoFacing } from '@/utils/gameplay/weaponMountFiringArc';
import { entryAt, itemAt } from '@/utils/indexed';

import {
  createTacticalMapTerrainGrid,
  overrideTacticalMapTokens,
} from './tactical-map.fixture-helpers';
import {
  tacticalMapCombatState,
  tacticalMapHexTerrain,
  tacticalMapTokens,
  tacticalMapUnitWeapons,
} from './tactical-map.fixtures';

export function tacticalMapCombatGrid(): IHexGrid {
  return createTacticalMapTerrainGrid(tacticalMapHexTerrain);
}

function tacticalMapGameUnits(
  tokens: readonly IUnitToken[] = tacticalMapTokens,
): readonly IGameUnit[] {
  return tokens.map((token) => ({
    id: token.unitId,
    name: token.name,
    side: token.side,
    unitRef: token.unitId,
    pilotRef: `${token.unitId}-pilot`,
    gunnery: 4,
    piloting: 5,
  }));
}

function overlayUnitStates(
  units: IGameState['units'],
  overrides: IGameState['units'],
): IGameState['units'] {
  return {
    ...units,
    ...Object.fromEntries(
      Object.entries(overrides).map(([unitId, unitState]) => [
        unitId,
        {
          ...units[unitId],
          ...unitState,
          // Placement replaces the initial facing just as a movement event does.
          secondaryFacing:
            unitState.secondaryFacing ?? resolveAttackerTorsoFacing(unitState),
          torsoTwist: unitState.torsoTwist,
        },
      ]),
    ),
  };
}

export function tacticalMapCombatSession({
  tokens = tacticalMapTokens,
  combatState = tacticalMapCombatState,
}: {
  readonly tokens?: readonly IUnitToken[];
  readonly combatState?: IGameState;
} = {}): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 3,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    tacticalMapGameUnits(tokens),
  );
  session = startGame(session, itemAt(tacticalMapTokens, 0).side);
  session = rollInitiative(session);
  session = advancePhase(session);
  session = advancePhase(session);

  // A new state, never an edit of the folded one: the overlay is no event's
  // fold, so the first append refolds from the log and drops it, as before.
  return {
    ...session,
    currentState: {
      ...session.currentState,
      units: overlayUnitStates(session.currentState.units, combatState.units),
      ...(combatState.c3State ? { c3State: combatState.c3State } : {}),
    },
  };
}

export function weaponStatusToCommitWeapon(status: IWeaponStatus): IWeapon {
  return {
    id: status.id,
    name: status.name,
    shortRange: status.ranges.short,
    mediumRange: status.ranges.medium,
    longRange: status.ranges.long,
    extremeRange: status.ranges.extreme,
    damage: typeof status.damage === 'number' ? status.damage : 0,
    heat: status.heat,
    minRange: status.ranges.minimum ?? 0,
    location: status.location,
    ammoPerTon:
      status.ammoRemaining === undefined
        ? -1
        : Math.max(1, status.ammoMax ?? status.ammoRemaining),
    destroyed: status.destroyed,
    mountingArc: status.mountingArc,
    mountingArcs: status.mountingArcs,
    isTorpedo: status.isTorpedo,
  };
}

export function tacticalMapWeaponsByUnit(): Map<string, readonly IWeapon[]> {
  return new Map(
    Object.entries(tacticalMapUnitWeapons).map(([unitId, weapons]) => [
      unitId,
      weapons.map(weaponStatusToCommitWeapon),
    ]),
  );
}

export const tacticalMapOutOfRangeGrid = tacticalMapCombatGrid();
const tacticalMapOutOfRangeAttackerToken = tacticalMapTokens.find(
  (token) => token.unitId === 'attacker',
);

if (!tacticalMapOutOfRangeAttackerToken) {
  throw new Error('Missing tactical-map attacker token');
}

export const tacticalMapOutOfRangeAttacker = tacticalMapOutOfRangeAttackerToken;

export function requireCombatProjection(
  projection: ICombatRangeHex | undefined,
  label = 'out-of-range',
): ICombatRangeHex {
  if (!projection) {
    throw new Error(`Expected tactical-map ${label} combat projection`);
  }
  return projection;
}

export function tacticalMapSelectedWeapons(
  weaponIds: readonly string[],
): readonly IWeaponStatus[] {
  return weaponIds.map((weaponId) => {
    const weapon = entryAt(tacticalMapUnitWeapons, 'attacker').find(
      (candidate) => candidate.id === weaponId,
    );
    if (!weapon) throw new Error(`Missing tactical-map weapon ${weaponId}`);
    return weapon;
  });
}

/** A committed attack by `attacker` over a freshly built session and weapon map. */
export function tacticalMapAttackCommitInput({
  tokens,
  combatState,
  targetId,
  weaponIds,
  grid,
}: {
  readonly tokens?: readonly IUnitToken[];
  readonly combatState?: IGameState;
  readonly targetId: string;
  readonly weaponIds: readonly string[];
  readonly grid: IHexGrid;
}): IApplyAttackInput {
  return {
    session: tacticalMapCombatSession({ tokens, combatState }),
    weaponsByUnit: tacticalMapWeaponsByUnit(),
    attackerId: 'attacker',
    targetId,
    weaponIds,
    grid,
  };
}

type TacticalMapDuelist = {
  readonly name: string;
  readonly designation: string;
  readonly position: IHexCoordinate;
};

/**
 * The shared tokens laid out for one southeast-facing attacker and one active
 * target in the blocked target's place, with the occluded token moved aside.
 */
export function tacticalMapDuelTokens(
  attacker: TacticalMapDuelist,
  target: TacticalMapDuelist & { readonly unitId: string },
): readonly IUnitToken[] {
  return overrideTacticalMapTokens(tacticalMapTokens, {
    attacker: { ...attacker, facing: Facing.Southeast },
    'blocked-target': { ...target, isActiveTarget: true },
    occluded: {
      position: { q: -3, r: 3 },
      isActiveTarget: false,
      isValidTarget: false,
    },
  });
}
