/**
 * The committed attack projection has one owner. The engine's projection
 * export reads it, and the solo battle board forecasts from it.
 * @spec openspec/specs/to-hit-resolution/spec.md
 */
import { deriveCommittedAttackProjection } from '@/engine/InteractiveSession.actions.attackProjection';
import {
  open,
  opponentId,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';

import { projectCommittedAttack } from '../combatProjection.committedAttack';
import { createRecoveredGridFromSession } from '../sessionTerrain';
import { buildWeaponAttacks } from '../weaponAttackBuilder';

/** The Awesome's three PPCs aimed at the Locust across the opening gap. */
function ppcVolley() {
  const { session, deployment } = open({ damaged: false });
  const [awesome] = deployment.playerAdapted;
  const weaponIds = awesome.weapons
    .filter((weapon) => weapon.name === 'PPC')
    .map((weapon) => weapon.id);
  return {
    input: {
      session,
      grid: createRecoveredGridFromSession(session),
      weaponsByUnit: new Map([[playerId, awesome.weapons]]),
      attackerId: playerId,
      targetId: opponentId,
      weaponIds,
    },
    weaponAttacks: buildWeaponAttacks(
      weaponIds,
      awesome.weapons,
      playerId,
      undefined,
      { attackerUnit: session.currentState.units[playerId] },
    ),
    targetHex: session.currentState.units[opponentId].position,
  };
}

describe('projectCommittedAttack', () => {
  it('is the engine’s committed attack projection', () => {
    const volley = ppcVolley();
    const projection = projectCommittedAttack(volley);
    expect(projection?.attackable).toBe(true);
    expect(
      projection?.weaponRangeOptions.map((option) => [
        option.weaponId,
        option.available,
        option.toHitNumber,
      ]),
    ).toEqual(volley.input.weaponIds.map((id) => [id, true, 4]));
    expect(deriveCommittedAttackProjection(volley)).toStrictEqual(projection);
  });

  it('has no projection without a grid that holds the target hex', () => {
    const { input, weaponAttacks, targetHex } = ppcVolley();
    expect(
      projectCommittedAttack({
        input: { ...input, grid: undefined },
        weaponAttacks,
        targetHex,
      }),
    ).toBeUndefined();
    expect(
      projectCommittedAttack({
        input,
        weaponAttacks,
        targetHex: { q: 40, r: 40 },
      }),
    ).toBeUndefined();
  });

  it('has no projection for an attacker that is not on the board', () => {
    const { input, weaponAttacks, targetHex } = ppcVolley();
    expect(
      projectCommittedAttack({
        input: { ...input, attackerId: 'not-deployed' },
        weaponAttacks,
        targetHex,
      }),
    ).toBeUndefined();
  });
});
