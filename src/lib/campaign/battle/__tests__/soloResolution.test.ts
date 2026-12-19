/**
 * @spec openspec/specs/game-engine-orchestration/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
} from '@/types/gameplay';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { campaignActivation, CampaignActionRefused } from '../campaignAction';
import { playCampaignBattle } from '../campaignAutomation';
import {
  createCampaignBattle,
  recoverCampaignBattle,
  resolveCampaignAction,
  saveCampaignBattle,
  type ICampaignBattleInput,
} from '../campaignBattle';
import {
  commitSoloAction,
  launchSoloEncounter,
  loadSoloBattle,
  previewSoloEncounter,
  simulateSoloBattle,
  stepSoloOpponent,
} from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import { open, playerId, opponentId } from './campaignBattleFixture';
import { restart, setupSolo, withSoloDatabase } from './soloFixture';
import {
  enrollSeededPair,
  freshAccess,
  operationSettings,
} from './soloOperationsFixture';

withSoloDatabase();

it('completes, recovers and settles a v4 turn when a locked choice becomes impossible during resolution', async () => {
  // Under v4 simultaneous weapons fire (TW p.109), an opponent's damage applies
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
  const player = battle.session.units.find(
    (unit) => unit.side === GameSide.Player,
  )!;
  const opponent = battle.session.units.find(
    (unit) => unit.side === GameSide.Opponent,
  )!;
  while (battle.session.currentState.phase !== GamePhase.WeaponAttack) {
    const winner = pendingInitiativeWinner(battle.session);
    const active = campaignActivation(battle.session);
    if (
      winner === GameSide.Opponent ||
      (active &&
        battle.session.currentState.units[active].side === GameSide.Opponent)
    ) {
      battle = stepSoloOpponent(access, id, battle.session.events.length);
    } else if (winner === GameSide.Player) {
      battle = commitSoloAction(access, id, battle.session.events.length, {
        kind: 'AdvancePhase',
        firstMover: GameSide.Opponent,
      });
    } else if (active === player.id) {
      battle = commitSoloAction(access, id, battle.session.events.length, {
        kind: 'Pass',
        unitId: player.id,
      });
    } else {
      battle = commitSoloAction(access, id, battle.session.events.length, {
        kind: 'AdvancePhase',
      });
    }
  }
  const lrms = battle.deployment.playerAdapted[0].weapons
    .filter((weapon) => weapon.id.includes('lrm-15'))
    .map((weapon) => weapon.id);
  expect(lrms).toHaveLength(2);
  while (battle.session.currentState.phase === GamePhase.WeaponAttack) {
    const active = campaignActivation(battle.session);
    if (
      active &&
      battle.session.currentState.units[active].side === GameSide.Opponent
    ) {
      battle = stepSoloOpponent(access, id, battle.session.events.length);
    } else if (active === player.id) {
      battle = commitSoloAction(access, id, battle.session.events.length, {
        kind: 'Attack',
        attackerId: player.id,
        targetId: opponent.id,
        weaponIds: lrms,
      });
    } else {
      battle = commitSoloAction(access, id, battle.session.events.length, {
        kind: 'AdvancePhase',
      });
    }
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
  const opened = await launchSoloOperation(access, review);
  expect(opened.session.config.seed).toBe(2063360052);
  const openingPayload = opened.session.events[0].payload as Pick<
    ICampaignBattleInput,
    'encounterMeta' | 'hexTerrain'
  >;
  const legacy = createCampaignBattle({
    sequencedTurns: false,
    matchId: opened.session.id,
    startedAt: opened.session.createdAt,
    config: opened.session.config,
    deployment: {
      ...opened.deployment,
      gameUnits: opened.session.units,
    },
    encounterMeta: openingPayload.encounterMeta,
    hexTerrain: openingPayload.hexTerrain,
  });
  const ended = playCampaignBattle(legacy);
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
  const recovered = recoverCampaignBattle(
    JSON.parse(JSON.stringify(saveCampaignBattle(ended))),
  );
  expect(recovered.session.currentState).toEqual(ended.session.currentState);
  expect(recovered.commands).toEqual(ended.commands);
  expect(recovered.diceState).toBe(ended.diceState);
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
