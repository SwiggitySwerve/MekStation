/**
 * The isometric scene wrapper around each token must not leak what fog
 * withholds: a contact the viewer cannot see exposes only the hex it is
 * drawn at, and one with no known hex gets no wrapper at all.
 *
 * @spec openspec/specs/fog-of-war/spec.md
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { render } from '@testing-library/react';
import React from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

import type { IsometricSceneLayerProps } from '../HexMapDisplay.isometricSceneLayer';

import { formatIsometricSceneTokenLabel } from '../HexMapDisplay.isometricSceneLabels';
import { IsometricSceneLayer } from '../HexMapDisplay.isometricSceneLayer';

const LIVE_HEX = { q: 3, r: -1 };
const GHOST_HEX = { q: -1, r: 2 };

function aero(overrides: Partial<IUnitToken>): IUnitToken {
  return {
    unitId: 'enemy',
    name: 'Secret Raider',
    side: GameSide.Opponent,
    position: LIVE_HEX,
    facing: Facing.Southwest,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'SRD',
    unitType: TokenUnitType.Aerospace,
    altitude: 7,
    velocity: 9,
    ...overrides,
  } as IUnitToken;
}

function renderScene(token: IUnitToken): HTMLElement {
  const props: IsometricSceneLayerProps = {
    combatProjectionValidTargetUnitIds: undefined,
    events: [],
    isometricOcclusionUnitIds: new Set(),
    items: [
      {
        kind: 'token',
        key: `token-${token.unitId}`,
        depthKey: 1,
        token,
        foregroundBoost: false,
      },
    ],
    movementAnimationsByUnit: new Map(),
    occlusionInfoByUnit: new Map(),
    occlusionInfosByUnit: new Map(),
    onTokenClick: () => undefined,
    onTokenDoubleClick: () => undefined,
    renderHexCell: () => null,
    tacticalMapProjectionLookup: new Map(),
    tokens: [token],
  } as unknown as IsometricSceneLayerProps;
  const { container } = render(
    <svg>
      <IsometricSceneLayer {...props} />
    </svg>,
  );
  return container;
}

function wrapperText(wrapper: Element): string {
  const attributes = Array.from(wrapper.attributes)
    .map((attr) => `${attr.name}=${attr.value}`)
    .join(' ');
  return `${attributes} ${wrapper.querySelector(':scope > title')?.textContent ?? ''}`;
}

describe('isometric scene wrapper under fog', () => {
  it('keeps full inspection metadata for a visible unit (control)', () => {
    const container = renderScene(aero({ fogStatus: 'visible' }));
    const wrapper = container.querySelector(
      '[data-testid="isometric-scene-token-enemy"]',
    );
    expect(wrapper).not.toBeNull();
    expect(wrapper).toHaveAttribute(
      'data-isometric-token-unit-type',
      TokenUnitType.Aerospace,
    );
    expect(wrapper).toHaveAttribute(
      'data-isometric-token-map-position',
      '3,-1',
    );
    expect(wrapper).toHaveAttribute('data-isometric-aerospace-altitude', '7');
    expect(wrapper?.getAttribute('aria-label')).toContain('Secret Raider');
  });

  it('shows a last-known contact only at its recorded hex, with no identity or state', () => {
    const container = renderScene(
      aero({ fogStatus: 'lastKnown', lastKnownPosition: GHOST_HEX }),
    );
    const wrapper = container.querySelector(
      '[data-testid="isometric-scene-token-enemy"]',
    );
    expect(wrapper).not.toBeNull();
    expect(wrapper).toHaveAttribute(
      'data-isometric-token-map-position',
      '-1,2',
    );
    const text = wrapperText(wrapper!);
    expect(text).not.toContain('Secret Raider');
    expect(text).not.toContain(TokenUnitType.Aerospace);
    expect(text).not.toMatch(/altitude|velocity|facing|3,-1/);
    expect(wrapper).not.toHaveAttribute('data-isometric-token-unit-type');
    expect(wrapper).not.toHaveAttribute('data-isometric-aerospace-altitude');
    expect(wrapper).not.toHaveAttribute('data-isometric-aerospace-velocity');
    expect(wrapper?.getAttribute('aria-label')).toContain('Unknown contact');
    expect(wrapper?.getAttribute('aria-label')).not.toContain('id enemy');
    expect(wrapper?.getAttribute('aria-label')).toContain(
      'visibility lastKnown',
    );
  });

  it.each([
    ['hidden', undefined],
    ['lastKnown', undefined],
    ['hidden', GHOST_HEX],
  ] as const)(
    'draws no wrapper for a %s contact with no known hex (recorded: %p)',
    (fogStatus, lastKnownPosition) => {
      const container = renderScene(aero({ fogStatus, lastKnownPosition }));
      expect(
        container.querySelector('[data-testid="isometric-scene-token-enemy"]'),
      ).toBeNull();
      expect(container.innerHTML).not.toContain(
        'data-isometric-token-map-position="3,-1"',
      );
    },
  );
});

describe('formatIsometricSceneTokenLabel under fog', () => {
  it('names a withheld contact neutrally and drops its type state', () => {
    const label = formatIsometricSceneTokenLabel({
      token: aero({ fogStatus: 'lastKnown', lastKnownPosition: GHOST_HEX }),
      displayPosition: GHOST_HEX,
      occlusionInfo: undefined,
      foregroundBoost: false,
      combatProjectionValidTarget: undefined,
    });
    expect(label).toContain('Isometric token Unknown contact');
    expect(label).toContain('map position -1,2');
    expect(label).not.toMatch(/Secret Raider|aerospace|altitude|velocity/i);
  });
});
