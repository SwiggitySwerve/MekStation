/**
 * Hosted and campaign decisions run in a validated command or a scratch
 * session. Throwing on refusal rolls back the twist together with the shots.
 */
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IVolleyGroup } from '@/engine/InteractiveSession.actions.attack';
import type { IAttackIntent } from '@/types/multiplayer/Protocol';

import { GameEventType, GamePhase, type Facing } from '@/types/gameplay';
import { GameplayActionRefused } from '@/utils/gameplay/gameSessionActivation';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';
import { frontTurretFacingOf } from '@/utils/gameplay/vehicleFiringArc';
import {
  buildViewerVisibility,
  isUnitHiddenFromViewer,
} from '@/utils/gameplay/viewerVisibility';
import { entryAt } from '@/utils/indexed';

import { ALL_AVAILABLE_WEAPONS } from '../gameIntentMap';

function refuse(): never {
  throw new GameplayActionRefused('Invalid target or weapon selection');
}

export function dispatchComposedAttack(
  session: InteractiveSession,
  intent: IAttackIntent,
): void {
  const { attackerId, secondaryFacing, frontTurretFacing, secondaryTargets } =
    intent;
  const battle = session.getSession();
  const { units, phase, sequencedTurns } = battle.currentState;
  const actor = units[attackerId];
  if (!sequencedTurns || phase !== GamePhase.WeaponAttack || !actor?.side)
    refuse();
  const viewer = battle.config.fogOfWar
    ? buildViewerVisibility(battle, session.getGrid(), actor.side)
    : null;
  const available = new Set(
    session.getUnitWeapons(attackerId).map((w) => w.id),
  );
  const targets = new Set<string>();
  const groups: IVolleyGroup[] = [];
  for (const group of [intent, ...(secondaryTargets ?? [])]) {
    const { targetId, weaponIds, modesByWeaponId = {} } = group;
    const { aimedLocation, aimedLocationsByWeaponId, calledShots } = group;
    const target = units[targetId];
    if (
      !Object.hasOwn(units, targetId) ||
      !target?.side ||
      target.side === actor.side ||
      !getUnitOperability(target).onField ||
      (viewer && isUnitHiddenFromViewer(viewer, targetId)) ||
      targets.has(targetId) ||
      !weaponIds.length ||
      Object.keys({
        ...modesByWeaponId,
        ...aimedLocationsByWeaponId,
        ...calledShots,
      }).some((id) => !weaponIds.includes(id))
    )
      refuse();
    targets.add(targetId);
    for (const id of weaponIds) {
      if (id === ALL_AVAILABLE_WEAPONS || !available.delete(id)) refuse();
    }
    groups.push({
      targetId,
      weaponIds,
      modesByWeaponId,
      aimedLocation,
      aimedLocationsByWeaponId,
      calledShots,
    });
  }
  if (secondaryFacing !== undefined) {
    session.torsoTwist(attackerId, secondaryFacing);
    const current = entryAt(
      session.getSession().currentState.units,
      attackerId,
    );
    if ((current.secondaryFacing ?? current.facing) !== secondaryFacing)
      refuse();
  }
  if (frontTurretFacing !== undefined) {
    session.pivotTurret(attackerId, frontTurretFacing as Facing, 'front');
    const current = entryAt(
      session.getSession().currentState.units,
      attackerId,
    );
    if (frontTurretFacingOf(current) !== frontTurretFacing) refuse();
  }
  const before = session.getSession().events.length;
  session.applyVolley(attackerId, groups);
  // The engine may report a refused group as a diagnostic or a no-op.
  // Only this actor's new lock proves that every group was accepted.
  const completed = session
    .getSession()
    .events.slice(before)
    .some(
      (event) =>
        event.type === GameEventType.AttackLocked &&
        event.actorId === attackerId,
    );
  if (!completed) refuse();
}
