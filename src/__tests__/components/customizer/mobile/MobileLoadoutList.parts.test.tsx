import { render, screen } from '@testing-library/react';
import React from 'react';

import type { MobileLoadoutStats } from '@/components/customizer/mobile/MobileLoadoutHeader';

import { StatsSummary } from '@/components/customizer/mobile/MobileLoadoutList.parts';
import { getBattleValueReadout } from '@/components/customizer/shared/unitStatStatus';

const stats = (overrides: Partial<MobileLoadoutStats>): MobileLoadoutStats => ({
  weightUsed: 45,
  weightMax: 75,
  slotsUsed: 42,
  slotsMax: 78,
  heatGenerated: 15,
  heatDissipation: 20,
  battleValue: 1500,
  equipmentCount: 12,
  unassignedCount: 0,
  ...overrides,
});

describe('StatsSummary BV readout', () => {
  it('shows the shared BV readout when equipment data failed to load', () => {
    const expected = getBattleValueReadout(undefined, true, 'boom');
    render(
      <StatsSummary
        stats={stats({
          battleValue: undefined,
          equipmentDataUnavailable: true,
          equipmentDataError: 'boom',
        })}
      />,
    );
    expect(screen.getByText(expected.text)).toHaveClass('text-amber-400');
  });

  it('shows a dash, not Unavailable, when BV is missing but equipment data is not', () => {
    render(<StatsSummary stats={stats({ battleValue: undefined })} />);
    expect(
      screen.getByText(getBattleValueReadout(undefined, false).text),
    ).toHaveClass('text-cyan-400');
    expect(screen.queryByText('Unavailable')).not.toBeInTheDocument();
  });

  it('shows literal Unavailable heat in amber when equipment data failed to load', () => {
    render(
      <StatsSummary
        stats={stats({
          heatGenerated: undefined,
          heatDissipation: 20,
          equipmentDataUnavailable: true,
          equipmentDataError: 'boom',
        })}
      />,
    );
    const heat = screen.getByText('Heat').nextElementSibling!;
    expect(heat).toHaveTextContent('Unavailable/20');
    expect(heat).toHaveClass('text-amber-400');
  });

  it('formats an available BV the same way as the other readouts', () => {
    render(<StatsSummary stats={stats({ battleValue: 1500 })} />);
    expect(
      screen.getByText(getBattleValueReadout(1500, false).text),
    ).toBeInTheDocument();
  });
});
