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
    'Arrives on Turn 16 (Late)',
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

it.each([
  [{ turn: 5, delayed: false, open: true }, 'Arrives on Turn 5 if on Time'],
  [{ turn: 1, delayed: false, open: true }, 'Starts on the Map if on Time'],
  [{ turn: 5, delayed: false }, 'Arrives on Turn 5'],
  ['turnedBack', 'Turned Back'],
  ['caught', 'Caught'],
  ['later', 'Arrives Later'],
] as const)('puts %j in words', (arrival, words) => {
  show(() => arrival);
  expect(screen.getByTestId('mission-arrival-own')).toHaveTextContent(
    new RegExp(`${words}$`),
  );
});

it('does not let a unit that was sent be taken off', () => {
  render(
    <MissionReadinessPanel
      projection={{
        ...projection,
        units: projection.units.map((unit) => ({ ...unit, committed: true })),
      }}
      onToggleUnit={jest.fn()}
      arrivalOf={() => ({ turn: 5, delayed: false })}
    />,
  );
  expect(screen.getByRole('checkbox', { name: 'Deploy own' })).toBeDisabled();
  expect(screen.getByTestId('mission-arrival-own')).toHaveTextContent(
    'Arrives on Turn 5, Already Sent',
  );
});

it('has nothing to say of arrivals when everybody starts on the map', () => {
  expect(show()).toHaveTextContent('0 warnings');
  expect(screen.queryByTestId('mission-arrival-own')).toBeNull();
});

it('does not say ready while the launch waits for its map', () => {
  const view = (canLaunch: boolean) => (
    <MissionReadinessPanel
      projection={{ ...projection, canLaunch }}
      waitingForMap
      onToggleUnit={jest.fn()}
    />
  );
  const { rerender } = render(view(true));
  const status = screen.getByTestId('mission-readiness-status');
  expect(status).toHaveTextContent('Waiting for the map');
  expect(screen.queryByText(/ready/i, { selector: 'li, span' })).toBeNull();
  // What stands in the way for longer comes first.
  rerender(view(false));
  expect(status).toHaveTextContent('Launch blocked');
});
