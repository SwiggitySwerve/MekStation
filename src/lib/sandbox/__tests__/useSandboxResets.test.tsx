/**
 * The hook on a real sandbox battle: it acts once at the start of each new
 * turn, only in the sandbox, and starts again when a unit is lost.
 */
import '@testing-library/jest-dom';
import { act, renderHook } from '@testing-library/react';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { ISandboxResets } from '@/types/battlefield/SandboxSetup';

import { changeUnit } from '@/engine/__tests__/catalogBattle';
import { putBack } from '@/engine/sandboxResets';
import { respawn, takeAway, sandboxSlots } from '@/engine/sandboxSlots';
import { useSandboxPlacing } from '@/lib/sandbox/sandboxPlacing';
import {
  forgetHeldSandboxSetup,
  readSandboxSetup,
  saveSandboxSetup,
} from '@/lib/sandbox/sandboxSetup';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { TerrainPreset } from '@/types/encounter';
import { GameSide } from '@/types/gameplay';
import { canAdvancePhase } from '@/utils/gameplay/gameSessionCore';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import {
  keptSpeed,
  rememberSpeed,
  useSandboxResets,
} from '../useSandboxResets';

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: async () => null },
}));
/** Makes the next load fail, as a unit that cannot be fetched does. */
let mockUnitsGone = false;
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById: async (id: string) => {
      if (mockUnitsGone) return null;
      const data = [
        require('../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json'),
        require('../../../../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json'),
        require('../../../../public/data/units/battlemechs/4-clan-invasion/advanced/Crusader CRD-5K.json'),
      ].find((unit) => unit.id === id);
      return data ? { ...data, variant: data.model } : null;
    },
  }),
}));
jest.mock('@/engine/sandboxSlots', () => {
  const real = jest.requireActual<typeof import('@/engine/sandboxSlots')>(
    '@/engine/sandboxSlots',
  );
  return { ...real, respawn: jest.fn(real.respawn) };
});
jest.mock('@/engine/sandboxResets', () => {
  const real = jest.requireActual('@/engine/sandboxResets');
  return { ...real, putBack: jest.fn(real.putBack) };
});

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: (value: unknown) => JSON.parse(JSON.stringify(value)),
    writable: true,
    configurable: true,
  });
}

const MINE = 'player-0-atlas-as7-d';
const THEIRS = 'opponent-0-locust-lct-1v';
const OFF: ISandboxResets = {
  unitLost: 'nothing',
  eachTurn: { damage: false, heat: false, ammo: false },
};
const DAMAGE: ISandboxResets = {
  ...OFF,
  eachTurn: { ...OFF.eachTurn, damage: true },
};
const RESTART: ISandboxResets = { ...OFF, unitLost: 'restart' };

const pick = (unitId: string, designation: string) => ({
  unitId,
  designation,
  tonnage: 50,
  bv: 1000,
  pilot: null,
});
const ATLAS = pick('atlas-as7-d', 'Atlas AS7-D');
const keep = (resets?: ISandboxResets, player = [ATLAS]) =>
  saveSandboxSetup({
    version: 1,
    player,
    opponent: [
      pick('locust-lct-1v', 'Locust LCT-1V'),
      pick('atlas-as7-d', 'Atlas AS7-D'),
    ],
    map: {
      kind: 'preset',
      terrain: TerrainPreset.LightWoods,
      radius: 8,
      mapNumber: 7,
    },
    seed: 987,
    resets,
  });

const state = () => useGameplayStore.getState();
const battle = () => state().interactiveSession!;
const session = () => battle().getSession();
const unit = (id: string) => session().currentState.units[id];
/** Passes the battle's store what the battle holds, as every order does. */
const sync = () => act(async () => state().setSession(session()));

async function start(resets?: ISandboxResets, player = [ATLAS]) {
  keep(resets, player);
  await act(() => state().loadSession('sandbox'));
  return renderHook(() => useSandboxResets());
}

/** One step of the battle in which nobody moves far or fires. */
function passStep() {
  // Initiative waits for its winner to choose who moves first.
  if (!canAdvancePhase(session())) {
    for (const { id } of session().units) {
      try {
        battle().passActivation(id);
        return;
      } catch {
        // Not this unit's activation.
      }
    }
  }
  const winner = pendingInitiativeWinner(session());
  battle().advancePhase(winner ? GameSide.Player : undefined);
}

/**
 * Plays on until the battle's turn is this one, telling the store each step.
 * Stops when a restart puts another battle in its place.
 */
async function playTo(turn: number) {
  const played = battle();
  for (
    let step = 0;
    battle() === played && session().currentState.turn < turn;
    step++
  ) {
    if (step > 60) throw new Error('The battle did not move on');
    passStep();
    await sync();
  }
}

const wound = () =>
  battle().applyGmCorrection({
    family: 'damage',
    unitId: MINE,
    location: 'center_torso',
    armor: 1,
    structure: 3,
  });
const lose = (id: string, change: object = { destroyed: true }) =>
  changeUnit(battle(), id, () => change);
const corrections = () =>
  session().events.filter((e) => e.type === 'gm_correction_applied').length;

beforeEach(() => {
  localStorage.clear();
  forgetHeldSandboxSetup();
  state().reset();
  mockUnitsGone = false;
  jest.mocked(putBack).mockClear();
});

it('puts back once at the start of each new turn and never twice', async () => {
  await start(DAMAGE);
  const built = unit(MINE).armor.center_torso;
  wound();
  await sync();
  await sync();
  expect(putBack).not.toHaveBeenCalled();

  await playTo(2);
  expect(putBack).toHaveBeenCalledTimes(1);
  expect(unit(MINE).armor.center_torso).toBe(built);
  expect(state().session!.currentState.units[MINE].armor.center_torso).toBe(
    built,
  );

  wound();
  await sync();
  await sync();
  expect(putBack).toHaveBeenCalledTimes(1);
  expect(unit(MINE).armor.center_torso).toBe(1);

  await playTo(3);
  expect(putBack).toHaveBeenCalledTimes(2);
  expect(unit(MINE).armor.center_torso).toBe(built);
  // Saved nowhere but in the battle's own log.
  expect(Object.keys(localStorage)).toEqual(['mekstation.sandbox.setup']);
});

it('does not repeat a turn when the menu is built again', async () => {
  const first = await start(DAMAGE);
  await playTo(2);
  first.unmount();
  renderHook(() => useSandboxResets());
  await sync();
  expect(putBack).toHaveBeenCalledTimes(1);
});

it.each([
  ['nothing is chosen', undefined],
  ['everything is off', OFF],
])('records nothing when %s', async (_, resets) => {
  await start(resets);
  wound();
  await playTo(2);
  expect(corrections()).toBe(1);
  expect(unit(MINE).armor.center_torso).toBe(1);
});

it('counts a box from the next turn', async () => {
  await start();
  wound();
  keep(DAMAGE);
  await sync();
  expect(unit(MINE).armor.center_torso).toBe(1);
  await playTo(2);
  expect(unit(MINE).armor.center_torso).toBeGreaterThan(1);
});

it('does nothing in an ordinary battle', async () => {
  await start(DAMAGE);
  let turn = 1;
  // Another battle, with a session and an engine of its own.
  const other = {
    getSession: () => ({
      ...first,
      id: 'some-battle',
      currentState: { ...first.currentState, turn },
    }),
  } as unknown as InteractiveSession;
  const first = session();
  const show = () =>
    act(() =>
      useGameplayStore.setState({
        interactiveSession: other,
        session: other.getSession(),
      }),
    );
  show();
  turn = 2;
  show();
  expect(putBack).not.toHaveBeenCalled();
});

it.each([
  [
    { destroyed: true },
    'Battle 2 started. Your Atlas AS7-D was destroyed in round 1.',
  ],
  [
    { hasEjected: true },
    'Battle 2 started. Your Atlas AS7-D’s pilot ejected in round 1.',
  ],
])(
  'starts again at the next turn and names the unit lost (%o)',
  async (change, sentence) => {
    const hook = await start(RESTART);
    const first = battle();
    const opened = session().events.length;
    lose(MINE, change);
    await sync();
    expect(battle()).toBe(first);

    await playTo(2);
    await act(async () => {});
    expect(battle()).not.toBe(first);
    expect(session().currentState.turn).toBe(1);
    expect(session().events).toHaveLength(opened);
    expect(session().config.mapRadius).toBe(8);
    expect(unit(MINE).destroyed).toBe(false);
    expect(hook.result.current.message).toBe(sentence);

    // The battle screen closes while it loads; the next one still says it.
    hook.unmount();
    const again = renderHook(() => useSandboxResets());
    expect(again.result.current.message).toBe(sentence);
    act(() => again.result.current.dismiss());
    expect(again.result.current.message).toBeUndefined();
    await sync();
    expect(again.result.current.message).toBeUndefined();
  },
);

it('drops the message at the next turn, but not within five seconds', async () => {
  const hook = await start(RESTART);
  lose(THEIRS);
  await playTo(2);
  await act(async () => {});
  expect(hook.result.current.message).toBe(
    'Battle 2 started. Enemy Locust LCT-1V was destroyed in round 1.',
  );
  // A round can be over in a second: the message stays long enough to read.
  await playTo(2);
  expect(hook.result.current.message).toMatch(/^Battle 2/);
  const later = Date.now() + 5000;
  const clock = jest.spyOn(Date, 'now').mockReturnValue(later);
  await playTo(3);
  clock.mockRestore();
  expect(hook.result.current.message).toBeUndefined();
});

it('starts again at once when the loss ends the battle', async () => {
  await start(RESTART);
  const first = battle();
  lose(THEIRS);
  lose('opponent-1-atlas-as7-d');
  act(() => battle().concede(GameSide.Opponent));
  await sync();
  await act(async () => {});
  expect(battle()).not.toBe(first);
  expect(session().currentState.turn).toBe(1);
});

it.each([
  ['a unit retreated', RESTART, { hasRetreated: true }],
  ['the choice is Nothing', OFF, { destroyed: true }],
])('does not start again when %s', async (_, resets, change) => {
  await start(resets);
  const first = battle();
  lose(THEIRS, change);
  await playTo(3);
  await act(async () => {});
  expect(battle()).toBe(first);
});

it('starts again on the same map with other dice', async () => {
  await start(RESTART);
  const before = readSandboxSetup()!;
  lose(THEIRS);
  await playTo(2);
  await act(async () => {});
  const { seed, ...after } = readSandboxSetup()!;
  const { seed: seedBefore, ...rest } = before;
  expect(seed).not.toBe(seedBefore);
  expect(after).toEqual(rest);
  expect(session().config.seed).toBe(seed);
});

it('does not start again for a unit lost before Start Again was chosen', async () => {
  await start(OFF);
  const first = battle();
  lose(THEIRS);
  await playTo(2);
  keep(RESTART);
  await playTo(3);
  await act(async () => {});
  expect(battle()).toBe(first);
});

/** Loses these units and plays into the next round, which starts again. */
async function loseAndRestart(...ids: string[]) {
  for (const id of ids) lose(id);
  await playTo(session().currentState.turn + 1);
  await act(async () => {});
}

it('counts the battles and names the round, until the player starts afresh', async () => {
  const hook = await start(RESTART);
  await loseAndRestart(THEIRS);
  await playTo(3);
  await loseAndRestart(THEIRS);
  expect(hook.result.current.message).toBe(
    'Battle 3 started. Enemy Locust LCT-1V was destroyed in round 3.',
  );
  // What Fight, Reset Battle, New Map and Change Setup all do.
  await act(() => state().loadSession('sandbox'));
  expect(hook.result.current.message).toBeUndefined();
  await loseAndRestart(THEIRS);
  expect(hook.result.current.message).toBe(
    'Battle 2 started. Enemy Locust LCT-1V was destroyed in round 1.',
  );
});

const OTHER = 'opponent-1-atlas-as7-d';
const SECOND = 'player-1-atlas-as7-d';

it.each([
  [[MINE, THEIRS], 'Your Atlas AS7-D and 1 enemy unit were lost in round 1.'],
  [
    [MINE, SECOND],
    'Your Atlas AS7-D and 1 more of yours were lost in round 1.',
  ],
  [
    [THEIRS, MINE, OTHER, SECOND],
    'Your Atlas AS7-D, 1 more of yours and 2 enemy units were lost in round 1.',
  ],
  [
    [THEIRS, OTHER],
    'Enemy Locust LCT-1V and 1 more enemy unit were lost in round 1.',
  ],
])('says whose the losses were (%s)', async (ids, sentence) => {
  const hook = await start(RESTART, [ATLAS, ATLAS]);
  await loseAndRestart(...ids);
  expect(hook.result.current.message).toBe(`Battle 2 started. ${sentence}`);
});

/** Does `act_` the moment the restart begins to load. */
function whenTheRestartLoads(act_: () => void) {
  const stop = useGameplayStore.subscribe((now, before) => {
    if (!now.isLoading || before.isLoading) return;
    stop();
    act_();
  });
}

it('says nothing at the next Fight when the menu closed during a restart', async () => {
  const hook = await start(RESTART);
  whenTheRestartLoads(() => hook.unmount());
  await loseAndRestart(THEIRS);
  await act(() => state().loadSession('sandbox'));
  expect(renderHook(() => useSandboxResets()).result.current.message).toBe(
    undefined,
  );
});

it('gives way to New Map or Change Setup pressed while it loads', async () => {
  const hook = await start(RESTART);
  let pressed: Promise<void> | undefined;
  whenTheRestartLoads(() => {
    queueMicrotask(() => (pressed = state().loadSession('sandbox')));
  });
  await loseAndRestart(THEIRS);
  await act(async () => pressed);
  expect(pressed).toBeDefined();
  expect(session().currentState.turn).toBe(1);
  expect(hook.result.current.message).toBeUndefined();
  await loseAndRestart(THEIRS);
  expect(hook.result.current.message).toBe(
    'Battle 2 started. Enemy Locust LCT-1V was destroyed in round 1.',
  );
});

it('leaves an error with a way to try again when a restart cannot load', async () => {
  const hook = await start(RESTART);
  mockUnitsGone = true;
  await loseAndRestart(THEIRS);
  expect(state().isLoading).toBe(false);
  expect(state().error).toBeTruthy();
  mockUnitsGone = false;
  // What the error screen's Retry does.
  await act(() => state().loadSession('sandbox'));
  expect(state().error).toBeNull();
  expect(session().currentState.turn).toBe(1);
  expect(hook.result.current.message).toBeUndefined();
});

it('starts again only after the order that lost the unit is written', async () => {
  await start(RESTART);
  const first = battle();
  lose(THEIRS);
  while (session().currentState.turn < 2) passStep();
  await act(async () => {
    state().setSession(session());
    expect(state().interactiveSession).toBe(first);
  });
  expect(battle()).not.toBe(first);
});

it('stops watching when the menu closes', async () => {
  const hook = await start(RESTART);
  const first = battle();
  hook.unmount();
  lose(THEIRS);
  await playTo(2);
  await act(async () => {});
  expect(battle()).toBe(first);
});

it('notes every loss, not only the first', async () => {
  // Two of each side, so that two losses leave the battle running.
  await start(OFF, [ATLAS, ATLAS]);
  const first = battle();
  lose(MINE);
  lose(THEIRS);
  await playTo(2);
  keep(RESTART);
  await playTo(3);
  await act(async () => {});
  expect(battle()).toBe(first);
});

it('notes the losses that are there when the menu first opens', async () => {
  keep(RESTART);
  await act(() => state().loadSession('sandbox'));
  const first = battle();
  lose(THEIRS);
  renderHook(() => useSandboxResets());
  await playTo(2);
  await act(async () => {});
  expect(battle()).toBe(first);
});

it('keeps the watched speed over a restart, and over nothing else', async () => {
  await start(RESTART);
  rememberSpeed(4);
  await loseAndRestart(THEIRS);
  expect(keptSpeed()).toBe(4);

  await act(() => state().loadSession('sandbox'));
  expect(keptSpeed()).toBeUndefined();
});

describe('with Respawn on', () => {
  const RESPAWN: ISandboxResets = { ...OFF, unitLost: 'respawn' };
  const PUT_ALL: ISandboxResets = {
    unitLost: 'respawn',
    eachTurn: { damage: true, heat: true, ammo: false },
  };
  const slotAt = (slot: string) =>
    sandboxSlots(session(), useSandboxPlacing.getState().removed).find(
      (each) => each.slot === slot,
    )!;
  const onMap = () => Object.keys(session().currentState.units);
  /** Loses the unit now in the place and plays into the next round. */
  const loseInPlace = async (slot: string) => {
    lose(slotAt(slot).unitId);
    await playTo(session().currentState.turn + 1);
    await act(async () => {});
  };
  const awayByHand = async (slot: string) => {
    act(() => useSandboxPlacing.getState().setRemoved(slot, true));
    expect(takeAway(battle(), slotAt(slot))).toBeUndefined();
    await sync();
  };

  it('brings a lost unit back at the next round, fresh and untouched', async () => {
    await start(PUT_ALL);
    await playTo(2);
    const first = battle();
    lose(THEIRS);
    await sync();
    expect(onMap()).not.toContain(`${THEIRS}-spare-1`);

    await playTo(3);

    expect(battle()).toBe(first);
    expect(onMap()).toContain(`${THEIRS}-spare-1`);
    expect(state().session!.currentState.units).toHaveProperty(
      `${THEIRS}-spare-1`,
    );
    expect(
      session().events.filter(
        (event) =>
          event.type === 'gm_correction_applied' &&
          (event.payload as { unitId?: string }).unitId === `${THEIRS}-spare-1`,
      ),
    ).toEqual([]);
  });

  it.each([
    ['taken away while it stood', false],
    ['destroyed and then taken away', true],
  ])('leaves a unit away that was %s', async (_, destroyed) => {
    await start(RESPAWN);
    const first = battle();
    if (destroyed) lose(THEIRS);
    await awayByHand(THEIRS);

    for (let turn = 2; turn <= 4; turn++) await playTo(turn);

    expect(battle()).toBe(first);
    expect(onMap()).not.toContain(`${THEIRS}-spare-1`);
  });

  it('tries again at the next round while no hex is free', async () => {
    await start(RESPAWN);
    lose(THEIRS);
    jest.mocked(respawn).mockReturnValueOnce('No free hex is left.');
    await playTo(2);
    expect(onMap()).not.toContain(`${THEIRS}-spare-1`);

    await playTo(3);
    expect(onMap()).toContain(`${THEIRS}-spare-1`);
  });

  it('leaves a unit that retreated away', async () => {
    await start(RESPAWN);
    const first = battle();
    lose(THEIRS, { hasRetreated: true });
    await playTo(3);

    expect(battle()).toBe(first);
    expect(onMap()).not.toContain(`${THEIRS}-spare-1`);
  });

  it('starts again at the fourth loss of one place, with the same message', async () => {
    const hook = await start(RESPAWN);
    const first = battle();
    for (let loss = 1; loss <= 3; loss++) await loseInPlace(THEIRS);
    expect(battle()).toBe(first);

    await loseInPlace(THEIRS);

    expect(battle()).not.toBe(first);
    expect(hook.result.current.message).toBe(
      'Battle 2 started. Enemy Locust LCT-1V was destroyed in round 4.',
    );
  });

  it('starts again when a unit with C3 is lost', async () => {
    const crusader = pick('crusader-crd-5k', 'Crusader CRD-5K');
    await start(RESPAWN, [crusader]);
    const first = battle();
    await loseInPlace('player-0-crusader-crd-5k');

    expect(battle()).not.toBe(first);
  });

  it('forgets what was taken away when a battle opens', async () => {
    await start(RESPAWN);
    await awayByHand(THEIRS);
    await act(() => state().loadSession('sandbox'));

    expect(useSandboxPlacing.getState().removed.size).toBe(0);
  });
});
