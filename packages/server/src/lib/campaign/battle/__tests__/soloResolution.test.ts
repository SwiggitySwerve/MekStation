/**
 * @spec openspec/specs/game-engine-orchestration/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import {
  campaignActivation,
  CampaignActionRefused,
} from '@/lib/campaign/battle/campaignAction';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  type IAttackInvalidPayload,
} from '@/types/gameplay';
import { hexDistance } from '@/utils/gameplay/hexMath';

import { playCampaignBattle } from '../campaignAutomation';
import {
  recoverCampaignBattle,
  resolveCampaignAction,
  saveCampaignBattle,
  type ICampaignBattle,
} from '../campaignBattle';
import {
  launchSoloEncounter,
  loadSoloBattle,
  previewSoloEncounter,
  simulateSoloBattle,
} from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import { open, playerId, opponentId } from './campaignBattleFixture';
import {
  findSoloBattle,
  restart,
  setupSolo,
  withSoloDatabase,
} from './soloFixture';
import {
  enrollSeededPair,
  freshAccess,
  operationSettings,
} from './soloOperationsFixture';
import { advanceSoloStep, legacySoloOpening } from './soloPlayFixture';

withSoloDatabase();

it('completes, recovers and settles a turn when a locked choice becomes impossible during resolution', async () => {
  // With simultaneous weapons fire, an opponent's damage applies
  // after all declarations reserve ammo, so a mid-batch OutOfAmmo happens when
  // two locked weapons exhaust one remaining round in a shared ammo bin.
  const definition = getNodeCanonicalUnitService().getByIdSync(
    'catapult-cplt-c1',
    { strict: true },
  )!;
  const adapted = adaptUnitFromData(definition);
  const ammoPerBin: Record<string, number> = {};
  Object.keys(adapted.ammoState ?? {}).forEach((binId, index) => {
    ammoPerBin[binId] = index === 0 ? 1 : 0;
  });
  const { access, selection, unitId } = setupSolo(
    'snapshot',
    'campaign-resolution',
    'catapult-cplt-c1',
    ammoPerBin,
  );
  let battle = await launchSoloEncounter(access, {
    ...previewSoloEncounter(access, selection).request,
    launchId: 'resolution-v4',
  });
  const { id } = battle.session;
  expect(battle.session.currentState.sequencedTurns).toBe(true);
  const opponent = battle.session.units.find(
    (unit) => unit.side === GameSide.Opponent,
  )!;
  while (battle.session.currentState.phase !== GamePhase.WeaponAttack) {
    expect(battle.commands.length).toBeLessThan(8);
    battle = advanceSoloStep(access, battle, (unitId) => ({
      kind: 'Pass',
      unitId,
    }));
  }
  const lrms = battle.deployment.playerAdapted[0].weapons
    .filter((weapon) => weapon.id.includes('lrm-15'))
    .map((weapon) => weapon.id);
  expect(lrms).toHaveLength(2);
  while (battle.session.currentState.phase === GamePhase.WeaponAttack) {
    expect(battle.commands.length).toBeLessThan(10);
    battle = advanceSoloStep(access, battle, (attackerId) => ({
      kind: 'Attack',
      attackerId,
      targetId: opponent.id,
      weaponIds: lrms,
    }));
  }
  const ended = simulateSoloBattle(access, id, battle.session.events.length);
  expect(ended.session.currentState.status).toBe(GameStatus.Completed);
  const events = ended.session.events;
  const rejected = events.find((e) => e.type === GameEventType.AttackInvalid);
  expect(rejected).toMatchObject({
    turn: 1,
    payload: { reason: 'OutOfAmmo', weaponId: lrms[1] },
  });
  const batch = ended.commands.find((c) => c.through >= rejected!.sequence)!;
  expect(batch.action.kind).toBe('AdvancePhase');
  expect(events[batch.through].type).toBe(GameEventType.PhaseChanged);
  expect(
    events
      .slice(0, rejected!.sequence)
      .some(
        (e) =>
          e.turn === 1 &&
          e.type === GameEventType.AmmoConsumed &&
          (e.payload as { roundsRemaining?: number }).roundsRemaining === 0,
      ),
  ).toBe(true);
  restart();
  expect(loadSoloBattle(access, id)).toEqual(ended);
  const receipt = applySoloBattle(access, id);
  expect(receipt.unitIds).toEqual([unitId]);
  expect(applySoloBattle(access, id)).toEqual(receipt);
}, 30000);

it('still completes and recovers a legacy v3 turn when an ammo explosion invalidates a locked attack', async () => {
  const findRejected = ({ session: { events } }: ICampaignBattle) =>
    events.find(
      (e) =>
        e.type === GameEventType.AttackInvalid &&
        (e.payload as IAttackInvalidPayload).reason === 'OutOfAmmo' &&
        events
          .slice(0, e.sequence)
          .some(
            (x) => x.turn === e.turn && x.type === GameEventType.AmmoExplosion,
          ),
    );
  const batchOf = (battle: ICampaignBattle) => {
    const rejected = findRejected(battle);
    return rejected === undefined
      ? undefined
      : battle.commands.find((c) => c.through >= rejected.sequence);
  };
  const ended = await findSoloBattle({
    needs:
      'an ammunition explosion that leaves a locked weapon out of rounds without ending the battle',
    firstSeed: 3,
    seeds: 150,
    play: async (rngSeed) => {
      const access = freshAccess();
      enrollSeededPair(access, 'snapshot', {
        currentDate: '2026-01-01T00:00:00.000Z',
        rngSeed,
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
      const opened = await launchSoloOperation(access, review);
      return playCampaignBattle(legacySoloOpening(opened));
    },
    fits: (battle) => {
      const batch = batchOf(battle);
      return (
        batch !== undefined &&
        battle.session.events[batch.through].type !== GameEventType.GameEnded
      );
    },
  });
  expect(ended.session.currentState.status).toBe(GameStatus.Completed);
  const events = ended.session.events;
  const batch = batchOf(ended)!;
  expect(batch.action.kind).toBe('AdvancePhase');
  expect(events[batch.through].type).toBe(GameEventType.PhaseChanged);
  const recovered = recoverCampaignBattle(
    JSON.parse(JSON.stringify(saveCampaignBattle(ended))),
  );
  expect(recovered.session.currentState).toEqual(ended.session.currentState);
  expect(recovered.commands).toEqual(ended.commands);
  expect(recovered.diceState).toBe(ended.diceState);
}, 180000);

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
  // Either side may win initiative, so take the acting unit's shortest weapon,
  // which cannot reach across the opening distance.
  const shortest = [...design.weapons].sort(
    (a, b) => a.longRange - b.longRange,
  )[0];
  const { units } = battle.session.currentState;
  expect(
    hexDistance(units[playerId].position, units[opponentId].position),
  ).toBeGreaterThan(shortest.longRange);
  const action = {
    kind: 'Attack',
    attackerId,
    targetId: player ? opponentId : playerId,
    weaponIds: [shortest.id],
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
