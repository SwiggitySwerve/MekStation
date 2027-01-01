import type {
  ICombatRangeHex,
  IHexCoordinate,
  IHexTerrain,
  IMovementRangeHex,
} from '@/types/gameplay';
import type { ITacticalMapProjectionFrame } from '@/utils/gameplay/tacticalMapProjection';

import { withSameHexMovementOptions } from '@/lib/battle-session/planning/movementRangeOptions';
import { MovementType, RangeBracket, TerrainType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { buildTacticalMapHexProjectionLookup } from '@/utils/gameplay/tacticalMapProjection';

import { generateHexesInRadius } from '../renderHelpers';
import * as H from './HexMapDisplay.movementAnimation.test-helpers';

const { HexMapDisplay, render, screen } = H;

function terrain(
  hex: IHexCoordinate,
  type: TerrainType = TerrainType.Clear,
): IHexTerrain {
  return {
    coordinate: hex,
    elevation: 0,
    features: [{ type, level: type === TerrainType.Mines ? 1 : 0 }],
  };
}

function movement(
  hex: IHexCoordinate,
  overrides: Partial<IMovementRangeHex>,
): IMovementRangeHex {
  return {
    hex,
    mpCost: 1,
    reachable: true,
    movementType: MovementType.Walk,
    movementMode: 'walk',
    ...overrides,
  };
}

function rangeOnlyCombat(hex: IHexCoordinate): ICombatRangeHex {
  return {
    hex,
    distance: 2,
    rangeBracket: RangeBracket.Short,
    inRange: true,
    inArc: true,
    losState: 'clear',
    targetCoverLevel: 'none',
    targetPartialCover: false,
    targetCoverModifier: 0,
    firingArc: 'front',
    hasTarget: false,
    targetVisibilityState: 'visible',
    visibleTargetUnitIds: [],
    obscuredTargetUnitIds: [],
    attackable: true,
    weaponIdsInRange: ['medium-laser'],
    weaponIdsInArc: ['medium-laser'],
    weaponIdsAvailable: ['medium-laser'],
    weaponRangeOptions: [
      {
        weaponId: 'medium-laser',
        weaponName: 'Medium Laser',
        heat: 3,
        damage: 5,
        ammoConsumed: 0,
        rangeBracket: RangeBracket.Short,
        inRange: true,
        inArc: true,
        environmentLegal: true,
        available: true,
      },
    ],
    availableWeaponImpacts: [
      {
        weaponId: 'medium-laser',
        weaponName: 'Medium Laser',
        heat: 3,
        damage: 5,
        ammoConsumed: 0,
      },
    ],
    availableWeaponHeat: 3,
    availableWeaponDamage: 5,
    expectedDamage: 2.5,
    targetUnitIds: [],
    validTargetUnitIds: [],
  } as ICombatRangeHex;
}

function matrixFrame(): ITacticalMapProjectionFrame {
  const legal = movement({ q: -1, r: 0 }, {});
  const blocked = movement(
    { q: 1, r: 0 },
    {
      mpCost: 99,
      reachable: false,
      blockedReason: 'Destination occupied',
      movementInvalidReason: 'DestinationOccupied',
      movementInvalidDetails: 'Destination occupied by hostile unit',
    },
  );
  const costly = movement(
    { q: 0, r: 1 },
    {
      mpCost: 5,
      terrainCost: 2,
      elevationDelta: 1,
      elevationCost: 1,
      heatGenerated: 2,
      movementType: MovementType.Run,
      movementMode: 'run',
    },
  );
  const hazard = movement({ q: 0, r: -1 }, { mpCost: 2 });
  const mixedHex = { q: -1, r: 1 };
  const mixed = withSameHexMovementOptions([
    movement(mixedHex, { mpCost: 2 }),
    movement(mixedHex, {
      mpCost: 3,
      reachable: false,
      movementType: MovementType.Jump,
      movementMode: 'jump',
      blockedReason: 'Jump MP too low',
      movementInvalidReason: 'InsufficientMP',
      movementInvalidDetails: 'Jump MP too low for elevation rise',
    }),
  ]);
  const combatHex = { q: 1, r: -1 };

  return {
    source: 'shared-engine-projection',
    sourceId: 'non-color-indicator-matrix',
    label: 'Non-color indicator matrix',
    lookup: buildTacticalMapHexProjectionLookup({
      hexes: generateHexesInRadius(2),
      terrainLookup: new Map([
        [coordToKey(hazard.hex), terrain(hazard.hex, TerrainType.Mines)],
      ]),
      movementRangeLookup: new Map([
        [coordToKey(legal.hex), legal],
        [coordToKey(blocked.hex), blocked],
        [coordToKey(costly.hex), costly],
        [coordToKey(hazard.hex), hazard],
        [coordToKey(mixedHex), mixed],
      ]),
      combatRangeLookup: new Map([
        [coordToKey(combatHex), rangeOnlyCombat(combatHex)],
      ]),
    }),
  };
}

describe('HexMapDisplay non-color tactical indicator matrix', () => {
  it.each(['topDown', 'tabletop'] as const)(
    'keeps the blocked mark and its reason clear of each other and the %s hex edges',
    (projectionMode) => {
      render(
        <HexMapDisplay
          size={hexagonOf(1)}
          projectionMode={projectionMode}
          tokens={[]}
          selectedHex={null}
          movementRange={[
            movement(
              { q: 0, r: 0 },
              {
                reachable: false,
                movementInvalidReason: 'InsufficientMP',
                blockedReason: 'Path costs 6 MP',
              },
            ),
          ]}
        />,
      );
      const status = screen.getByTestId('hex-projection-status-badge-0-0');
      const reason = screen.getByTestId('hex-movement-invalid-badge-0-0');
      const glyph = screen.getByTestId('blocked-movement-glyph-0-0');
      expect(status).toHaveTextContent('BLK');
      expect(reason).toHaveTextContent('NO MP');
      const rect = (badge: Element) => {
        expect(badge).toHaveAttribute('pointer-events', 'none');
        const box = badge.querySelector('rect')!;
        const x = Number(box.getAttribute('x'));
        const y = Number(box.getAttribute('y'));
        const width = Number(box.getAttribute('width'));
        const height = Number(box.getAttribute('height'));
        expect(x + width / 2).toBeCloseTo(0);
        // The centre strip stays inside even the shallower, projected hex.
        expect(width).toBeLessThanOrEqual(54);
        expect(Math.max(Math.abs(y), Math.abs(y + height))).toBeLessThanOrEqual(
          14,
        );
        return { y, bottom: y + height };
      };
      expect(rect(status).bottom).toBeLessThan(rect(reason).y);
      const reasonText = reason.querySelector('text')!;
      expect(reasonText.textContent).toBe('NO MP');
      expect(glyph).toHaveAttribute('y', reasonText.getAttribute('y'));
      expect(Number(glyph.getAttribute('x'))).toBeLessThan(
        Number(reasonText.getAttribute('x')) - 14,
      );
      expect(glyph).toHaveTextContent('!');
    },
  );

  it('distinguishes legal, blocked, costly, hazard, mixed, and combat-relevant hexes without color alone', () => {
    render(
      <HexMapDisplay
        mapId="non-color-indicator-matrix"
        size={hexagonOf(2)}
        tokens={[]}
        selectedHex={null}
        tacticalProjectionFrame={matrixFrame()}
      />,
    );

    expect(screen.getByTestId('hex-map-container')).toHaveAttribute(
      'data-tactical-projection-frame-source',
      'shared-engine-projection',
    );

    expect(screen.getByTestId('hex--1-0')).toHaveAttribute(
      'data-tactical-projection-status',
      'legal',
    );
    expect(screen.getByTestId('hex-movement-badge--1-0')).toHaveTextContent(
      'W 1MP',
    );

    expect(screen.getByTestId('hex-overlay-1-0')).toHaveAttribute(
      'data-movement-non-color-encoding',
      'blocked-cross-hatch',
    );
    expect(screen.getByTestId('blocked-movement-glyph-1-0')).toHaveTextContent(
      '!',
    );
    expect(
      screen.getByTestId('hex-projection-status-badge-1-0'),
    ).toHaveTextContent('BLK');

    expect(
      screen.getByTestId('hex-projection-status-badge-0-1'),
    ).toHaveTextContent('CST');
    expect(screen.getByTestId('hex-movement-cost-badge-0-1')).toHaveAttribute(
      'data-movement-step-terrain-cost',
      '2',
    );
    expect(screen.getByTestId('run-range-outline-0-1')).toHaveAttribute(
      'stroke-dasharray',
      '5 3',
    );

    expect(
      screen.getByTestId('hex-projection-status-badge-0--1'),
    ).toHaveTextContent('HAZ');
    expect(screen.getByTestId('hex-0--1')).toHaveAttribute(
      'data-tactical-projection-movement-hazard-status',
      'represented-minefield',
    );

    expect(
      screen.getByTestId('hex-projection-status-badge--1-1'),
    ).toHaveTextContent('MIX');
    expect(
      screen.getByTestId('hex-movement-blocked-options-badge--1-1'),
    ).toHaveTextContent('J BLK');

    expect(screen.getByTestId('hex-overlay-1--1')).toHaveAttribute(
      'data-hex-overlay-combat-status',
      'range-only',
    );
    expect(screen.getByTestId('hex-combat-badge-1--1')).toHaveAttribute(
      'data-combat-badge-range',
      RangeBracket.Short,
    );
  });
});
