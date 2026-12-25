/**
 * After one change the Forces screens load only what changed, and still hold
 * exactly what the server holds. Real page, store, API handlers and service.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import ForceDetailPage from '@/pages-modules/gameplay/forces/detail/ForceDetailPage';
import { resetEncounterRepository } from '@/services/encounter/EncounterRepository';
import {
  getForceRepository,
  resetForceRepository,
} from '@/services/forces/ForceRepository';
import {
  getForceService,
  resetForceService,
} from '@/services/forces/ForceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
} from '@/services/pilots/PilotRepository';
import { useForceStore } from '@/stores/useForceStore';
import { ForcePosition, ForceType, type IForce } from '@/types/force';
import { DEFAULT_PILOT_SKILLS, PilotType } from '@/types/pilot';

import { appFetch, cutNextChange, skipPauses } from './storeApi.test-helpers';

const ATLAS = 'atlas-as7-d';
const LOCUST = 'locust-lct-1v';

const mockRoute = { id: '' };
const mockToast = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({ query: mockRoute, push: jest.fn() }),
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: mockToast }),
}));
jest.mock('@/services/units/UnitSearchService', () => ({
  unitSearchService: {
    initialize: async () => undefined,
    getAllUnits: () => [
      {
        id: 'atlas-as7-d',
        name: 'Atlas AS7-D',
        chassis: 'Atlas',
        variant: 'AS7-D',
        tonnage: 100,
        techBase: 'Inner Sphere',
        weightClass: 'Assault',
      },
    ],
  },
}));

type Send = (url: string, init?: RequestInit) => Promise<Response>;

const realFetch = global.fetch;
const store = () => useForceStore.getState();
let requests: string[] = [];

/** Every request passes through `send`, and is counted. */
function connect(send: Send = appFetch): void {
  global.fetch = ((url: string, init?: RequestInit) => {
    requests.push(`${init?.method ?? 'GET'} ${url}`);
    return send(url, init);
  }) as typeof fetch;
}

const listRequests = () =>
  requests.filter((request) => request === 'GET /api/forces').length;

/** A company, or a lance inside the company `parentId`. */
function newForce(name: string, parentId?: string): IForce {
  const { id } = getForceService().createForce({
    name,
    forceType: parentId ? ForceType.Lance : ForceType.Company,
    parentId,
  });
  return getForceService().getForce(id!)!;
}

function newPilot(name: string): string {
  return getPilotRepository().create({
    identity: { name },
    type: PilotType.Persistent,
    skills: DEFAULT_PILOT_SKILLS,
    startingXp: 0,
    rank: 'MechWarrior',
  }).id!;
}

/** The store holds what a fresh load of the whole list would give. */
function expectStoreIsFresh(): void {
  expect(store().forces).toEqual(getForceService().getAllForces());
}

/** A request whose answer waits until it is let go. */
function heldAnswer() {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { gate, release: () => release() };
}

let alpha: IForce;
let bravo: IForce;
let ada: string;
let bo: string;

beforeEach(async () => {
  resetEncounterRepository();
  resetForceService();
  resetForceRepository();
  resetPilotRepository();
  resetSQLiteService();
  getSQLiteService({ path: ':memory:' }).initialize();
  getForceRepository().initialize();
  ada = newPilot('Ada');
  bo = newPilot('Bo');
  alpha = newForce('Alpha');
  bravo = newForce('Bravo', alpha.id);
  const service = getForceService();
  service.assignPilotAndUnit(alpha.assignments[0].id, ada, ATLAS);
  service.assignPilotAndUnit(bravo.assignments[0].id, bo, LOCUST);
  useForceStore.setState({ forces: [], error: null, isLoading: false });
  mockToast.mockClear();
  connect();
  await store().loadForces();
  requests = [];
});

afterEach(() => {
  jest.restoreAllMocks();
  global.fetch = realFetch;
  resetSQLiteService();
});

const slot = (force: IForce, index: number) => force.assignments[index].id;

const CHANGES: readonly [string, () => Promise<boolean>][] = [
  ['assign a pilot', () => store().assignPilot(slot(alpha, 1), bo)],
  ['assign a unit', () => store().assignUnit(slot(alpha, 1), LOCUST)],
  ['assign both', () => store().assignPilotAndUnit(slot(alpha, 1), bo, LOCUST)],
  ['clear a slot', () => store().clearAssignment(slot(alpha, 0))],
  [
    'swap within a force',
    () => store().swapAssignments(slot(alpha, 0), slot(alpha, 1)),
  ],
  [
    'swap between two forces',
    () => store().swapAssignments(slot(alpha, 0), slot(bravo, 1)),
  ],
  [
    'set a position',
    () =>
      store().setAssignmentPosition(slot(alpha, 1), ForcePosition.Executive),
  ],
  ['make another slot lead', () => store().promoteToLead(slot(alpha, 1))],
  ['rename', () => store().updateForce(alpha.id, { name: 'Alpha Prime' })],
];

describe('a change whose answer is lost', () => {
  const MORE: readonly [string, () => Promise<unknown>][] = [
    ...CHANGES,
    [
      'move to another parent',
      () => store().updateForce(bravo.id, { parentId: null }),
    ],
    ['delete', () => store().deleteForce(bravo.id)],
  ];

  it.each(MORE)(
    '%s: stored, so it is shown and not sent again',
    async (_n, change) => {
      const { changes } = cutNextChange(true);
      const before = getForceService().getAllForces();
      const result = await change();

      expect(getForceService().getAllForces()).not.toEqual(before);
      expect(result).toBeTruthy();
      expect(changes).toHaveLength(1);
      expect(store()).toMatchObject({ error: null, isLoading: false });
      expectStoreIsFresh();
    },
  );

  it.each(MORE)(
    '%s: never arrived, so it can be made again',
    async (_n, change) => {
      const { changes } = cutNextChange(false);
      const before = getForceService().getAllForces();

      expect(await change()).toBeFalsy();
      expect(getForceService().getAllForces()).toEqual(before);
      expect(store().error).toMatch(/lost before the change was stored/);
      expectStoreIsFresh();

      expect(await change()).toBeTruthy();
      expect(changes).toHaveLength(2);
      expectStoreIsFresh();
    },
  );
});

describe('one change in the store', () => {
  it.each(CHANGES)(
    '%s: no list request, nothing stale',
    async (_name, change) => {
      const before = store().forces;

      expect(await change()).toBe(true);

      expect(listRequests()).toBe(0);
      expect(store().forces).not.toEqual(before);
      expect(store().isLoading).toBe(false);
      expectStoreIsFresh();
    },
  );

  it('changes the totals of the child force and not of its parent', async () => {
    const parentStats = store().getForce(alpha.id)!.stats;

    await store().assignUnit(slot(bravo, 1), ATLAS);

    expect(store().getForce(bravo.id)!.stats.totalTonnage).toBe(120);
    expect(store().getForce(alpha.id)!.stats).toEqual(parentStats);
    expectStoreIsFresh();
  });

  it('moves a force under another parent', async () => {
    const charlie = newForce('Charlie');
    await store().loadForces();

    await store().updateForce(bravo.id, { parentId: charlie.id });

    expect(store().getForce(alpha.id)!.childIds).toEqual([]);
    expect(store().getForce(charlie.id)!.childIds).toEqual([bravo.id]);
    expectStoreIsFresh();
  });

  it('moves a pilot from one force to another', async () => {
    await store().assignPilot(slot(bravo, 1), ada);
    expectStoreIsFresh();
    await store().clearAssignment(slot(alpha, 0));

    expect(store().getForce(alpha.id)!.assignments[0].pilotId).toBeNull();
    expect(store().getForce(bravo.id)!.assignments[1].pilotId).toBe(ada);
    expect(listRequests()).toBe(0);
    expectStoreIsFresh();
  });

  it('keeps the forces and says why when a change is refused', async () => {
    expect(await store().assignPilot(slot(alpha, 1), ada)).toBe(false);

    expect(store().error).toBe(
      'Ada is already assigned to slot 1 in this force',
    );
    expect(store().isLoading).toBe(false);
    expectStoreIsFresh();
  });

  it('loads the list when the server cannot read the change back', async () => {
    const read = jest
      .spyOn(getForceRepository(), 'getForceByAssignmentId')
      .mockImplementation(() => {
        throw new Error('disk error');
      });

    expect(await store().assignPilot(slot(alpha, 1), bo)).toBe(true);
    read.mockRestore();

    expect(listRequests()).toBe(1);
    expect(store().getForce(alpha.id)!.assignments[1].pilotId).toBe(bo);
    expectStoreIsFresh();
  });

  it.each([
    ['in order', false],
    ['in reverse order', true],
  ])('two quick changes answered %s', async (_name, reverse) => {
    const first = heldAnswer();
    const second = heldAnswer();
    const holds = [first, second];
    connect(async (url, init) => {
      const answer = await appFetch(url, init);
      if (init?.method === 'PUT') await holds.shift()?.gate;
      return answer;
    });

    const changes = [
      store().assignPilot(slot(alpha, 1), bo),
      store().assignUnit(slot(alpha, 1), LOCUST),
    ];
    const order = reverse ? [1, 0] : [0, 1];
    for (const index of order) {
      [first, second][index].release();
      expect(await changes[index]).toBe(true);
    }

    expect(store().getForce(alpha.id)!.assignments[1]).toMatchObject({
      pilotId: bo,
      unitId: LOCUST,
    });
    expectStoreIsFresh();
  });

  it('keeps a change when an older list arrives after it', async () => {
    const list = heldAnswer();
    let held = false;
    connect(async (url, init) => {
      const answer = await appFetch(url, init);
      if (url === '/api/forces' && !held) {
        held = true;
        await list.gate;
      }
      return answer;
    });

    const loading = store().loadForces();
    await new Promise((resolve) => setTimeout(resolve));
    await store().assignPilot(slot(alpha, 1), bo);
    list.release();
    await loading;

    expect(store().getForce(alpha.id)!.assignments[1].pilotId).toBe(bo);
    expect(store().isLoading).toBe(false);
    expectStoreIsFresh();
  });
});

describe('one change on the force page', () => {
  async function openForce(): Promise<void> {
    mockRoute.id = alpha.id;
    render(<ForceDetailPage />);
    await screen.findByRole('button', { name: 'Copy Force' });
    await waitFor(() =>
      expect(requests).toContain(`GET /api/forces/${alpha.id}/validate`),
    );
    requests = [];
  }

  const clearSlot = () =>
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Clear assignment' })[0],
    );

  async function pickBoForSlotTwo(): Promise<void> {
    fireEvent.click(screen.getAllByRole('button', { name: 'Select Pilot' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: /^Bo/ }));
  }

  it('shows the pilot and the new warnings after two requests', async () => {
    await openForce();

    await pickBoForSlotTwo();

    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith({
        message: 'Pilot assigned successfully',
        variant: 'success',
      }),
    );
    expect(screen.getByText('Bo')).toBeInTheDocument();
    expect(requests).toEqual([
      `PUT /api/forces/assignments/${alpha.assignments[1].id}`,
      `GET /api/forces/${alpha.id}/validate`,
    ]);
    expectStoreIsFresh();
  });

  it('shows the new totals after a slot is cleared', async () => {
    await openForce();
    expect(screen.getByText('BV Total:').parentElement).not.toHaveTextContent(
      /: 0$/,
    );

    clearSlot();

    await waitFor(() =>
      expect(screen.getByText('BV Total:').parentElement).toHaveTextContent(
        /: 0$/,
      ),
    );
    expect(listRequests()).toBe(0);
  });

  it('leaves a force that was deleted somewhere else', async () => {
    await openForce();
    getForceService().deleteForce(alpha.id);

    clearSlot();

    expect(await screen.findByText('Force Not Found')).toBeInTheDocument();
    expectStoreIsFresh();
  });

  it('shows the saved change when only its answer was lost', async () => {
    await openForce();
    connect(async (url, init) => {
      const answer = await appFetch(url, init);
      if (init?.method === 'PUT') throw new TypeError('Failed to fetch');
      return answer;
    });
    skipPauses();

    await pickBoForSlotTwo();

    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith({
        message: 'Pilot assigned successfully',
        variant: 'success',
      }),
    );
    expect(screen.getByText('Bo')).toBeInTheDocument();
    expectStoreIsFresh();
  });

  it('keeps the force on screen while the connection is down, and recovers', async () => {
    await openForce();
    connect(async () => {
      throw new TypeError('Failed to fetch');
    });
    skipPauses();
    await pickBoForSlotTwo();
    expect(
      await screen.findByText(
        'The server did not answer. Checking what was stored…',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Ada')).toBeInTheDocument();
    expect(mockToast).not.toHaveBeenCalled();
    expectStoreIsFresh();

    connect();
    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith({
        message: 'Failed to assign pilot',
        variant: 'error',
      }),
    );
    await pickBoForSlotTwo();

    expect(await screen.findByText('Bo')).toBeInTheDocument();
    expect(screen.queryByText(/did not answer/)).not.toBeInTheDocument();
    expectStoreIsFresh();
  });
});
