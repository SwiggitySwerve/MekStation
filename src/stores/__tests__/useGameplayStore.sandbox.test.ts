import '@/lib/p2p/localBattleHost';
import { act, renderHook } from '@testing-library/react';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';

import { useMapPins } from '@/components/gameplay/HexMapDisplay/MapPins';
import { matchLogStorage } from '@/lib/p2p/matchLogStorage';
import {
  FIRST_RECIPE,
  forgetHeldSandboxSetup,
  readSandboxSetup,
  saveSandboxSetup,
} from '@/lib/sandbox/sandboxSetup';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { TerrainPreset } from '@/types/encounter';
import { GameSide, MovementType } from '@/types/gameplay';
import { changeSite } from '@/utils/gameplay/battlefield/siteChoice';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: async () => null },
}));
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById: async (id: string) => {
      const data = [
        require('../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json'),
        require('../../../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json'),
      ].find((unit) => unit.id === id);
      return data ? { ...data, variant: data.model } : null;
    },
  }),
}));

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T,
    writable: true,
    configurable: true,
  });
}

const pick = (unitId: string, designation: string) => ({
  unitId,
  designation,
  tonnage: 50,
  bv: 1000,
  pilot: null,
});
const store = () =>
  saveSandboxSetup({
    version: 1,
    player: [pick('atlas-as7-d', 'Atlas AS7-D')],
    opponent: [pick('locust-lct-1v', 'Locust LCT-1V')],
    map: { kind: 'preset', terrain: TerrainPreset.LightWoods, radius: 8 },
    seed: 987,
  });
const state = () => useGameplayStore.getState();
const load = (id: string) => state().loadSession(id);

beforeEach(() => {
  matchLogStorage.close();
  globalThis.indexedDB = new IDBFactory();
  localStorage.clear();
  forgetHeldSandboxSetup();
  state().reset();
});

it('says where to choose units when there is no setup', async () => {
  await load('sandbox');
  expect(state().error).toBe(
    'There is no sandbox battle yet. Choose units in Gameplay, Sandbox.',
  );
});

it('starts no battle on another map than the one that was saved', async () => {
  store();
  const key = 'mekstation.sandbox.setup';
  const stored = JSON.parse(localStorage.getItem(key)!);
  stored.map = { kind: 'generated', recipe: { generatorVersion: 0 } };
  localStorage.setItem(key, JSON.stringify(stored));
  forgetHeldSandboxSetup();

  await load('sandbox');
  expect(state().session).toBeNull();
  expect(state().error).toBe(
    'Your saved map cannot be drawn by this version. Choose a map in Gameplay, Sandbox.',
  );
});

/** Every hex of the battle the store holds, with its ground. */
const ground = () =>
  Array.from(state().interactiveSession!.getGrid().hexes.values(), (hex) => [
    hex.coord,
    hex.terrain,
    hex.elevation,
  ]);

it.each([
  ['long', 877],
  ['wide', 851],
] as const)(
  'resets a %s battle on its own hexes, after a fresh page load too',
  async (shape, count) => {
    const size = RECTANGLE_SIZES[shape];
    store();
    saveSandboxSetup({
      ...readSandboxSetup()!,
      map: {
        kind: 'generated',
        recipe: changeSite({ recipe: FIRST_RECIPE }, undefined, { size })
          .recipe,
      },
    });
    await load('sandbox');
    expect(state().error).toBeNull();
    const opened = ground();
    expect(opened).toHaveLength(count);
    await load('sandbox');
    expect(ground()).toEqual(opened);

    forgetHeldSandboxSetup();
    state().reset();
    await load('sandbox');
    expect(ground()).toEqual(opened);
    expect(state().session?.config).toMatchObject({
      mapRadius: size.radius,
      mapHalfWidth: size.halfWidth,
    });
  },
);

it('opens the chosen units, and a second opening starts at turn 1', async () => {
  store();
  await load('sandbox');
  expect(state().error).toBeNull();
  // Spares open as reinforcements, so they are not units on the field.
  expect(
    state()
      .session?.units.filter((unit) => !unit.arrivesOnTurn)
      .map((unit) => unit.unitRef),
  ).toEqual(['atlas-as7-d', 'locust-lct-1v']);
  const opened = state().session!.events.length;
  state().interactiveSession!.concede(GameSide.Player);
  state().checkGameOver();
  expect(state().session!.events.length).toBeGreaterThan(opened);

  await load('sandbox');
  expect(state().session?.currentState.turn).toBe(1);
  expect(state().session?.events).toHaveLength(opened);
});

it('leaves nothing of the old selection or order after a reset', async () => {
  store();
  await load('sandbox');
  const unit = state().session!.units[0]!.id;
  useGameplayStore.setState({
    ui: { ...state().ui, selectedUnitId: unit, targetUnitId: unit },
    plannedMovement: {
      destination: { q: 0, r: 0 },
      facing: 0,
      movementType: MovementType.Walk,
      path: [],
    },
    validMovementHexes: [{ q: 0, r: 0 }],
    validTargetIds: [unit],
    hitChance: 50,
  });

  await load('sandbox');
  expect(state().ui.selectedUnitId).toBeNull();
  expect(state().ui.targetUnitId).toBeNull();
  expect(state().plannedMovement).toBeNull();
  expect(state().validMovementHexes).toEqual([]);
  expect(state().validTargetIds).toEqual([]);
  expect(state().hitChance).toBeNull();
});

it('opens an ordinary battle again as it was after a sandbox battle', async () => {
  store();
  const { createSandboxBattle } = await import('@/engine/sandboxBattle');
  const { readSandboxSetup } = await import('@/lib/sandbox/sandboxSetup');
  const { createLiveBattleEngine } =
    await import('@/engine/createLiveBattleEngine');
  const { adaptUnit } = await import('@/engine/adapters/CompendiumAdapter');
  // An ordinary battle of the same units, saved as every battle is.
  const template = await createSandboxBattle(readSandboxSetup()!);
  const designs = await Promise.all(
    template.getSession().units.map(async (unit) => ({
      ...(await adaptUnit(unit.unitRef, {
        side: unit.side,
        gunnery: unit.gunnery,
        piloting: unit.piloting,
      }))!,
      id: unit.id,
    })),
  );
  const ordinary = createLiveBattleEngine({
    seed: 1,
    mapRadius: 8,
    turnLimit: 0,
  }).createInteractiveSession(
    [designs[0]!],
    [designs[1]!],
    template.getSession().units,
  );
  const id = ordinary.getSession().id;
  const writes = ordinary
    .getSession()
    .events.map((event) => matchLogStorage.appendEvent(id, event));
  await matchLogStorage.flushPendingWrites();
  await Promise.all(writes);

  await load(id);
  expect(state().error).toBeNull();
  const before = state().session!.events;
  await load('sandbox');
  state().interactiveSession!.concede(GameSide.Player);
  state().checkGameOver();
  await matchLogStorage.flushPendingWrites();
  // Nothing of the sandbox battle was written.
  expect(await matchLogStorage.getEventsForMatch('sandbox')).toEqual([]);

  await load(id);
  expect(state().error).toBeNull();
  expect(state().session?.id).toBe(id);
  expect(state().session?.events.map((event) => event.id)).toEqual(
    before.map((event) => event.id),
  );
});

it('drops the pins of a sandbox battle when it starts again, and keeps others', async () => {
  store();
  await load('sandbox');
  const sandbox = renderHook(() => useMapPins('sandbox', 'player'));
  const ordinary = renderHook(() => useMapPins('ordinary', 'player'));
  act(() => {
    sandbox.result.current.place({ q: 1, r: 1 }, 'here');
    ordinary.result.current.place({ q: 2, r: 2 }, 'there');
  });
  expect(sandbox.result.current.pins).toHaveLength(1);
  expect(Object.keys(localStorage).filter((k) => k.includes('pins'))).toEqual([
    'mekstation.map-pins.v1:["ordinary","player"]',
  ]);
  sandbox.unmount();
  ordinary.unmount();

  await load('sandbox');
  const after = renderHook(() => useMapPins('sandbox', 'player'));
  const kept = renderHook(() => useMapPins('ordinary', 'player'));
  expect(after.result.current.pins).toEqual([]);
  expect(kept.result.current.pins).toEqual([
    { hex: { q: 2, r: 2 }, name: 'there' },
  ]);
});
