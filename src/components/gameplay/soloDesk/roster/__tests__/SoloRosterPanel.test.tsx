/**
 * The roster panel shows the desk's saved roster, condition and repair facts
 * as given. Missing saved condition is reported as missing, never as damage.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-unit-combat-state/spec.md
 */
import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { SoloRosterPanel } from '../SoloRosterPanel';
import {
  atlasCondition,
  atlasLimits,
  desk,
  fullDesk,
  projection,
  repairs,
  rosterUnit,
} from './soloRosterFixture';

function unitCard(name: RegExp): HTMLElement {
  return screen.getByRole('article', { name });
}

describe('SoloRosterPanel', () => {
  it('names the region and summarises roster eligibility and repairs', () => {
    render(<SoloRosterPanel desk={fullDesk} />);
    const region = screen.getByRole('region', { name: 'Roster and Readiness' });
    const summary = within(region).getByRole('list', {
      name: 'Roster Summary',
    });
    expect(summary).toHaveTextContent('3 units');
    expect(summary).toHaveTextContent('1 eligible');
    expect(summary).toHaveTextContent('2 not eligible');
    expect(summary).toHaveTextContent('3 repair tickets');
    expect(within(region).queryAllByRole('link')).toHaveLength(0);
    expect(within(region).queryAllByRole('button')).toHaveLength(0);
  });

  it('shows the assigned pilot, force, readiness and eligibility reasons', () => {
    render(<SoloRosterPanel desk={fullDesk} />);
    const atlas = unitCard(/Atlas AS7-D/);
    expect(within(atlas).getByText('Ana Ruiz')).toBeInTheDocument();
    expect(within(atlas).getByText('Active')).toBeInTheDocument();
    expect(within(atlas).getByText('Alpha Lance')).toBeInTheDocument();
    expect(within(atlas).getByText('Wounds 1 of 6')).toBeInTheDocument();
    expect(within(atlas).getByText('140 XP')).toBeInTheDocument();
    expect(within(atlas).getByText('3 missions')).toBeInTheDocument();
    expect(within(atlas).getByText('Not Eligible')).toBeInTheDocument();
    expect(
      within(atlas).getByText(
        '1 repair ticket must be resolved before deployment.',
      ),
    ).toBeInTheDocument();

    const locust = unitCard(/Locust LCT-1V/);
    expect(within(locust).getByText('No pilot assigned')).toBeInTheDocument();
    expect(within(locust).getByText('Not in a force')).toBeInTheDocument();
    expect(
      within(locust).getByText('No pilot assigned. Assign one before launch.'),
    ).toBeInTheDocument();
    expect(within(locust).queryByText('Assign pilot')).not.toBeInTheDocument();

    const wasp = unitCard(/Wasp WSP-1A/);
    expect(within(wasp).getByText('Eligible')).toBeInTheDocument();
  });

  it('compares armor, structure and every ammunition bin with its limit', () => {
    render(<SoloRosterPanel desk={fullDesk} />);
    const atlas = unitCard(/Atlas AS7-D/);
    const condition = within(atlas).getByRole('list', {
      name: 'Condition for Atlas',
    });
    expect(condition).toHaveTextContent(
      'Armor29 of 41 · 1 location below limit',
    );
    expect(condition).toHaveTextContent('Structure24 of 24');
    expect(condition).toHaveTextContent(
      'Ammunition4 of 10 · 1 bin below limit · 1 bin not recorded',
    );

    const armor = within(atlas).getByRole('table', { name: 'Armor for Atlas' });
    const torso = within(armor).getByRole('row', { name: /Left Torso/ });
    expect(torso).toHaveTextContent('Left Torso2032Below limit');

    const ammo = within(atlas).getByRole('table', {
      name: 'Ammunition for Atlas',
    });
    expect(
      within(ammo).getByRole('row', { name: /ac20-rt/ }),
    ).toHaveTextContent('ac20-rt410Below limit');
    expect(
      within(ammo).getByRole('row', { name: /srm6-lt/ }),
    ).toHaveTextContent('srm6-ltNot recorded15');
  });

  it('reports missing saved condition and limits without implying damage', () => {
    render(<SoloRosterPanel desk={fullDesk} />);
    const locust = unitCard(/Locust LCT-1V/);
    expect(
      within(locust).getByText('No saved condition yet'),
    ).toBeInTheDocument();
    expect(within(locust).queryByText(/below limit/)).not.toBeInTheDocument();
    expect(within(locust).queryByRole('table')).not.toBeInTheDocument();

    const wasp = unitCard(/Wasp WSP-1A/);
    const condition = within(wasp).getByRole('list', {
      name: 'Condition for Wasp',
    });
    expect(condition).toHaveTextContent('Armor5 · limit not recorded');
    expect(condition).toHaveTextContent('AmmunitionNot recorded');
    expect(within(wasp).queryByText(/below limit/)).not.toBeInTheDocument();
  });

  it('ties current repairs to their unit with remaining hours and parts', () => {
    render(<SoloRosterPanel desk={fullDesk} />);
    const atlas = unitCard(/Atlas AS7-D/);
    const tickets = within(atlas).getByRole('list', {
      name: 'Repairs for Atlas',
    });
    const items = within(tickets).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Armor');
    expect(items[0]).toHaveTextContent('Left Torso · 12 points');
    expect(items[0]).toHaveTextContent('Queued');
    expect(items[0]).toHaveTextContent('3 of 4 h left');
    expect(items[0]).toHaveTextContent('12 parts needed');
    expect(items[1]).toHaveTextContent('Ammunition');
    expect(items[1]).toHaveTextContent('Bin ac20-rt');
    expect(items[1]).toHaveTextContent('In Progress');
    expect(items[1]).toHaveTextContent('1 of 1 h left');

    expect(
      within(unitCard(/Wasp WSP-1A/)).getByText('No active repairs'),
    ).toBeInTheDocument();

    const orphan = screen.getByRole('list', {
      name: 'Repairs Without a Roster Unit',
    });
    expect(orphan).toHaveTextContent('u-gone');
    expect(orphan).toHaveTextContent('Medium Laser');
    expect(orphan).toHaveTextContent('Parts Needed');
  });

  it('lists reserve pilots with status, wounds, recovery, XP and missions', () => {
    render(<SoloRosterPanel desk={fullDesk} />);
    const reserve = screen.getByRole('list', { name: 'Reserve Pilots' });
    const rows = within(reserve).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Ivo Brandt');
    expect(rows[0]).toHaveTextContent('Wounded');
    expect(rows[0]).toHaveTextContent('Wounds 2 of 6');
    expect(rows[0]).toHaveTextContent('4 days to recover');
    expect(rows[0]).toHaveTextContent('35 XP');
    expect(rows[0]).toHaveTextContent('1 mission');
    expect(rows[1]).toHaveTextContent('Sol Varga');
    expect(rows[1]).toHaveTextContent('Retired');
    expect(reserve).not.toHaveTextContent('Ana Ruiz');
    expect(reserve).not.toHaveTextContent('Kai Moreno');
  });

  it('ignores limits saved for another unit and finished repair tickets', () => {
    const finished: IRepairTicket = {
      ...repairs[0],
      ticketId: 't-done',
      status: 'completed',
      remainingHours: 0,
    };
    const foreign = { ...atlasLimits, unitId: 'u-other' };
    const unit = rosterUnit(
      projection('u-atlas', 'Atlas', 'AS7-D', 'p-ana'),
      atlasCondition,
      foreign,
    );
    render(<SoloRosterPanel desk={{ ...desk([unit]), repairs: [finished] }} />);
    const atlas = unitCard(/Atlas AS7-D/);
    expect(
      within(atlas).getByRole('list', { name: 'Condition for Atlas' }),
    ).toHaveTextContent('Armor29 · limit not recorded');
    expect(within(atlas).queryByText(/below limit/)).not.toBeInTheDocument();
    expect(within(atlas).getByText('No active repairs')).toBeInTheDocument();
    expect(
      screen.getByRole('list', { name: 'Roster Summary' }),
    ).toHaveTextContent('No open repair tickets');
  });

  it('names a unit once when its name already carries the chassis and variant, and keeps a differing nickname', () => {
    render(
      <SoloRosterPanel
        desk={desk([
          rosterUnit(
            projection('u-mad', 'Marauder MAD-3R', 'Marauder MAD-3R', 'p-ana'),
          ),
          rosterUnit(projection('u-bigmac', 'Big Mac', 'Marauder MAD-3R')),
        ])}
      />,
    );
    const marauder = screen.getByTestId('solo-roster-unit-u-mad');
    expect(
      within(marauder).getByRole('heading', { level: 3 }),
    ).toHaveTextContent(/^Marauder MAD-3R$/);
    expect(
      within(screen.getByTestId('solo-roster-unit-u-bigmac')).getByRole(
        'heading',
        { level: 3 },
      ),
    ).toHaveTextContent(/^Big Mac Marauder MAD-3R$/);
  });

  it('counts open repairs by their saved status and says they cannot progress here yet', () => {
    const queued: IRepairTicket[] = Array.from({ length: 13 }, (_, i) => ({
      ...repairs[0],
      ticketId: `t-q${i}`,
      status: 'queued',
    }));
    render(
      <SoloRosterPanel
        desk={{
          ...desk([
            rosterUnit(projection('u-atlas', 'Atlas', 'AS7-D', 'p-ana')),
          ]),
          repairs: queued,
        }}
      />,
    );
    const summary = screen.getByRole('list', { name: 'Roster Summary' });
    expect(summary).toHaveTextContent('13 repair tickets: 13 queued');
    expect(summary).not.toHaveTextContent('active repair');
    expect(screen.getByRole('note')).toHaveTextContent(
      'Repairs cannot progress in Solo Operations yet. Open tickets keep their status and hours.',
    );
  });

  it('breaks mixed repair statuses out with one count each', () => {
    render(<SoloRosterPanel desk={fullDesk} />);
    expect(
      screen.getByRole('list', { name: 'Roster Summary' }),
    ).toHaveTextContent(
      '3 repair tickets: 1 queued, 1 in progress, 1 parts needed',
    );
  });

  it('says a destroyed unit cannot be restored in Solo Operations yet', () => {
    const wreck = {
      ...projection('u-wreck', 'Hunchback', 'HBK-4G'),
      readiness: 'Destroyed' as const,
    };
    render(
      <SoloRosterPanel desk={{ ...desk([rosterUnit(wreck)]), repairs: [] }} />,
    );
    expect(
      screen.getByRole('list', { name: 'Roster Summary' }),
    ).toHaveTextContent('No open repair tickets');
    expect(screen.getByRole('note')).toHaveTextContent(
      'Repairs cannot progress in Solo Operations yet, so Hunchback HBK-4G cannot be restored.',
    );
  });

  it('adds no repair note when nothing is open or destroyed', () => {
    render(
      <SoloRosterPanel
        desk={{
          ...desk([rosterUnit(projection('u-wasp', 'Wasp', 'WSP-1A'))]),
          repairs: [],
        }}
      />,
    );
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('states an empty roster plainly', () => {
    render(
      <SoloRosterPanel
        desk={{ ...desk([]), pilots: [], repairs: [], forces: [] }}
      />,
    );
    expect(screen.getByText('No units on the roster.')).toBeInTheDocument();
    expect(
      screen.queryByRole('list', { name: 'Reserve Pilots' }),
    ).not.toBeInTheDocument();
  });
});
