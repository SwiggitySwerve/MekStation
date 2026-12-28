/**
 * Custom-unit list card view BV and movement projection tests.
 *
 * Verifies UnitCardListView computes BV via the single verified BV path
 * (bvAdapter.calculateUnitBV) on complete custom designs and reports
 * unavailable honestly on incomplete or unloaded data instead of fabricating
 * placeholder zeros (BV 0 / 0/0/0 movement).
 */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import * as fs from 'fs';
import { useRouter } from 'next/router';
import * as path from 'path';

import type { UnitEntry } from '@/pages-modules/units/list.types';

import { projectCustomUnitListCard } from '@/pages-modules/units/list.projection';
import {
  UnitCardListView,
  UnitTableView,
} from '@/pages-modules/units/list.views';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

jest.mock('next/router', () => ({
  useRouter: jest.fn(),
}));

const UNITS_DATA_ROOT = path.join(__dirname, '../../../../public/data/units');

function loadFixture(relativePath: string): Record<string, unknown> {
  return JSON.parse(
    fs.readFileSync(path.join(UNITS_DATA_ROOT, relativePath), 'utf-8'),
  ) as Record<string, unknown>;
}

function makeEntry(overrides: Partial<UnitEntry> = {}): UnitEntry {
  return {
    id: 'custom-atlas-1',
    chassis: 'Atlas',
    variant: 'AS7-D-Custom',
    tonnage: 100,
    techBase: TechBase.INNER_SPHERE,
    era: 'Star League',
    rulesLevel: RulesLevel.STANDARD,
    unitType: 'BattleMech',
    weightClass: WeightClass.ASSAULT,
    currentVersion: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('UnitCardListView BV and movement projection', () => {
  const push = jest.fn();

  beforeEach(() => {
    push.mockReset();
    (useRouter as jest.Mock).mockReturnValue({ push });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // Without the catalog this design has no Battle Value at all.
  // First in the file: the other tests load the catalog.
  it('waits for the equipment catalog before it works out the Battle Value', async () => {
    expect(getEquipmentRegistry().isReady()).toBe(false);
    const quickdraw = loadFixture(
      'battlemechs/3-succession-wars/advanced/Quickdraw QKD-5M.json',
    );
    jest
      .spyOn(customUnitApiService, 'getById')
      .mockResolvedValue({ ...quickdraw, id: 'custom-atlas-1' } as never);

    render(<UnitCardListView units={[makeEntry()]} />);

    // Loading the whole catalog can take longer than the usual second.
    expect(
      await screen.findByText('1,237', {}, { timeout: 10_000 }),
    ).toBeInTheDocument();
  }, 15_000);

  it('computes verified BV and real movement for a complete custom BattleMech design', async () => {
    const atlas = loadFixture(
      'battlemechs/2-star-league/standard/Atlas AS7-D.json',
    );
    const expectedBV = calculateUnitBV(atlas);
    const getByIdSpy = jest
      .spyOn(customUnitApiService, 'getById')
      .mockResolvedValue({ ...atlas, id: 'custom-atlas-1' } as never);

    render(<UnitCardListView units={[makeEntry()]} />);

    await waitFor(() => {
      expect(screen.getByText(expectedBV.toLocaleString())).toBeInTheDocument();
    });
    expect(getByIdSpy).toHaveBeenCalledWith('custom-atlas-1');
    expect(screen.getByText('3/5/0')).toBeInTheDocument();
    expect(screen.queryByText('0/0/0')).not.toBeInTheDocument();
  });

  it('shows no Battle Value when the equipment catalog cannot be loaded', async () => {
    jest
      .spyOn(getEquipmentRegistry(), 'initialize')
      .mockResolvedValue('failed');
    const atlas = loadFixture(
      'battlemechs/2-star-league/standard/Atlas AS7-D.json',
    );
    jest
      .spyOn(customUnitApiService, 'getById')
      .mockResolvedValue({ ...atlas, id: 'custom-atlas-1' } as never);

    render(<UnitCardListView units={[makeEntry()]} />);

    expect(await screen.findByText('Unavailable')).toBeInTheDocument();
    expect(screen.getByText('3/5/0')).toBeInTheDocument();
  });

  it('computes verified BV through the single verified path for complete non-mech custom designs', async () => {
    const carrier = loadFixture('vehicles/AC-2 Carrier (LB-X).json');
    const expectedBV = calculateUnitBV(carrier);
    jest
      .spyOn(customUnitApiService, 'getById')
      .mockResolvedValue({ ...carrier, id: 'custom-carrier-1' } as never);

    render(
      <UnitCardListView
        units={[
          makeEntry({
            id: 'custom-carrier-1',
            chassis: 'AC/2 Carrier',
            variant: 'LB-X-Custom',
            tonnage: 60,
            unitType: 'Vehicle',
            weightClass: WeightClass.HEAVY,
          }),
        ]}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(expectedBV.toLocaleString())).toBeInTheDocument();
    });
    expect(screen.getByText('3/5')).toBeInTheDocument();
    expect(screen.queryByText('0/0/0')).not.toBeInTheDocument();
  });

  it('reports BV unavailable honestly (never 0) when a custom design is incomplete', async () => {
    const atlas = loadFixture(
      'battlemechs/2-star-league/standard/Atlas AS7-D.json',
    );
    const incomplete = {
      ...atlas,
      id: 'custom-incomplete-1',
      equipment: [
        { id: 'totally-nonexistent-cannon-9000', location: 'LEFT_TORSO' },
      ],
    };
    jest
      .spyOn(customUnitApiService, 'getById')
      .mockResolvedValue(incomplete as never);

    render(
      <UnitCardListView
        units={[
          makeEntry({
            id: 'custom-incomplete-1',
            chassis: 'Broken',
            variant: 'Draft-1',
          }),
        ]}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Unavailable')).toBeInTheDocument();
    });
    expect(screen.queryByText(/^0$/)).not.toBeInTheDocument();
    expect(screen.queryByText('0/0/0')).not.toBeInTheDocument();
  });

  it('reports BV unavailable honestly (never 0) when the saved design cannot be loaded', async () => {
    jest
      .spyOn(customUnitApiService, 'getById')
      .mockRejectedValue(new Error('network unavailable'));

    render(
      <UnitCardListView
        units={[
          makeEntry({
            id: 'custom-missing-1',
            chassis: 'Missing',
            variant: 'M-1',
          }),
        ]}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Unavailable')).toBeInTheDocument();
    });
    expect(screen.queryByText(/^0$/)).not.toBeInTheDocument();
    expect(screen.queryByText('0/0/0')).not.toBeInTheDocument();
  });

  it('does not flash fabricated 0 BV or 0/0/0 movement while loading', async () => {
    const atlas = loadFixture(
      'battlemechs/2-star-league/standard/Atlas AS7-D.json',
    );
    const expectedBV = calculateUnitBV(atlas);
    const pending = deferred<unknown>();
    jest
      .spyOn(customUnitApiService, 'getById')
      .mockReturnValue(pending.promise as never);

    render(<UnitCardListView units={[makeEntry()]} />);

    expect(screen.queryByText(/^0$/)).not.toBeInTheDocument();
    expect(screen.queryByText('0/0/0')).not.toBeInTheDocument();

    await act(async () => {
      pending.resolve({ ...atlas, id: 'custom-atlas-1' });
      await pending.promise;
    });

    await waitFor(() => {
      expect(screen.getByText(expectedBV.toLocaleString())).toBeInTheDocument();
    });
  });

  it('links the whole list card to the unit detail route', async () => {
    jest.spyOn(customUnitApiService, 'getById').mockResolvedValue(null);

    render(
      <UnitCardListView
        units={[
          makeEntry({
            id: 'custom-nav/1',
            chassis: 'Hunchback',
            variant: 'HBK-4G',
          }),
        ]}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Unavailable')).toBeInTheDocument();
    });

    // The link covers the card, so the keyboard reaches it too.
    const link = screen.getByRole('link', { name: 'Hunchback HBK-4G' });
    expect(link).toHaveAttribute('href', '/units/custom-nav%2F1');
    expect(link).toHaveClass('after:absolute', 'after:inset-0');
  });
});

describe('UnitTableView keyboard-reachable detail navigation', () => {
  const units = [
    makeEntry({ id: 'custom-nav/1', chassis: 'Hunchback', variant: 'HBK-4G' }),
    makeEntry({ id: 'custom-atlas-2', chassis: 'Atlas', variant: 'AS7-K' }),
  ];

  it('renders a real link to the exact detail route in each row first cell', () => {
    render(<UnitTableView units={units} navigate={jest.fn()} />);

    const rows = screen.getAllByRole('row').slice(1);
    const firstCell = within(rows[0]).getAllByRole('cell')[0];
    const link = within(firstCell).getByRole('link', {
      name: 'Hunchback HBK-4G',
    });
    expect(link).toHaveAttribute('href', '/units/custom-nav%2F1');
    link.focus();
    expect(link).toHaveFocus();
    expect(
      within(rows[1]).getByRole('link', { name: 'Atlas AS7-K' }),
    ).toHaveAttribute('href', '/units/custom-atlas-2');
  });

  it('navigates exactly once when the link is activated', () => {
    const navigate = jest.fn();
    render(<UnitTableView units={units} navigate={navigate} />);

    const link = screen.getByRole('link', { name: 'Hunchback HBK-4G' });
    const notPrevented = fireEvent.click(link);

    expect(notPrevented).toBe(false);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/units/custom-nav%2F1');
  });

  it('leaves modified and non-primary link clicks to the browser', () => {
    const navigate = jest.fn();
    render(<UnitTableView units={units} navigate={navigate} />);
    const link = screen.getByRole('link', { name: 'Hunchback HBK-4G' });

    for (const init of [
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
    ]) {
      expect(fireEvent.click(link, init)).toBe(true);
    }
    expect(navigate).not.toHaveBeenCalled();
  });

  it('keeps plain row clicks navigating to the same route and ignores modified row clicks', () => {
    const navigate = jest.fn();
    render(<UnitTableView units={units} navigate={navigate} />);

    const rows = screen.getAllByRole('row').slice(1);
    fireEvent.click(within(rows[1]).getAllByRole('cell')[3]);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenLastCalledWith('/units/custom-atlas-2');

    fireEvent.click(within(rows[0]).getAllByRole('cell')[5], {
      ctrlKey: true,
    });
    expect(navigate).toHaveBeenCalledTimes(1);
  });
});

describe('projectCustomUnitListCard', () => {
  it('computes verified BV and thrust movement for a complete aerospace custom design', () => {
    const aero = loadFixture('aerospace/Aeshna Heavy Drone Fighter.json');
    const expectedBV = calculateUnitBV(aero);

    const projection = projectCustomUnitListCard(aero);

    expect(projection.battleValue).toEqual({
      status: 'available',
      value: expectedBV,
    });
    expect(projection.movementLabel).toMatch(/^Thrust \d+\/\d+$/);
  });

  it('reports unavailable on an incomplete non-mech custom design missing armor', () => {
    const carrier = loadFixture('vehicles/AC-2 Carrier (LB-X).json');
    const { armor: _omitted, ...incompleteVehicle } = carrier;

    const projection = projectCustomUnitListCard(incompleteVehicle);

    expect(projection.battleValue).toEqual({ status: 'unavailable' });
  });

  it('computes verified BV for a legacy BattleMech design omitting optional gyro/cockpit/structure fields', () => {
    const atlas = loadFixture(
      'battlemechs/2-star-league/standard/Atlas AS7-D.json',
    );
    const { gyro: _g, cockpit: _c, structure: _s, ...legacyMech } = atlas;
    const expectedBV = calculateUnitBV(legacyMech);

    const projection = projectCustomUnitListCard(legacyMech);

    expect(projection.battleValue).toEqual({
      status: 'available',
      value: expectedBV,
    });
  });
});
