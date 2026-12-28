import { render, screen, within } from '@testing-library/react';
import React from 'react';

import type {
  ICombatRangeHex,
  IHexCoordinate,
  IHexTerrain,
  IMovementRangeHex,
} from '@/types/gameplay';

import { createTacticalMapMechToken } from '@/testing/tactical-map.fixture-helpers';
import {
  CoverLevel,
  MovementType,
  RangeBracket,
  TerrainType,
} from '@/types/gameplay';
import { buildTacticalMapHexProjection } from '@/utils/gameplay/tacticalMapProjection';

import { MapHtmlOverlays } from '../HexMapDisplay.tooltips';

const HEX: IHexCoordinate = { q: 3, r: 0 };

const PAVEMENT: IHexTerrain = {
  coordinate: HEX,
  elevation: 1,
  features: [{ type: TerrainType.Pavement, level: 1 }],
};

function runInfo(
  overrides: Partial<IMovementRangeHex> = {},
): IMovementRangeHex {
  const run = {
    movementType: MovementType.Run,
    reachable: true,
    mpCost: 7,
    terrainCost: 0,
    turningCost: 1,
    elevationDelta: 0,
    elevationCost: 0,
    heatGenerated: 2,
  };
  return {
    hex: HEX,
    path: [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 2, r: 0 }, { q: 3, r: 0 }, HEX],
    ...run,
    // The live screenshot showed two identical run options for one hex.
    movementModeOptions: [run, run],
    ...overrides,
  };
}

function combatInfo(overrides: Partial<ICombatRangeHex> = {}): ICombatRangeHex {
  return {
    hex: HEX,
    distance: 4,
    rangeBracket: RangeBracket.Medium,
    inRange: true,
    inArc: true,
    losState: 'blocked',
    lineOfSightBlockerReason: 'Heavy woods at 2,0 block line of sight',
    targetCoverLevel: CoverLevel.None,
    targetPartialCover: false,
    targetCoverModifier: 0,
    firingArc: 'front',
    hasTarget: true,
    targetVisibilityState: 'visible',
    visibleTargetUnitIds: ['Wasp WSP-1A'],
    obscuredTargetUnitIds: [],
    attackable: false,
    weaponIdsInRange: ['Medium Laser'],
    weaponIdsInArc: ['Medium Laser'],
    weaponIdsAvailable: [],
    weaponRangeOptions: [],
    availableWeaponImpacts: [],
    availableWeaponHeat: 0,
    availableWeaponDamage: 0,
    targetUnitIds: ['Wasp WSP-1A'],
    validTargetUnitIds: [],
    ...overrides,
  };
}

function renderOverlays(
  props: Partial<React.ComponentProps<typeof MapHtmlOverlays>>,
) {
  return render(<MapHtmlOverlays hoverUnreachable={false} {...props} />);
}

const DEVELOPER_PROSE =
  /Projection|channel|Sources?:|MegaMek|Rendered map|status legal/;

describe('MapHtmlOverlays compact tabletop tooltip', () => {
  it('keeps the full diagnostic movement tooltip when compactTabletop is off', () => {
    const movement = runInfo();
    const projection = buildTacticalMapHexProjection({
      inLegacyAttackRange: false,
      hex: HEX,
      terrain: PAVEMENT,
      movement,
    });

    renderOverlays({
      hoverMovementInfo: movement,
      hoverTerrainInfo: PAVEMENT,
      hoverProjectionInfo: projection,
    });

    const tooltip = screen.getByTestId('hex-movement-tooltip');
    expect(tooltip).not.toHaveAttribute('data-tooltip-density');
    expect(
      screen.getByTestId('hex-movement-tooltip-projection-context'),
    ).toHaveTextContent('Movement channel');
    expect(
      screen.getByTestId('hex-movement-tooltip-mode-options'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('hex-movement-tooltip-path')).toHaveTextContent(
      'Path: 4 steps',
    );
  });

  it('says how much of the price an earlier move of this turn had used', () => {
    const movement = runInfo();
    const reading = (used?: { mp: number; by: string }) => {
      const { unmount } = renderOverlays({
        compactTabletop: true,
        hoverMovementInfo: movement,
        hoverTerrainInfo: PAVEMENT,
        movementUsed: used,
      });
      const text = screen.getByTestId('hex-movement-tooltip').textContent;
      unmount();
      return text;
    };
    expect(reading({ mp: 2, by: 'the move over the mine' })).toContain(
      '2 MP of it went to the move over the mine',
    );
    expect(reading()).not.toContain('went to');
  });

  it('shows a concise reachable movement reading without developer prose or duplicates', () => {
    const movement = runInfo();
    const projection = buildTacticalMapHexProjection({
      inLegacyAttackRange: false,
      hex: HEX,
      terrain: PAVEMENT,
      movement,
    });

    renderOverlays({
      compactTabletop: true,
      hoverMovementInfo: movement,
      hoverTerrainInfo: PAVEMENT,
      hoverProjectionInfo: projection,
    });

    const tooltip = screen.getByTestId('hex-movement-tooltip');
    expect(tooltip).toHaveAttribute('role', 'tooltip');
    expect(tooltip).toHaveAttribute('data-tooltip-density', 'compact');
    expect(tooltip.textContent).not.toMatch(DEVELOPER_PROSE);

    expect(screen.getByTestId('hex-movement-tooltip-status')).toHaveTextContent(
      'Run · 7 MP · Heat +2',
    );
    expect(
      screen.getByTestId('hex-movement-tooltip-cost-breakdown'),
    ).toHaveTextContent('Turning +1');
    expect(
      screen.getByTestId('hex-movement-tooltip-cost-breakdown'),
    ).not.toHaveTextContent('Terrain');
    expect(
      screen.getByTestId('hex-movement-tooltip-terrain-context'),
    ).toHaveTextContent('Pavement · Elevation +1');

    // Identical options collapse into the status line instead of repeating.
    expect(
      screen.queryByTestId('hex-movement-tooltip-mode-options'),
    ).not.toBeInTheDocument();
    expect(tooltip.textContent?.match(/7 MP/g)).toHaveLength(1);
  });

  it('lists distinct movement choices with their own cost and heat', () => {
    const walk = {
      movementType: MovementType.Walk,
      reachable: true,
      mpCost: 5,
      heatGenerated: 1,
    };
    const runOption = {
      movementType: MovementType.Run,
      reachable: true,
      mpCost: 8,
      heatGenerated: 2,
    };
    const jump = {
      movementType: MovementType.Jump,
      reachable: false,
      mpCost: Number.POSITIVE_INFINITY,
      blockedReason: 'Jump path exceeds 5 MP',
    };
    const movement: IMovementRangeHex = {
      hex: HEX,
      ...walk,
      movementModeOptions: [walk, runOption, jump],
    };

    renderOverlays({
      compactTabletop: true,
      hoverMovementInfo: movement,
      hoverTerrainInfo: PAVEMENT,
    });

    const options = screen.getByTestId('hex-movement-tooltip-mode-options');
    expect(
      within(options).getAllByTestId(
        /hex-movement-tooltip-mode-options-option/,
      ),
    ).toHaveLength(2);
    expect(options).toHaveTextContent('Run 8 MP · Heat +2');
    expect(options).toHaveTextContent('Jump blocked: Jump path exceeds 5 MP');
    // The headlined walk choice is not repeated in the alternatives.
    expect(options).not.toHaveTextContent('Walk');
    expect(screen.getByTestId('hex-movement-tooltip-status')).toHaveTextContent(
      'Walk · 5 MP · Heat +1',
    );
  });

  it('keeps meaningful blocked and hazard reasons', () => {
    const minefield: IHexTerrain = {
      coordinate: HEX,
      elevation: 0,
      features: [{ type: TerrainType.Mines, level: 1 }],
    };
    const movement = runInfo({
      reachable: false,
      mpCost: Number.POSITIVE_INFINITY,
      movementModeOptions: undefined,
      blockedReason: 'Not enough MP to enter this hex',
    });
    const projection = buildTacticalMapHexProjection({
      inLegacyAttackRange: false,
      hex: HEX,
      terrain: minefield,
      movement,
    });

    renderOverlays({
      compactTabletop: true,
      hoverMovementInfo: movement,
      hoverTerrainInfo: minefield,
      hoverProjectionInfo: projection,
    });

    const tooltip = screen.getByTestId('hex-movement-tooltip');
    expect(tooltip.textContent).not.toMatch(DEVELOPER_PROSE);
    expect(screen.getByTestId('hex-movement-tooltip-status')).toHaveTextContent(
      'Run blocked',
    );
    expect(screen.getByTestId('hex-movement-tooltip-reason')).toHaveTextContent(
      'Not enough MP to enter this hex',
    );
    expect(screen.getByTestId('hex-movement-tooltip-hazard')).toHaveTextContent(
      '10 damage to each leg',
    );
  });

  it('shows target and LOS reasons for a combined hover without channel prose', () => {
    const movement = runInfo();
    const combat = combatInfo();
    const projection = buildTacticalMapHexProjection({
      inLegacyAttackRange: false,
      hex: HEX,
      terrain: PAVEMENT,
      movement,
      combat,
    });

    renderOverlays({
      compactTabletop: true,
      hoverMovementInfo: movement,
      hoverCombatInfo: combat,
      hoverTerrainInfo: PAVEMENT,
      hoverProjectionInfo: projection,
    });

    const tooltip = screen.getByTestId('hex-tactical-tooltip');
    expect(tooltip).toHaveAttribute('data-tooltip-density', 'compact');
    expect(tooltip.textContent).not.toMatch(DEVELOPER_PROSE);
    expect(screen.getByTestId('hex-tactical-tooltip-combat')).toHaveTextContent(
      'Blocked',
    );
    expect(
      screen.getByTestId('hex-tactical-tooltip-combat-target'),
    ).toHaveTextContent('Target: Enemy unit');
    expect(
      screen.getByTestId('hex-tactical-tooltip-combat-reason'),
    ).toHaveTextContent('Heavy woods at 2,0 block line of sight');
    expect(
      screen.getByTestId('hex-tactical-tooltip-movement'),
    ).toHaveTextContent('Run · 7 MP · Heat +2');
  });

  it('keeps unreachable and terrain-only hovers concise', () => {
    const { rerender } = renderOverlays({
      compactTabletop: true,
      hoverUnreachable: true,
      hoverUnreachableReason: 'Beyond run range',
      hoverTerrainInfo: PAVEMENT,
      hoverProjectionInfo: buildTacticalMapHexProjection({
        inLegacyAttackRange: false,
        hex: HEX,
        terrain: PAVEMENT,
      }),
    });

    const unreachable = screen.getByTestId('hex-unreachable-tooltip');
    expect(unreachable.textContent).not.toMatch(DEVELOPER_PROSE);
    expect(
      screen.getByTestId('hex-unreachable-tooltip-reason'),
    ).toHaveTextContent('Beyond run range');

    rerender(
      <MapHtmlOverlays
        compactTabletop
        hoverUnreachable={false}
        hoverTerrainInfo={PAVEMENT}
        hoverProjectionInfo={buildTacticalMapHexProjection({
          inLegacyAttackRange: false,
          hex: HEX,
          terrain: PAVEMENT,
        })}
      />,
    );
    const terrain = screen.getByTestId('hex-terrain-tooltip');
    expect(terrain.textContent).not.toMatch(DEVELOPER_PROSE);
    expect(screen.getByTestId('hex-terrain-tooltip-title')).toHaveTextContent(
      'Pavement · Elevation +1',
    );
  });

  describe('readable targets and weapons', () => {
    const waspToken = createTacticalMapMechToken({
      unitId: 'unit-7f3a',
      name: 'Wasp WSP-1A',
      designation: 'WSP-1A',
      position: HEX,
    });

    function renderCombat(
      combat: ICombatRangeHex,
      tokens?: React.ComponentProps<typeof MapHtmlOverlays>['tokens'],
    ) {
      return renderOverlays({
        compactTabletop: true,
        hoverCombatInfo: combat,
        hoverTerrainInfo: PAVEMENT,
        tokens,
      });
    }

    it('names a visible target by its short tag name and counts weapons', () => {
      renderCombat(
        combatInfo({
          attackable: true,
          targetUnitIds: ['unit-7f3a'],
          visibleTargetUnitIds: ['unit-7f3a'],
          validTargetUnitIds: ['unit-7f3a'],
          weaponIdsInRange: ['wpn-ml-1', 'wpn-ml-2', 'wpn-srm-1'],
          weaponIdsInArc: ['wpn-ml-1', 'wpn-ml-2', 'wpn-srm-1'],
          weaponIdsAvailable: ['wpn-ml-1', 'wpn-ml-2', 'wpn-srm-1'],
        }),
        [waspToken],
      );

      const tooltip = screen.getByTestId('hex-combat-tooltip');
      expect(screen.getByTestId('hex-combat-tooltip-target')).toHaveTextContent(
        /^Target: Wasp$/,
      );
      expect(
        screen.getByTestId('hex-combat-tooltip-weapons'),
      ).toHaveTextContent(/^Weapons: 3 ready$/);
      expect(tooltip.textContent).not.toMatch(/unit-7f3a|wpn-/);
    });

    it('names the visible target in the combined tooltip', () => {
      const movement = runInfo();
      const combat = combatInfo({
        targetUnitIds: ['unit-7f3a'],
        visibleTargetUnitIds: ['unit-7f3a'],
      });
      renderOverlays({
        compactTabletop: true,
        hoverMovementInfo: movement,
        hoverCombatInfo: combat,
        hoverProjectionInfo: buildTacticalMapHexProjection({
          inLegacyAttackRange: false,
          hex: HEX,
          terrain: PAVEMENT,
          movement,
          combat,
        }),
        tokens: [waspToken],
      });
      expect(
        screen.getByTestId('hex-tactical-tooltip-combat-target'),
      ).toHaveTextContent(/^Target: Wasp$/);
      expect(
        screen.getByTestId('hex-tactical-tooltip-combat-weapons'),
      ).toHaveTextContent(/^Weapons in range: 1; none in arc$/);
    });

    it('never names or places hidden and last-known contacts', () => {
      const hidden = createTacticalMapMechToken({
        unitId: 'ghost-1',
        name: 'Atlas AS7-D',
        designation: 'AS7-D',
        position: HEX,
        fogStatus: 'hidden',
      });
      const ghost = createTacticalMapMechToken({
        unitId: 'ghost-2',
        name: 'Marauder MAD-3R',
        designation: 'MAD-3R',
        position: HEX,
        lastKnownPosition: { q: 5, r: 5 },
        fogStatus: 'lastKnown',
      });
      renderCombat(
        combatInfo({
          targetVisibilityState: 'mixed',
          targetUnitIds: ['unit-7f3a', 'ghost-1', 'ghost-2'],
          visibleTargetUnitIds: ['unit-7f3a'],
          obscuredTargetUnitIds: ['ghost-1', 'ghost-2'],
        }),
        [waspToken, hidden, ghost],
      );

      const tooltip = screen.getByTestId('hex-combat-tooltip');
      expect(screen.getByTestId('hex-combat-tooltip-target')).toHaveTextContent(
        /^Target: Wasp \+ 2 unknown contacts$/,
      );
      expect(tooltip.textContent).not.toMatch(/Atlas|Marauder|ghost|5,5/);
    });

    it('fails closed to generic wording without tokens', () => {
      renderCombat(
        combatInfo({
          targetVisibilityState: 'hidden',
          targetUnitIds: ['ghost-1'],
          visibleTargetUnitIds: [],
          obscuredTargetUnitIds: ['ghost-1'],
        }),
      );
      expect(screen.getByTestId('hex-combat-tooltip-target')).toHaveTextContent(
        /^Target: Unknown contact$/,
      );
      expect(screen.getByTestId('hex-combat-tooltip').textContent).not.toMatch(
        /ghost-1|Medium Laser/,
      );
    });

    it('uses a generic name for a visible unit with no token', () => {
      renderCombat(
        combatInfo({
          targetUnitIds: ['unit-a', 'unit-b'],
          visibleTargetUnitIds: ['unit-a', 'unit-b'],
        }),
        [],
      );
      expect(screen.getByTestId('hex-combat-tooltip-target')).toHaveTextContent(
        /^Target: 2 enemy units$/,
      );
    });
  });
});
