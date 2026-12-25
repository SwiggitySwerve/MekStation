import type {
  ICombatRangeHex,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
  IUnitToken,
  IWeaponAttack,
  IWeaponStatus,
  WeaponFireMode,
} from '@/types/gameplay';

import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import { GameSide } from '@/types/gameplay';
/**
 * The committed attack projection: the shared combat projection of one
 * declared volley at its target hex. The engine stamps it on AttackDeclared
 * (InteractiveSession.actions.attackProjection) and the solo battle board
 * forecasts each weapon from it before the player proposes the attack, so the
 * preview and the record have this one owner.
 */
import { entryAt } from '@/utils/indexed';

import { platoonAttackAmmoRemaining } from './ammoTracking/weapons';
import { declaredWeaponIdsForTurn } from './attackLegality';
import { attackingUnitIdsForState } from './attackResolutionLifecycle';
import { fireTargetsThisTurn } from './attackTargets';
import { deriveCombatRangeHexes } from './combatProjection';
import {
  combatStateForProjection,
  combatStateWithRosterUnitTypes,
} from './combatProjection.state';
import { capacitorRow } from './gameState/switchedEquipmentState';
import { coordToKey } from './hexMath';
import { weaponRangeProfile } from './range';
import { recordedFiringFacts } from './recordedFiringFacts';
import { effectiveWeaponLocation } from './weaponMountArcProfile';

/** What the projection reads of an attack declaration. */
export interface ICommittedAttackProjectionInput {
  readonly session: IGameSession;
  /** Without a grid that holds the target hex there is no projection. */
  readonly grid?: IHexGrid;
  readonly attackerId: string;
  readonly targetId: string;
  /** All targets of the volley this attack is part of, the primary first. */
  readonly volleyTargetIds?: readonly string[];
  /** Requested per-weapon fire modes. */
  readonly weaponModesByWeaponId?: Readonly<Record<string, WeaponFireMode>>;
}

const enemyOf = (side: GameSide): GameSide =>
  side === GameSide.Player ? GameSide.Opponent : GameSide.Player;

export function projectionTokensForSession(
  session: IGameSession,
  attackerId: string,
  targetId: string,
): readonly IUnitToken[] {
  const unitsById = new Map(session.units.map((unit) => [unit.id, unit]));
  const attackerSide = session.currentState.units[attackerId]?.side;

  return Object.entries(session.currentState.units).map(([unitId, state]) => {
    const unit = unitsById.get(unitId);
    return unitStateToToken(
      unitId,
      state,
      {
        name: unit?.name ?? unitId,
        // The named target reads as an enemy: missiles a Nemesis pod draws are
        // projected at a friendly unit.
        side:
          unitId === targetId && state.side === attackerSide
            ? enemyOf(state.side)
            : state.side,
        unitType: unit?.unitType,
      },
      {
        isSelected: unitId === attackerId,
        isValidTarget:
          unitId === targetId ||
          (attackerSide !== undefined &&
            state.side !== attackerSide &&
            !state.destroyed),
        isActiveTarget: unitId === targetId,
      },
    );
  });
}

export function weaponStatusForAttack(
  weapon: IWeaponAttack,
  unit: IUnitGameState,
  requestedMode?: WeaponFireMode,
): IWeaponStatus {
  return {
    id: weapon.weaponId,
    name: weapon.weaponName,
    category: weapon.category,
    // The builder defaults an unspecified request to Direct. Preserve that
    // distinction until the board has established the actual trajectory.
    mode:
      weapon.mode === 'Indirect' || requestedMode !== undefined
        ? weapon.mode
        : undefined,
    ...(weapon.aimedLocation && { aimedLocation: weapon.aimedLocation }),
    location:
      effectiveWeaponLocation(unit, {
        id: weapon.weaponId,
        location: weapon.location,
      }) ??
      weapon.vehicleMountLocation ??
      'unknown',
    ammoRemaining: platoonAttackAmmoRemaining(unit, weapon),
    ...capacitorRow(unit, weapon.weaponId),
    mountingArc: weapon.mountingArc,
    mountingArcs: weapon.mountingArcs,
    vehicleMountLocation: weapon.vehicleMountLocation,
    vehicleIsTurretMounted: weapon.vehicleIsTurretMounted,
    destroyed: false,
    firedThisTurn: false,
    heat: weapon.heat,
    damage: weapon.damage,
    ranges: weaponRangeProfile(weapon),
    ...(weapon.inFlight
      ? { inFlight: true, attackValues: weapon.attackValues }
      : {}),
    ...(weapon.underWater ? { underWater: weapon.underWater } : {}),
    isTorpedo: weapon.isTorpedo,
    // Audit B-1 (W1.1): carry the called-shot election into the committed
    // projection so its hydrated attacker state matches declareAttack's and
    // the engine's AttackDeclared enrichment never stamps a number missing
    // the +3 modifier.
    calledShot: weapon.calledShot,
    teammateCalledShot: weapon.teammateCalledShot,
  };
}

/**
 * Range, arc, line of sight and to-hit for these weapon attacks at the target
 * hex. Undefined when the target hex is off the grid or the attacker has no
 * token.
 */
export function projectCommittedAttack({
  input,
  weaponAttacks,
  targetHex,
}: {
  readonly input: ICommittedAttackProjectionInput;
  readonly weaponAttacks: readonly IWeaponAttack[];
  readonly targetHex: IHexCoordinate;
}): ICombatRangeHex | undefined {
  if (!input.grid?.hexes.has(coordToKey(targetHex))) return undefined;

  const tokens = projectionTokensForSession(
    input.session,
    input.attackerId,
    input.targetId,
  );
  const attacker = tokens.find((token) => token.unitId === input.attackerId);
  if (!attacker) return undefined;

  const combatState = combatStateWithRosterUnitTypes(
    combatStateForProjection(input.session.currentState),
    input.session.units,
  );

  return deriveCombatRangeHexes({
    attacker,
    targetUnitId: input.targetId,
    firedTargetIds: fireTargetsThisTurn(
      input.session,
      input.attackerId,
      input.volleyTargetIds,
    ),
    declaredWeaponIds: declaredWeaponIdsForTurn(
      input.session,
      input.attackerId,
    ),
    attackingUnitIds: attackingUnitIdsForState(
      input.session.currentState,
      input.session.events,
    ),
    firingFactsByUnit: recordedFiringFacts(
      input.session.currentState,
      input.session.events,
      input.session.units,
    ),
    hexes: [targetHex],
    grid: input.grid,
    tokens,
    weapons: weaponAttacks.map((weapon) =>
      weaponStatusForAttack(
        weapon,
        entryAt(combatState.units, input.attackerId),
        input.weaponModesByWeaponId?.[weapon.weaponId],
      ),
    ),
    combatState,
    optionalRules: input.session.config.optionalRules,
    environmentalConditions: input.session.config.environmentalConditions,
  })[0];
}
