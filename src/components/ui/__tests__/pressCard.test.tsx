/// <reference types="@testing-library/jest-dom" />
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { AreaTile, Card, PressCard } from '@/components/ui';

const arrows = (element: HTMLElement) =>
  element.querySelectorAll('[data-icon-name="chevron-right"]').length;

describe('a card that is one press', () => {
  it('has one arrowhead, as a link, a button and a card with other controls', () => {
    const press = jest.fn();
    render(
      <>
        <PressCard href="/units">Units</PressCard>
        <PressCard onClick={press}>Resolve</PressCard>
        <Card variant="interactive" data-testid="card">
          Force
        </Card>
      </>,
    );
    const link = screen.getByRole('link', { name: 'Units' });
    const button = screen.getByRole('button', { name: 'Resolve' });
    expect(link).toHaveAttribute('href', '/units');
    expect(button).toHaveAttribute('type', 'button');
    fireEvent.click(button);
    expect(press).toHaveBeenCalledTimes(1);
    for (const card of [link, button, screen.getByTestId('card')]) {
      expect(arrows(card)).toBe(1);
      expect(card).toHaveClass('border-edge-press', 'relative');
    }
  });

  it('leaves the arrowhead off a card that is only read', () => {
    render(<Card data-testid="card">Facts</Card>);
    expect(arrows(screen.getByTestId('card'))).toBe(0);
  });
});

it('gives each area a flat tile in its own colour', () => {
  render(
    <>
      <AreaTile area="gameplay" />
      <AreaTile area="units" />
    </>,
  );
  const [first, second] = document.querySelectorAll<HTMLElement>('[data-area]');
  expect(first.outerHTML).not.toContain('gradient');
  expect(first.innerHTML).not.toBe(second.innerHTML);
});
