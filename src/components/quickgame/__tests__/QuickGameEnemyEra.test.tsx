/** A Quick Game's enemy force belongs to the era the player chose. */
import '@testing-library/jest-dom';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';

import type { IQuickGameScenarioConfig } from '@/types/quickgame';

import { ScenarioGenerator } from '@/components/gameplay/ScenarioGenerator';
import { enemyFactionsForEra } from '@/constants/scenario/rats';
import { loadFactionForces } from '@/constants/scenario/rats/factionForces';
import { quickGameScenarioRequest } from '@/lib/quick-game/quickGameOpponent';
import { scenarioGenerator } from '@/services/generators';
import { useQuickGameStore } from '@/stores/useQuickGameStore';
import { createQuickGameInstance } from '@/types/quickgame';
import { Era, getEraDefinition } from '@/types/temporal/Era';

import { QuickGameReview } from '../QuickGameReview';
import { ScenarioConfigStep } from '../QuickGameSetupScenarioConfig';

const catalog = JSON.parse(
  fs.readFileSync(
    path.resolve(process.cwd(), 'public/data/units/battlemechs/index.json'),
    'utf8',
  ),
) as { units: { id: string; year: number }[] };
const YEARS = new Map(catalog.units.map((unit) => [unit.id, unit.year]));
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

const game = () => useQuickGameStore.getState().game!;
const eraSelect = () => screen.getByRole('combobox', { name: 'Era' });
const factionSelect = () =>
  screen.getByRole('combobox', { name: 'Enemy Faction' });
const factions = () =>
  Array.from(factionSelect().querySelectorAll('option'), (o) => o.textContent);
const offered = (era: Era) => enemyFactionsForEra(era).map((o) => o.label);

function start(config: Partial<IQuickGameScenarioConfig> = {}): void {
  const store = useQuickGameStore.getState();
  store.startNewGame();
  for (let i = 0; i < 4; i++)
    store.addUnit({
      sourceUnitId: 'atlas-as7-d',
      name: 'Atlas AS7-D',
      chassis: 'Atlas',
      variant: 'AS7-D',
      bv: 1897,
      tonnage: 100,
      gunnery: 4,
      piloting: 5,
      maxArmor: {},
      maxStructure: {},
    });
  store.setScenarioConfig(config);
}

/** Every machine the real generator draws for this game, over many seeds. */
const drawn = (): Set<string> =>
  new Set(
    SEEDS.flatMap((seed) =>
      scenarioGenerator
        .generate(quickGameScenarioRequest(game(), seed))
        .opFor.units.map((unit) => unit.sourceUnitId),
    ),
  );

/** Open a game saved before the setup had an era. */
async function openSaved(enemyFaction: string | undefined): Promise<void> {
  start();
  const saved = game();
  const { era: _era, ...scenarioConfig } = saved.scenarioConfig;
  sessionStorage.setItem(
    'mekstation-quick-game',
    JSON.stringify({
      state: {
        game: {
          ...saved,
          scenarioConfig: { ...scenarioConfig, enemyFaction },
        },
      },
      version: 0,
    }),
  );
  await act(async () => {
    await useQuickGameStore.persist.rehydrate();
  });
  expect(game().scenarioConfig.era).toBeUndefined();
}

const idle = () =>
  waitFor(() => expect(useQuickGameStore.getState().isLoading).toBe(false));

beforeAll(loadFactionForces);
afterEach(() => act(() => useQuickGameStore.getState().clearGame()));

it('starts a new game in the Late Succession Wars with its factions', () => {
  expect(createQuickGameInstance().scenarioConfig.era).toBe(
    Era.LATE_SUCCESSION_WARS,
  );
  start();
  render(<ScenarioConfigStep />);
  expect(eraSelect()).toHaveValue(Era.LATE_SUCCESSION_WARS);
  expect(factions()).toEqual(offered(Era.LATE_SUCCESSION_WARS));
});

it('offers the eras the faction forces reach, each with its factions', async () => {
  start();
  render(<ScenarioConfigStep />);
  const eras = Array.from(
    eraSelect().querySelectorAll('option'),
    (o) => o.value,
  );
  expect(eras).toEqual([
    Era.STAR_LEAGUE,
    Era.EARLY_SUCCESSION_WARS,
    Era.LATE_SUCCESSION_WARS,
    Era.RENAISSANCE,
    Era.CLAN_INVASION,
    Era.CIVIL_WAR,
    Era.JIHAD,
    Era.EARLY_REPUBLIC,
    Era.LATE_REPUBLIC,
    Era.DARK_AGE,
    Era.IL_CLAN,
  ]);
  await userEvent.selectOptions(eraSelect(), Era.CLAN_INVASION);
  expect(factions()).toEqual(offered(Era.CLAN_INVASION));
  expect(factions()).toContain('Ghost Bear Dominion');
});

it('keeps a faction the new era has, and moves to Pirates from one it lacks', async () => {
  start();
  render(<ScenarioConfigStep />);
  await userEvent.selectOptions(factionSelect(), 'LA');
  await userEvent.selectOptions(eraSelect(), Era.CLAN_INVASION);
  expect(factionSelect()).toHaveValue('LA');
  expect(factionSelect()).toHaveDisplayValue('Lyran Alliance');
  await userEvent.selectOptions(factionSelect(), 'WOB');
  await userEvent.selectOptions(eraSelect(), Era.RENAISSANCE);
  expect(factionSelect()).toHaveValue('PIR');
  expect(game().scenarioConfig).toMatchObject({
    era: Era.RENAISSANCE,
    enemyFaction: 'PIR',
  });
});

it.each([
  ['DC', Era.LATE_SUCCESSION_WARS],
  ['LA', Era.LATE_SUCCESSION_WARS],
  ['PIR', Era.EARLY_SUCCESSION_WARS],
  ['CS', Era.RENAISSANCE],
  ['CW', Era.CLAN_INVASION],
  ['FS', Era.CLAN_INVASION],
])('draws no machine newer than the era for %s', (enemyFaction, era) => {
  start({ enemyFaction, era });
  const { endYear } = getEraDefinition(era)!;
  const machines = Array.from(drawn());
  expect(machines).not.toHaveLength(0);
  expect(machines.filter((id) => YEARS.get(id)! > endYear)).toEqual([]);
});

it.each([
  [undefined, 'PIR', 'Pirates'],
  ['DC', 'DC', 'Draconis Combine'],
  ['LC', 'LA', 'Lyran Commonwealth'],
  ['CW', 'CW', 'Clan Wolf'],
])(
  'shows and fights the opponent of an old saved game with faction %s',
  async (enemyFaction, code, name) => {
    await openSaved(enemyFaction);
    const { opFor } = scenarioGenerator.generate(
      quickGameScenarioRequest(game(), 1),
    );
    expect(opFor.metadata).toMatchObject({
      faction: code,
      era: Era.RENAISSANCE,
    });
    expect(opFor.units.length).toBeGreaterThan(0);
    render(<ScenarioConfigStep />);
    expect(eraSelect()).toHaveValue(Era.RENAISSANCE);
    expect(factionSelect()).toHaveDisplayValue(name);
  },
);

it('keeps the era through review and another opponent', async () => {
  start({ enemyFaction: 'CW', era: Era.CLAN_INVASION });
  useQuickGameStore.getState().generateScenario();
  await waitFor(() => expect(game().scenario).toBeDefined());
  render(<QuickGameReview />);
  expect(screen.getByText('Enemy Faction').parentElement).toHaveTextContent(
    'Clan WolfClan Invasion',
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Another Opponent' }),
  );
  await idle();
  expect(game().scenarioConfig.era).toBe(Era.CLAN_INVASION);
  expect(game().scenario!.opFor.metadata).toMatchObject({
    faction: 'CW',
    era: Era.CLAN_INVASION,
  });
});

it('offers the encounter generator the same eras and factions', async () => {
  render(
    <ScenarioGenerator
      playerBV={7588}
      playerUnitCount={4}
      onGenerate={jest.fn()}
    />,
  );
  await userEvent.selectOptions(factionSelect(), 'WOB');
  await userEvent.selectOptions(eraSelect(), Era.LATE_SUCCESSION_WARS);
  expect(factionSelect()).toHaveValue('PIR');
  expect(factions()).toEqual(offered(Era.LATE_SUCCESSION_WARS));
});
