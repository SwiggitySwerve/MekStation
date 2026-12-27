import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { PremiumMaterialDiagram } from '@/components/customizer/armor/variants/PremiumMaterialDiagram';
import { ARMOR_STATUS } from '@/constants/armorStatus';
import { MechLocation } from '@/types/construction';

import { sampleDiagramProps } from './diagramProps.test-fixture';

describe('PremiumMaterialDiagram', () => {
  const defaultProps = sampleDiagramProps();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should render the diagram with title', () => {
    render(<PremiumMaterialDiagram {...defaultProps} />);
    expect(screen.getByText('Armor Allocation')).toBeInTheDocument();
  });

  // Note: Auto-allocate button was moved to ArmorTab.tsx

  it('should display legend with status indicators', () => {
    render(<PremiumMaterialDiagram {...defaultProps} />);

    const healthyPct = Math.round(ARMOR_STATUS.HEALTHY.min * 100);
    const moderatePct = Math.round(ARMOR_STATUS.MODERATE.min * 100);
    const lowPct = Math.round(ARMOR_STATUS.LOW.min * 100);

    expect(screen.getByText(`${healthyPct}%+`)).toBeInTheDocument();
    expect(screen.getByText(`${moderatePct}%+`)).toBeInTheDocument();
    expect(screen.getByText(`${lowPct}%+`)).toBeInTheDocument();
    expect(screen.getByText(`<${lowPct}%`)).toBeInTheDocument();
  });

  it('should display instruction text', () => {
    render(<PremiumMaterialDiagram {...defaultProps} />);

    expect(
      screen.getByText(
        'Matches the record sheet · left side on the left · click a location to edit',
      ),
    ).toBeInTheDocument();
  });

  it('should call onLocationClick when a location is clicked', async () => {
    const user = userEvent.setup();
    render(<PremiumMaterialDiagram {...defaultProps} />);

    const headGroup = screen.getByRole('button', { name: /Head armor/i });
    await user.click(headGroup);

    expect(defaultProps.onLocationClick).toHaveBeenCalledWith(
      MechLocation.HEAD,
    );
  });

  it('should apply custom className', () => {
    const { container } = render(
      <PremiumMaterialDiagram {...defaultProps} className="custom-class" />,
    );

    expect(container.firstChild).toHaveClass('custom-class');
  });

  it('should render all 8 mech locations', () => {
    render(<PremiumMaterialDiagram {...defaultProps} />);

    // Check for location labels (torsos show the short name, then front and rear values)
    expect(screen.getByText('HD')).toBeInTheDocument();
    expect(screen.getByText('CT')).toBeInTheDocument();
    expect(screen.getByText('LT')).toBeInTheDocument();
    expect(screen.getByText('RT')).toBeInTheDocument();
    expect(screen.getByText('LA')).toBeInTheDocument();
    expect(screen.getByText('RA')).toBeInTheDocument();
    expect(screen.getByText('LL')).toBeInTheDocument();
    expect(screen.getByText('RL')).toBeInTheDocument();
  });

  it('should display rear armor labels for torso locations', () => {
    render(<PremiumMaterialDiagram {...defaultProps} />);

    // The 3 torso locations each carry an "R" rear line
    const rearLines = document.querySelectorAll('[data-armor-face="rear"]');
    expect(rearLines.length).toBe(3);
  });
});
