/**
 * Generate Scenario on the encounter page puts the opponent and the map the
 * player saw in the preview on the saved encounter.
 *
 * Runs the real page and stores against the real API handlers.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import { getForceService } from '@/services/forces/ForceService';
import { getPilotService } from '@/services/pilots/PilotService';
import { VictoryConditionType } from '@/types/encounter';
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

// A page that got no answer asks again at once.
beforeEach(skipPauses);
afterEach(() => jest.restoreAllMocks());

/** The in-process API plus the list, pilot and delete routes this page also calls. */
function pageFetch(): typeof fetch {
  const api = createInProcessApiFetch();
  return (async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const [, kind, id] =
      (method === 'DELETE' && /^\/api\/(forces|pilots)\/(.+)$/.exec(input)) ||
      [];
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

/** Opens the page, generates a scenario and presses "Use This Scenario". */
async function applyFromThePage(): Promise<void> {
  render(
    <ToastProvider>
      <EncounterDetailPage />
    </ToastProvider>,
  );
  fireEvent.click(await screen.findByTestId('open-generate-modal-btn'));
  fireEvent.click(screen.getByTestId('generate-scenario-btn'));
  fireEvent.click(await screen.findByTestId('accept-scenario-btn'));
}

it.each([
  ['a pilot', 'POST /api/pilots', 2],
  ['the force', 'POST /api/forces', 1],
  ['the encounter', 'PATCH /api/encounters/', 1],
])(
  'leaves no force or pilot behind when saving %s fails',
  async (_what, route, failingCall) => {
    const mine = getPilotService().createPilot({
      identity: { name: 'My Own Pilot' },
      type: PilotType.Persistent,
      skills: { gunnery: 3, piloting: 4 },
    }).id;
    const lists = () => [
      getForceService()
        .getAllForces()
        .map((force) => force.id),
      getPilotService()
        .listPilots()
        .map((pilot) => pilot.id),
    ];
    const before = lists();
    expect(before[1]).toContain(mine);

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
    expect(lists()).toEqual(before);
    expect(savedEncounter().opponentForce).toBeFalsy();
  },
  30000,
);

it('saves the previewed opponent and map on the encounter', async () => {
  render(
    <ToastProvider>
      <EncounterDetailPage />
    </ToastProvider>,
  );
  fireEvent.click(await screen.findByTestId('open-generate-modal-btn'));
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

it('keeps the saved opponent when only the lists cannot be refreshed', async () => {
  const working = global.fetch;
  let saved = false;
  global.fetch = (async (input: string, init?: RequestInit) => {
    if (saved && !init?.method) throw new Error('offline');
    const response = await working(input, init);
    saved ||= init?.method === 'PATCH';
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
