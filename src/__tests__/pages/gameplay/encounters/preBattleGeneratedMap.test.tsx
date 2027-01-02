/**
 * Choosing a generated map on the pre-battle page, and the battle launched on
 * it: the real page, store, generator and engine. The server, the unit catalog
 * and the unit picker are stood in for.
 */
import '@/lib/p2p/localBattleHost';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import { DeploymentZonePreview } from '@/components/gameplay/DeploymentZonePreview';
import { FIRST_RECIPE } from '@/lib/sandbox/sandboxSetup';
import { loadStarMap } from '@/lib/starmap/starMap';
import PreBattlePage from '@/pages/gameplay/encounters/[id]/pre-battle';
import { useEncounterStore } from '@/stores/useEncounterStore';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
  type IForceReference,
  type IImportedBoard,
  type IMapConfiguration,
  type IUpdateEncounterInput,
} from '@/types/encounter';
import { ForceStatus, ForceType, type IForce } from '@/types/force';
import { GameSide, type IGameCreatedPayload } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { type IPilot, PilotStatus, PilotType } from '@/types/pilot';
import { TRIAL_SITES } from '@/utils/gameplay/battlefield/__tests__/trialSites';
import {
  wetStarts,
  wetValley,
} from '@/utils/gameplay/battlefield/__tests__/wetStarts';
import { hasConvoyRoad } from '@/utils/gameplay/battlefield/convoyWay';
import { startRowsOf } from '@/utils/gameplay/battlefield/crossing';
import {
  GENERATOR_VERSION,
  battlefieldOf,
} from '@/utils/gameplay/battlefield/generate';
import { guaranteeFaults } from '@/utils/gameplay/battlefield/guarantees';
import { originOf, storedMapOf } from '@/utils/gameplay/battlefield/origin';
import { encounterNeeds } from '@/utils/gameplay/battlefield/prepare';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';

const mockPush = jest.fn();
const mockShowToast = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { id: 'enc-1' },
    asPath: '/gameplay/encounters/enc-1/pre-battle',
    push: mockPush,
    isReady: true,
  }),
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));
jest.mock('@/services/encounter/encounterLifecycleClient', () => ({
  linkEncounterSession: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/engine/InteractiveSession.persistence', () => ({
  ...jest.requireActual('@/engine/InteractiveSession.persistence'),
  persistInteractiveLaunchRecoveryLog: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: async () => null },
}));
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getIndex: async () => [
      { id: 'neptune-submarine', name: 'Neptune Submarine' },
    ],
    getById: async (id: string) => {
      const data = [
        require('../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json'),
        require('../../../../../public/data/units/vehicles/Neptune Submarine.json'),
        require('../../../../../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json'),
      ].find((unit) => unit.id === id);
      return data ? { ...data, variant: data.model } : null;
    },
  }),
}));
// Picks a unit with its pilot by one button each.
jest.mock('@/components/gameplay/UnitPicker', () => ({
  UnitPicker: ({
    side,
    onAdd,
  }: {
    side: string;
    onAdd: (selection: object) => void;
  }) => (
    <section>
      {['atlas-as7-d', 'locust-lct-1v', 'neptune-submarine'].map((unitId) => (
        <button
          key={unitId}
          type="button"
          onClick={() =>
            onAdd({
              unitId,
              designation: unitId,
              tonnage: 50,
              bv: 1000,
              pilot: {
                pilotId: `${side}-${unitId}`,
                callsign: unitId,
                gunnery: 4,
                piloting: 5,
              },
            })
          }
        >
          {side} {unitId}
        </button>
      ))}
    </section>
  ),
}));
jest.mock('@/components/gameplay/DeploymentZonePreview', () => {
  const actual = jest.requireActual<
    typeof import('@/components/gameplay/DeploymentZonePreview')
  >('@/components/gameplay/DeploymentZonePreview');
  return {
    ...actual,
    DeploymentZonePreview: jest.fn(actual.DeploymentZonePreview),
  };
});
/** What the picture on the page was last drawn from. */
const picture = () =>
  jest.mocked(DeploymentZonePreview).mock.calls.at(-1)![0] as Parameters<
    typeof DeploymentZonePreview
  >[0];
jest.mock('@/utils/gameplay/battlefield/generate', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/battlefield/generate')
  >('@/utils/gameplay/battlefield/generate');
  return { ...actual, battlefieldOf: jest.fn(actual.battlefieldOf) };
});
const made = jest.mocked(battlefieldOf);
const { battlefieldOf: realBattlefieldOf } = jest.requireActual<
  typeof import('@/utils/gameplay/battlefield/generate')
>('@/utils/gameplay/battlefield/generate');

const realFetch = global.fetch;
let stored: IEncounter;
let storedForces: IForce[];
/** The body of every save, in the order they were sent. */
let saves: IUpdateEncounterInput[];
/** While set, a save waits for its entry to be called; true stores it. */
let waiting: ((isStored: boolean) => void)[] | undefined;

const copyOf = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const answer = (body: unknown) =>
  ({
    ok: true,
    status: 200,
    json: async () => copyOf(body),
  }) as Response;

const encounterWith = (mapConfig: Partial<IMapConfiguration>): IEncounter => ({
  id: 'enc-1',
  name: 'Night Raid',
  status: EncounterStatus.Draft,
  mapConfig: {
    radius: 8,
    terrain: TerrainPreset.Rough,
    playerDeploymentZone: 'south',
    opponentDeploymentZone: 'north',
    ...mapConfig,
  },
  victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
  optionalRules: [],
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-01T00:00:00.000Z',
});

const ana: IPilot = {
  id: 'pilot-1',
  name: 'Ana Kerr',
  type: PilotType.Persistent,
  status: PilotStatus.Active,
  skills: { gunnery: 4, piloting: 5 },
  wounds: 0,
  abilities: [],
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-01T00:00:00.000Z',
};

const ridge: IImportedBoard = {
  name: 'Ridge',
  radius: 8,
  width: 17,
  height: 17,
  hexesOutside: 72,
  hexes: [{ coordinate: { q: 0, r: 0 }, elevation: 2, features: [] }],
  leftOut: [],
  simplified: [],
};

beforeEach(() => {
  mockPush.mockReset().mockResolvedValue(true);
  mockShowToast.mockClear();
  made.mockReset().mockImplementation(realBattlefieldOf);
  useGameplayStore.setState({ interactiveSession: null });
  useEncounterStore.setState({ encounters: [], error: null });
  saves = [];
  waiting = undefined;
  storedForces = [];
  stored = encounterWith({});
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      const patch = JSON.parse(String(init.body)) as IUpdateEncounterInput;
      saves.push(patch);
      const isStored = waiting
        ? await new Promise<boolean>((resolve) => waiting!.push(resolve))
        : true;
      if (!isStored) return answer({ success: false, error: 'Disk is full' });
      // As the server merges: a key not named stays, `null` removes.
      const mapConfig = Object.fromEntries(
        Object.entries({ ...stored.mapConfig, ...patch.mapConfig }).filter(
          ([, value]) => value !== null,
        ),
      ) as unknown as IMapConfiguration;
      const { board, origin } = mapConfig;
      if (!board || !originOf(board, origin))
        delete (mapConfig as { origin?: unknown }).origin;
      stored = { ...stored, ...patch, mapConfig } as IEncounter;
      return answer({ success: true, encounter: stored });
    }
    return String(url) === '/api/encounters'
      ? answer({ encounters: [stored] })
      : answer({ forces: storedForces, pilots: [ana], units: [] });
  }) as typeof fetch;
});
afterEach(() => {
  global.fetch = realFetch;
});

const click = (element: HTMLElement) =>
  act(async () => {
    fireEvent.click(element);
  });
const tab = (name: string) => screen.findByRole('tab', { name });
const choose = async (name: string) => click(await tab(name));
const add = async (side: GameSide, unitId: string) =>
  click(screen.getByRole('button', { name: `${side} ${unitId}` }));
const launchButton = () => screen.getByTestId('launch-skirmish-btn');
const SLOW = { timeout: 8000 };
const canLaunch = () =>
  waitFor(() => expect(launchButton()).toBeEnabled(), SLOW);
const isOffFor = (reason: string) => {
  expect(launchButton()).toBeDisabled();
  expect(launchButton()).toHaveAccessibleDescription(reason);
};
/** Launch stays off while `change` is drawn and stored, however fast that is. */
const waitsFor = async (change: () => Promise<void>) => {
  const held: NonNullable<typeof waiting> = [];
  waiting = held;
  await change();
  isOffFor('Waiting for the map');
  waiting = undefined;
  await act(async () => held.forEach((finish) => finish(true)));
  await canLaunch();
};
const savedMaps = () =>
  saves.flatMap(({ mapConfig }) => (mapConfig?.board ? [mapConfig] : []));
const openPicked = async () => {
  render(<PreBattlePage />);
  await tab('Preset Maps');
  await add(GameSide.Player, 'atlas-as7-d');
  await add(GameSide.Opponent, 'locust-lct-1v');
};
const launched = () =>
  (
    useGameplayStore.getState().interactiveSession as InteractiveSession
  ).getSession();
const openingOf = () => launched().events[0]!.payload as IGameCreatedPayload;
const byHex = (hexes: IGameCreatedPayload['hexTerrain']) =>
  [...copyOf(hexes ?? [])].sort(
    (a, b) =>
      a.coordinate.q - b.coordinate.q || a.coordinate.r - b.coordinate.r,
  );

it('offers the three kinds with the presets first, and saves nothing unasked', async () => {
  render(<PreBattlePage />);
  expect(await tab('Preset Maps')).toHaveAttribute('aria-selected', 'true');
  expect(screen.getAllByRole('tab').map((one) => one.textContent)).toEqual([
    'Preset Maps',
    'Generated Maps',
    'Load Board',
  ]);
  const presets = screen.getByTestId<HTMLSelectElement>(
    'terrain-preset-select',
  );
  expect(presets.options).toHaveLength(5);
  expect(made).not.toHaveBeenCalled();
  expect(saves).toEqual([]);

  // What is sent for a preset is what was always sent.
  await act(async () => {
    fireEvent.change(presets, { target: { value: TerrainPreset.LightWoods } });
  });
  expect(saves).toEqual([
    {
      mapConfig: {
        ...encounterWith({}).mapConfig,
        terrain: TerrainPreset.LightWoods,
      },
    },
  ]);
});

it('launches the battle on the map in the picture, as it is stored', async () => {
  await openPicked();
  await waitsFor(() => choose('Generated Maps'));
  const { board, origin } = stored.mapConfig;
  expect(originOf(board!, origin!)).toEqual(origin);
  expect(origin!.recipe).toEqual({ ...FIRST_RECIPE, radius: 8 });
  expect(picture().board!.hexes).toEqual(board!.hexes);

  await click(launchButton());
  expect(openingOf().config.mapRadius).toBe(board!.radius);
  expect(byHex(openingOf().hexTerrain)).toEqual(byHex(board!.hexes));
});

it('takes the nearest size for a radius no generated map has, and says so', async () => {
  stored = encounterWith({ radius: 14 });
  await openPicked();
  await choose('Generated Maps');
  await canLaunch();
  expect(stored.mapConfig.radius).toBe(12);
  expect(stored.mapConfig.origin!.recipe.radius).toBe(12);
  expect(
    screen.getByText(
      'Generated maps have no radius 14, so this one has radius 12.',
    ),
  ).toBeVisible();
});

it('makes the same number anew for another size, and says so', async () => {
  await openPicked();
  await choose('Generated Maps');
  await canLaunch();
  const before = stored.mapConfig.origin!.recipe;
  expect(before.radius).toBe(8);
  await waitsFor(() =>
    act(async () => {
      fireEvent.change(screen.getByLabelText('Size'), {
        target: { value: '12' },
      });
    }),
  );
  const { recipe } = stored.mapConfig.origin!;
  expect(recipe.seed).toBe(before.seed);
  expect(recipe.radius).toBe(12);
  expect(stored.mapConfig.radius).toBe(12);
  expect(screen.getByTestId('map-made-anew')).toHaveTextContent(
    `Map ${recipe.seed} was made anew for the new size.`,
  );
});

const chooseTown = () =>
  waitsFor(async () => {
    await click(screen.getByLabelText('Settlement'));
    await click(screen.getByRole('option', { name: 'Town' }));
  });

it('fights in a town that was chosen', async () => {
  await openPicked();
  await choose('Generated Maps');
  await canLaunch();
  await chooseTown();
  expect(stored.mapConfig.origin!.recipe.site.settlement).toBe('town');
  const buildings = stored.mapConfig.board!.hexes.filter(({ features }) =>
    features.some(({ type }) => type === TerrainType.Building),
  );
  expect(buildings.length).toBeGreaterThan(8);
  expect(screen.getByTestId('map-made-anew')).toBeEmptyDOMElement();
  await click(launchButton());
  expect(byHex(openingOf().hexTerrain)).toEqual(
    byHex(stored.mapConfig.board!.hexes),
  );
});

it('says when the town did not fit on the map', async () => {
  await openPicked();
  await choose('Generated Maps');
  await canLaunch();
  made.mockImplementation((recipe, needs) => {
    const result = realBattlefieldOf(recipe, needs);
    return result.ok
      ? {
          ...result,
          battlefield: { ...result.battlefield, settlementDropped: true },
        }
      : result;
  });
  await chooseTown();
  expect(screen.getByTestId('map-made-anew')).toHaveTextContent(
    'The town did not fit, so the map has no buildings.',
  );
});

it('makes the map for the rows hidden forces start on, and says so', async () => {
  await openPicked();
  await choose('Generated Maps');
  await canLaunch();
  const usual = stored.mapConfig;
  await waitsFor(() =>
    act(async () => {
      fireEvent.change(screen.getByLabelText('Hidden Information'), {
        target: { value: 'exact' },
      });
    }),
  );
  const { board, origin } = stored.mapConfig;
  expect(origin!.recipe.seed).toBe(usual.origin!.recipe.seed);
  const rows = startRowsOf(hexagonOf(8), hiddenDeployRow(8));
  expect(rows).not.toEqual(startRowsOf(hexagonOf(8)));
  expect(guaranteeFaults(board!.hexes, hexagonOf(8), rows)).toEqual([]);
  expect(made.mock.calls.at(-1)![1]).toMatchObject({ rows });
  expect(origin!.hexesHash).not.toBe(usual.origin!.hexesHash);
  expect(screen.getByTestId('map-made-anew')).toHaveTextContent(
    /was made anew, because the sides now start on other rows\./,
  );

  // Neither the picture nor the words tell where the enemy stands: told of
  // Hidden Information, the preview marks the rows alone (its own test).
  expect(picture().hiddenInformation).toBe('exact');
  expect(screen.queryByTestId('opening-figures')).toBeNull();
  await click(launchButton());
  expect(openingOf().config.deployRow).toBe(hiddenDeployRow(8));
  expect(byHex(openingOf().hexTerrain)).toEqual(byHex(board!.hexes));
});

it('makes the map for the road and the rows of a convoy', async () => {
  stored = {
    ...stored,
    victoryConditions: [
      {
        type: VictoryConditionType.Mission,
        mission: { kind: 'convoy', attacker: 'player' },
      },
    ],
  };
  await openPicked();
  await choose('Generated Maps');
  await canLaunch();
  const needs = encounterNeeds(hexagonOf(8), {
    mission: { kind: 'convoy', attacker: 'player' },
  });
  expect(made.mock.calls.at(-1)![1]).toEqual(needs);
  const { hexes } = stored.mapConfig.board!;
  expect(hasConvoyRoad(hexes, hexagonOf(8), needs.rows!.south)).toBe(true);
});

it('stores the planet with the map, and another day on the same map', async () => {
  await loadStarMap();
  await openPicked();
  await choose('Generated Maps');
  await canLaunch();
  const planet = screen.getByRole('combobox', { name: 'Planet' });
  await act(async () => fireEvent.focus(planet));
  await act(async () => {
    fireEvent.change(planet, { target: { value: 'Tharkad' } });
  });
  await click(within(screen.getByRole('listbox')).getAllByRole('option')[0]!);
  const placed = (date: string) =>
    waitFor(
      () => expect(stored.mapConfig.place).toEqual({ system: 'tharkad', date }),
      SLOW,
    );
  await placed('3025-01-01');
  await canLaunch();

  const { hexesHash } = stored.mapConfig.origin!;
  await act(async () => {
    fireEvent.change(screen.getByLabelText('Date'), {
      target: { value: '3026-01-01' },
    });
  });
  await placed('3026-01-01');
  await canLaunch();
  expect(stored.mapConfig.origin!.hexesHash).toBe(hexesHash);
  expect(screen.getByTestId('map-made-anew')).toBeEmptyDOMElement();
});

it('stores the last of two maps chosen quickly, one save at a time', async () => {
  await openPicked();
  waiting = [];
  await choose('Generated Maps');
  await waitFor(() => expect(waiting).toHaveLength(1), SLOW);
  const first = savedMaps()[0]!.origin!.recipe.seed;

  await click(screen.getByRole('button', { name: 'New Map' }));
  await waitFor(
    () =>
      expect(picture().board!.hexes).not.toEqual(savedMaps()[0]!.board!.hexes),
    SLOW,
  );
  // The second map is drawn and waits for the first save.
  expect(waiting).toHaveLength(1);
  isOffFor('Waiting for the map');

  await act(async () => waiting!.shift()!(true));
  await waitFor(() => expect(waiting).toHaveLength(1), SLOW);
  // The first map is stored, and the one in the picture is not.
  expect(stored.mapConfig.origin!.recipe.seed).toBe(first);
  isOffFor('Waiting for the map');
  await act(async () => waiting!.shift()!(true));

  await canLaunch();
  expect(stored.mapConfig.origin!.recipe.seed).not.toBe(first);
  expect(stored.mapConfig.board!.hexes).toEqual(picture().board!.hexes);
});

it('says when the map was not saved, and launches only once it is', async () => {
  await openPicked();
  waiting = [];
  await choose('Generated Maps');
  await waitFor(() => expect(waiting).toHaveLength(1), SLOW);
  await act(async () => waiting!.shift()!(false));
  expect(await screen.findByText(/Disk is full/)).toBeVisible();
  expect(screen.queryByTestId('launch-skirmish-btn')).toBeNull();
  await click(screen.getByRole('button', { name: /Reload|Try Again/ }));

  expect(
    await screen.findByText(
      'The map was not saved, so the battle cannot start on it.',
    ),
  ).toBeVisible();
  isOffFor('The map was not saved.');
  await click(screen.getByRole('button', { name: 'Try Again' }));
  await waitFor(() => expect(waiting).toHaveLength(1), SLOW);
  await act(async () => waiting!.shift()!(true));
  await canLaunch();
  expect(stored.mapConfig.board).toBeDefined();
});

it('does not launch on a map that fails, and keeps the last in view', async () => {
  await openPicked();
  await choose('Generated Maps');
  await canLaunch();
  const last = stored.mapConfig.board!.hexes;
  made.mockImplementation((recipe) => ({
    ok: false,
    recipe,
    faults: [{ guarantee: 'start_room', text: 'No room.' }],
  }));
  await click(screen.getByRole('button', { name: 'New Map' }));
  await waitFor(() => isOffFor('This map cannot be fought on.'), SLOW);
  expect(picture().board!.hexes).toEqual(last);
  expect(savedMaps()).toHaveLength(1);
});

it('brings the generated map back after a look at the presets', async () => {
  await openPicked();
  await choose('Generated Maps');
  await canLaunch();
  const { board, origin } = stored.mapConfig;
  await choose('Preset Maps');
  await canLaunch();
  expect(stored.mapConfig.board).toBeUndefined();
  expect(stored.mapConfig).toMatchObject({
    radius: 8,
    terrain: TerrainPreset.Rough,
  });
  await choose('Generated Maps');
  await canLaunch();
  expect(stored.mapConfig).toMatchObject({ board, origin });
  expect(screen.getByTestId('map-made-anew')).toBeEmptyDOMElement();
});

it('sets a loaded board aside, says so, and brings it back', async () => {
  stored = encounterWith({ board: ridge });
  await openPicked();
  expect(await tab('Load Board')).toHaveAttribute('aria-selected', 'true');
  await choose('Generated Maps');
  expect(screen.getByText(/^Ridge is set aside\./)).toBeVisible();
  await canLaunch();
  expect(stored.mapConfig.origin).toBeDefined();
  await choose('Load Board');
  await canLaunch();
  expect(stored.mapConfig.board).toEqual(ridge);
  expect(stored.mapConfig.origin).toBeUndefined();
});

it('opens a stored generated map as it is, without a save', async () => {
  const { board, origin } = wetValley();
  stored = encounterWith({ board, origin, radius: board.radius });
  await openPicked();
  expect(await tab('Generated Maps')).toHaveAttribute('aria-selected', 'true');
  await canLaunch();
  expect(saves).toEqual([]);
  expect(picture().board!.hexes).toEqual(board.hexes);
});

it('fights on a stored map that this version cannot make again', async () => {
  const { board, origin } = wetValley();
  const old = {
    ...origin,
    recipe: { ...origin.recipe, generatorVersion: GENERATOR_VERSION + 1 },
  };
  stored = encounterWith({ board, origin: old, radius: board.radius });
  await openPicked();
  await canLaunch();
  expect(made).not.toHaveBeenCalled();
  expect(saves).toEqual([]);
});

/** A plain without water, as an encounter stores it. */
const dryMap = (): Partial<IMapConfiguration> => {
  const result = realBattlefieldOf(
    {
      site: TRIAL_SITES.plain!.none!,
      seed: 1,
      radius: 8,
      generatorVersion: GENERATOR_VERSION,
    },
    undefined,
  );
  if (!result.ok) throw new Error('The plain could not be made');
  return copyOf(storedMapOf(result.battlefield));
};

it('turns Launch Skirmish off for a unit without a start, and says why', async () => {
  stored = encounterWith(dryMap());
  await openPicked();
  await canLaunch();
  expect(screen.getByTestId('opening-figures')).not.toBeEmptyDOMElement();
  await add(GameSide.Player, 'neptune-submarine');
  await waitFor(
    () =>
      isOffFor(
        'neptune-submarine needs water, and your side of this map has none free. Choose another map or unit.',
      ),
    SLOW,
  );
  expect(screen.queryByTestId('opening-figures')).toBeNull();
});

describe('the start places before and after the launch', () => {
  const placesOf = (
    units: readonly {
      side: GameSide;
      position: { q: number; r: number };
    }[],
  ) => units.map(({ side, position: { q, r } }) => `${side} ${q},${r}`).sort();
  /** The places the picture marks, and those of the battle launched. */
  const openOn = async (mapConfig: Partial<IMapConfiguration>) => {
    stored = encounterWith(mapConfig);
    await openPicked();
    await canLaunch();
    await waitFor(() => expect(picture().startsOn).toBeDefined());
    const grid = createEncounterGrid(stored.mapConfig);
    const marked = placesOf(picture().startsOn!(grid, undefined));
    const said = screen.getByTestId('opening-figures').textContent;
    await click(launchButton());
    return {
      marked,
      said,
      fought: placesOf(Object.values(launched().currentState.units)),
    };
  };

  it('are the same dry ones on a generated map with water in the start rows', async () => {
    const { board, origin } = wetValley();
    const { marked, said, fought } = await openOn({
      board,
      origin,
      radius: board.radius,
    });
    expect(marked).toEqual(fought);
    expect(wetStarts(launched().events)).toEqual([]);
    // The figures beside the button are those of this opening.
    expect(said).toMatch(/pairs? of units|No unit sees/);
  });

  it('are where they always were on a preset map', async () => {
    const { marked, fought } = await openOn({});
    expect(marked).toEqual(fought);
    expect(openingOf().units.every(({ startHex }) => !startHex)).toBe(true);
  });
});

describe('set forces', () => {
  const reference = (forceId: string): IForceReference => ({
    forceId,
    forceName: forceId,
    totalBV: 1000,
    unitCount: 1,
  });
  const force = (id: string, unitId: string): IForce => ({
    id,
    name: id,
    forceType: ForceType.Lance,
    status: ForceStatus.Active,
    affiliation: 'Independent',
    childIds: [],
    assignments: [
      {
        id: `${id}-slot`,
        position: 'member' as never,
        pilotId: 'pilot-1',
        unitId,
        slot: 1,
      },
    ],
    stats: {
      totalBV: 1000,
      totalTonnage: 50,
      assignedPilots: 0,
      assignedUnits: 1,
      emptySlots: 0,
      averageSkill: null,
    },
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  });
  const open = (playerUnit: string, map = dryMap()) => {
    storedForces = [
      force('Lance A', playerUnit),
      force('Lance B', 'locust-lct-1v'),
    ];
    stored = {
      ...encounterWith(map),
      status: EncounterStatus.Ready,
      playerForce: reference('Lance A'),
      opponentForce: reference('Lance B'),
    };
    render(<PreBattlePage />);
    return screen.findByTestId('play-manually-btn', undefined, SLOW);
  };

  it('launch on the stored map, with the opening told before', async () => {
    const button = await open('atlas-as7-d');
    await waitFor(() => expect(button).toBeEnabled(), SLOW);
    await waitFor(
      () => expect(screen.getByTestId('opening-figures')).toBeVisible(),
      SLOW,
    );
    await click(button);
    await waitFor(() => expect(mockPush).toHaveBeenCalled(), SLOW);
    expect(byHex(openingOf().hexTerrain)).toEqual(
      byHex(stored.mapConfig.board!.hexes),
    );
  });

  it('cannot launch with a unit that has no start, named as a unit', async () => {
    const button = await open('neptune-submarine');
    await waitFor(
      () =>
        expect(button).toHaveAccessibleDescription(
          /^Neptune Submarine needs water, and your side of this map has none free\./,
        ),
      SLOW,
    );
    expect(button).toBeDisabled();
    // Said once, over the cards.
    expect(button).toHaveTextContent(/You command each turn/);
    expect(button).not.toHaveTextContent(/needs water/);
    expect(screen.getByTestId('auto-resolve-btn')).toBeDisabled();
  });

  it("leaves the computer's battles on when only the hidden start is missing", async () => {
    // They hide nothing and start on other rows.
    const button = await open('neptune-submarine', {
      ...dryMap(),
      hiddenInformation: 'exact',
    });
    // The line over the cards speaks for all of them, so the card says it.
    await waitFor(() => expect(button).toHaveTextContent(/needs water/), SLOW);
    expect(button).not.toHaveAccessibleDescription();
    expect(button).not.toHaveTextContent(/You command each turn/);
    expect(button).toBeDisabled();
    expect(screen.getByTestId('auto-resolve-btn')).toBeEnabled();
  });
});
