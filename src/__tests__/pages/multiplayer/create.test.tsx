import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import type { IAdaptedUnit } from '@/engine/types';
import type { MultiplayerTokenState } from '@/lib/multiplayer/client/playerToken';
import type { IPlayerToken } from '@/types/multiplayer/Player';

import { axe, toHaveNoViolations } from '@/__tests__/helpers/axe';
import { CreateMultiplayerMatchBodySchema } from '@/lib/api/securitySchemas';
import {
  NEW_MATCH_DRAFT,
  updateMatchDraft,
} from '@/lib/multiplayer/client/matchDraft';
import { buildHostGameUnitFromAdapted } from '@/lib/multiplayer/server/matchHostBootstrapSeeds';
import { readMultiplayerMatchId } from '@/pages-modules/multiplayer/multiplayerAuthTokenStore';
import ChooseUnitsPage from '@/pages/multiplayer/create';
import { usePilotStore } from '@/stores/usePilotStore';
import { TerrainPreset } from '@/types/encounter';
import { GameSide } from '@/types/gameplay';
import { IPilot, PilotStatus } from '@/types/pilot';

expect.extend(toHaveNoViolations);

const router = { push: jest.fn(async () => true), replace: jest.fn() };
jest.mock('next/router', () => ({ useRouter: () => router }));

let session: MultiplayerTokenState | null;
jest.mock('@/pages-modules/multiplayer/usePlayerSession', () => ({
  usePlayerSession: () => [session, jest.fn()],
}));

/** Three 'Mechs of the catalog, one without a known Battle Value. */
const CATALOG = [
  ['atlas-as7-d', 'Atlas', 'AS7-D', 100, 1897],
  ['marauder-mad-3r', 'Marauder', 'MAD-3R', 75, 1363],
  ['griffin-grf-1n', 'Griffin', 'GRF-1N', 55, 1272],
  ['wolverine-wvr-6r', 'Wolverine', 'WVR-6R', 55, undefined],
].map(([id, chassis, variant, tonnage, bv]) => ({
  id,
  chassis,
  variant,
  name: `${chassis} ${variant}`,
  tonnage,
  bv,
}));
const TANK = 'vehicles:demolisher';
const OWN_MECH = 'custom-mech';
const OWN_TANK = 'vehicles:custom-tank';

/** Set to a pending promise, the page goes on reading its catalog. */
let mockCatalogRead: Promise<void> | undefined;
jest.mock('@/services/units/CanonicalUnitService', () => ({
  // The list in the browser has no Battle Value; the server adds it.
  getCanonicalUnitService: () => ({
    getIndex: async (options?: { family: string }) =>
      (await mockCatalogRead, options?.family === 'vehicles')
        ? [
            {
              family: 'vehicles',
              id: 'demolisher',
              chassis: 'Demolisher',
              variant: 'Heavy Tank',
              name: 'Demolisher Heavy Tank',
              tonnage: 80,
            },
          ]
        : CATALOG.map(({ bv: _bv, ...mech }) => mech),
  }),
}));

/** Two designs a battle accepts and one it refuses, which is not offered. */
const LIBRARY = [
  [OWN_MECH, 'Atlas', 'Workshop', 100],
  ['custom-tank', 'Ram', 'Mk II', 60],
  ['custom-refused', 'Atlas', 'Refused', 100],
].map(([id, chassis, variant, tonnage]) => ({
  id,
  chassis,
  variant,
  tonnage,
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { list: async () => LIBRARY },
}));
jest.mock('@/services/units/quickGameSavedDesigns', () => ({
  listQuickGameSavedDesigns: async () => [{ id: OWN_MECH }, { id: OWN_TANK }],
  loadQuickGameSavedDesign: async (id: string) => {
    if (id === OWN_MECH)
      return { name: 'Atlas Workshop', tonnage: 100, bv: 2000 };
    if (id === OWN_TANK) return { name: 'Ram Mk II', tonnage: 60, bv: 900 };
    throw new Error('The saved design is unavailable.');
  },
}));

const pilot = (
  id: string,
  name: string,
  gunnery: number,
  extra: Partial<IPilot> = {},
): IPilot =>
  ({
    id,
    name,
    status: PilotStatus.Active,
    skills: { gunnery, piloting: gunnery + 1 },
    abilities: [],
    ...extra,
  }) as IPilot;

const ROOKIE = pilot('pilot-rookie', 'Rookie Ray', 5);
const ACE = pilot('pilot-ace', 'Ace Ann', 2, {
  abilities: [
    { abilityId: 'edge_when_aero_ko', acquiredDate: '3050-01-01' },
    {
      abilityId: 'weapon_specialist',
      acquiredDate: '3050-01-01',
      designation: {
        kind: 'weapon_type',
        weaponTypeId: 'medium-laser',
        displayLabel: 'Medium Laser',
      },
    },
  ],
} as Partial<IPilot>);
const DEAD = pilot('pilot-dead', 'Dead Dan', 1, { status: PilotStatus.KIA });
const GONE = pilot('pilot-gone', 'Gone Gus', 1, {
  status: PilotStatus.Retired,
});

const fetchMock = jest.fn();
const readValues = jest.fn();

async function open(
  draft: Partial<typeof NEW_MATCH_DRAFT> = {},
  pilots: readonly IPilot[] = [],
  error: string | null = null,
) {
  updateMatchDraft({
    ...NEW_MATCH_DRAFT,
    unitsPerPlayer: undefined,
    ...draft,
  });
  usePilotStore.setState({
    pilots: [...pilots],
    loadPilots: jest.fn().mockResolvedValue(undefined),
    isLoading: false,
    vaultLoaded: error === null,
    error,
  });
  const view = render(<ChooseUnitsPage />);
  await act(async () => undefined);
  return view;
}

const select = (name: string) =>
  screen.getByLabelText(name) as HTMLSelectElement;
const mech = (seat: string) =>
  screen.getByRole('button', { name: new RegExp(`^${seat} Unit: `) });
/** Opens the picker of a seat or side, searches and takes the one match. */
const pickMech = (seat: string, query: string) => {
  fireEvent.click(mech(seat));
  fireEvent.change(screen.getByLabelText(/^Search units/), {
    target: { value: query },
  });
  fireEvent.click(screen.getByRole('button', { name: /^Choose / }));
};
const pick = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const editPilot = (seat: string) =>
  fireEvent.click(
    screen.getByRole('button', { name: new RegExp(`^${seat} Pilot: `) }),
  );
const save = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Save Pilot' }));

/** Presses Create Match and reads the request as the server does. */
async function create() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Create Match' }));
  });
  const [url, init] = fetchMock.mock.calls[0] ?? [];
  expect(url).toBe('/api/multiplayer/matches');
  expect(init.headers.Authorization).toBe('Bearer wire');
  return CreateMultiplayerMatchBodySchema.parse(JSON.parse(init.body));
}

const realFetch = globalThis.fetch;
beforeEach(() => {
  router.push.mockClear();
  router.replace.mockClear();
  fetchMock.mockReset().mockResolvedValue({
    ok: true,
    json: async () => ({
      matchId: 'm',
      meta: { matchId: 'm', roomCode: 'ROOM01' },
    }),
  });
  readValues.mockReset().mockImplementation(async (url: string) => ({
    ok: true,
    json: async () => ({
      success: true,
      data: url.includes('family=vehicles')
        ? { [TANK]: 1500 }
        : Object.fromEntries(CATALOG.map(({ id, bv }) => [id, bv])),
    }),
  }));
  globalThis.fetch = jest.fn((url: string, init?: RequestInit) =>
    url.startsWith('/api/catalog?') ? readValues(url) : fetchMock(url, init),
  ) as unknown as typeof fetch;
  session = {
    wireToken: 'wire',
    token: {} as IPlayerToken,
    displayName: 'Hana',
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('Choose Units', () => {
  it('follows the side at this computer before the lobby opens', async () => {
    await open();
    const mark = (name: string) =>
      screen.getByRole('heading', { name }).querySelector('[aria-hidden]');
    expect(mark('Alpha')).toHaveClass('bg-tactical-allied', 'rounded-full');
    pick('Alpha 1 Player', 'computer');
    expect(mark('Bravo')).toHaveClass('bg-tactical-opposing', 'rotate-45');
    pick('Bravo 1 Player', 'here');
    expect(mark('Bravo')).toHaveClass('bg-tactical-allied', 'rounded-full');
    expect(mark('Alpha')).toHaveClass('bg-tactical-opposing', 'rotate-45');
  });

  it('sends every unit even while it still reads their names', async () => {
    mockCatalogRead = new Promise(() => undefined);
    try {
      await open();
      expect(screen.getAllByText('Loading…')).toHaveLength(2);
      const { unitBootstrap } = await create();
      expect(unitBootstrap?.map(({ unitRef }) => unitRef)).toEqual([
        'atlas-as7-d',
        'marauder-mad-3r',
      ]);
    } finally {
      mockCatalogRead = undefined;
    }
  });

  it('creates the match with the offered units and opens its lobby', async () => {
    await open({ mapRadius: 6 });
    expect(screen.getByTestId('match-setup')).toHaveTextContent(
      '1 vs 1 · Map Radius 6 Hexes · 20 Turns',
    );

    const body = await create();
    expect(body).toMatchObject({
      layout: '1v1',
      displayName: 'Hana',
      config: { mapRadius: 6, turnLimit: 20, fogOfWar: false },
      unitBootstrap: [
        {
          unitId: 'player-1-atlas-as7-d',
          unitRef: 'atlas-as7-d',
          side: 'player',
          pilotRef: 'Alpha 1 Pilot',
        },
        {
          unitId: 'opponent-1-marauder-mad-3r',
          unitRef: 'marauder-mad-3r',
          side: 'opponent',
          pilotRef: 'Bravo 1 Pilot',
        },
      ],
    });
    expect(body.hostSlots).toBeUndefined();
    expect(body.aiSlots).toBeUndefined();
    expect(body.config.optionalRules).toBeUndefined();
    expect(body.config.environmentalConditions).toBeUndefined();
    expect(router.push).toHaveBeenCalledWith('/multiplayer/lobby/ROOM01');
  });

  it('seats friends at this computer and lets the computer play a side', async () => {
    await open({ layout: 'ffa-3' });
    expect(
      ['Alpha 1', 'Bravo 1', 'Charlie 1'].map(
        (seat) => select(`${seat} Player`).selectedOptions[0]?.textContent,
      ),
    ).toEqual(['At This Computer', 'Invite', 'Invite']);
    pick('Bravo 1 Player', 'here');
    pick('Charlie 1 Player', 'computer');
    expect(await create()).toMatchObject({
      hostSlots: ['alpha-1', 'bravo-1'],
      aiSlots: ['charlie-1'],
    });
    // The match has begun, so its page finds it by the stored id.
    expect(readMultiplayerMatchId('ROOM01')).toBe('m');
  });

  it('gives the host two seats and sends how many units each may bring', async () => {
    await open({ layout: '1v2', unitsPerPlayer: 2 });
    expect(screen.getByTestId('match-setup')).toHaveTextContent(
      '2 vs 4 Units · Up to 2 Units per Player',
    );
    expect(select('Alpha 2 Player')).toHaveValue('here');
    expect(select('Bravo 1 Player')).toHaveValue('invite');
    const body = await create();
    expect(body).toMatchObject({
      layout: '2v4',
      config: { unitsPerPlayer: 2 },
    });
    expect(body.unitBootstrap).toHaveLength(6);
    // The server seats the host itself.
    expect(body.hostSlots).toBeUndefined();
  });

  it('warns when whole sides differ by more than 20% Battle Value', async () => {
    await open({ layout: '1v2' });
    expect(
      screen.getByText(
        'Bravo is stronger: the Battle Values of the sides differ by more than 20%.',
      ),
    ).toBeVisible();
    act(() => updateMatchDraft({ layout: '1v1' }));
    expect(screen.getByText(/^Alpha is stronger/)).toBeVisible();
    pickMech('Alpha 1', 'griffin');
    expect(screen.queryByText(/is stronger/)).toBeNull();
  });

  it('needs a person in at least one seat', async () => {
    await open();
    pick('Alpha 1 Player', 'computer');
    pick('Bravo 1 Player', 'computer');
    expect(screen.getByRole('button', { name: 'Create Match' })).toBeDisabled();
    pick('Bravo 1 Player', 'invite');
    expect(await create()).toMatchObject({
      hostSlots: [],
      aiSlots: ['alpha-1'],
    });
  });

  it('sends the chosen terrain with the match, and says so', async () => {
    await open({ terrain: TerrainPreset.HeavyWoods });
    expect(screen.getByTestId('match-setup')).toHaveTextContent(
      'Heavy Woods Terrain',
    );
    const body = await create();
    expect(body.config.terrain).toBe('heavy_woods');
  });

  it('sends the chosen minefields with the match, and says so', async () => {
    await open({ minefields: 'few' });
    expect(screen.getByTestId('match-setup')).toHaveTextContent(
      'Few Minefields',
    );
    const body = await create();
    expect(body.config.minefields).toEqual({ count: 8, density: 10 });
  });

  it('sends the chosen battle conditions with the match, and says so', async () => {
    await open({ conditions: { temperature: 'extreme_heat' } });
    expect(screen.getByTestId('match-setup')).toHaveTextContent('Extreme Heat');
    const body = await create();
    expect(body.config.environmentalConditions).toMatchObject({
      temperature: 'extreme_heat',
      light: 'daylight',
    });
  });

  it.each([
    [
      { objective: 'mission:base:opponent' },
      'Base, Bravo Attacks',
      { mission: { kind: 'base', attacker: 'opponent' } },
    ],
    [
      { objective: 'custom', customObjective: 'Hold the gate' },
      'Custom Objective',
      { customObjective: 'Hold the gate' },
    ],
  ])(
    'sends the objective %j with the match, and says so',
    async (draft, label, sent) => {
      await open(draft);
      expect(screen.getByTestId('match-setup')).toHaveTextContent(label);
      expect((await create()).config).toMatchObject(sent);
    },
  );

  it('offers no units when information is hidden: the lobby does', async () => {
    await open({ hiddenInformation: 'identified' });
    expect(router.replace).toHaveBeenCalledWith('/multiplayer');
    expect(screen.queryByRole('button', { name: 'Create Match' })).toBeNull();
    act(() => updateMatchDraft({ hiddenInformation: undefined }));
  });

  it('gives a whole side one Mech of the catalog, and one seat another', async () => {
    await open({ layout: '4v4', optionalRules: ['quirks_off'] });
    pickMech('Every Bravo', 'griffin');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mech('Every Bravo')).toHaveTextContent('All Griffin GRF-1N');
    expect(mech('Bravo 4')).toHaveTextContent('Griffin GRF-1N');
    expect(mech('Alpha 4')).toHaveTextContent('Atlas AS7-D');

    pickMech('Bravo 2', 'marauder');
    expect(mech('Every Bravo')).toHaveTextContent('Different Units');

    const body = await create();
    expect(body.config.optionalRules).toEqual(['quirks_off']);
    expect(body.unitBootstrap?.map((unit) => unit.unitRef)).toEqual([
      ...Array(4).fill('atlas-as7-d'),
      'griffin-grf-1n',
      'marauder-mad-3r',
      'griffin-grf-1n',
      'griffin-grf-1n',
    ]);
    // The server names units from its own catalog.
    expect(body.unitBootstrap?.some((unit) => 'name' in unit)).toBe(false);
  });

  it('brings a vehicle and designs of the library, by their names', async () => {
    await open({ layout: '2v2' });
    const family = (seat: string, value: string) => {
      fireEvent.click(mech(seat));
      pick(`Unit family for ${seat} Unit`, value);
    };
    /** Takes the row of this name in the open picker. */
    const take = async (name: string) => {
      const row = await screen.findByRole('button', { name: `Choose ${name}` });
      await act(async () => {
        fireEvent.click(row);
      });
    };

    fireEvent.click(mech('Alpha 1'));
    // A design the battle refuses is not offered.
    await screen.findByRole('button', {
      name: 'Choose Atlas Workshop (Custom)',
    });
    expect(screen.queryByRole('button', { name: /Refused/ })).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Search units/), {
      target: { value: 'workshop' },
    });
    await take('Atlas Workshop (Custom)');
    family('Bravo 1', 'vehicles');
    await take('Demolisher Heavy Tank');
    family('Bravo 2', 'vehicles');
    await take('Ram Mk II (Custom)');

    expect(mech('Alpha 1')).toHaveTextContent('Atlas Workshop (Custom)');
    expect(mech('Bravo 1')).toHaveTextContent('Demolisher Heavy Tank');
    expect(mech('Bravo 2')).toHaveTextContent('Ram Mk II (Custom)');
    expect(screen.getByRole('region', { name: 'Bravo' })).toHaveTextContent(
      '140 Tons · 2,400 BV',
    );
    expect(screen.getByRole('region', { name: 'Alpha' })).toHaveTextContent(
      '200 Tons · 3,897 BV',
    );

    const body = await create();
    expect(body.unitBootstrap?.map((unit) => unit.unitRef)).toEqual([
      OWN_MECH,
      'atlas-as7-d',
      TANK,
      OWN_TANK,
    ]);
    expect(body.unitBootstrap?.some((unit) => 'name' in unit)).toBe(false);
  });

  it('never shows the reference of a design that is gone', async () => {
    await open({ seats: { 'bravo-1': { unitRef: 'custom-gone' } } });
    expect(mech('Bravo 1')).toHaveTextContent('Unavailable Design');
    expect(mech('Bravo 1')).not.toHaveTextContent('custom-gone');
  });

  it('adds up tonnage and Battle Value, but only values it knows', async () => {
    await open({ layout: '2v2' });
    const alpha = screen.getByRole('region', { name: 'Alpha' });
    expect(alpha).toHaveTextContent('200 Tons · 3,794 BV');
    pickMech('Alpha 2', 'wolverine');
    expect(alpha).toHaveTextContent('155 Tons');
    expect(alpha).not.toHaveTextContent('BV');
  });

  it('goes on without Battle Values when the server has none', async () => {
    readValues.mockRejectedValue(new Error('offline'));
    await open();
    expect(screen.getByRole('region', { name: 'Alpha' })).toHaveTextContent(
      /100 Tons(?! ·)/,
    );
    pickMech('Alpha 1', 'griffin');
    expect(mech('Alpha 1')).toHaveTextContent('Griffin GRF-1N');
  });

  it('shows a refused unit at its seat until another is chosen', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        error: 'This unit is not in the catalog. Choose another one.',
        units: [
          {
            unitId: 'opponent-1-gone',
            error: 'This unit is not in the catalog. Choose another one.',
          },
        ],
      }),
    });
    await open({ seats: { 'bravo-1': { unitRef: 'gone' } } });
    expect(mech('Bravo 1')).toHaveTextContent('Unknown Unit');
    await create();
    const refusal = screen.getByRole('alert');
    expect(refusal).toHaveTextContent(
      'This unit is not in the catalog. Choose another one.',
    );
    expect(screen.getByRole('region', { name: 'Bravo' })).toContainElement(
      refusal,
    );
    expect(screen.getByRole('button', { name: 'Create Match' })).toBeEnabled();

    pickMech('Bravo 1', 'griffin');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers no whole-side control for a single seat', async () => {
    await open();
    expect(screen.queryByRole('button', { name: /^Every Alpha/ })).toBeNull();
  });

  it('goes back to Multiplayer without a sign-in and keeps the settings', async () => {
    session = null;
    await open({ layout: '3v3' });
    expect(router.replace).toHaveBeenCalledWith('/multiplayer');
    expect(screen.queryByRole('button', { name: 'Create Match' })).toBeNull();
    expect(
      sessionStorage.getItem('mekstation.multiplayer.matchDraft'),
    ).toContain('"layout":"3v3"');
  });

  it('shows a refusal and lets the player try again', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({ error: 'Too many lobbies' }),
    });
    await open();
    await create();
    expect(await screen.findByText('Too many lobbies')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create Match' })).toBeEnabled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it.each([
    ['no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
    [
      'a crash',
      async () => ({
        ok: false,
        status: 500,
        json: async () => ({ error: 'SQLITE_CORRUPT' }),
      }),
    ],
  ])('says what to do after %s', async (_, respond) => {
    fetchMock.mockImplementation(respond);
    await open();
    await create();
    expect(
      await screen.findByText(
        'The match could not be created. Check that MekStation is running, then try again.',
      ),
    ).toBeVisible();
  });
});

describe('the pilot of a seat', () => {
  it('takes a typed pilot, and Cancel changes nothing', async () => {
    await open();
    editPilot('Alpha 1');
    pick('Name', 'Morgan Kell');
    pick('Gunnery', '3');
    pick('Piloting', '2');
    save();
    expect(screen.queryByRole('dialog')).toBeNull();

    editPilot('Alpha 1');
    pick('Name', 'Somebody Else');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(
      screen.getByRole('button', {
        name: 'Alpha 1 Pilot: Morgan Kell, Gunnery 3, Piloting 2',
      }),
    ).toBeVisible();

    const [first] = (await create()).unitBootstrap ?? [];
    expect(first).toMatchObject({
      pilotRef: 'Morgan Kell',
      gunnery: 3,
      piloting: 2,
    });
    expect(first).not.toHaveProperty('abilities');
  });

  it('gives a seat its own name again when the name is empty', async () => {
    await open();
    editPilot('Bravo 1');
    pick('Name', ' ');
    save();
    expect(
      screen.getByRole('button', { name: /^Bravo 1 Pilot: Bravo 1 Pilot,/ }),
    ).toBeVisible();
  });

  it('offers fit saved pilots, best gunnery first, each for one seat', async () => {
    await open({ layout: '2v2' }, [ROOKIE, DEAD, ACE, GONE]);
    const names = () =>
      Array.from(select('Saved Pilot').options, (option) => option.textContent);
    editPilot('Alpha 1');
    expect(names()).toEqual([
      'Typed Pilot',
      'Ace Ann (2/3)',
      'Rookie Ray (5/6)',
    ]);
    pick('Saved Pilot', ACE.id);
    expect(screen.getByLabelText('Name')).toHaveValue('Ace Ann');
    expect(screen.getByLabelText('Name')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Gunnery')).toBeDisabled();
    save();

    editPilot('Bravo 2');
    expect(
      screen.getByRole('option', { name: 'Ace Ann (2/3) (Seat Taken)' }),
    ).toBeDisabled();
  });

  it('sends a saved pilot with abilities through the request to the battle', async () => {
    await open({}, [ACE]);
    editPilot('Alpha 1');
    pick('Saved Pilot', ACE.id);
    save();

    const entry = (await create()).unitBootstrap?.[0];
    if (!entry) throw new Error('no unit sent');
    expect(entry).toMatchObject({
      pilotRef: 'Ace Ann',
      gunnery: 2,
      piloting: 3,
      abilities: ['edge_when_aero_ko', 'weapon_specialist'],
      designatedWeaponType: expect.any(String),
    });
    const unit = buildHostGameUnitFromAdapted(
      entry,
      GameSide.Player,
      { id: entry.unitRef, weapons: [] } as unknown as IAdaptedUnit,
      [],
    );
    expect(unit).toMatchObject({
      pilotRef: 'Ace Ann',
      abilities: ['edge_when_aero_ko', 'weapon_specialist'],
      designatedWeaponType: entry.designatedWeaponType,
      edgePointsRemaining: 1,
    });
  });

  it('brings the typed pilot back when Typed Pilot is chosen again', async () => {
    await open({ seats: { 'alpha-1': { pilotName: 'Morgan Kell' } } }, [ACE]);
    editPilot('Alpha 1');
    pick('Saved Pilot', ACE.id);
    save();
    editPilot('Alpha 1');
    pick('Saved Pilot', '');
    expect(screen.getByLabelText('Name')).toHaveValue('Morgan Kell');
    expect(screen.getByLabelText('Gunnery')).toBeEnabled();
    save();
    expect(
      screen.getByRole('button', { name: /^Alpha 1 Pilot: Morgan Kell,/ }),
    ).toBeVisible();
  });

  it('cuts a saved name to the length the request allows', async () => {
    await open({ seats: { 'alpha-1': { savedPilotId: 'long' } } }, [
      pilot('long', 'x'.repeat(200), 3),
    ]);
    expect((await create()).unitBootstrap?.[0]?.pilotRef).toBe('x'.repeat(128));
  });

  it('waits for the saved pilot of a seat instead of sending default skills', async () => {
    await open(
      { seats: { 'alpha-1': { savedPilotId: ACE.id } } },
      [],
      'Failed to load pilots',
    );
    const createButton = screen.getByRole('button', { name: 'Create Match' });
    expect(createButton).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The pilots could not be loaded, so the battle cannot start.',
    );

    usePilotStore.setState({
      loadPilots: async () =>
        usePilotStore.setState({
          pilots: [ACE],
          vaultLoaded: true,
          error: null,
        }),
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    });
    expect((await create()).unitBootstrap?.[0]).toMatchObject({
      pilotRef: 'Ace Ann',
      gunnery: 2,
      piloting: 3,
    });
  });

  it('says when the saved pilots could not be loaded', async () => {
    await open({}, [], 'boom');
    editPilot('Alpha 1');
    expect(
      screen.getByText(
        'Saved pilots could not be loaded. You can type a pilot.',
      ),
    ).toBeVisible();
    expect(screen.queryByLabelText('Saved Pilot')).toBeNull();
  });
});

it('has no axe violations, with the dialog closed and open', async () => {
  const { container } = await open({ layout: '4v4' }, [ACE]);
  expect(await axe(container)).toHaveNoViolations();
  editPilot('Alpha 1');
  await waitFor(() => expect(screen.getByRole('dialog')).toBeVisible());
  expect(await axe(screen.getByRole('dialog'))).toHaveNoViolations();
});
