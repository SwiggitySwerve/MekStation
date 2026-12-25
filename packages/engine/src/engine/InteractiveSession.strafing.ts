import type { IWeapon } from '@/simulation/ai/types';
/**
 * A strafing run: an aircraft fires its energy weapons at everyone in up to
 * five hexes it flew over in a line, friends too, and at the woods and the
 * building there. Each weapon rolls against each of them and heats the aircraft
 * once. The screen's preview and the order are the same declaration. MegaMek
 * 48fcb2f64, FiringDisplay.java:1480-1560.
 */
import type {
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
  IHexAttackDeclaredPayload,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { GameEventType, GamePhase } from '@/types/gameplay';
import { unitsOverHex } from '@/utils/gameplay/aerospace/flightAttack';
import {
  hexBefore,
  strafeBlockedReason,
  strafeWeaponBlockedReason,
  withStrafing,
} from '@/utils/gameplay/aerospace/strafing';
import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import { lockAttack } from '@/utils/gameplay/gameSession';
import {
  assertActiveUnit,
  GameplayActionRefused,
  isActivationComplete,
} from '@/utils/gameplay/gameSessionActivation';
import { appendThroughView } from '@/utils/gameplay/gameSessionEvents';
import { isAirborneGameUnit } from '@/utils/gameplay/groundToGround';
import { appendHexAttack, previewHexAttack } from '@/utils/gameplay/hexAttack';
import { coordToKey, hexEquals } from '@/utils/gameplay/hexMath';
import { hexTargetKinds } from '@/utils/gameplay/hexTarget';
import { isSmallUnit } from '@/utils/gameplay/infantry/identity';
import { maximumBuildingHeight } from '@/utils/gameplay/lineOfSight.terrain';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';
import {
  calculateStrafingTerrainModifier,
  targetTopHeight,
} from '@/utils/gameplay/toHit';
import {
  buildViewerVisibility,
  isUnitHiddenFromViewer,
} from '@/utils/gameplay/viewerVisibility';

import type { IInteractiveSessionRuntimeContext } from './InteractiveSession.runtime';

import { declareInteractiveSessionAttackGroup } from './InteractiveSession.actions.attack';
import { tryFinalizeAndPublishInteractiveSession } from './InteractiveSession.lifecycle';

export interface IStrafeOrder {
  readonly attackerId: string;
  /** One to five hexes in the order they were flown over. */
  readonly hexes: readonly IHexCoordinate[];
  readonly weaponIds: readonly string[];
}

interface IStrafeView {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly attackerId: string;
}

interface IStrafeInput extends IStrafeOrder, IStrafeView {
  readonly weaponsByUnit: ReadonlyMap<string, readonly IWeapon[]>;
}

type StrafeResult =
  | {
      readonly ok: true;
      readonly session: IGameSession;
      /** One declaration for each unit its side sees in the hexes. */
      readonly shots: readonly IAttackDeclaredPayload[];
      /** One each for the woods, the ice and the building of each hex. */
      readonly terrain: readonly IHexAttackDeclaredPayload[];
    }
  | { readonly ok: false; readonly reason: string };

/** Whom a run over `hexes` fires at (FiringDisplay.java:1488-1500). */
function unitsInRun(
  view: IStrafeView,
  hex: IHexCoordinate,
): readonly IUnitGameState[] {
  const { session, attackerId } = view;
  const sheltered = terrainInRun(view, hex).includes('building');
  return Object.values(session.currentState.units).filter(
    (unit) =>
      unit.id !== attackerId &&
      hexEquals(unit.position, hex) &&
      !unit.destroyed &&
      !unit.hasRetreated &&
      !unit.hasEjected &&
      !isAirborneGameUnit(unit) &&
      swarmHostId(unit) === undefined &&
      !(sheltered && isSmallUnit(unit)),
  );
}

/** The woods, the ice and the building a run over the hex fires at. */
export function terrainInRun(
  { session, grid }: IStrafeView,
  hex: IHexCoordinate,
): readonly ('woods' | 'ice' | 'building')[] {
  const kinds = hexTargetKinds(
    grid.hexes.get(coordToKey(hex)),
    session.config.optionalRules,
  );
  return (['woods', 'ice', 'building'] as const).filter((kind) =>
    kinds.includes(kind),
  );
}

/** The units a run over the hex fires at, as far as the pilot sees them. */
export function unitsSeenInRun(
  view: IStrafeView,
  hex: IHexCoordinate,
): readonly IUnitGameState[] {
  const { session, grid, attackerId } = view;
  const attacker = session.currentState.units[attackerId];
  if (!attacker) return [];
  const viewer = buildViewerVisibility(session, grid, attacker.side);
  return unitsInRun(view, hex).filter(
    ({ id }) => !isUnitHiddenFromViewer(viewer, id),
  );
}

/** Declare the run on a copy of the battle, or say why it cannot be flown. */
export function planStrafe(input: IStrafeInput): StrafeResult {
  const { session, grid, attackerId, hexes, weaponIds, weaponsByUnit } = input;
  const { phase, units } = session.currentState;
  const attacker = units[attackerId];
  const refused = (reason: string): StrafeResult => ({ ok: false, reason });
  if (phase !== GamePhase.WeaponAttack)
    return refused('Not in the weapon attack phase');
  if (!attacker) return refused('Unknown unit');
  if (isActivationComplete(attacker))
    return refused('This unit has already declared');
  const blocked = strafeBlockedReason(attacker, hexes);
  if (blocked) return refused(blocked);
  if (weaponIds.length === 0) return refused('No weapon chosen');
  const weapons = weaponsByUnit.get(attackerId) ?? [];
  for (const id of weaponIds) {
    const weapon = weapons.find((each) => each.id === id);
    const silent = weapon
      ? strafeWeaponBlockedReason(attacker, weapon)
      : 'Unknown weapon';
    if (silent) return refused(silent);
  }
  const low =
    attacker.combatState?.kind === 'aero' &&
    attacker.combatState.state.altitude === 1;
  const viewer = buildViewerVisibility(session, grid, attacker.side);
  const shots: IAttackDeclaredPayload[] = [];
  const terrainShots: IHexAttackDeclaredPayload[] = [];
  let declared = session;
  let refusal: string | undefined;
  for (const hex of hexes) {
    const before = low ? hexBefore(attacker, hex) : undefined;
    const from = before && grid.hexes.get(coordToKey(before));
    const terrain = calculateStrafingTerrainModifier(from);
    const tile = grid.hexes.get(coordToKey(hex));
    const ground = tile?.elevation ?? 0;
    for (const kind of terrainInRun(input, hex)) {
      const height =
        kind === 'building'
          ? maximumBuildingHeight(
              terrainFeaturesFromString(tile?.terrain ?? ''),
            )
          : 0;
      if (from && from.elevation - ground - height > 2) continue;
      const flown = declared.currentState.units[attackerId] ?? attacker;
      const units = {
        ...declared.currentState.units,
        [attackerId]: withStrafing(flown, terrain),
      };
      const shot = { attackerId, hex, targetKind: kind, weaponIds };
      let silent: string | undefined;
      const next = appendThroughView(
        declared,
        {
          ...declared.currentState,
          units: unitsOverHex(units, attackerId, hex),
        },
        (session) => {
          const preview = previewHexAttack({
            ...shot,
            session,
            grid,
            unitWeapons: weapons,
          });
          silent =
            preview.blocked ??
            preview.weapons.find(
              ({ weaponId, blocked }) =>
                blocked !== undefined && weaponIds.includes(weaponId),
            )?.blocked;
          return silent === undefined
            ? appendHexAttack(session, shot, weapons, grid)
            : session;
        },
      );
      const added = next.events.at(-1);
      if (silent !== undefined) refusal ??= silent;
      else if (added?.type === GameEventType.HexAttackDeclared)
        terrainShots.push(added.payload as IHexAttackDeclaredPayload);
      declared = next;
    }
    for (const target of unitsInRun(input, hex)) {
      // A unit the pilot does not see is hit as well, but no refusal names it.
      const seen = !isUnitHiddenFromViewer(viewer, target.id);
      // Next to the ground a rise hides the unit behind it
      // (ComputeToHitIsImpossible.java:987-996).
      if (from && from.elevation - ground - targetTopHeight(target) > 2) {
        if (seen) refusal ??= 'Higher ground hides a unit in the run';
        continue;
      }
      const flown = declared.currentState.units[attackerId] ?? attacker;
      const next = appendThroughView(
        declared,
        {
          ...declared.currentState,
          units: {
            ...declared.currentState.units,
            [attackerId]: withStrafing(flown, terrain),
          },
        },
        (shown) =>
          declareInteractiveSessionAttackGroup({
            session: shown,
            grid,
            weaponsByUnit: new Map(weaponsByUnit),
            attackerId,
            targetId: target.id,
            weaponIds,
          }),
      );
      const appended = next.events.slice(declared.events.length);
      const shot = appended.find(
        ({ type }) => type === GameEventType.AttackDeclared,
      )?.payload as IAttackDeclaredPayload | undefined;
      if (shot && shot.weapons.length === weaponIds.length) {
        if (seen) shots.push(shot);
        declared = next;
      } else if (seen) {
        const invalid = appended.find(
          ({ type }) => type === GameEventType.AttackInvalid,
        )?.payload as IAttackInvalidPayload | undefined;
        refusal ??= invalid?.details ?? 'It does not point along the run';
      }
    }
  }
  if (refusal) return refused(refusal);
  if (shots.length + terrainShots.length === 0)
    return refused('No unit, woods, ice or building is seen in these hexes');
  return { ok: true, session: declared, shots, terrain: terrainShots };
}

/** Declare the run and lock the aircraft: it fires at nothing else. */
export function applyInteractiveSessionStrafe(
  context: IInteractiveSessionRuntimeContext,
  order: IStrafeOrder,
): void {
  const session = context.getSession();
  assertActiveUnit(session, order.attackerId);
  const planned = planStrafe({
    ...order,
    session,
    grid: context.grid,
    weaponsByUnit: context.weaponsByUnit,
  });
  if (!planned.ok) throw new GameplayActionRefused(planned.reason);
  context.setSession(lockAttack(planned.session, order.attackerId));
  tryFinalizeAndPublishInteractiveSession(context);
}
