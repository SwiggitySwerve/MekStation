/**
 * SPABadge — unit tests
 *
 * Covers:
 *   - Renders the SPA's displayName + category accent
 *   - Renders designation suffix when supplied
 *   - Returns null for unknown ids (silent skip)
 *   - Tooltip body exposes description + source
 */

import { fireEvent, render, screen } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import React from 'react';

import { SPABadge } from '../SPABadge';

describe('SPABadge', () => {
  it('renders displayName + category for a known canonical SPA', () => {
    render(<SPABadge spaId="weapon_specialist" />);
    const badge = screen.getByTestId('spa-badge-weapon_specialist');
    expect(badge).toBeInTheDocument();
    expect(badge).toHaveAttribute('data-category', 'gunnery');
    expect(badge).toHaveTextContent('Weapon Specialist');
  });

  it('appends the designation displayLabel when provided', () => {
    render(
      <SPABadge
        spaId="weapon_specialist"
        designation={{
          kind: 'weapon_type',
          weaponTypeId: 'medium_laser',
          displayLabel: 'Medium Laser',
        }}
      />,
    );
    expect(screen.getByText(/\(Medium Laser\)/)).toBeInTheDocument();
  });

  it.each([
    ['hvy_lifter', 'Heavy Lifter', 'No Effect Yet'],
    ['marksman', 'Marksman', 'No Effect'],
  ])('marks %s as doing nothing in battle', (spaId, name, mark) => {
    render(<SPABadge spaId={spaId} />);
    const badge = screen.getByTestId(`spa-badge-${spaId}`);
    expect(badge).toHaveTextContent(name);
    expect(badge).toHaveTextContent(mark);

    fireEvent.mouseEnter(badge.parentElement!);
    expect(screen.getByRole('tooltip')).toHaveTextContent(
      /No effect in battle/,
    );
  });

  it('returns null when the SPA id cannot be resolved', () => {
    const { container } = render(<SPABadge spaId="not-a-real-spa-id-12345" />);
    expect(container.firstChild).toBeNull();
  });

  it('exposes description + source in the hover tooltip', () => {
    render(<SPABadge spaId="weapon_specialist" />);
    const badge = screen.getByTestId('spa-badge-weapon_specialist');

    // Hover triggers the tooltip via the wrapper span.
    fireEvent.mouseEnter(badge.parentElement!);
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent(/Weapon Specialist/);
    expect(tooltip).toHaveTextContent(/Source:/);
  });

  it('renders xpSpent badge in expanded variant', () => {
    render(
      <SPABadge spaId="weapon_specialist" xpSpent={50} variant="expanded" />,
    );
    expect(screen.getByText('50 XP')).toBeInTheDocument();
  });
});

describe('category dot colours', () => {
  // Tailwind makes a class only when its whole name is written in a source file.
  const sources = [
    'SPABadge.tsx',
    'SPAPicker/types.ts',
    'SPAPicker/SPAItem.tsx',
  ]
    .map((file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8'))
    .join();

  it.each(['weapon_specialist', 'vdni'])(
    'writes the dot class of %s out in full',
    (spaId) => {
      render(<SPABadge spaId={spaId} />);
      const dot = screen.getByLabelText(/^Category: /);
      const colour = dot.className
        .split(' ')
        .find((name) => name.startsWith('bg-'));

      expect(sources).toContain(`'${colour}'`);
    },
  );
});
