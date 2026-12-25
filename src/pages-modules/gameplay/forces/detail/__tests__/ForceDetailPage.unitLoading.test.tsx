/**
 * The force page names its units without the unit lists, and loads those when
 * the picker opens. The picker offers nothing before its list is complete.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { ForcePosition, ForceStatus, ForceType } from '@/types/force';

import ForceDetailPage from '../ForceDetailPage';

const slot = (id: string, number: number, unitId: string | null) => ({
  id,
  slot: number,
  unitId,
  pilotId: null,
  position: number === 1 ? ForcePosition.Lead : ForcePosition.Member,
});

const force = {
  id: 'force-1',
  name: 'Alpha Lance',
  forceType: ForceType.Lance,
  status: ForceStatus.Active,
  assignments: [
    slot('a-1', 1, 'atlas-as7-d'),
    slot('a-2', 2, 'vehicles:tank'),
    slot('a-3', 3, null),
  ],
  stats: { totalBV: 0, totalTonnage: 0, complete: true },
};

const forceState = {
  loadForces: jest.fn().mockResolvedValue(undefined),
  getForce: () => force,
  validateForce: jest.fn().mockResolvedValue(null),
  assignUnit: jest.fn().mockResolvedValue(true),
  isLoading: false,
  error: null,
};
const pilotState = {
  loadPilots: jest.fn().mockResolvedValue(undefined),
  pilots: [],
};

jest.mock('next/router', () => ({
  useRouter: () => ({ query: { id: 'force-1' }, push: jest.fn() }),
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));
jest.mock('@/stores/useForceStore', () => ({
  useForceSelector: (selector: (state: typeof forceState) => unknown) =>
    selector(forceState),
}));
jest.mock('@/stores/usePilotStore', () => ({
  usePilotSelector: (selector: (state: typeof pilotState) => unknown) =>
    selector(pilotState),
}));

const row = (id: string, chassis: string, tonnage: number) => ({
  id,
  chassis,
  model: 'X',
  tonnage,
  techBase: 'Inner Sphere',
  path: `${id}.json`,
});
const atlas = row('atlas-as7-d', 'Atlas', 100);
const tank = { ...row('tank', 'Tank', 60), unitType: 'Vehicle' };
const mechs = [row('aardvark', 'Aardvark', 20), row('zeus', 'Zeus', 80), atlas];
const VALUES = {
  'atlas-as7-d': 1897,
  'vehicles:tank': 900,
  aardvark: 300,
  zeus: 1500,
};

const requests: string[] = [];
let listsBroken = false;
let valuesHeld: Promise<void> | undefined;
const realFetch = global.fetch;

beforeEach(() => {
  requests.length = 0;
  global.fetch = (async (input: string) => {
    requests.push(input);
    const { pathname, searchParams } = new URL(input, 'http://localhost');
    const answer = (body: unknown, status = 200) =>
      ({ ok: status < 300, status, json: async () => body }) as Response;
    if (pathname === '/api/units') {
      const id = searchParams.get('id');
      return answer({ success: true, data: id === 'tank' ? tank : atlas });
    }
    if (pathname === '/api/catalog') {
      if (searchParams.get('family') === 'all') await valuesHeld;
      return answer({ success: true, data: VALUES });
    }
    if (listsBroken) throw new TypeError('Failed to fetch');
    if (pathname === '/api/units/custom') return answer({ units: [] });
    if (pathname === '/data/units/battlemechs/index.json')
      return answer({ units: mechs });
    return answer(null, 404);
  }) as typeof fetch;
});
afterEach(() => {
  global.fetch = realFetch;
});

const offered = () =>
  screen.queryAllByRole('button', { name: /^(Aardvark|Zeus) X/ });

it('loads the unit lists only for the picker, which waits for all of them', async () => {
  render(<ForceDetailPage />);

  expect(await screen.findByText('Atlas X')).toBeInTheDocument();
  expect(screen.getByText('Tank X')).toBeInTheDocument();
  expect(screen.getByText('60t')).toBeInTheDocument();
  expect(await screen.findByText('1,897 BV')).toBeInTheDocument();
  expect(await screen.findByText('900 BV')).toBeInTheDocument();
  expect(
    requests.filter((url) => /index\.json|family=all|custom/.test(url)),
  ).toEqual([]);

  listsBroken = true;
  fireEvent.click(screen.getByRole('button', { name: 'Select Unit' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The units could not be loaded',
  );
  expect(offered()).toEqual([]);

  listsBroken = false;
  let release = () => {};
  valuesHeld = new Promise((done) => (release = done));
  fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
  expect(await screen.findByText('Loading units...')).toBeInTheDocument();
  await waitFor(() =>
    expect(requests).toContain('/data/units/battlemechs/index.json'),
  );
  // The list alone would be in another order than the finished one.
  await new Promise((done) => setTimeout(done, 50));
  expect(offered()).toEqual([]);
  expect(screen.queryByText(/^Showing/)).toBeNull();

  release();
  await waitFor(() => expect(offered()).toHaveLength(2));
  expect(offered().map((button) => button.textContent)).toEqual([
    expect.stringContaining('Zeus X'),
    expect.stringContaining('Aardvark X'),
  ]);
  fireEvent.click(offered()[0]);
  await waitFor(() =>
    expect(forceState.assignUnit).toHaveBeenCalledWith('a-3', 'zeus'),
  );
});
