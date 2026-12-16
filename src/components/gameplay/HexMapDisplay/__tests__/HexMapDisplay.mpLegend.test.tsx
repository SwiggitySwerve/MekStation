import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { composerMapLegendState } from '../../GameplayLayout.mapPanel';
import { MapMovementPointLegend } from '../HexMapDisplay.mpLegend';

describe('MapMovementPointLegend key-only presentation', () => {
  it('renders a passive key with no current, pressed or interactive state', () => {
    const onSelect = jest.fn();
    render(
      <MapMovementPointLegend
        active="walk"
        jumpAvailable
        keyOnly
        walkMP={5}
        runMP={8}
        jumpMP={5}
        onMovementModeSelect={onSelect}
      />,
    );

    const legend = screen.getByTestId('mp-legend');
    expect(legend).toHaveAttribute('data-legend-presentation', 'key');
    expect(legend).toHaveClass('pointer-events-none');
    expect(legend).toHaveClass('bottom-20', 'lg:bottom-2');
    expect(legend).toHaveAttribute('aria-label', 'Movement range key');
    expect(screen.queryAllByRole('button')).toHaveLength(0);

    for (const kind of ['walk', 'run', 'jump'] as const) {
      const swatch = screen.getByTestId(`mp-legend-${kind}`);
      expect(swatch).not.toHaveAttribute('aria-pressed');
      expect(swatch).not.toHaveAttribute('aria-current');
      expect(swatch).not.toHaveAttribute('data-active');
      expect(swatch).not.toHaveAttribute('data-selectable');
      expect(swatch).not.toHaveAttribute('tabindex');
      expect(swatch.className).not.toMatch(/pointer-events-auto|ring-1/);
      expect(swatch.getAttribute('aria-label')).not.toMatch(/active/);
      fireEvent.click(swatch);
    }
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByTestId('mp-legend-walk')).toHaveTextContent('Walk 5');
    expect(screen.getByTestId('mp-legend-walk')).toHaveAttribute(
      'aria-label',
      'Walk movement range; 5 MP',
    );
  });

  it('keeps the disabled jump reason in the key', () => {
    render(
      <MapMovementPointLegend active="walk" jumpAvailable={false} keyOnly />,
    );
    const jump = screen.getByTestId('mp-legend-jump');
    expect(jump).toHaveAttribute('data-disabled-reason', 'No jump capability');
    expect(jump).toHaveAttribute(
      'aria-label',
      'Jump movement range; non-color encoding diagonal hatch; unavailable: No jump capability',
    );
    expect(jump).not.toHaveAttribute('aria-disabled');
  });

  it('keeps interactive selection when not key-only', () => {
    const onSelect = jest.fn();
    render(
      <MapMovementPointLegend
        active="walk"
        jumpAvailable
        onMovementModeSelect={onSelect}
      />,
    );
    expect(screen.getByTestId('mp-legend')).not.toHaveAttribute(
      'data-legend-presentation',
    );
    expect(screen.getByTestId('mp-legend-walk')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(screen.getByTestId('mp-legend-jump'));
    expect(onSelect).toHaveBeenCalledWith('jump');
  });
});

describe('composerMapLegendState', () => {
  const legend = { active: 'walk', jumpAvailable: true } as const;

  it('hands the map a key-only legend while the composer is active', () => {
    expect(composerMapLegendState(legend, true)).toEqual({
      ...legend,
      keyOnly: true,
    });
  });

  it('passes the legend through unchanged otherwise', () => {
    expect(composerMapLegendState(legend, false)).toBe(legend);
    expect(composerMapLegendState(undefined, true)).toBeUndefined();
  });
});
