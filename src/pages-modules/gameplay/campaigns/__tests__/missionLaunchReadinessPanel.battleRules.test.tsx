/**
 * @spec openspec/specs/campaign-presets/spec.md
 */
import { render, screen, within } from '@testing-library/react';

import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';

import { MissionReadinessPanel } from '../missionLaunchReadinessPanel';

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({
    children,
    href,
    ...rest
  }: {
    children: React.ReactNode;
    href: string;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const projection: IMissionReadinessProjection = {
  campaignId: 'campaign-1',
  missionId: 'mission-1',
  missionName: 'Raid',
  selectedRosterUnitIds: [],
  eligibleUnitIds: [],
  riskyUnitIds: [],
  blockedUnitIds: [],
  units: [],
  selectedUnits: [],
  unresolvedBlockers: [],
  warnings: [],
  canLaunch: true,
  launchConsequences: [],
};

const region = () =>
  screen.queryByRole('region', { name: 'Battle rules for this mission' });

describe('MissionReadinessPanel battle rules', () => {
  it('says the rules are not recorded when the campaign supplies no selection', () => {
    render(
      <MissionReadinessPanel
        projection={projection}
        onToggleUnit={jest.fn()}
      />,
    );
    const summary = region()!;
    expect(within(summary).getByText('Rules not recorded')).toBeInTheDocument();
    expect(summary).not.toHaveTextContent(/Using defaults|\+1|Replace/);
  });

  it('shows a supplied selection read-only with its version and change count', () => {
    render(
      <MissionReadinessPanel
        projection={projection}
        onToggleUnit={jest.fn()}
        battleRules={{
          baseId: 'mekstation',
          baseVersion: 1,
          sourceRevision: 4,
          values: { rangedPenaltyPerWound: 1, hullDownCover: 'replace' },
        }}
      />,
    );
    const summary = region()!;
    expect(summary).toHaveTextContent('MekStation v1');
    expect(summary).toHaveTextContent('Using defaults');
    expect(within(summary).queryByRole('checkbox')).toBeNull();
    expect(within(summary).queryByRole('combobox')).toBeNull();
  });

  it('announces an unreadable selection instead of assuming defaults', () => {
    render(
      <MissionReadinessPanel
        projection={projection}
        onToggleUnit={jest.fn()}
        battleRules={
          {
            baseId: 'mekstation',
            baseVersion: 1,
            sourceRevision: 4,
            values: { rangedPenaltyPerWound: 7, hullDownCover: 'replace' },
          } as never
        }
      />,
    );
    expect(within(region()!).getByRole('alert')).toHaveTextContent(
      /could not be read/,
    );
    expect(region()).not.toHaveTextContent('Using defaults');
  });

  it('shows no rules while readiness is still loading', () => {
    render(
      <MissionReadinessPanel
        projection={{ ...projection, loading: true }}
        onToggleUnit={jest.fn()}
      />,
    );
    expect(region()).toBeNull();
  });
});
