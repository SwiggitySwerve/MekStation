/**
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import {
  GameEventType,
  GamePhase,
  GameStatus,
  LockState,
} from '@/types/gameplay';
import { phaseLockedActors } from '@/utils/gameplay/gameSessionActivation';
import { canAdvancePhase } from '@/utils/gameplay/gameSessionCore';

import { playCampaignBattle } from '../campaignAutomation';
import {
  campaignOutcome,
  recoverCampaignBattle,
  resolveCampaignAction,
  rewindCampaignBattle,
  saveCampaignBattle,
} from '../campaignBattle';
import { loadSoloBattle, simulateSoloBattle } from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { restart, withSoloDatabase } from './soloFixture';
import {
  enrollSeededPair,
  freshAccess,
  operationSettings,
} from './soloOperationsFixture';

withSoloDatabase();

it('finishes the last volley after a skipped pilot passes a head-hit check and reproduces it after rewind', async () => {
  const access = freshAccess();
  enrollSeededPair(access, 'snapshot', {
    currentDate: '2026-01-01T00:00:00.000Z',
    rngSeed: 3601107318,
  });
  const desk = soloOperationDesk(access);
  const review = prepareSoloOperation(access, {
    ...operationSettings,
    radius: 4,
    turnLimit: 10,
    opponentRef: 'atlas-as7-d',
    commandId: 'stuck-volley-1372688505',
    rosterUnitIds: ['alpha', 'bravo'],
    expected: desk.head,
    offerId: desk.offers[0].id,
    forceId: desk.forces[0].id,
  });
  const opened = await launchSoloOperation(access, review);
  const { id } = opened.session;
  expect(opened.session.config.seed).toBe(1372688505);
  expect(opened.session.currentState.sequencedTurns).toBe(true);
  const finished = simulateSoloBattle(access, id, opened.session.events.length);
  expect(finished.session.currentState.status).toBe(GameStatus.Completed);
  restart();
  const restored = loadSoloBattle(access, id);
  expect(restored).toEqual(finished);

  // This pilot was knocked out earlier. On turn ten the other three
  // actors have committed when a Locust hits the unconscious Atlas in the head.
  const skipped = 'opponent-1-atlas-as7-d';
  const reveal = restored.session.events.find(
    (event) =>
      event.turn === 10 && event.type === GameEventType.AttacksRevealed,
  )!;
  const before = rewindCampaignBattle(restored, reveal.sequence);
  expect(before.session.currentState.units[skipped]).toMatchObject({
    pilotConscious: false,
    pilotWounds: 3,
    lockState: LockState.Pending,
  });
  expect(phaseLockedActors(before.session)).toEqual(
    new Set([
      'opponent-2-atlas-as7-d',
      'player-1-locust-lct-1v',
      'player-2-atlas-as7-d',
    ]),
  );
  expect(canAdvancePhase(before.session)).toBe(true);
  const after = resolveCampaignAction(before, { kind: 'AdvancePhase' });
  expect(after.session.currentState).toMatchObject({
    turn: 10,
    phase: GamePhase.PhysicalAttack,
  });
  const volley = after.session.events.slice(before.session.events.length);
  const shots = volley.filter(
    (event) => event.type === GameEventType.AttackResolved,
  );
  expect(shots).toHaveLength(7);
  expect(shots).toContainEqual(
    expect.objectContaining({
      payload: expect.objectContaining({
        attackerId: 'player-1-locust-lct-1v',
        targetId: skipped,
        hit: true,
        location: 'head',
      }),
    }),
  );
  expect(volley).toContainEqual(
    expect.objectContaining({
      type: GameEventType.PilotHit,
      payload: expect.objectContaining({
        unitId: skipped,
        source: 'head_hit',
        totalWounds: 4,
        consciousnessCheckPassed: true,
      }),
    }),
  );
  expect(
    volley.some(
      (event) =>
        event.type === GameEventType.AttackLocked ||
        event.type === GameEventType.AttackDeclared,
    ),
  ).toBe(false);

  const recovered = recoverCampaignBattle(
    JSON.parse(JSON.stringify(saveCampaignBattle(after))),
  );
  const continued = playCampaignBattle(recovered);
  expect(saveCampaignBattle(continued)).toEqual(saveCampaignBattle(finished));
  expect(continued.diceState).toBe(finished.diceState);
  expect(campaignOutcome(continued)).toEqual(campaignOutcome(finished));
}, 30000);
