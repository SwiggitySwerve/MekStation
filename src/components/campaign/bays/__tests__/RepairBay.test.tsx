/**
 * Repair Bay — render tests
 *
 * Covers the scenarios "Repair Bay lists tickets
 * grouped by unit", "Priority reorder persists", "Repair Bay empty state".
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { projectRepairBay } from '@/lib/campaign/inventory/projectCampaignInventory';

import {
  SAMPLE_REPAIR_BAY,
  SAMPLE_ROSTER_UNITS,
} from '../__fixtures__/bayFixtures';
import { RepairBay } from '../RepairBay';

describe('RepairBay', () => {
  it('groups tickets by unit', () => {
    render(
      <RepairBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY}
        onReorder={() => {}}
      />,
    );
    expect(
      screen.getByTestId('repair-unit-group-unit-atlas'),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('repair-unit-group-unit-locust'),
    ).toBeInTheDocument();
  });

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
    expect(row).toHaveTextContent('CT');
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
    expect(avionics).toHaveTextContent('Left Wing');
    expect(avionics).toHaveTextContent('Parts Needed');
    expect(screen.getByTestId('repair-ticket-si')).toHaveTextContent(
      'Structural Integrity',
    );
  });

  it('renders expected-hours and parts-ready as read-only text (no inputs)', () => {
    render(
      <RepairBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY}
        onReorder={() => {}}
      />,
    );
    const hours = screen.getByTestId('repair-ticket-hours-ticket-1');
    expect(hours.tagName).toBe('SPAN');
    const parts = screen.getByTestId('repair-ticket-parts-ticket-1');
    expect(parts.tagName).toBe('SPAN');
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
    // Move ticket-2 (index 1 in unit-atlas group) up one step.
    fireEvent.click(screen.getByTestId('repair-ticket-up-ticket-2'));
    expect(onReorder).toHaveBeenCalledTimes(1);
    // The atlas group is ticket-1, ticket-2, ticket-3 — after moving
    // ticket-2 up it becomes ticket-2, ticket-1, ticket-3.
    expect(onReorder).toHaveBeenCalledWith([
      'ticket-2',
      'ticket-1',
      'ticket-3',
    ]);
  });

  it('disables the up control on the first ticket and down on the last', () => {
    render(
      <RepairBay
        units={SAMPLE_ROSTER_UNITS}
        repairBay={SAMPLE_REPAIR_BAY}
        onReorder={() => {}}
      />,
    );
    expect(screen.getByTestId('repair-ticket-up-ticket-1')).toBeDisabled();
    expect(screen.getByTestId('repair-ticket-down-ticket-3')).toBeDisabled();
  });

  it('shows an empty state — not an error — when there are no tickets', () => {
    render(<RepairBay units={[]} repairBay={[]} onReorder={() => {}} />);
    expect(screen.getByTestId('bay-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('bay-error')).not.toBeInTheDocument();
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
    expect(summary).toHaveTextContent('1 waiting for parts');
  });
});
