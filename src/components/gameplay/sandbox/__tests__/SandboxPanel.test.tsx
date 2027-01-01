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
import { trialSite } from '@/utils/gameplay/battlefield/__tests__/trialSites';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';

import type { IBattleFullscreen } from '../../compactBattle/useBattleFullscreen';

import { SandboxMenu } from '../SandboxMenu';
import { SandboxPanel } from '../SandboxPanel';
import { useResetsForm } from '../useResetsForm';

jest.mock('next/router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    pathname: '/gameplay/games/[id]',
    query: { id: 'sandbox' },
  }),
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
type Group = 'Lost' | 'You' | 'Enemy';
const rows = (group: Group) =>
  within(screen.getByRole('region', { name: group }))
    .queryAllByRole('listitem')
    .map((row) => row.textContent);
/** Takes the unit of a place away and brings it back until no spare waits. */
const useUp = (name: string) => {
  for (let n = 0; n < 3; n++) {
    press(`Take Away ${name}`);
    press(`Respawn ${name}`);
  }
};
const reopen = (view: ReturnType<typeof render>) => {
  view.unmount();
  return render(<SandboxPanel fullscreen={fullscreen} dismiss={dismiss} />);
};

beforeEach(() => jest.clearAllMocks());
afterEach(() => {
  localStorage.clear();
  forgetHeldSandboxSetup();
  act(() => useResetsForm.setState({ shown: false }));
  act(() => state().reset());
  useSandboxPlacing.setState({ placing: null, removed: new Set() });
});

it('lists every place of both forces, two of one design by number', async () => {
  await start();
  // An untouched unit is its name and nothing else.
  expect(rows('You')).toEqual(['Atlas AS7-D']);
  expect(rows('Enemy')).toEqual(['Locust LCT-1V 1', 'Locust LCT-1V 2']);
  expect(screen.queryByText(/Game Master Tools\./)).toBeNull();
  // A unit on the map is not brought back.
  expect(screen.queryByRole('button', { name: /^Respawn/ })).toBeNull();
});

it('takes away the one of two that was asked, and brings it back', async () => {
  await start();
  const second = 'opponent-1-locust-lct-1v';
  press('Take Away Locust LCT-1V 2');
  expect(unit(second).hasRetreated).toBe(true);
  expect(unit('opponent-0-locust-lct-1v').hasRetreated).toBeFalsy();
  expect(rows('Lost')).toEqual(['Locust LCT-1V 2Taken Away · 3 Spares Left']);
  expect(rows('Enemy')).toEqual(['Locust LCT-1V 1']);

  press('Respawn Locust LCT-1V 2');
  expect(rows('Lost')).toEqual(['Locust LCT-1V 22 Spares Left']);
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
  expect(rows('Lost')).toEqual(['Atlas AS7-D2 Spares Left']);
});

it('asks before taking away a unit with C3, and says what helps', async () => {
  // A second unit: a side with nobody and no spare left ends the battle.
  await start([pick('crusader-crd-5k', 'Crusader CRD-5K'), ATLAS]);
  const linked = 'Linked by C3, no spares. Use Reset Battle.';
  expect(rows('You')[0]).toBe(`Crusader CRD-5K${linked}`);
  press('Take Away Crusader CRD-5K');
  const question = screen.getByRole('group', {
    name: 'Take away Crusader CRD-5K?',
  });
  expect(question).toHaveTextContent('It cannot come back in this battle.');
  press('Cancel');
  expect(
    screen.getByRole('button', { name: 'Take Away Crusader CRD-5K' }),
  ).toHaveFocus();
  press('Take Away Crusader CRD-5K');
  press('Take Away');
  expect(unit('player-0-crusader-crd-5k').hasRetreated).toBe(true);
  expect(rows('Lost')).toEqual([`Crusader CRD-5KTaken Away${linked}`]);
  expect(
    screen.getByRole('button', { name: 'Respawn Crusader CRD-5K' }),
  ).toBeDisabled();
});

it('asks before taking away the last of a unit, and words it once', async () => {
  await start([ATLAS, LOCUST], [ATLAS]);
  useUp('Locust LCT-1V');
  expect(rows('Lost')).toEqual(['Locust LCT-1VNo Spares Left']);
  press('Take Away Locust LCT-1V');
  expect(
    screen.getByRole('group', { name: 'Take away Locust LCT-1V?' }),
  ).toBeVisible();
  press('Take Away');
  expect(rows('Lost')).toEqual(['Locust LCT-1VTaken Away · No Spares Left']);
});

it('keeps each button in its column, also where one is missing', async () => {
  await start([ATLAS, LOCUST], [ATLAS]);
  press('Take Away Locust LCT-1V');
  for (const row of screen.getAllByRole('listitem')) {
    const cells = [...row.querySelector('[data-place-actions]')!.children];
    expect(cells).toHaveLength(3);
    cells.forEach((cell, column) => {
      const name = cell.getAttribute('aria-label');
      if (name)
        expect(name.startsWith(['Respawn', 'Choose', 'Take'][column]!)).toBe(
          true,
        );
    });
  }
});

it('puts the lost units of both sides in one group on top', async () => {
  await start([ATLAS, LOCUST], [ATLAS, LOCUST]);
  expect(screen.queryByRole('region', { name: 'Lost' })).toBeNull();
  fireEvent.click(
    within(screen.getByRole('region', { name: 'You' })).getByRole('button', {
      name: 'Take Away Locust LCT-1V',
    }),
  );
  act(() => {
    changeUnit(battle(), 'opponent-0-atlas-as7-d', () => ({ destroyed: true }));
    state().setSession(battle().getSession());
  });
  expect(
    screen.getAllByRole('region').map((region) => region.ariaLabel),
  ).toEqual(['Lost', 'You', 'Enemy']);
  expect(rows('Lost')).toEqual([
    'Locust LCT-1VTaken Away · 3 Spares Left',
    'Atlas AS7-DDestroyed · 3 Spares Left',
  ]);
  expect(rows('You')).toEqual(['Atlas AS7-D']);
  expect(rows('Enemy')).toEqual(['Locust LCT-1V']);
  // Each row of the group says whose it is.
  const lost = within(screen.getByRole('region', { name: 'Lost' }));
  expect(
    lost.getAllByRole('listitem').map((row) => row.dataset.sandboxSide),
  ).toEqual(['player', 'opponent']);
});

it('restores everyone now', async () => {
  await start();
  const id = 'player-0-atlas-as7-d';
  await act(async () => {
    changeUnit(battle(), id, () => ({ heat: 9 }));
    state().setSession(battle().getSession());
  });
  press('Automatic Resets');
  press('Restore Everyone Now');
  expect(unit(id).heat).toBe(0);
});

it('leaves the focus on Reset Battle after Cancel', async () => {
  await start();
  press('Reset Battle');
  press('Cancel');
  expect(screen.getByRole('button', { name: 'Reset Battle' })).toHaveFocus();
});

it('takes Escape for the question, which is left first', async () => {
  await start();
  press('Reset Battle');
  const outside = jest.fn();
  window.addEventListener('keydown', outside);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Cancel' }), {
    key: 'Escape',
  });
  window.removeEventListener('keydown', outside);
  expect(outside).not.toHaveBeenCalled();
  expect(screen.queryByRole('group')).toBeNull();
  expect(screen.getByRole('button', { name: 'Reset Battle' })).toHaveFocus();
});

it('has one row of seven tools, and no More', async () => {
  await start([ATLAS], [LOCUST], { kind: 'generated', recipe });
  const row = document.querySelector('[data-sandbox-tools]')!;
  expect(
    [...row.querySelectorAll('button, a')].map((tool) =>
      tool.getAttribute('aria-label'),
    ),
  ).toEqual([
    'Automatic Resets',
    'Reset Battle',
    'New Map',
    'Change Setup',
    'Game Master Tools',
    'Good',
    'Bad',
  ]);
  const reset = screen.getByRole('button', { name: 'Reset Battle' });
  expect(reset).not.toHaveAttribute('data-battle-action', 'danger');
  expect(reset.className).not.toContain('border-red');
});

it('leaves a respawned unit in the lost group until it opens again', async () => {
  const view = await start([ATLAS, LOCUST], [ATLAS]);
  press('Take Away Locust LCT-1V');
  press('Respawn Locust LCT-1V');
  expect(rows('Lost')).toEqual(['Locust LCT-1V2 Spares Left']);
  reopen(view);
  expect(screen.queryByRole('region', { name: 'Lost' })).toBeNull();
  expect(rows('You')).toEqual(['Atlas AS7-D', 'Locust LCT-1V2 Spares Left']);
});

it('keeps the order while a press is held on the panel', async () => {
  await start([ATLAS, LOCUST], [ATLAS]);
  const panel = document.querySelector('[data-sandbox-panel]')!;
  fireEvent.pointerDown(panel);
  act(() => {
    changeUnit(battle(), 'player-1-locust-lct-1v', () => ({ destroyed: true }));
    state().setSession(battle().getSession());
  });
  expect(screen.queryByRole('region', { name: 'Lost' })).toBeNull();
  fireEvent.pointerUp(window);
  await act(() => new Promise((done) => setTimeout(done)));
  expect(rows('Lost')[0]).toContain('Locust');
});

it('moves the focus to Respawn after taking away, and back after it', async () => {
  await start([ATLAS, LOCUST], [ATLAS]);
  press('Take Away Locust LCT-1V');
  expect(document.activeElement).toHaveAccessibleName(/^Respawn Locust/);
  fireEvent.click(document.activeElement!);
  expect(document.activeElement).toHaveAccessibleName(/^Take Away Locust/);
});

it('draws no delete sign for taking away', async () => {
  await start();
  const away = screen.getByRole('button', { name: 'Take Away Atlas AS7-D' });
  expect(away).not.toHaveAttribute('data-battle-action', 'danger');
  expect(away.querySelector('[data-icon-name]')).toHaveAttribute(
    'data-icon-name',
    'sign-out',
  );
});

it('marks the generated map being fought on', async () => {
  await start([ATLAS], [LOCUST], { kind: 'generated', recipe });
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
  expect(rows('Enemy')[1]).toBe('Locust LCT-1V 2Aboard another unit.');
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
