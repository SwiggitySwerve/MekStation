import { render, screen } from '@testing-library/react';

import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { ArrivalOf } from '@/lib/campaign/readiness/useMissionArrivals';

import { MissionReadinessPanel } from '../missionLaunchReadinessPanel';

const units = ['own', 'late', 'unticked'].map((unitId) => ({
  unit: { unitId, unitName: unitId },
  status: 'eligible',
  selected: unitId !== 'unticked',
  reasons: [],
  repairTicketCount: 0,
}));
const projection = {
  selectedRosterUnitIds: ['own', 'late'],
  units,
  selectedUnits: units.slice(0, 2),
  unresolvedBlockers: [],
  warnings: [],
  canLaunch: true,
} as unknown as IMissionReadinessProjection;

const show = (arrivalOf?: ArrivalOf) => {
  render(
    <MissionReadinessPanel
      projection={projection}
      onToggleUnit={jest.fn()}
      arrivalOf={arrivalOf}
    />,
  );
  return screen.getByTestId('mission-readiness-consequences');
};

it('warns of each unit that comes too late, and lets the battle start', () => {
  const summary = show((unitId) =>
    unitId === 'own' ? 'start' : { turn: 16, delayed: true, battleEnds: 10 },
  );
  expect(screen.getByTestId('mission-arrival-late')).toHaveTextContent(
    'Arrives on Turn 16 (Delayed)',
  );
  expect(screen.getByTestId('mission-missed-late')).toHaveTextContent(
    'Too late: the battle ends on turn 10.',
  );
  expect(screen.queryByTestId('mission-missed-own')).toBeNull();
  // Only the units chosen count.
  expect(summary).toHaveTextContent('Deploy 2 selected units');
  expect(summary).toHaveTextContent('1 warning');
  expect(summary).toHaveTextContent('Ready to launch');
});

it('has nothing to say of arrivals when everybody starts on the map', () => {
  expect(show()).toHaveTextContent('0 warnings');
  expect(screen.queryByTestId('mission-arrival-own')).toBeNull();
});
