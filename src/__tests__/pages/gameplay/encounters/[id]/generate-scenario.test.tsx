/**
 * Generate Scenario on the encounter page puts the opponent and the map the
 * player saw in the preview on the saved encounter.
 *
 * Runs the real page and stores against the real API handlers.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { createMocks, type RequestMethod } from 'node-mocks-http';

import { skipPauses } from '@/__tests__/integration/storeApi.test-helpers';
import { ToastProvider } from '@/components/shared/Toast';
import {
  createInProcessApiFetch,
  initializeInProcessApiDatabase,
} from '@/lib/campaign/fastForward/inProcessApiRouter';
import encountersHandler from '@/pages/api/encounters/index';
import forceHandler from '@/pages/api/forces/[id]';
import forcesHandler from '@/pages/api/forces/index';
import pilotHandler from '@/pages/api/pilots/[id]';
import pilotsHandler from '@/pages/api/pilots/index';
import EncounterDetailPage from '@/pages/gameplay/encounters/[id]';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { writeEncounterStatus } from '@/services/encounter/encounterStatusWrite';
import {
  changedScenarioInputs,
  generatedOpponentTarget,
} from '@/services/encounter/generatedOpponentTarget';
import { getForceService } from '@/services/forces/ForceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotService } from '@/services/pilots/PilotService';
import { useEncounterStore } from '@/stores/useEncounterStore';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
} from '@/types/encounter';
import { ForceType } from '@/types/force';
import { PilotType } from '@/types/pilot';

let mockEncounterId = '';
jest.mock('next/router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    prefetch: jest.fn(async () => undefined),
    query: { id: mockEncounterId },
    asPath: `/gameplay/encounters/${mockEncounterId}`,
    pathname: '/gameplay/encounters/[id]',
    isReady: true,
  }),
}));
jest.mock(
  '@/pages-modules/gameplay/encounters/CoopMissionTacticalPanel',
  () => ({ CoopMissionTacticalPanel: () => null }),
);

const LISTS: Readonly<
  Record<string, (req: NextApiRequest, res: NextApiResponse) => unknown>
> = {
  'GET /api/encounters': encountersHandler,
  'GET /api/forces': forcesHandler,
  'GET /api/pilots': pilotsHandler,
  'POST /api/pilots': pilotsHandler,
};

afterEach(() => jest.restoreAllMocks());

/** The in-process API plus the list and pilot routes this page also calls. */
function pageFetch(): typeof fetch {
  const api = createInProcessApiFetch();
  return (async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const [, kind, id] = /^\/api\/(forces|pilots)\/([^/]+)$/.exec(input) ?? [];
    const handler = id
      ? kind === 'forces'
        ? forceHandler
        : pilotHandler
      : LISTS[`${method} ${input}`];
    if (!handler) return api(input, init);
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: method as RequestMethod,
      headers: { host: 'localhost' },
      query: id ? { id } : {},
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    await handler(req, res);
    const status = res._getStatusCode();
    return { ok: status < 300, status, json: async () => res._getJSONData() };
  }) as typeof fetch;
}

function savedEncounter() {
  const encounter = getEncounterService().getEncounter(mockEncounterId);
  if (!encounter) throw new Error('no encounter');
  return encounter;
}

function savedRecordIds() {
  return {
    forces: getForceService()
      .getAllForces()
      .map((force) => force.id),
    pilots: getPilotService()
      .listPilots()
      .map((pilot) => pilot.id),
  };
}

beforeAll(() => {
  initializeInProcessApiDatabase();
  global.fetch = pageFetch();

  const forces = getForceService();
  const forceId =
    forces.createForce({ name: 'Mine', forceType: ForceType.Lance }).id ?? '';
  for (const slot of forces.getForce(forceId)?.assignments.slice(0, 2) ?? []) {
    forces.assignUnit(slot.id, 'atlas-as7-d');
  }
  const encounters = getEncounterService();
  mockEncounterId = encounters.createEncounter({ name: 'Bridgehead' }).id ?? '';
  encounters.setPlayerForce(mockEncounterId, forceId);
  encounters.updateEncounter(mockEncounterId, {
    victoryConditions: [{ type: VictoryConditionType.Cripple, threshold: 40 }],
  });
});

function encounterPage() {
  return (
    <ToastProvider>
      <EncounterDetailPage />
    </ToastProvider>
  );
}

async function openGenerator(): Promise<ReturnType<typeof render>> {
  const app = render(encounterPage());
  // The page loads the encounter and its lists before showing this action.
  fireEvent.click(
    await screen.findByTestId(
      'open-generate-modal-btn',
      {},
      { timeout: 10_000 },
    ),
  );
  return app;
}

/** Opens the page, generates a scenario and presses "Use This Scenario". */
async function applyFromThePage(): Promise<ReturnType<typeof render>> {
  const app = await openGenerator();
  fireEvent.click(screen.getByTestId('generate-scenario-btn'));
  fireEvent.click(await screen.findByTestId('accept-scenario-btn'));
  return app;
}

describe('while the server is silent', () => {
  // A page that got no answer asks again at once.
  beforeEach(skipPauses);
  let working: typeof fetch;
  let down = false;
  let asked = 0;
  beforeEach(() => {
    down = true;
    asked = 0;
    working = global.fetch;
    global.fetch = (async (input: string, init?: RequestInit) => {
      // The page loaded its lists before.
      if (down && input.startsWith('/api/pilots') && (init?.method || asked)) {
        asked += 1;
        throw new TypeError('Failed to fetch');
      }
      return working(input, init);
    }) as typeof fetch;
  });
  afterEach(() => {
    global.fetch = working;
  });
  const WAITING =
    'Could not save the opposing pilots. Check that MekStation is running. Trying again…';

  it('says so until it answers', async () => {
    await applyFromThePage();
    expect(await screen.findByText(WAITING)).toBeVisible();
    expect(screen.getAllByText(/Trying again…/)).toHaveLength(1);
    down = false;
    // Nothing was stored, so the player has to accept it again.
    await screen.findByText(
      'Could not apply the scenario. The encounter is unchanged.',
    );
    expect(screen.queryByText(/Trying again…/)).toBeNull();
  }, 30000);

  it('says nothing on another page, and leaves nothing behind, once the player leaves', async () => {
    const pilots = () => getPilotService().listPilots().length;
    const before = pilots();
    const app = await applyFromThePage();
    await screen.findByText(WAITING);
    app.rerender(
      <ToastProvider>
        <p>Another page</p>
      </ToastProvider>,
    );
    expect(screen.queryByText(/Trying again…/)).toBeNull();
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(screen.queryAllByRole('alert')).toEqual([]);
    // The server is back: the clean-up ends, still without a word.
    down = false;
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    const then = asked;
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(asked).toBe(then);
    expect(pilots()).toBe(before);
    expect(screen.queryAllByRole('alert')).toEqual([]);
    expect(savedEncounter().opponentForce).toBeFalsy();
  }, 30000);
});

it.each([
  ['the pilots', 'POST /api/pilots', 1],
  ['the force', 'POST /api/forces', 1],
  ['the encounter', 'PUT /api/encounters/', 1],
])(
  'leaves no force or pilot behind when saving %s fails',
  async (_what, route, failingCall) => {
    skipPauses();
    const mine = getPilotService().createPilot({
      identity: { name: 'My Own Pilot' },
      type: PilotType.Persistent,
      skills: { gunnery: 3, piloting: 4 },
    }).id;
    const before = savedRecordIds();
    expect(before.pilots).toContain(mine);

    const working = global.fetch;
    let calls = 0;
    global.fetch = (async (input: string, init?: RequestInit) => {
      const matches = `${init?.method ?? 'GET'} ${input}`.startsWith(route);
      if (matches && ++calls === failingCall) throw new Error('offline');
      return working(input, init);
    }) as typeof fetch;
    try {
      await applyFromThePage();
      await screen.findByText(
        'Could not apply the scenario. The encounter is unchanged.',
      );
    } finally {
      global.fetch = working;
    }

    expect(calls).toBeGreaterThanOrEqual(failingCall);
    expect(savedRecordIds()).toEqual(before);
    expect(savedEncounter().opponentForce).toBeFalsy();
  },
  30000,
);

it('says before the press that a stored board is replaced', async () => {
  const { mapConfig } = savedEncounter();
  getEncounterService().updateEncounter(mockEncounterId, {
    mapConfig: {
      board: {
        name: 'Ridge',
        radius: 8,
        width: 17,
        height: 17,
        hexesOutside: 0,
        hexes: [],
        leftOut: [],
        simplified: [],
      },
    },
  });
  try {
    await openGenerator();
    fireEvent.click(screen.getByTestId('generate-scenario-btn'));
    expect(await screen.findByTestId('scenario-preview')).toHaveTextContent(
      'This replaces the loaded board.',
    );
  } finally {
    getEncounterService().updateEncounter(mockEncounterId, {
      mapConfig: { ...mapConfig, board: null },
    });
  }
}, 30000);

it('saves the previewed opponent and map on the encounter', async () => {
  await openGenerator();
  fireEvent.change(screen.getByTestId('biome-select'), {
    target: { value: 'urban' },
  });
  fireEvent.change(screen.getByTestId('skill-level-select'), {
    target: { value: 'elite' },
  });
  fireEvent.click(screen.getByTestId('generate-scenario-btn'));
  const preview = await screen.findByTestId('scenario-preview');
  const shown = preview.textContent ?? '';
  expect(shown).toContain('Urban');
  fireEvent.click(screen.getByTestId('accept-scenario-btn'));

  await waitFor(() => expect(savedEncounter().opponentForce).toBeTruthy());
  const { opponentForce, mapConfig, victoryConditions } = savedEncounter();
  expect(shown).toContain(`${opponentForce?.unitCount} units`);
  expect(shown).toContain(`${opponentForce?.totalBV.toLocaleString()} BV`);
  const size = mapConfig.radius * 2 + 1;
  expect(shown).toContain(`${size}x${size}`);
  expect(mapConfig.terrain).toBe('urban');
  expect(victoryConditions).toEqual([
    { type: VictoryConditionType.Cripple, threshold: 40 },
  ]);

  const slots = getForceService()
    .getForce(opponentForce?.forceId ?? '')
    ?.assignments.filter((slot) => slot.unitId);
  expect(slots).toHaveLength(opponentForce?.unitCount ?? 0);
  for (const slot of slots ?? []) {
    const skills = getPilotService().getPilot(slot.pilotId ?? '')?.skills;
    expect(shown).toContain(`${skills?.gunnery}/${skills?.piloting}`);
  }
  expect(
    await screen.findByText(
      'The generated opponent and map are on this encounter.',
    ),
  ).toBeVisible();
}, 30000);

it('saves one opponent when the browser sends each request twice', async () => {
  const count = () => [
    getForceService().getAllForces().length,
    getPilotService().listPilots().length,
  ];
  const working = global.fetch;
  const twice: string[] = [];
  global.fetch = (async (input: string, init?: RequestInit) => {
    if (init?.method === 'POST' && /^\/api\/(pilots|forces)$/.test(input)) {
      twice.push(input);
      // The answer to the first one is lost; the page sees the second.
      await working(input, init);
    }
    return working(input, init);
  }) as typeof fetch;
  const { opponentForce: replaced } = savedEncounter();
  const [forces, pilots] = count();
  try {
    await applyFromThePage();
    await screen.findByText(
      'The generated opponent and map are on this encounter.',
    );
  } finally {
    global.fetch = working;
  }
  expect(twice).toEqual(['/api/pilots', '/api/forces']);
  const { opponentForce } = savedEncounter();
  // The server deletes the opponent this one replaces.
  expect(count()).toEqual([
    forces + (replaced ? 0 : 1),
    pilots - (replaced?.unitCount ?? 0) + (opponentForce?.unitCount ?? 0),
  ]);
}, 30000);

it('keeps the saved opponent when only the lists cannot be refreshed', async () => {
  const working = global.fetch;
  let saved = false;
  global.fetch = (async (input: string, init?: RequestInit) => {
    if (saved && !init?.method) throw new Error('offline');
    const response = await working(input, init);
    saved ||= init?.method === 'PUT';
    return response;
  }) as typeof fetch;
  try {
    await applyFromThePage();
    await screen.findByText(
      'The generated opponent and map are on this encounter.',
    );
  } finally {
    global.fetch = working;
  }
  const { opponentForce } = savedEncounter();
  expect(getForceService().getForce(opponentForce?.forceId ?? '')).toBeTruthy();
}, 30000);

it('warns about a changed map and refreshes the encounter before the next attempt', async () => {
  const app = await openGenerator();
  const before = savedEncounter();
  const radius = before.mapConfig.radius === 12 ? 8 : 12;
  const { success } = getEncounterService().updateEncounter(mockEncounterId, {
    mapConfig: { radius },
  });
  expect(success).toBe(true);
  fireEvent.click(screen.getByTestId('generate-scenario-btn'));
  fireEvent.click(await screen.findByTestId('accept-scenario-btn'));
  const message = await screen.findByText('Map changed');
  const section = screen.getByTestId('scenario-generator-section');
  expect(section).toContainElement(message);
  expect(section).toHaveAttribute('role', 'status');
  expect(section).toHaveTextContent('Your scenario preview is out of date.');
  const retry = within(section).getByRole('button', {
    name: 'Generate Scenario',
  });
  expect(retry).toBeEnabled();
  expect(retry).toHaveAccessibleDescription(/Map changed/);
  expect(
    screen.queryByText('The opponent or map changed. Generate a new scenario.'),
  ).not.toBeInTheDocument();
  expect(savedEncounter().mapConfig.radius).toBe(radius);
  expect(
    useEncounterStore.getState().getEncounter(mockEncounterId)?.mapConfig
      .radius,
  ).toBe(radius);
  expect(savedEncounter().opponentForce).toEqual(before.opponentForce);
  fireEvent.click(retry);
  expect(await screen.findByTestId('generate-scenario-btn')).toBeEnabled();
  expect(screen.queryByText('Map changed')).not.toBeInTheDocument();
  app.unmount();
});

it('names only the changes still visible after refreshing a stale preview', () => {
  const before = savedEncounter();
  const other = {
    ...before,
    opponentForce: before.opponentForce === null ? undefined : null,
  };
  const mapConfig = {
    ...before.mapConfig,
    radius: before.mapConfig.radius + 1,
  };
  expect(changedScenarioInputs(before, other)).toBe('opponent');
  expect(changedScenarioInputs(before, { ...other, mapConfig })).toBe('both');
  expect(changedScenarioInputs(before, { ...before, mapConfig })).toBe('map');
  expect(changedScenarioInputs(before, { ...before, id: 'another' })).toBe(
    'encounter',
  );
  expect(changedScenarioInputs(before, { ...before, name: 'Edited' })).toBe(
    'encounter',
  );
  expect(changedScenarioInputs(before)).toBe('encounter');
});

describe('overlapping scenario previews', () => {
  let working: typeof fetch;
  let originalId: string;
  let targets: string[];
  let pilotCreates: number;
  const success = 'The generated opponent and map are on this encounter.';
  const stale = 'Your scenario preview is out of date.';
  const open = () => screen.getByTestId('open-generate-modal-btn');
  const changes = ['new map and opponent', 'launch'] as const;

  function anotherEncounter() {
    const service = getEncounterService();
    const id = service.createEncounter({ name: 'Another battle' }).id ?? '';
    const player = savedEncounter().playerForce?.forceId ?? '';
    expect(service.setPlayerForce(id, player).success).toBe(true);
    return id;
  }

  beforeEach(() => {
    working = global.fetch;
    originalId = mockEncounterId;
    mockEncounterId = anotherEncounter();
    targets = [];
    pilotCreates = 0;
    global.fetch = (async (input: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        if (input === '/api/forces')
          targets.push(JSON.parse(String(init.body)).generatedFor);
        if (input === '/api/pilots') pilotCreates++;
      }
      return working(input, init);
    }) as typeof fetch;
  });

  afterEach(() => {
    global.fetch = working;
    mockEncounterId = originalId;
  });

  async function urbanPreview() {
    fireEvent.change(screen.getByTestId('biome-select'), {
      target: { value: 'urban' },
    });
    fireEvent.click(screen.getByTestId('generate-scenario-btn'));
    return screen.findByTestId('accept-scenario-btn');
  }

  function holdNext(path: string) {
    const reached = Promise.withResolvers<RequestInit['signal']>();
    const release = Promise.withResolvers<void>();
    const send = global.fetch;
    let held = false;
    global.fetch = (async (input: string, init?: RequestInit) => {
      if (!held && input.endsWith(path)) {
        held = true;
        reached.resolve(init?.signal);
        await release.promise;
      }
      return send(input, init);
    }) as typeof fetch;
    return { reached: reached.promise, release: release.resolve };
  }

  function changeEncounter(change: (typeof changes)[number]) {
    if (change === 'launch') {
      writeEncounterStatus(
        getSQLiteService().getDatabase(),
        mockEncounterId,
        EncounterStatus.Launched,
        'game-' + mockEncounterId,
      );
    } else {
      const opponentForceId = getForceService().createForce({
        name: 'Newer opponent',
        forceType: ForceType.Lance,
      }).id;
      expect(opponentForceId).toBeTruthy();
      const { success } = getEncounterService().updateEncounter(
        mockEncounterId,
        {
          opponentForceId,
          mapConfig: {
            radius: savedEncounter().mapConfig.radius === 8 ? 12 : 8,
            terrain: TerrainPreset.LightWoods,
          },
        },
      );
      expect(success).toBe(true);
    }
    return savedEncounter();
  }

  it.each(changes)(
    'blocks re-entry through the save and conflict refresh after a %s',
    async (change) => {
      await openGenerator();
      const original = savedEncounter();
      const { forces, pilots } = savedRecordIds();
      const save = holdNext('/opponent-force');
      const refresh = holdNext('/api/encounters');

      fireEvent.click(await urbanPreview());
      await save.reached;
      try {
        const newer = changeEncounter(change);
        expect(open()).toBeDisabled();
        fireEvent.click(open());
        expect(screen.queryByTestId('generate-scenario-btn')).toBeNull();
        await act(async () => {
          save.release();
          await refresh.reached;
        });
        expect(open()).toBeDisabled();
        fireEvent.click(open());
        expect(screen.queryByTestId('generate-scenario-btn')).toBeNull();
        await act(async () => refresh.release());
        expect(await screen.findByText(stale)).toBeVisible();
        expect(screen.queryByTestId('accept-scenario-btn')).toBeNull();
        expect(screen.queryByText(success)).toBeNull();
        expect(targets).toEqual([generatedOpponentTarget(original)]);
        expect(savedEncounter()).toEqual(newer);
        const remaining = savedRecordIds();
        expect(remaining.pilots).toEqual(pilots);
        if (change === 'launch') {
          expect(remaining.forces).toEqual(forces);
          expect(screen.queryByTestId('open-generate-modal-btn')).toBeNull();
          expect(screen.getByText('Encounter changed')).toBeVisible();
        } else {
          expect(remaining.forces.sort()).toEqual(
            [...forces, newer.opponentForce?.forceId].sort(),
          );
          expect(open()).toHaveFocus();
          expect(open()).toHaveAccessibleDescription(
            /Map and opponent changed/,
          );
          fireEvent.click(open());
          fireEvent.click(await urbanPreview());
          expect(await screen.findByText(success)).toBeVisible();
          expect(screen.queryByText(stale)).toBeNull();
          expect(targets).toEqual([
            generatedOpponentTarget(original),
            generatedOpponentTarget(newer),
          ]);
          expect(savedEncounter().mapConfig.terrain).toBe(TerrainPreset.Urban);
        }
      } finally {
        await act(async () => {
          save.release();
          refresh.release();
        });
      }
    },
  );

  it.each([false, true])(
    'returns focus after saving unless the player moved it (moved: %s)',
    async (moved) => {
      const layout = jest
        .spyOn(HTMLElement.prototype, 'getClientRects')
        .mockReturnValue([{}] as never);
      const app = render(encounterPage());
      let save: ReturnType<typeof holdNext> | undefined;
      try {
        const trigger = await screen.findByTestId('open-generate-modal-btn');
        trigger.focus();
        fireEvent.click(trigger);
        const accept = await urbanPreview();
        save = holdNext('/api/forces');
        accept.focus();
        fireEvent.click(accept);
        await save.reached;
        expect(open()).toBeDisabled();
        const next = screen.getByTestId('delete-encounter-btn');
        if (moved) next.focus();
        await act(async () => save?.release());
        await screen.findByText(success);
        await waitFor(() => expect(open()).toBeEnabled());
        expect(moved ? next : open()).toHaveFocus();
      } finally {
        save?.release();
        app.unmount();
        layout.mockRestore();
      }
    },
  );

  it('checks the latest target even when acceptance and a store update share a render', async () => {
    await openGenerator();
    const accept = await urbanPreview();
    const { radius } = savedEncounter().mapConfig;
    expect(
      getEncounterService().updateEncounter(mockEncounterId, {
        mapConfig: { radius: radius === 8 ? 12 : 8 },
      }).success,
    ).toBe(true);
    const newer = savedEncounter();
    await act(async () => {
      useEncounterStore.setState({ encounters: [newer] });
      accept.click();
    });
    expect(pilotCreates).toBe(0);
    expect(screen.getByText('Map changed')).toBeVisible();
    expect(savedEncounter()).toEqual(newer);
  });

  it.each([
    ['launch', { status: EncounterStatus.Launched }],
    ['completion', { status: EncounterStatus.Completed }],
    ['player removal', { playerForce: null }],
  ] as const)(
    'refuses a click arriving in the same render as a %s',
    async (_change, patch) => {
      await openGenerator();
      const accept = await urbanPreview();
      const before = savedEncounter();
      // A status alone can lock a legacy encounter with no session link.
      await act(async () => {
        useEncounterStore.setState({ encounters: [{ ...before, ...patch }] });
        accept.click();
      });
      expect(pilotCreates).toBe(0);
      expect(savedEncounter()).toEqual(before);
      expect(screen.queryByTestId('accept-scenario-btn')).toBeNull();
      expect(screen.queryByTestId('open-generate-modal-btn')).toBeNull();
      expect(screen.getByText(stale)).toBeVisible();
    },
  );

  it('accepts once through a harmless rename and a slow successful refresh', async () => {
    await openGenerator();
    const accept = await urbanPreview();
    const original = savedEncounter();
    expect(
      getEncounterService().updateEncounter(mockEncounterId, {
        name: 'Renamed battle',
      }).success,
    ).toBe(true);
    await act(() => useEncounterStore.getState().loadEncounters());
    expect(accept).toBeInTheDocument();
    const refresh = holdNext('/api/encounters');
    try {
      await act(async () => {
        accept.click();
        accept.click();
        await refresh.reached;
      });
      expect(pilotCreates).toBe(1);
      expect(open()).toBeDisabled();
      expect(screen.queryByText(success)).toBeNull();
    } finally {
      await act(async () => refresh.release());
    }
    expect(await screen.findByText(success)).toBeVisible();
    expect(open()).toBeEnabled();
    expect(targets).toEqual([generatedOpponentTarget(original)]);
    expect(savedEncounter().name).toBe('Renamed battle');
    expect(savedEncounter().mapConfig.terrain).toBe(TerrainPreset.Urban);
  });

  it.each(changes)(
    'retires an open preview when the store reports a %s',
    async (change) => {
      await openGenerator();
      const accept = await urbanPreview();
      const newer = changeEncounter(change);
      act(() => useEncounterStore.setState({ encounters: [newer] }));
      expect(screen.queryByTestId('accept-scenario-btn')).toBeNull();
      expect(screen.getByText(stale)).toBeVisible();
      fireEvent.click(accept);
      expect(savedEncounter()).toEqual(newer);
      expect(screen.queryByText(success)).toBeNull();
      if (change === 'launch') {
        expect(screen.queryByTestId('open-generate-modal-btn')).toBeNull();
      } else {
        expect(screen.getByText('Map and opponent changed')).toBeVisible();
      }
    },
  );

  it('drops a preview when navigating between encounters on the same page', async () => {
    const first = mockEncounterId;
    const second = anotherEncounter();
    const app = await openGenerator();
    await urbanPreview();
    for (const id of [second, first]) {
      mockEncounterId = id;
      await act(async () => app.rerender(encounterPage()));
      expect(screen.getByTestId('open-generate-modal-btn')).toBeEnabled();
      expect(screen.queryByTestId('generate-scenario-btn')).toBeNull();
      expect(screen.queryByTestId('accept-scenario-btn')).toBeNull();
      expect(screen.queryByText(stale)).toBeNull();
      expect(savedEncounter().opponentForce).toBeFalsy();
    }
  });

  it.each(['/opponent-force', '/api/encounters'])(
    'leaves the next encounter independent while %s is pending',
    async (path) => {
      const second = anotherEncounter();
      const app = await openGenerator();
      const delay = holdNext(path);
      fireEvent.click(await urbanPreview());
      const signal = await act(() => delay.reached);
      try {
        expect(open()).toBeDisabled();
        mockEncounterId = second;
        app.rerender(encounterPage());
        expect(open()).toBeEnabled();
        if (path === '/opponent-force') expect(signal?.aborted).toBe(true);
        fireEvent.click(open());
        await urbanPreview();
      } finally {
        await act(async () => delay.release());
      }
      expect(screen.getByTestId('accept-scenario-btn')).toBeEnabled();
      expect(screen.queryByText(success)).toBeNull();
      expect(screen.queryByText(stale)).toBeNull();
      expect(savedEncounter().opponentForce).toBeFalsy();
    },
  );
});
