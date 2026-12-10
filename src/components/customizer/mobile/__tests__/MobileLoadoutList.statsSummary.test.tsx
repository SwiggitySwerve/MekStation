import { render, screen } from '@testing-library/react';
import React from 'react';

import type { MobileLoadoutStats } from '../MobileLoadoutHeader';

import { StatsSummary } from '../MobileLoadoutList.parts';

const stats: MobileLoadoutStats = {
  weightUsed: 40,
  weightMax: 50,
  slotsUsed: 30,
  slotsMax: 78,
  heatGenerated: 12,
  heatDissipation: 20,
  battleValue: 1200,
  equipmentCount: 4,
  unassignedCount: 0,
};

function heatValue(): HTMLElement {
  const value = screen.getByText('Heat').nextElementSibling;
  if (!(value instanceof HTMLElement)) throw new Error('no heat value');
  return value;
}

describe('StatsSummary heat colour', () => {
  it('shows unavailable heat muted, not in the within-budget green', () => {
    render(<StatsSummary stats={{ ...stats, heatGenerated: undefined }} />);
    expect(heatValue()).toHaveTextContent('—/20');
    expect(heatValue()).toHaveClass('text-text-theme-muted');
    expect(heatValue()).not.toHaveClass('text-green-400');
  });

  it('keeps green within budget and red over budget', () => {
    const { rerender } = render(<StatsSummary stats={stats} />);
    expect(heatValue()).toHaveClass('text-green-400');
    rerender(<StatsSummary stats={{ ...stats, heatGenerated: 25 }} />);
    expect(heatValue()).toHaveClass('text-red-400');
  });
});
