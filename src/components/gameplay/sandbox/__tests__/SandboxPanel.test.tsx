/**
 * The sandbox panel on a real battle: a row for every place of both forces,
 * and what its buttons do to that place and no other.
 */
import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from '@testing-library/react';
import React from 'react';

import { changeUnit, putAboard } from '@/engine/__tests__/catalogBattle';
import { countMapMarks, readMapMark } from '@/lib/sandbox/mapMarks';
import {
  useSandboxPlacing,
  useSandboxPlacingIn,
} from '@/lib/sandbox/sandboxPlacing';
import {
  forgetHeldSandboxSetup,
  saveSandboxSetup,
} from '@/lib/sandbox/sandboxSetup';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { TerrainPreset } from '@/types/encounter';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import { trialSite } from '@/utils/gameplay/battlefield/trialSites';

import type { IBattleFullscreen } from '../../compactBattle/useBattleFullscreen';

import { SandboxMenu } from '../SandboxMenu';
import { SandboxPanel } from '../SandboxPanel';

jest.mock('next/router', () => ({
  useRouter: () => ({ push: jest.fn(), pathname: '', query: {} }),
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: async () => null },
}));
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById: async (id: string) => {
      const data = [
        require('../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json'),
        require('../../../../../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json'),
        require('../../../../../public/data/units/battlemechs/4-clan-invasion/advanced/Crusader CRD-5K.json'),
      ].find((unit) => unit.id === id);
      return data ? { ...data, variant: data.model } : null;
    },
  }),
}));

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: (value: unknown) => JSON.parse(JSON.stringify(value)),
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
const ATLAS = pick('atlas-as7-d', 'Atlas AS7-D');
const LOCUST = pick('locust-lct-1v', 'Locust LCT-1V');
const recipe = {
  site: trialSite('valley', 'river', { woods: 'more', hills: 'usual' }),
  seed: 773832,
  radius: 12 as const,
  generatorVersion: GENERATOR_VERSION,
};
const preset = {
  kind: 'preset',
  terrain: TerrainPreset.LightWoods,
  radius: 8,
  mapNumber: 7,
} as const;

const fullscreen: IBattleFullscreen = {
  active: false,
  supported: false,
  toggle: async () => {},
  exit: async () => {},
};
const dismiss = jest.fn();

const state = () => useGameplayStore.getState();
const battle = () => state().interactiveSession!;
const unit = (id: string) => battle().getSession().currentState.units[id]!;

async function start(
  player = [ATLAS],
  opponent = [LOCUST, LOCUST],
  map: Parameters<typeof saveSandboxSetup>[0]['map'] = preset,
) {
  saveSandboxSetup({ version: 1, player, opponent, map, seed: 987 });
  await act(() => state().loadSession('sandbox'));
  return render(<SandboxPanel fullscreen={fullscreen} dismiss={dismiss} />);
}

const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
const rows = (side: 'You' | 'Enemy') =>
  within(screen.getByRole('region', { name: side }))
    .getAllByRole('listitem')
    .map((row) => row.textContent);

beforeEach(() => jest.clearAllMocks());
afterEach(() => {
  localStorage.clear();
  forgetHeldSandboxSetup();
  act(() => state().reset());
  useSandboxPlacing.setState({ placing: null, removed: new Set() });
});

it('lists every place of both forces, two of one design by number', async () => {
  await start();
  expect(rows('You')).toEqual(['Atlas AS7-D3 Spares Left']);
  expect(rows('Enemy')).toEqual([
    'Locust LCT-1V 13 Spares Left',
    'Locust LCT-1V 23 Spares Left',
  ]);
  expect(
    screen.getByText(
      'To move, turn or repair one unit, open Game Master Tools.',
    ),
  ).toBeVisible();
  // A unit on the map is not brought back.
  expect(screen.queryByRole('button', { name: /^Respawn/ })).toBeNull();
});

it('takes away the one of two that was asked, and brings it back', async () => {
  await start();
  const second = 'opponent-1-locust-lct-1v';
  press('Take Away Locust LCT-1V 2');
  expect(unit(second).hasRetreated).toBe(true);
  expect(unit('opponent-0-locust-lct-1v').hasRetreated).toBeFalsy();
  expect(rows('Enemy')[1]).toBe('Locust LCT-1V 2Taken Away · 3 Spares Left');

  press('Respawn Locust LCT-1V 2');
  expect(rows('Enemy')[1]).toBe('Locust LCT-1V 22 Spares Left');
  expect(unit(`${second}-spare-1`).hasRetreated).toBeFalsy();
  expect(useSandboxPlacing.getState().removed.size).toBe(0);
});

it('asks for a hex over the map, and places the unit there', async () => {
  await start();
  press('Take Away Atlas AS7-D');
  press('Choose Hex for Atlas AS7-D');
  expect(dismiss).toHaveBeenCalledTimes(1);
  const { placing } = useSandboxPlacing.getState();
  expect(placing?.name).toBe('Atlas AS7-D');
  expect(placing?.hexes.length).toBeGreaterThan(0);
  // Cancel leaves the battle as it was.
  const events = battle().getSession().events.length;
  act(() => placing!.cancel());
  expect(useSandboxPlacing.getState().placing).toBeNull();
  expect(battle().getSession().events).toHaveLength(events);

  press('Choose Hex for Atlas AS7-D');
  const again = useSandboxPlacing.getState().placing!;
  const hex = again.hexes.at(-1)!;
  act(() => again.place(hex));
  expect(unit(again.unitId).position).toEqual(hex);
  expect(useSandboxPlacing.getState().placing).toBeNull();
  expect(rows('You')).toEqual(['Atlas AS7-D2 Spares Left']);
});

it('says why a unit with C3 cannot come back', async () => {
  // A second unit: a side with nobody and no spare left ends the battle.
  await start([pick('crusader-crd-5k', 'Crusader CRD-5K'), ATLAS]);
  expect(rows('You')[0]).toContain('Linked by C3: start again instead.');
  press('Take Away Crusader CRD-5K');
  expect(
    screen.getByRole('button', { name: 'Respawn Crusader CRD-5K' }),
  ).toBeDisabled();
  expect(
    screen.getByRole('button', { name: 'Choose Hex for Crusader CRD-5K' }),
  ).toBeDisabled();
});

it('restores everyone now', async () => {
  await start();
  const id = 'player-0-atlas-as7-d';
  await act(async () => {
    changeUnit(battle(), id, () => ({ heat: 9 }));
    state().setSession(battle().getSession());
  });
  press('More');
  press('Restore Everyone');
  expect(unit(id).heat).toBe(0);
});

it('leaves the focus on Reset Battle after Cancel', async () => {
  await start();
  press('More');
  press('Reset Battle');
  press('Cancel');
  expect(screen.getByRole('button', { name: 'Reset Battle' })).toHaveFocus();
});

it('marks the generated map being fought on', async () => {
  await start([ATLAS], [LOCUST], { kind: 'generated', recipe });
  expect(screen.getByText('Map 773832')).toBeVisible();
  const good = screen.getByRole('button', { name: 'Good' });
  fireEvent.click(good);
  expect(good).toHaveAttribute('aria-pressed', 'true');
  expect(readMapMark(recipeText(recipe))?.mark).toBe('good');
  fireEvent.click(screen.getByRole('button', { name: 'Bad' }));
  expect(readMapMark(recipeText(recipe))?.mark).toBe('bad');
  fireEvent.click(screen.getByRole('button', { name: 'Bad' }));
  expect(countMapMarks()).toBe(0);
});

it('has no map row for a preset map', async () => {
  await start();
  expect(screen.queryByRole('button', { name: 'Good' })).toBeNull();
});

it('says that a side has nobody left, while the panel is closed', async () => {
  const says = 'The enemy has no units left. Bring one back or reset.';
  const view = await start([ATLAS], [LOCUST]);
  press('Take Away Locust LCT-1V');
  expect(
    screen.getByText(
      'The enemy has no units left. A new design needs Change Setup.',
    ),
  ).toBeVisible();
  view.rerender(<SandboxMenu panel="sandbox" show={jest.fn()} />);
  expect(screen.queryByText(says)).toBeNull();
  view.rerender(<SandboxMenu panel={null} show={jest.fn()} />);
  expect(screen.getByText(says)).toBeVisible();
  expect(screen.queryByText(/^You have no units/)).toBeNull();
});

it('lists a unit that rides in another, without a button', async () => {
  await start([ATLAS], [LOCUST, LOCUST]);
  act(() => {
    putAboard(battle(), 'opponent-1-locust-lct-1v', 'opponent-0-locust-lct-1v');
    state().setSession(battle().getSession());
  });
  expect(rows('Enemy')[1]).toBe(
    'Locust LCT-1V 23 Spares LeftAboard another unit.',
  );
  const row = within(
    screen.getByRole('region', { name: 'Enemy' }),
  ).getAllByRole('listitem')[1]!;
  expect(within(row).queryAllByRole('button')).toEqual([]);
});

it('asks for a hex only on the map of the sandbox battle', async () => {
  await start();
  press('Take Away Atlas AS7-D');
  press('Choose Hex for Atlas AS7-D');
  const shown = (id: string) =>
    renderHook(() => useSandboxPlacingIn(id)).result.current?.name;
  expect(shown('sandbox')).toBe('Atlas AS7-D');
  expect(shown('campaign-battle')).toBeUndefined();
});
