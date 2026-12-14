/**
 * @spec openspec/specs/game-engine-orchestration/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import { GameEventType, GamePhase, GameStatus } from '@/types/gameplay';

import { campaignActivation, CampaignActionRefused } from '../campaignAction';
import { resolveCampaignAction, saveCampaignBattle } from '../campaignBattle';
import { loadSoloBattle, simulateSoloBattle } from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import { open, playerId, opponentId } from './campaignBattleFixture';
import { restart, withSoloDatabase } from './soloFixture';
import {
  enrollSeededPair,
  freshAccess,
  operationSettings,
} from './soloOperationsFixture';

withSoloDatabase();

it('completes, recovers and settles a turn when a locked choice becomes impossible during resolution', async () => {
  const access = freshAccess();
  enrollSeededPair(access, 'snapshot', {
    currentDate: '2026-12-14T09:44:00.000Z',
    rngSeed: 3792953271,
  });
  const first = soloOperationDesk(access);
  const review = prepareSoloOperation(access, {
    ...operationSettings,
    turnLimit: 10,
    opponentRef: 'atlas-as7-d',
    rosterUnitIds: ['alpha', 'bravo'],
    commandId: 'review',
    expected: first.head,
    offerId: first.offers[0].id,
    forceId: first.forces[0].id,
  });
  const { session } = await launchSoloOperation(access, review);
  expect(session.config.seed).toBe(2063360052);
  const ended = simulateSoloBattle(access, session.id, session.events.length);
  expect(ended.session.currentState.status).toBe(GameStatus.Completed);
  const events = ended.session.events;
  const rejected = events.find((e) => e.type === GameEventType.AttackInvalid);
  expect(rejected).toMatchObject({ turn: 6, payload: { reason: 'OutOfAmmo' } });
  const batch = ended.commands.find((c) => c.through >= rejected!.sequence)!;
  expect(batch.action.kind).toBe('AdvancePhase');
  expect(events[batch.through].type).toBe(GameEventType.PhaseChanged);
  expect(
    events
      .slice(0, rejected!.sequence)
      .some((e) => e.turn === 6 && e.type === GameEventType.AmmoExplosion),
  ).toBe(true);
  restart();
  expect(loadSoloBattle(access, session.id)).toEqual(ended);
  const receipt = applySoloBattle(access, session.id);
  expect([...receipt.unitIds].sort()).toEqual(['alpha', 'bravo']);
  expect(applySoloBattle(access, session.id)).toEqual(receipt);
}, 30000);

it('still refuses an invalid new declaration without consuming dice or an activation', () => {
  let battle = open({ mapRadius: 32 });
  while (battle.session.currentState.phase !== GamePhase.WeaponAttack) {
    const id = campaignActivation(battle.session);
    battle = resolveCampaignAction(
      battle,
      id ? { kind: 'Pass', unitId: id } : { kind: 'AdvancePhase' },
    );
    expect(battle.commands.length).toBeLessThan(8);
  }
  const attackerId = campaignActivation(battle.session)!;
  const player = attackerId === playerId;
  const design = (
    player ? battle.deployment.playerAdapted : battle.deployment.opponentAdapted
  )[0];
  const action = {
    kind: 'Attack',
    attackerId,
    targetId: player ? opponentId : playerId,
    weaponIds: [design.weapons[0].id],
  };
  const before = saveCampaignBattle(battle);
  const cursor = battle.diceState;
  expect(() => resolveCampaignAction(battle, action)).toThrow(
    CampaignActionRefused,
  );
  expect(saveCampaignBattle(battle)).toEqual(before);
  expect(battle.diceState).toBe(cursor);
  expect(campaignActivation(battle.session)).toBe(attackerId);
});
