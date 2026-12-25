import { render } from '@testing-library/react';
import React from 'react';

import { TacticalHUDDiagram } from '@/components/customizer/armor/variants/TacticalHUDDiagram';
import { MechLocation } from '@/types/construction';

describe('TacticalHUDDiagram', () => {
  const mockArmorData = [
    { location: MechLocation.HEAD, current: 9, maximum: 9 },
    {
      location: MechLocation.CENTER_TORSO,
      current: 35,
      maximum: 47,
      rear: 12,
      rearMaximum: 23,
    },
    {
      location: MechLocation.LEFT_TORSO,
      current: 24,
      maximum: 32,
      rear: 8,
      rearMaximum: 16,
    },
    {
      location: MechLocation.RIGHT_TORSO,
      current: 24,
      maximum: 32,
      rear: 8,
      rearMaximum: 16,
    },
    { location: MechLocation.LEFT_ARM, current: 20, maximum: 24 },
    { location: MechLocation.RIGHT_ARM, current: 20, maximum: 24 },
    { location: MechLocation.LEFT_LEG, current: 28, maximum: 32 },
    { location: MechLocation.RIGHT_LEG, current: 28, maximum: 32 },
  ];

  const defaultProps = {
    armorData: mockArmorData,
    selectedLocation: null,
    unallocatedPoints: 12,
    onLocationClick: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should retain the HUD line treatment', () => {
    const { container } = render(<TacticalHUDDiagram {...defaultProps} />);

    const plates = container.querySelectorAll('[data-armor-plate]');
    expect(plates).toHaveLength(8);
    plates.forEach((plate) =>
      expect(plate).toHaveAttribute('stroke-dasharray', '3 2'),
    );
  });
});
