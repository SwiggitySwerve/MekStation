import type { IAttackResolvedPayload } from '@/types/gameplay';

import {
  GameEventType,
  GamePhase,
  GameStatus,
  LockState,
} from '@/types/gameplay';
import { phaseLockedActors } from '@/utils/gameplay/gameSessionActivation';
import {
  canAdvancePhase,
  hydrateGameSessionFromEvents,
} from '@/utils/gameplay/gameSessionCore';

import { playCampaignBattle } from '../campaignAutomation';
import {
  campaignOutcome,
  resolveCampaignAction,
  rewindCampaignBattle,
  saveCampaignBattle,
  type ICampaignBattle,
} from '../campaignBattle';
import { loadSoloBattle, simulateSoloBattle } from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { recoverNewBattle } from './replayCampaignBattle';
import { findSoloBattle, restart, withSoloDatabase } from './soloFixture';
import {
  enrollSeededPair,
  freshAccess,
  operationSettings,
} from './soloOperationsFixture';

withSoloDatabase();

type Payload = {
  readonly unitId: string;
  readonly source?: string;
  readonly totalWounds: number;
};

/** A pilot who is out before a weapon volley and survives a head hit in it. */
function headHitOnUnconsciousPilot(battle: ICampaignBattle) {
  const { id, events } = battle.session;
  for (const reveal of events) {
    if (reveal.type !== GameEventType.AttacksRevealed) continue;
    const { units } = hydrateGameSessionFromEvents(
      id,
      events.slice(0, reveal.sequence),
    ).currentState;
    const out = Object.values(units).filter(
      (unit) => !unit.pilotConscious && !unit.destroyed,
    );
    if (out.length === 0) continue;
    const volley = events.filter(
      (event) =>
        event.sequence > reveal.sequence &&
        event.turn === reveal.turn &&
        event.phase === GamePhase.WeaponAttack,
    );
    if (volley.some((event) => event.type === GameEventType.GameEnded))
      continue;
    const about = (unitId: string, type: GameEventType) =>
      volley.filter(
        (event) =>
          event.type === type && (event.payload as Payload).unitId === unitId,
      );
    const pilot = out.find(
      (unit) =>
        about(unit.id, GameEventType.PilotHit).some(
          (event) => (event.payload as Payload).source === 'head_hit',
        ) && about(unit.id, GameEventType.UnitDestroyed).length === 0,
    );
    if (pilot) return { reveal, unitId: pilot.id };
  }
  return undefined;
}

it('finishes the last volley when a skipped, unconscious pilot is hit in the head and reproduces it after rewind', async () => {
  const { access, finished } = await findSoloBattle({
    needs: 'an unconscious pilot who is hit in the head and survives',
    firstSeed: 18,
    seeds: 120,
    play: async (rngSeed) => {
      const access = freshAccess();
      enrollSeededPair(access, 'snapshot', {
        currentDate: '2026-01-01T00:00:00.000Z',
        rngSeed,
      });
      const desk = soloOperationDesk(access);
      const review = prepareSoloOperation(access, {
        ...operationSettings,
        radius: 4,
        turnLimit: 10,
        opponentRef: 'atlas-as7-d',
        commandId: 'stuck-volley',
        rosterUnitIds: ['alpha', 'bravo'],
        expected: desk.head,
        offerId: desk.offers[0].id,
        forceId: desk.forces[0].id,
      });
      const { session } = await launchSoloOperation(access, review);
      expect(session.currentState.sequencedTurns).toBe(true);
      const { id, events } = session;
      return {
        access,
        finished: simulateSoloBattle(access, id, events.length),
      };
    },
    fits: ({ finished }) => headHitOnUnconsciousPilot(finished) !== undefined,
  });
  expect(finished.session.currentState.status).toBe(GameStatus.Completed);
  restart();
  const restored = loadSoloBattle(access, finished.session.id);
  expect(restored).toEqual(finished);

  // The pilot was knocked out earlier. Every other actor has committed when
  // the volley hits the unconscious pilot in the head.
  const { reveal, unitId: skipped } = headHitOnUnconsciousPilot(restored)!;
  const before = rewindCampaignBattle(restored, reveal.sequence);
  const { units } = before.session.currentState;
  expect(units[skipped]).toMatchObject({
    pilotConscious: false,
    lockState: LockState.Pending,
  });
  expect(phaseLockedActors(before.session)).toEqual(
    new Set(
      Object.values(units)
        .filter((unit) => unit.pilotConscious && !unit.destroyed)
        .map((unit) => unit.id),
    ),
  );
  expect(canAdvancePhase(before.session)).toBe(true);
  const after = resolveCampaignAction(before, { kind: 'AdvancePhase' });
  expect(after.session.currentState).toMatchObject({
    turn: reveal.turn,
    phase: GamePhase.PhysicalAttack,
  });
  const volley = after.session.events.slice(before.session.events.length);
  // A missile volley names each group that landed; one of them may be the head.
  const struck = volley
    .filter((event) => event.type === GameEventType.AttackResolved)
    .map((event) => event.payload as IAttackResolvedPayload)
    .filter(({ targetId, hit }) => targetId === skipped && hit)
    .flatMap(({ location, hitGroups }) => [
      location,
      ...(hitGroups ?? []).map((group) => group.location),
    ]);
  expect(struck).toContain('head');
  // Only a conscious pilot rolls (TWGameManager.java:19141), so the hit adds
  // a wound and leaves the pilot out.
  const wounds = units[skipped].pilotWounds;
  expect(
    volley.find(
      (event) =>
        event.type === GameEventType.PilotHit &&
        (event.payload as Payload).unitId === skipped,
    ),
  ).toMatchObject({
    payload: {
      source: 'head_hit',
      totalWounds: wounds + 1,
      consciousnessCheckRequired: false,
    },
  });
  expect(after.session.currentState.units[skipped]).toMatchObject({
    pilotConscious: false,
    destroyed: false,
  });
  expect(
    volley.some(
      (event) =>
        event.type === GameEventType.AttackLocked ||
        event.type === GameEventType.AttackDeclared,
    ),
  ).toBe(false);

  const recovered = recoverNewBattle(after);
  const continued = playCampaignBattle(recovered);
  expect(saveCampaignBattle(continued)).toEqual(saveCampaignBattle(finished));
  expect(continued.diceState).toBe(finished.diceState);
  expect(campaignOutcome(continued)).toEqual(campaignOutcome(finished));
}, 180000);
