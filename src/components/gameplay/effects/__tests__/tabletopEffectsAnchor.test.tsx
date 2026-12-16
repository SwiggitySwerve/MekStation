/**
 * Effects drawn inside `map-projection-layer` anchor on the tabletop lifted
 * centre when a projection is present, and on the flat hex centre otherwise.
 * The parent group already applies the camera transform, so the layers add
 * only the lift offset and never project a second time.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { render, screen } from '@testing-library/react';
import React from 'react';

import type { ITabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import type { IGameEvent, IHexCoordinate, IUnitToken } from '@/types/gameplay';

import { hexToPixel } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { TabletopProjectionContext } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  TokenUnitType,
} from '@/types/gameplay';

import { AttackEffectsLayer } from '../AttackEffectsLayer';
import { PersistentEffectsLayer } from '../PersistentEffectsLayer';

const LIFT = { x: 5, y: -13 };

function liftedCenter(hex: IHexCoordinate): { x: number; y: number } {
  const p = hexToPixel(hex);
  // Lift only hexes east of the origin so start and end differ.
  return hex.q > 0 ? { x: p.x + LIFT.x, y: p.y + LIFT.y } : p;
}

const projection = {
  center: liftedCenter,
} as unknown as ITabletopProjection;

function makeToken(
  unitId: string,
  position: IHexCoordinate,
  overrides: Partial<IUnitToken> = {},
): IUnitToken {
  return {
    unitId,
    name: unitId,
    side: GameSide.Player,
    position,
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: unitId.toUpperCase(),
    unitType: TokenUnitType.Mech,
    ...overrides,
  } as IUnitToken;
}

const attack: IGameEvent = {
  id: 'ppc',
  gameId: 'game',
  sequence: 1,
  timestamp: '2026-04-30T00:00:00.000Z',
  type: GameEventType.AttackResolved,
  turn: 1,
  phase: GamePhase.WeaponAttack,
  actorId: 'attacker',
  payload: {
    attackerId: 'attacker',
    targetId: 'target',
    weaponId: 'PPC',
    roll: 8,
    toHitNumber: 7,
    hit: true,
  },
};

const attackTokens = [
  makeToken('attacker', { q: 0, r: 0 }),
  makeToken('target', { q: 1, r: 0 }, { side: GameSide.Opponent }),
];

function withProjection(
  value: ITabletopProjection | null,
  node: React.ReactElement,
): React.ReactElement {
  return (
    <svg>
      <TabletopProjectionContext.Provider value={value}>
        {node}
      </TabletopProjectionContext.Provider>
    </svg>
  );
}

function num(element: HTMLElement, name: string): number {
  return Number(element.getAttribute(name));
}

function translateOf(element: HTMLElement): { x: number; y: number } {
  const match = /translate\(([-\d.]+),\s*([-\d.]+)\)/.exec(
    element.getAttribute('transform') ?? '',
  );
  if (!match) throw new Error('no translate');
  return { x: Number(match[1]), y: Number(match[2]) };
}

describe('effects anchoring under the tabletop projection', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    useAnimationQueue.getState().reset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    ['tabletop', projection, liftedCenter({ q: 1, r: 0 })],
    ['legacy', null, hexToPixel({ q: 1, r: 0 })],
  ])(
    'ends a %s attack at the anchor centre exactly once',
    (_mode, value, end) => {
      render(
        withProjection(
          value,
          <AttackEffectsLayer
            mapId="map-1"
            events={[attack]}
            tokens={attackTokens}
          />,
        ),
      );
      const instance = screen.getByTestId('attack-effect-instance-ppc-hit-0');
      expect(num(instance, 'data-end-x')).toBeCloseTo(end.x);
      expect(num(instance, 'data-end-y')).toBeCloseTo(end.y);
    },
  );

  it('moves persistent effects by the lift offset only', () => {
    const burning = makeToken('burner', { q: 1, r: 0 });
    const engine: IGameEvent = {
      ...attack,
      id: 'engine',
      type: GameEventType.CriticalHitResolved,
      actorId: 'burner',
      payload: {
        unitId: 'burner',
        location: 'center_torso',
        slotIndex: 3,
        componentType: 'engine',
        componentName: 'Fusion Engine',
        effect: 'engine_hit',
        destroyed: false,
      },
    };
    const layer = (value: ITabletopProjection | null) =>
      withProjection(
        value,
        <PersistentEffectsLayer
          tokens={[burning]}
          events={[engine]}
          prefersReducedMotion
        />,
      );

    const { rerender } = render(layer(null));
    const flat = translateOf(screen.getByTestId('engine-fire-burner'));
    rerender(layer(projection));
    const lifted = translateOf(screen.getByTestId('engine-fire-burner'));
    expect(lifted.x - flat.x).toBeCloseTo(LIFT.x);
    expect(lifted.y - flat.y).toBeCloseTo(LIFT.y);
  });
});
