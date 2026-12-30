/**
 * A page rebuilds its mirror for every event it is sent. It may go on from the
 * battle it folded a moment ago, but the result must be what a page that has
 * just arrived would build from the same log: `arriving` below shares no object
 * with the page under test, so nothing kept can reach it.
 */
import { sha256 } from 'js-sha256';

import type { IGameEvent, IGameSession } from '@/types/gameplay';

import { filterSealedChoices } from '@/lib/battle-session/sealedChoices';
import { digestReplayCheckpointState } from '@/lib/events/replay/ReplayCheckpointCompatibility';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { prepareUnlinkedBattle } from '@/utils/gameplay/battleOpening';
import { createUnitDestroyedEvent } from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  declareMovement,
  lockMovement,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { chooseFirstMover } from '@/utils/gameplay/turnSequence';

import {
  buildMirrorSessionGated,
  type MirrorSessionGateResult,
} from '../mirrorMatchSession';

jest.mock('js-sha256', () => {
  const actual = jest.requireActual<typeof import('js-sha256')>('js-sha256');
  return { ...actual, sha256: jest.fn(actual.sha256) };
});

const unit = (id: string, side: GameSide) => ({
  id,
  name: id,
  side,
  unitRef: 'atlas-as7-d',
  pilotRef: `pilot-${id}`,
  gunnery: 4,
  piloting: 5,
});

const roller = (dice: number[]) => () => dice.shift() ?? 1;

const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** One step east or west for the unit, then its lock. */
function walk(session: IGameSession, id: string, by: number): IGameSession {
  const from = session.currentState.units[id]!.position;
  const to = { q: from.q + by, r: from.r };
  return lockMovement(
    declareMovement(
      session,
      id,
      from,
      to,
      Facing.Northeast,
      MovementType.Walk,
      1,
      1,
      [from, to],
    ),
    id,
  );
}

/** Two units take a turn of moving; then `red` is lost. */
function battle(id: string, sequencedTurns: boolean): readonly IGameEvent[] {
  const config = {
    mapRadius: 8,
    turnLimit: 0,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
  const opening = createGameSession(
    sequencedTurns ? prepareUnlinkedBattle(config, 42) : config,
    [unit('blue', GameSide.Player), unit('red', GameSide.Opponent)],
    { id, createdAt: '2026-12-28T00:00:00.000Z', sequencedTurns },
  );
  let session = rollInitiative(
    startGame(opening, GameSide.Player),
    undefined,
    roller([6, 6, 1, 1]),
  );
  if (sequencedTurns)
    session = chooseFirstMover(session, GameSide.Player, GameSide.Player);
  session = advancePhase(session);
  session = advancePhase(walk(walk(session, 'blue', 1), 'red', -1));
  const { turn, phase } = session.currentState;
  return copyOf(
    appendEvent(
      session,
      createUnitDestroyedEvent(
        id,
        session.events.length,
        turn,
        phase,
        'red',
        'damage',
      ),
    ).events,
  );
}

const arriving = (log: readonly unknown[]): MirrorSessionGateResult =>
  buildMirrorSessionGated(copyOf(log));

/** The page under test shows `log` as a page that has just arrived would. */
function shows(log: readonly unknown[]): MirrorSessionGateResult {
  const built = buildMirrorSessionGated(log);
  expect(built).toEqual(arriving(log));
  return built;
}

function sessionOf(built: MirrorSessionGateResult): IGameSession {
  if (built.kind !== 'session') throw new Error(`mirror is ${built.kind}`);
  return built.session;
}

const unread = (event: IGameEvent): unknown => ({
  ...event,
  type: 'warp_drive_engaged',
  payload: {},
});

describe.each([
  ['whose rules are recorded', true],
  ['from before rules were recorded', false],
])('the mirror of a battle %s', (_, sequencedTurns) => {
  const events = battle(`continued-${String(sequencedTurns)}`, sequencedTurns);

  it('goes on from the battle it holds, at every event', () => {
    const sent = copyOf(events);
    for (let end = 1; end < sent.length; end++) shows(sent.slice(0, end));
    const before = sessionOf(buildMirrorSessionGated(sent.slice(0, -1)));
    const after = sessionOf(shows(sent));
    // Only `red` was hit, so `blue` need not have been made again.
    expect(after.currentState.units.red).not.toEqual(
      before.currentState.units.red,
    );
    expect(after.currentState.units.blue).toBe(before.currentState.units.blue);
  });

  it('goes back, and on again another way', () => {
    shows(events);
    shows(events.slice(0, 5));
    // A rewind sends the kept events again as new objects.
    const resent = copyOf(events.slice(0, 5));
    shows(resent);
    const { id, turn, phase } = events[4]!;
    const lost = createUnitDestroyedEvent(
      events[0]!.gameId,
      5,
      turn,
      phase,
      'blue',
      'damage',
    );
    const other = sessionOf(shows([...resent, { ...lost, id: `${id}-other` }]));
    expect(other.currentState.units.blue!.destroyed).toBe(true);
    expect(
      sessionOf(shows(events)).currentState.units.blue!.destroyed,
    ).toBeFalsy();
  });

  it('takes the same events in any order and more than once', () => {
    shows(events);
    shows([...events.slice(6), ...events.slice(0, 6)]);
    shows([...events.slice(0, 8), ...copyOf(events.slice(3))]);
    shows([{ kind: 'LobbyUpdated' }, null, ...events]);
  });

  it('sees that an event in the middle, or the opening, is another one', () => {
    shows(events);
    const at = events.findIndex(
      ({ type }) => type === GameEventType.MovementDeclared,
    );
    const moved = copyOf(events[at]!) as unknown as {
      payload: { to: { r: number } };
    };
    moved.payload.to.r += 1;
    const changed = [...events.slice(0, at), moved, ...events.slice(at + 1)];
    expect(sessionOf(shows(changed)).currentState).not.toEqual(
      sessionOf(shows(events)).currentState,
    );
    const opening = copyOf(events[0]!) as unknown as {
      payload: { units: { name: string }[] };
    };
    opening.payload.units[0]!.name = 'Renamed';
    const renamed = sessionOf(shows([opening, ...events.slice(1)]));
    expect(renamed.units[0]!.name).toBe('Renamed');
    expect(sessionOf(shows(events)).units[0]!.name).toBe('blue');
  });

  it('shows nothing while an event is unreadable, and goes on without it', () => {
    shows(events.slice(0, 7));
    const blocked = shows([...events.slice(0, 7), unread(events[7]!)]);
    expect(blocked.kind).toBe('blocked');
    expect(blocked).not.toHaveProperty('session');
    shows([...events.slice(0, 3), unread(events[3]!), ...events.slice(4)]);
    shows(events.slice(0, 8));
    expect(shows([]).kind).toBe('pending');
    expect(shows(events.slice(1)).kind).toBe('pending');
    shows(events);
  });

  it('keeps what it checked when a sent object is changed afterwards', () => {
    const sent = copyOf(events);
    const before = copyOf(buildMirrorSessionGated(sent.slice(0, -1)));
    const opening = sent[0]!.payload as unknown as { units: unknown[] };
    opening.units.length = 0;
    expect(copyOf(buildMirrorSessionGated(sent.slice(0, -1)))).toEqual(before);
    expect(copyOf(buildMirrorSessionGated(sent))).toEqual(
      copyOf(arriving(events)),
    );
  });
});

it('keeps two battles with the same ids apart', () => {
  const one = battle('same-id', true);
  const two = copyOf(one);
  for (let end = 1; end <= one.length; end++) {
    shows(one.slice(0, end));
    shows(two.slice(0, Math.max(1, end - 3)));
  }
});

it('reads the events it gave out when they come back as part of a log', () => {
  const events = battle('checked-once', true);
  const whole = buildMirrorSessionGated(events);
  if (whole.kind !== 'session') throw new Error(whole.kind);
  const part = buildMirrorSessionGated(whole.events.slice(0, -2));
  expect(part).toEqual(arriving(events.slice(0, -2)));
  // They were checked below their own opening. Another one starts afresh.
  const other = battle('checked-once', false);
  const mixed = [other[0], ...whole.events.slice(1)];
  shows(mixed);
  expect(shows([...whole.events.slice(0, 3), unread(events[3]!)]).kind).toBe(
    'blocked',
  );
});

it('reads an event again below another opening, which may refuse it', () => {
  const events = battle('another-opening', false);
  // Old battles hold such a blow on a vehicle. On a 'Mech it is a damaged file.
  const blow = {
    ...events[4]!,
    id: 'old-blow',
    sequence: events.length,
    type: GameEventType.DamageApplied,
    payload: {
      unitId: 'red',
      location: 'left_leg',
      damage: 8,
      locationDestroyed: false,
    },
  };
  const opening = copyOf(events[0]!) as unknown as {
    payload: { units: object[] };
  };
  Object.assign(opening.payload.units[1]!, {
    vehicleInit: {
      motionType: 'Tracked',
      originalCruiseMP: 4,
      armor: {},
      structure: {},
    },
  });
  const onVehicle = shows([opening, ...events.slice(1), blow]);
  if (onVehicle.kind !== 'session') throw new Error(onVehicle.kind);
  expect(shows([...events, blow]).kind).toBe('blocked');
  expect(shows([...events, onVehicle.events.at(-1)]).kind).toBe('blocked');
  expect(shows([opening, ...events.slice(1), blow]).kind).toBe('session');
});

it('never shows a side the sealed orders of the side it showed before', () => {
  let kept = 0;
  let inserted = 0;
  for (const events of [battle('locks', true), battle('closes', false)]) {
    const seen: Record<string, readonly IGameEvent[]> = {};
    for (let end = 1; end <= events.length; end++) {
      const whole = buildMirrorSessionGated(events.slice(0, end));
      if (whole.kind !== 'session') throw new Error(whole.kind);
      for (const own of ['blue', 'red', 'nobody']) {
        const visible = filterSealedChoices(whole, new Set([own]));
        const built = sessionOf(shows(visible));
        expect(built.events.map(({ id }) => id)).toEqual(
          visible.map(({ id }) => id),
        );
        kept += whole.events.length - visible.length;
        const before = seen[own] ?? [];
        if (before.some((event, index) => event !== visible[index])) inserted++;
        seen[own] = visible;
      }
    }
  }
  // The logs must hold both cases: an order kept back, and one told later.
  expect(kept).toBeGreaterThan(0);
  expect(inserted).toBeGreaterThan(0);
});

it('hashes the whole log only for whoever reads its digest', () => {
  const events = battle('digest', true);
  const hashed = jest.mocked(sha256);
  hashed.mockClear();
  /** How many whole logs were hashed since the last look. */
  const ofLogs = () =>
    hashed.mock.calls
      .splice(0)
      .map(([bytes]) => new TextDecoder().decode(bytes as Uint8Array))
      .filter((text) => text.startsWith('[') && text.includes('"sequence":'))
      .length;
  const built = buildMirrorSessionGated(events);
  if (built.kind !== 'session') throw new Error(built.kind);
  const { report } = built;
  // A shorter log built in between leaves this report alone.
  const shorter = buildMirrorSessionGated(events.slice(0, -1));
  expect(ofLogs()).toBe(0);
  const digest = report.stateDigest;
  expect(ofLogs()).toBe(1);
  expect({ ...report }).toEqual(report);
  expect(ofLogs()).toBe(0);
  expect(digest).toBe(digestReplayCheckpointState(events));
  expect(shorter.kind === 'session' && shorter.report.stateDigest).toBe(
    digestReplayCheckpointState(events.slice(0, -1)),
  );
});
