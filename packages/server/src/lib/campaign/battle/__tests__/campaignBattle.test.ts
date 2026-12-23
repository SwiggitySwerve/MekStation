/**
 * @spec openspec/specs/game-engine-orchestration/spec.md
 * @spec openspec/specs/game-session-management/spec.md
 * @spec openspec/specs/replay-library/spec.md
 */

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { findBattle } from '@/__tests__/helpers/findBattle';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { recoverServerInteractiveSession } from '@/lib/multiplayer/server/matchUnitBootstrap';
import { decideCommandBatch } from '@/lib/multiplayer/server/ServerMatchHostDecision';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { SeededD6Roller } from '@/simulation/core/SeededD6Roller';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { SnapshotManager } from '@/simulation/snapshot/SnapshotManager';
import {
  GameSide,
  GameStatus,
  GameEventType,
  GamePhase,
  type IGameEvent,
} from '@/types/gameplay';
import { hashState } from '@/utils/events/hashUtils';
import {
  appendEvent,
  hydrateGameSessionFromEvents,
} from '@/utils/gameplay/gameSession';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';

import awesome from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Awesome AWS-8Q.json';
import {
  chooseCampaignAction,
  playCampaignBattle,
  stepCampaignAutomation,
} from '../campaignAutomation';
import {
  resolveCampaignAction,
  saveCampaignBattle,
  recoverCampaignBattle,
  rewindCampaignBattle,
  campaignOutcome,
  type ICampaignBattle,
  type ICampaignBattleSave,
} from '../campaignBattle';
import { open, playerId, opponentId } from './campaignBattleFixture';
import { recoverNewBattle as resume } from './replayCampaignBattle';

const jsonCopy = <T>(input: T): T => JSON.parse(JSON.stringify(input));
const advance = { kind: 'AdvancePhase' };
function eventRolls(event: IGameEvent): readonly number[] {
  return (event.payload as { rolls?: number[] }).rolls ?? [];
}

it('shares only the sealed opening with a scratch decision and refuses divergent live settings', () => {
  const { session } = open();
  const before = JSON.stringify(session);
  const deps = { randomSeed: 1, diceSeed: 2 };
  for (let i = 0; i < 2; i++) {
    decideCommandBatch(
      { getSession: () => session },
      (scratch) => {
        const copy = scratch.getSession();
        expect(copy.events[0].payload).toBe(session.events[0].payload);
        expect(copy.events[0]).not.toBe(session.events[0]);
        expect(copy.events[1].payload).not.toBe(session.events[1].payload);
        expect(copy.currentState.units[playerId]).not.toBe(
          session.currentState.units[playerId],
        );
        scratch.advancePhase();
      },
      deps,
    );
  }
  const altered = { ...session, config: { ...session.config, seed: 12 } };
  expect(() =>
    decideCommandBatch({ getSession: () => altered }, () => {}, deps),
  ).toThrow(/settings/);
  expect(JSON.stringify(session)).toBe(before);
});

it('retains the vehicle motive roll without counting it twice during recovery', async () => {
  const opponentDesign = getNodeCanonicalUnitService().getByIdSync(
    'vehicles:manticore-heavy-tank',
    { strict: true },
  )!;
  // The battle stops at the step that rolled, so recovery starts right there.
  const { battle, batch, motive } = await findBattle({
    needs: 'a hit that rolls motive damage on the Manticore',
    firstSeed: 20,
    seeds: 40,
    play: (seed) => {
      let battle = open({ opponentDesign, seed, damaged: false });
      let batch: readonly IGameEvent[] = [];
      let motive: IGameEvent | undefined;
      while (
        !motive &&
        battle.session.currentState.status === GameStatus.Active
      ) {
        const before = battle.session.events.length;
        battle = stepCampaignAutomation(battle);
        batch = battle.session.events.slice(before);
        motive = batch.find(
          (event) => event.type === GameEventType.MotiveDamaged,
        );
      }
      return { battle, batch, motive };
    },
    fits: ({ motive }) => motive !== undefined,
  });
  expect(motive).not.toBe(batch[0]);
  expect(eventRolls(motive!)).toHaveLength(2);
  const recovered = resume(battle);
  expect(recovered).toEqual(battle);
  expect(stepCampaignAutomation(recovered)).toEqual(
    stepCampaignAutomation(battle),
  );
  // Only a replay could tell that this copy was edited. It decides nothing:
  // the battle still opens with the same state and the same next roll.
  const { digest: _digest, ...body } = saveCampaignBattle(battle);
  const changed = {
    ...body,
    events: body.events.map((e) =>
      e.id === motive!.id
        ? {
            ...e,
            payload: {
              ...e.payload,
              rolls: [(eventRolls(e)[0] % 6) + 1, eventRolls(e)[1]],
            },
          }
        : e,
    ),
  };
  const edited = recoverCampaignBattle({
    ...changed,
    digest: hashState(changed),
  });
  expect(edited.session.currentState.units).toEqual(
    battle.session.currentState.units,
  );
  expect(edited.diceState).toBe(battle.diceState);
}, 30000);

it('repeats every accepted action and event, rejects foreign activations and never spends rejected dice', () => {
  const battle = open();
  expect(open()).toEqual(battle);
  expect(battle.session.currentState.units[playerId]).toMatchObject({
    pilotWounds: 2,
    armor: { head: 5 },
  });
  const moved = resolveCampaignAction(battle, advance);
  expect(moved.session.currentState.phase).toBe(GamePhase.Movement);
  const active = getActivePhaseUnitId(moved.session)!;
  const wrong = active === playerId ? opponentId : playerId;
  const state = moved.session.currentState.units[active];
  const action = {
    kind: 'Move',
    unitId: active,
    movementType: 'stationary',
    facing: state.facing,
    to: state.position,
  };
  const saved = jsonCopy(saveCampaignBattle(moved));
  for (const forbidden of [
    advance,
    { ...action, unitId: wrong },
    { ...action, to: { q: 77, r: 81 } },
    { ...action, rolls: [6, 6] },
    { ...action, houseRules: {} },
    { kind: 'SetHouseRules' },
    {
      kind: 'Attack',
      attackerId: active,
      targetId: wrong,
      weaponIds: ['bogus'],
    },
  ])
    expect(() => resolveCampaignAction(moved, forbidden)).toThrow();
  expect(saveCampaignBattle(moved)).toEqual(saved);
  const next = resolveCampaignAction(moved, action);
  expect(() => resolveCampaignAction(next, action)).toThrow();
  expect(resolveCampaignAction(resume(moved), action)).toEqual(next);
  expect(battle.commands).toHaveLength(0);
});

it('drives a real battle through damage to a decisive result, folds every event and continues with the same future dice and actions', () => {
  let live = open();
  const original = live;
  const accepted = [];
  while (
    live.session.currentState.turn < 2 &&
    live.session.currentState.status === GameStatus.Active
  ) {
    const action = chooseCampaignAction(live);
    accepted.push(action);
    live = resolveCampaignAction(live, action);
    if (accepted.length > 30) throw new Error('Stalled turn');
  }
  expect(live.session.currentState.turn).toBe(2);
  expect(
    live.session.events.some(
      (event) => event.type === GameEventType.MovementDeclared,
    ),
  ).toBe(true);
  expect(
    live.session.events.some(
      (event) => event.type === GameEventType.AttackDeclared,
    ),
  ).toBe(true);
  const end = playCampaignBattle(live);
  expect(playCampaignBattle(resume(live))).toEqual(end);
  expect(end.session.currentState.status).toBe(GameStatus.Completed);
  expect(end.session.events.at(-1)?.type).toBe(GameEventType.GameEnded);
  expect(
    end.session.events.some(
      (event) => event.type === GameEventType.DamageApplied,
    ),
  ).toBe(true);
  expect(end.session.currentState.result?.winner).toBe(GameSide.Player);
  expect(() => resolveCampaignAction(end, advance)).toThrow();
  const outcome = campaignOutcome(end);
  expect(outcome).toMatchObject({
    campaignId: 'company-A',
    forceId: 'command-lance',
    encounterId: 'encounter-A',
    combat: {
      matchId: 'campaign-match-A',
      scenarioId: 'scenario-A',
      contractId: 'contract-A',
    },
    roster: [
      {
        rosterUnitId: 'chassis-17',
        unitId: playerId,
        pilotRef: 'vault-pilot-091',
        unitRef: awesome.id,
      },
    ],
  });
  expect(campaignOutcome(resume(end))).toEqual(outcome);
  const { events, id } = end.session;
  const random = new SeededRandom(10923);
  const rolls = events.flatMap(eventRolls);
  expect(rolls.length).toBeGreaterThan(8);
  expect(rolls).toEqual(rolls.map(() => random.nextInt(6) + 1));
  const serializedEvents = jsonCopy(events);
  let incremental = hydrateGameSessionFromEvents(id, [events[0]]);
  for (let i = 1; i < events.length; i++) {
    incremental = appendEvent(incremental, events[i]);
    expect(
      hydrateGameSessionFromEvents(id, serializedEvents.slice(0, i + 1))
        .currentState,
    ).toEqual(incremental.currentState);
  }
  expect(serializedEvents).toEqual(events);
  expect(incremental.currentState).toEqual(end.session.currentState);
  const replayed = end.commands.reduce(
    (battle, command) => resolveCampaignAction(battle, command.action),
    original,
  );
  expect(replayed).toEqual(end);
}, 60000);

function turnTwo() {
  let battle = open();
  while (battle.session.currentState.turn < 2)
    battle = resolveCampaignAction(battle, chooseCampaignAction(battle));
  expect(battle.session.currentState.phase).toBe(GamePhase.Initiative);
  return battle;
}

it('restores the recorded match identity, full configuration and next command from a simulation snapshot', () => {
  const battle = turnTwo();
  const { session } = battle;
  const root = mkdtempSync(join(tmpdir(), 'phase3-snapshot-'));
  const filename = join(root, 'snapshot.json');
  try {
    const snapshot = {
      seed: 1,
      config: { seed: 17, optionalRules: [] },
      timestamp: 'unrelated',
      events: session.events,
    };
    writeFileSync(filename, JSON.stringify(snapshot));
    const loaded = new SnapshotManager(root).loadSnapshot(filename);
    expect(loaded.id).toBe(session.id);
    expect(loaded).toEqual(session);
    expect(
      resolveCampaignAction({ ...battle, session: loaded }, advance),
    ).toEqual(resolveCampaignAction(battle, advance));
    const broken = JSON.parse(JSON.stringify(snapshot));
    delete broken.events[0].payload.units;
    writeFileSync(filename, JSON.stringify(broken));
    expect(() => new SnapshotManager(root).loadSnapshot(filename)).toThrow();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('keeps the recorded campaign settings and next initiative on the campaign dice stream', async () => {
  const battle = turnTwo();
  const session = resume(battle).session;
  const expected = resolveCampaignAction(battle, advance).session;
  const nextRoller = () => {
    const cursor = new SeededRandom(session.config.seed!);
    cursor.restore(battle.diceState);
    return new SeededD6Roller(cursor).asD6Roller();
  };
  const sync = InteractiveSession.fromSession(session, nextRoller());
  const adapter = jest
    .spyOn(getCanonicalUnitService(), 'getById')
    .mockImplementation(async (id) =>
      getNodeCanonicalUnitService().getByIdSync(id),
    );
  try {
    const recovered = await recoverServerInteractiveSession(
      session,
      undefined,
      nextRoller(),
    );
    // Campaign command batches use their own capture. A browser-local
    // reader must never accept those dice as local recording evidence.
    await expect(InteractiveSession.fromSessionAsync(session)).rejects.toThrow(
      /outside a local stamp/,
    );
    const scratch = InteractiveSession.fromHydratedSession(session, {
      random: new SeededRandom(session.config.seed!),
      d6Roller: nextRoller(),
      suppressOutcomePublication: true,
    });
    const normalized = (e: IGameEvent) => {
      const { rolls: _rolls, ...payload } = e.payload as { rolls?: number[] };
      return {
        type: e.type,
        phase: e.phase,
        turn: e.turn,
        sequence: e.sequence,
        payload,
      };
    };
    const tail = (log: readonly IGameEvent[]) =>
      log.slice(session.events.length).map(normalized);
    for (const engine of [sync, recovered, scratch]) {
      expect(engine.getSession().config).toEqual(session.config);
      engine.advancePhase();
      expect(tail(engine.getSession().events)).toEqual(tail(expected.events));
    }
    const patched = {
      ...session,
      config: { ...session.config, optionalRules: [] },
    };
    expect(() => InteractiveSession.fromSession(patched, () => 1)).toThrow(
      /settings/i,
    );
    expect(() =>
      InteractiveSession.fromHydratedSession(patched, {
        random: new SeededRandom(session.config.seed!),
      }),
    ).toThrow(/settings/i);
    adapter.mockClear();
    await expect(InteractiveSession.fromSessionAsync(patched)).rejects.toThrow(
      /settings/i,
    );
    expect(adapter).not.toHaveBeenCalled();
  } finally {
    adapter.mockRestore();
  }
});

it('refuses a completed session whose match, campaign, scenario or pilot no longer matches its opening', () => {
  const end = resolveCampaignAction(open(), {
    kind: 'Concede',
    side: GameSide.Player,
  });
  const { session } = end;
  for (const patch of [
    { id: 'other-match' },
    { matchId: 'other-match' },
    { currentState: { ...session.currentState, gameId: 'other-match' } },
    { config: { ...session.config, campaignId: 'other-company' } },
    { config: { ...session.config, scenarioId: 'other-scenario' } },
    {
      units: session.units.map((unit, index) =>
        index === 0 ? { ...unit, pilotRef: 'other-pilot' } : unit,
      ),
    },
  ])
    expect(() =>
      campaignOutcome({ ...end, session: { ...session, ...patch } }),
    ).toThrow(/opening|identity/);
  expect(campaignOutcome(end).roster[0].pilotRef).toBe('vault-pilot-091');
});

it('rejects malformed saves and uncertain command boundaries', () => {
  const saved = saveCampaignBattle(resolveCampaignAction(open(), advance));
  const events = saved.events;
  for (const altered of [
    { ...saved, events: events.slice(0, -1) },
    { ...saved, events: [...events, events[1]] },
    {
      ...saved,
      events: events.map((event, index) =>
        index === 2 ? { ...event, gameId: 'other' } : event,
      ),
    },
    {
      ...saved,
      events: events.map((event, index) =>
        index === 2
          ? { ...event, payload: { ...event.payload, rolls: [1] } }
          : event,
      ),
    },
    { ...saved, commands: [] },
  ])
    expect(() => recoverCampaignBattle(jsonCopy(altered))).toThrow();
});

it('checks command identity, event evidence, terminal status and dice even with a fresh storage checksum', () => {
  const moved = resolveCampaignAction(open(), advance);
  const second = resolveCampaignAction(moved, chooseCampaignAction(moved));
  const saved = saveCampaignBattle(second);
  const rehashed = (mutate: (copy: ReturnType<typeof JSON.parse>) => void) => {
    const { digest: _old, ...data } = jsonCopy(saved);
    mutate(data);
    return { ...data, digest: hashState(data) } as ICampaignBattleSave;
  };
  const cases = {
    'unknown command': rehashed(
      (x) => (x.commands[0].action.kind = 'Unsupported'),
    ),
    'wrong side': rehashed((x) => (x.commands[1].action.unitId = 'foreign')),
    'wrong command': rehashed(
      (x) =>
        (x.commands[0].action = { kind: 'Concede', side: GameSide.Player }),
    ),
    'wrong boundary': rehashed((x) => x.commands[0].through--),
    'changed roll': rehashed((x) => (x.events[2].payload.rolls[0] = 0)),
    'lost draws': rehashed((x) => delete x.events[2].payload.rolls),
    'misplaced draws': rehashed((x) => {
      x.events[3].payload.rolls = x.events[2].payload.rolls;
      delete x.events[2].payload.rolls;
    }),
    'terminal contradiction': rehashed(
      (x) => (x.events[2].type = GameEventType.GameEnded),
    ),
    'foreign match': rehashed((x) => (x.events[2].gameId = 'other')),
    'wrong pilot': rehashed(
      (x) =>
        (x.events[0].payload.units[1].pilotRef =
          x.events[0].payload.units[0].pilotRef),
    ),
    'missing force': rehashed((x) => (x.deployment.forceId = '')),
    'unrecorded choice': rehashed(
      (x) => (x.commands[0].action.houseRules = {}),
    ),
  };
  const accepted = Object.entries(cases)
    .filter(([, attempt]) => {
      try {
        recoverCampaignBattle(attempt);
        return true;
      } catch {
        return false;
      }
    })
    .map(([name]) => name);
  // Only playing the battle again could refuse these two, and that would also
  // refuse every battle recorded before a rules fix. They need a deliberate
  // edit with a new checksum, and the recorded events still decide the result.
  expect(accepted).toEqual(['wrong command', 'wrong boundary']);
  expect(recoverCampaignBattle(saved)).toEqual(second);
});

it('rewinds to accepted command boundaries with the opening, activation, next roll and future intact', () => {
  const middle = turnTwo();
  const later = resolveCampaignAction(middle, advance);
  const prior = rewindCampaignBattle(later, middle.session.events.length - 1);
  expect(prior).toEqual(middle);
  expect(resolveCampaignAction(prior, advance)).toEqual(later);
  expect(rewindCampaignBattle(later, 1)).toEqual(open());
  expect(() => rewindCampaignBattle(later, 2)).toThrow(/boundary/);
  expect(() => rewindCampaignBattle(later, -1)).toThrow(/boundary/);
  expect(() =>
    rewindCampaignBattle(later, later.session.events.length),
  ).toThrow(/boundary/);
});
