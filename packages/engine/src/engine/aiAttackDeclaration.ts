import type { IAttackEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IWeapon } from '@/simulation/ai/types';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IHexGrid } from '@/types/gameplay/HexGridInterfaces';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { plannedShotOrders } from '@/simulation/ai/AISwitchedGear';
import { selectPrimaryWeaponAttackTargetId } from '@/utils/gameplay/attackTargets';
import { equipmentSwitchedEvent } from '@/utils/gameplay/equipmentSwitch';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { torsoTwist } from '@/utils/gameplay/gameSessionTorsoTwist';
import { pivotVehicleTurret } from '@/utils/gameplay/gameSessionVehiclePivot';
import { requestedWeaponFireMode } from '@/utils/gameplay/weaponAttackBuilder';

import { stageAttackGroups } from './InteractiveSession.actions.attack';

/** The modes the computer chose, for the weapons that have one. */
export function weaponFireModesOf(
  plan: IAttackEvent['payload'],
): Readonly<Record<string, WeaponFireMode>> {
  const modes = new Map<string, WeaponFireMode>();
  for (const id of plan.weapons) {
    const mode = requestedWeaponFireMode(id, plan);
    if (mode) modes.set(id, mode);
  }
  return Object.fromEntries(modes);
}

function weaponGroupsByTarget(payload: IAttackEvent['payload']): ReadonlyArray<{
  readonly targetId: string;
  readonly weaponIds: readonly string[];
}> {
  const weaponTargets = payload.weaponTargets;
  if (!weaponTargets) {
    return [{ targetId: payload.targetId, weaponIds: payload.weapons }];
  }

  const ordered = new Map<string, string[]>();
  for (const weaponId of payload.weapons) {
    const targetId = weaponTargets[weaponId] ?? payload.targetId;
    const list = ordered.get(targetId);
    if (list) {
      list.push(weaponId);
    } else {
      ordered.set(targetId, [weaponId]);
    }
  }

  return Array.from(ordered.entries(), ([targetId, weaponIds]) => ({
    targetId,
    weaponIds,
  }));
}

function sessionWithOptionalRules(
  session: IGameSession,
  optionalRules: readonly string[] | undefined,
): IGameSession {
  if (!optionalRules || optionalRules.length === 0) return session;
  const existing = session.config.optionalRules ?? [];
  if (
    existing.length === optionalRules.length &&
    existing.every((rule, index) => rule === optionalRules[index])
  ) {
    return session;
  }
  return {
    ...session,
    config: {
      ...session.config,
      optionalRules: [...optionalRules],
    },
  };
}

/**
 * Route an AI-selected weapon attack through the authoritative player
 * declaration/context builder (`stageAttackGroups`) so live
 * AI and complete-game AI compute identical range, LOS/terrain, family cover,
 * C3, equipment/AMS, indirect fire, and legality results.
 *
 * Invalid AI declarations (no `AttackDeclared` appended) are discarded without
 * appending `AttackInvalid`, matching AI movement validation so illegal bot
 * proposals cleanly hold fire and callers still lock activation. The torso
 * turns first when the plan asks for it, and stays put when the shot fails.
 */
export function declareAuthoritativeAIAttack(input: {
  readonly session: IGameSession;
  readonly attackerId: string;
  readonly attackEvent: IAttackEvent;
  readonly weaponsByUnit: Map<string, readonly IWeapon[]>;
  readonly grid?: IHexGrid;
  readonly optionalRules?: readonly string[];
  readonly compactRedundantEnrichment?: boolean;
}): IGameSession {
  const {
    attackEvent,
    attackerId,
    weaponsByUnit,
    grid,
    optionalRules,
    compactRedundantEnrichment,
  } = input;
  const weaponModesByWeaponId = weaponFireModesOf(attackEvent.payload);
  const groups = weaponGroupsByTarget(attackEvent.payload);
  const primary = selectPrimaryWeaponAttackTargetId(
    input.session.currentState,
    attackerId,
    groups.map((group) => group.targetId),
  );
  const ordered = groups
    .slice()
    .sort(
      (a, b) => Number(b.targetId === primary) - Number(a.targetId === primary),
    );
  const session = sessionWithOptionalRules(input.session, optionalRules);
  const { secondaryFacing, frontTurretFacing } = attackEvent.payload;
  // A battle that gives no gear orders of its own has turned and loaded nothing yet.
  const held = plannedShotOrders(attackEvent).reduce((log, order) => {
    const event = equipmentSwitchedEvent(
      log,
      attackerId,
      order.on,
      order.weaponId,
    );
    return event ? appendEvent(log, event) : log;
  }, session);
  const turned =
    secondaryFacing === undefined
      ? held
      : torsoTwist(held, attackerId, secondaryFacing);
  const aimed =
    frontTurretFacing === undefined
      ? turned
      : pivotVehicleTurret(turned, attackerId, frontTurretFacing, 'front');
  const result = stageAttackGroups(
    {
      session: aimed,
      attackerId,
      weaponsByUnit,
      grid,
      selectedAMSWeaponIds: attackEvent.payload.selectedAMSWeaponIds,
      calledShots: attackEvent.payload.calledShots,
      teammateCalledShots: attackEvent.payload.teammateCalledShots,
    },
    ordered.map((group) => ({
      ...group,
      modesByWeaponId: weaponModesByWeaponId,
      aimedLocation: attackEvent.payload.aimedLocations?.[group.targetId],
    })),
    { compactRedundantEnrichment },
  );
  if (!result.ok || result.session === aimed) return input.session;
  return session === input.session
    ? result.session
    : { ...result.session, config: input.session.config };
}
