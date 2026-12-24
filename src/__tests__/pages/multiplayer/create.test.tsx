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
import ChooseMechsPage from '@/pages/multiplayer/create';
import { usePilotStore } from '@/stores/usePilotStore';
import { GameSide } from '@/types/gameplay';
import { IPilot, PilotStatus } from '@/types/pilot';

expect.extend(toHaveNoViolations);

const router = { push: jest.fn(async () => true), replace: jest.fn() };
jest.mock('next/router', () => ({ useRouter: () => router }));

let session: MultiplayerTokenState | null;
jest.mock('@/pages-modules/multiplayer/usePlayerSession', () => ({
  usePlayerSession: () => [session, jest.fn()],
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

function open(
  draft: Partial<typeof NEW_MATCH_DRAFT> = {},
  pilots: readonly IPilot[] = [],
  error: string | null = null,
) {
  updateMatchDraft({ ...NEW_MATCH_DRAFT, ...draft });
  usePilotStore.setState({
    pilots: [...pilots],
    loadPilots: jest.fn().mockResolvedValue(undefined),
    isLoading: false,
    error,
  });
  return render(<ChooseMechsPage />);
}

const mech = (name: string) => screen.getByLabelText(name) as HTMLSelectElement;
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
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  session = {
    wireToken: 'wire',
    token: {} as IPlayerToken,
    displayName: 'Hana',
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("Choose 'Mechs", () => {
  it('creates the match with the offered units and opens its lobby', async () => {
    open({ mapRadius: 6 });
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
          name: 'Atlas AS7-D',
          side: 'player',
          pilotRef: 'Alpha 1 Pilot',
        },
        {
          unitId: 'opponent-1-marauder-mad-3r',
          name: 'Marauder MAD-3R',
          side: 'opponent',
          pilotRef: 'Bravo 1 Pilot',
        },
      ],
    });
    expect(body.config.optionalRules).toBeUndefined();
    expect(router.push).toHaveBeenCalledWith('/multiplayer/lobby/ROOM01');
  });

  it('sends the chosen minefields with the match, and says so', async () => {
    open({ minefields: 'few' });
    expect(screen.getByTestId('match-setup')).toHaveTextContent(
      'Few Minefields',
    );
    const body = await create();
    expect(body.config.minefields).toEqual({ count: 8, density: 10 });
  });

  it('gives a whole side one Mech, and one seat another', async () => {
    open({ layout: '4v4', optionalRules: ['quirks_off'] });
    pick("Every Bravo 'Mech", 'locust-lct-1v');
    expect(mech("Bravo 4 'Mech").value).toBe('locust-lct-1v');
    expect(mech("Alpha 4 'Mech").value).toBe('atlas-as7-d');

    pick("Bravo 2 'Mech", 'awesome-aws-8q');
    expect(mech("Every Bravo 'Mech").selectedOptions[0]).toHaveTextContent(
      "Different 'Mechs",
    );

    const body = await create();
    expect(body.config.optionalRules).toEqual(['quirks_off']);
    expect(body.unitBootstrap?.map((unit) => unit.name)).toEqual([
      'Atlas AS7-D 1',
      'Atlas AS7-D 2',
      'Atlas AS7-D 3',
      'Atlas AS7-D 4',
      'Locust LCT-1V 1',
      'Awesome AWS-8Q',
      'Locust LCT-1V 2',
      'Locust LCT-1V 3',
    ]);
  });

  it('offers no whole-side control for a single seat', () => {
    open();
    expect(screen.queryByLabelText("Every Alpha 'Mech")).toBeNull();
  });

  it('goes back to Multiplayer without a sign-in and keeps the settings', () => {
    session = null;
    open({ layout: '3v3' });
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
    open();
    await create();
    expect(await screen.findByText('Too many lobbies')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create Match' })).toBeEnabled();
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe('the pilot of a seat', () => {
  it('takes a typed pilot, and Cancel changes nothing', async () => {
    open();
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

  it('gives a seat its own name again when the name is empty', () => {
    open();
    editPilot('Bravo 1');
    pick('Name', ' ');
    save();
    expect(
      screen.getByRole('button', { name: /^Bravo 1 Pilot: Bravo 1 Pilot,/ }),
    ).toBeVisible();
  });

  it('offers fit saved pilots, best gunnery first, each for one seat', () => {
    open({ layout: '2v2' }, [ROOKIE, DEAD, ACE, GONE]);
    const names = () =>
      Array.from(mech('Saved Pilot').options, (option) => option.textContent);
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
    open({}, [ACE]);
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

  it('brings the typed pilot back when Typed Pilot is chosen again', () => {
    open({ seats: { 'alpha-1': { pilotName: 'Morgan Kell' } } }, [ACE]);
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
    open({ seats: { 'alpha-1': { savedPilotId: 'long' } } }, [
      pilot('long', 'x'.repeat(200), 3),
    ]);
    expect((await create()).unitBootstrap?.[0]?.pilotRef).toBe('x'.repeat(128));
  });

  it('says when the saved pilots could not be loaded', () => {
    open({}, [], 'boom');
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
  const { container } = open({ layout: '4v4' }, [ACE]);
  expect(await axe(container)).toHaveNoViolations();
  editPilot('Alpha 1');
  await waitFor(() => expect(screen.getByRole('dialog')).toBeVisible());
  expect(await axe(screen.getByRole('dialog'))).toHaveNoViolations();
});
