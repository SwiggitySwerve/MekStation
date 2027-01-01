/**
 * Repair Bay — render tests
 *
 * Covers the scenarios "Repair Bay lists tickets
 * grouped by unit", "Priority reorder persists", "Repair Bay empty state".
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { projectRepairBay } from '@/lib/campaign/inventory/projectCampaignInventory';

import {
  SAMPLE_REPAIR_BAY,
  SAMPLE_ROSTER_UNITS,
} from '../__fixtures__/bayFixtures';
import { RepairBay } from '../RepairBay';

describe('RepairBay', () => {
  it('shows kind, location, expected hours, parts-ready and status per ticket', () => {
    render(
      <RepairBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY}
        onReorder={() => {}}
      />,
    );
    // ticket-1: armor / CT / 6h / parts ready / queued
    const row = screen.getByTestId('repair-ticket-ticket-1');
    expect(row).toHaveTextContent('Armor');
    expect(screen.getByTestId('repair-location-CT')).toContainElement(row);
    expect(
      screen.getByTestId('repair-ticket-hours-ticket-1'),
    ).toHaveTextContent('6h');
    expect(
      screen.getByTestId('repair-ticket-parts-ticket-1'),
    ).toHaveTextContent('Parts Ready');
    expect(row).toHaveTextContent('Queued');
    // ticket-2 needs parts.
    expect(
      screen.getByTestId('repair-ticket-parts-ticket-2'),
    ).toHaveTextContent('Parts Needed');
  });

  it('names the unit and the location and rounds the hours', () => {
    render(
      <RepairBay
        units={[{ unitId: 'unit-1798', unitName: 'Atlas AS7-D' }]}
        repairBay={[
          {
            ...SAMPLE_REPAIR_BAY[0],
            unitId: 'unit-1798',
            location: 'center_torso',
            expectedHours: 1.4000000000000001,
          },
        ]}
        onReorder={() => {}}
      />,
    );
    const group = screen.getByTestId('repair-unit-group-unit-1798');
    expect(group).toHaveTextContent('Atlas AS7-D');
    expect(group).toHaveTextContent('Center Torso');
    expect(group).toHaveTextContent('1.4h');
    expect(group).not.toHaveTextContent(/unit-1798|center_torso|1\.40/);
  });

  it('names the damaged part and says when it needs none', () => {
    const ticket = (over: Partial<IRepairTicket>): IRepairTicket => ({
      ticketId: 'ticket',
      unitId: 'unit-atlas',
      kind: 'component',
      expectedHours: 4,
      partsRequired: [],
      source: 'combat',
      matchId: 'match-1',
      createdAt: '3025-01-05T00:00:00.000Z',
      status: 'queued',
      ...over,
    });
    render(
      <RepairBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={projectRepairBay([
          ticket({
            ticketId: 'motive',
            componentName: 'Motive System',
            location: 'Left',
          }),
          ticket({
            ticketId: 'avionics',
            componentName: 'Avionics',
            location: 'leftWing',
            partsRequired: [
              { partId: 'Avionics', quantity: 1, matched: false },
            ],
            status: 'parts-needed',
          }),
          ticket({ ticketId: 'si', kind: 'structure', location: 'si' }),
        ])}
        onReorder={() => {}}
      />,
    );
    const motive = screen.getByTestId('repair-ticket-motive');
    expect(motive).toHaveTextContent('Motive System');
    expect(motive).toHaveTextContent('No Parts Needed');
    const avionics = screen.getByTestId('repair-ticket-avionics');
    expect(avionics).toHaveTextContent('Avionics');
    expect(screen.getByTestId('repair-location-leftWing')).toHaveTextContent(
      /^Left Wing.*Avionics/,
    );
    expect(avionics).toHaveTextContent('Parts Needed');
    expect(screen.getByTestId('repair-location-si')).toHaveTextContent(
      'Structural Integrity',
    );
  });

  it('priority reorder hands the new ticket order to onReorder', () => {
    const onReorder = jest.fn();
    render(
      <RepairBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY}
        onReorder={onReorder}
      />,
    );
    // Move the location of ticket-2 (second of unit-atlas) up one step.
    fireEvent.click(screen.getByTestId('repair-location-up-RA'));
    expect(onReorder).toHaveBeenCalledTimes(1);
    // The atlas group is ticket-1, ticket-2, ticket-3 — after moving
    // ticket-2 up it becomes ticket-2, ticket-1, ticket-3.
    expect(onReorder).toHaveBeenCalledWith(
      ['ticket-2', 'ticket-1', 'ticket-3'],
      'unit-atlas/RA',
    );
  });

  it('explains a refused move only at the unit it was pressed for', () => {
    const [ticket] = SAMPLE_REPAIR_BAY;
    render(
      <RepairBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={[
          ticket,
          { ...ticket, ticketId: 'ticket-9', unitId: 'unit-locust' },
        ]}
        onReorder={() => {}}
        refusedMove={{ at: 'unit-locust/CT', reason: 'Not now.' }}
      />,
    );
    expect(screen.getAllByRole('alert', { hidden: true })).toHaveLength(1);
    expect(
      screen.getByTestId('repair-unit-group-unit-locust'),
    ).toHaveTextContent('Not now.');
  });

  it('disables the up control on the first ticket and down on the last', () => {
    render(
      <RepairBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY}
        onReorder={() => {}}
      />,
    );
    expect(screen.getByTestId('repair-location-up-CT')).toBeDisabled();
    expect(screen.getByTestId('repair-location-down-LT')).toBeDisabled();
  });

  describe('a wreck', () => {
    const part = (
      ticketId: string,
      location: string,
      componentName?: string,
    ) => ({
      ...SAMPLE_REPAIR_BAY[1],
      ticketId,
      location,
      componentName,
      kind: componentName ? ('component' as const) : ('structure' as const),
    });
    // The arm's tickets do not stand together in the queue.
    const bay = [
      part('arm', 'right_arm'),
      part('leg', 'left_leg'),
      part('ac', 'right_arm', 'Autocannon/20'),
    ];
    const order = {
      parts: [
        {
          partId: 'ac-20',
          partName: 'Autocannon/20',
          quantity: 1,
          isConsumable: false,
        },
      ],
      price: 300_000,
      employerShare: 0.6,
      barred: [],
    };

    it('lists its tickets by location, each named by its part', () => {
      const onReorder = jest.fn();
      render(<RepairBay units={[]} repairBay={bay} onReorder={onReorder} />);
      const arm = screen.getByTestId('repair-location-right_arm');
      expect(
        within(arm)
          .getAllByRole('heading')
          .map(({ textContent }) => textContent),
      ).toEqual(['Right Arm', 'Structure', 'Autocannon/20']);
      fireEvent.click(screen.getByTestId('repair-ticket-up-ac'));
      expect(onReorder).toHaveBeenLastCalledWith(['ac', 'arm', 'leg'], 'ac');
      fireEvent.click(screen.getByTestId('repair-location-down-right_arm'));
      expect(onReorder).toHaveBeenLastCalledWith(
        ['leg', 'arm', 'ac'],
        'unit-atlas/right_arm',
      );
    });

    it('orders all it lacks for the price shown, if there is money', () => {
      const onOrderParts = jest.fn();
      const show = (funds: number, orderFor = () => order) => (
        <RepairBay
          units={[]}
          repairBay={bay}
          orderFor={orderFor}
          onOrderParts={onOrderParts}
          funds={funds}
          onReorder={jest.fn()}
        />
      );
      const { rerender } = render(show(300_000));
      const button = screen.getByRole('button', {
        name: 'Order Missing Parts',
      });
      expect(button).toHaveAccessibleDescription(
        /^300,000 C-bills\s*Employer pays 60%$/,
      );
      fireEvent.click(button);
      expect(onOrderParts).toHaveBeenCalledWith('unit-atlas');
      rerender(show(299_999));
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription(/not enough funds/);
    });

    it('calls nothing ordered when two jobs wait for a part it may not order', () => {
      render(
        <RepairBay
          units={[]}
          onReorder={jest.fn()}
          repairBay={bay.slice(1).map((ticket) => ({
            ...ticket,
            partsReady: false,
          }))}
          orderFor={() => ({
            ...order,
            parts: [],
            price: 0,
            barred: ['Autocannon/20'],
          })}
        />,
      );
      const { textContent } = screen.getByTestId(/^repair-unit-group-/);
      expect(textContent).toContain('2 without parts');
      expect(textContent).toContain(
        'Cannot be ordered in this campaign: Autocannon/20.',
      );
      expect(textContent).not.toMatch(/on order/i);
    });

    it('says what is on order and when it arrives', () => {
      render(
        <RepairBay
          units={[]}
          repairBay={bay}
          onOrder={
            new Map([
              ['arm', '3025-03-20T00:00:00.000Z'],
              ['ac', '3025-03-14T00:00:00.000Z'],
            ])
          }
          onReorder={jest.fn()}
        />,
      );
      const day = (date: string) => formatCampaignDate(new Date(date));
      const gun = screen.getByTestId('repair-ticket-ac');
      expect(gun).toHaveTextContent(`Arrives ${day('3025-03-14')}`);
      expect(gun).toHaveTextContent('On Order');
      expect(gun).not.toHaveTextContent('Parts Needed');
      expect(screen.getByTestId('repair-ticket-leg')).toHaveTextContent(
        'Parts Needed',
      );
      expect(
        screen.getByTestId('repair-unit-group-unit-atlas'),
      ).toHaveTextContent(
        `1 without parts2 on order, next ${day('3025-03-14')}`,
      );
    });
  });

  it('shows an empty state — not an error — when there are no tickets', () => {
    render(<RepairBay units={[]} repairBay={[]} onReorder={() => {}} />);
    expect(screen.getByTestId('bay-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('repair-bay-queue')).not.toBeInTheDocument();
  });

  it('orders the focused unit group first', () => {
    render(
      <RepairBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY}
        onReorder={() => {}}
        focusUnitId="unit-locust"
      />,
    );
    const groups = screen.getAllByTestId(/^repair-unit-group-/);
    expect(groups[0]).toHaveAttribute(
      'data-testid',
      'repair-unit-group-unit-locust',
    );
  });

  const rowOf = (unitId: string) =>
    screen.getByTestId(`repair-unit-group-${unitId}`);

  it('closes each unit row when there is more than one unit', () => {
    render(
      <RepairBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY}
        onReorder={() => {}}
      />,
    );
    expect(rowOf('unit-atlas').tagName).toBe('DETAILS');
    expect(rowOf('unit-atlas')).not.toHaveAttribute('open');
    expect(rowOf('unit-locust')).not.toHaveAttribute('open');
  });

  it('opens the row of the focused unit only', () => {
    render(
      <RepairBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY}
        onReorder={() => {}}
        focusUnitId="unit-locust"
      />,
    );
    expect(rowOf('unit-locust')).toHaveAttribute('open');
    expect(rowOf('unit-atlas')).not.toHaveAttribute('open');
  });

  it('opens the row when there is only one unit', () => {
    render(
      <RepairBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY.slice(0, 3)}
        onReorder={() => {}}
      />,
    );
    expect(rowOf('unit-atlas')).toHaveAttribute('open');
  });

  it('sums up jobs, hours and jobs waiting for parts on the closed row', () => {
    render(
      <RepairBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY}
        onReorder={() => {}}
      />,
    );
    const summary = rowOf('unit-atlas').querySelector('summary');
    expect(summary).toHaveTextContent('Atlas');
    expect(summary).toHaveTextContent('3 tickets');
    expect(summary).toHaveTextContent('36h');
    expect(summary).toHaveTextContent('1 without parts');
  });
});
