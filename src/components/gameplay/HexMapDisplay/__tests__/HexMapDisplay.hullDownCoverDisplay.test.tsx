import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import {
  CoverLevel,
  GameSide,
  TerrainType,
  type ICombatRangeHex,
} from '@/types/gameplay';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection.rangeHex';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import {
  coverProjectionOverlayAttributes,
  coverProjectionOverlayTitleParts,
} from '../CoverOverlay.projection';
import { formatCombatCoverBadgeLabel } from '../HexCell.combatBadgeSummaries';
import { formatCombatLabel } from '../HexCell.labels';
import { formatCombatCoverLabel } from '../HexMapDisplay.tooltipFormatters';
import {
  HexMapDisplay,
  makeCombatState,
  makeToken,
  makeWeapon,
} from './HexMapDisplay.combatProjection.test-helpers';

function buildProjectedTargetHex({
  hullDown,
  withCover,
}: {
  readonly hullDown: boolean;
  readonly withCover: boolean;
}): ICombatRangeHex {
  const grid = createHexGrid({ radius: 2 });
  if (withCover) {
    const mid = grid.hexes.get('1,0')!;
    grid.hexes.set('1,0', {
      ...mid,
      elevation: 1,
    });
  }
  const selected = makeToken({
    unitId: 'selected',
    isSelected: true,
    position: { q: 0, r: 0 },
  });
  const enemy = makeToken({
    unitId: 'enemy',
    side: GameSide.Opponent,
    position: { q: 2, r: 0 },
  });
  const projected = deriveCombatRangeHexes({
    attacker: selected,
    hexes: Array.from(grid.hexes.values(), (hex) => hex.coord),
    grid,
    tokens: [selected, enemy],
    weapons: [makeWeapon()],
    combatState: makeCombatState({
      selected: { side: GameSide.Player, position: { q: 0, r: 0 } },
      enemy: {
        side: GameSide.Opponent,
        position: { q: 2, r: 0 },
        hullDown,
      },
    }),
  }).find((hex) => hex.hex.q === 2 && hex.hex.r === 0);

  if (!projected) {
    throw new Error('Expected projected target hex at (2, 0)');
  }
  return projected;
}

describe('HexMapDisplay hull-down cover display consistency (R5)', () => {
  it('formats tooltip, overlay, badge, and hex labels without misleading +1 alongside hull-down +2', () => {
    const hullDownCovered = buildProjectedTargetHex({
      hullDown: true,
      withCover: true,
    });

    expect(hullDownCovered.targetCoverLevel).toBe(CoverLevel.Partial);
    expect(hullDownCovered.targetPartialCover).toBe(true);
    expect(hullDownCovered.targetCoverModifier).toBe(0);
    expect(hullDownCovered.targetHullDownModifier).toBe(2);

    const tooltipLabel = formatCombatCoverLabel(hullDownCovered);
    expect(tooltipLabel).toBe(
      'Cover: partial +2 - Target behind elevation +1 partial cover at (1, 0); Target in hull-down position: +2',
    );
    expect(tooltipLabel).not.toContain('partial +1');
    expect(tooltipLabel).not.toContain('(+1)');

    const overlayParts = coverProjectionOverlayTitleParts({
      combatInfo: hullDownCovered,
    });
    expect(overlayParts).toEqual([
      'Projected combat cover: partial +2',
      'target partial cover true',
      'Target behind elevation +1 partial cover at (1, 0)',
      'Target in hull-down position: +2',
    ]);

    const overlayAttrs = coverProjectionOverlayAttributes({
      combatInfo: hullDownCovered,
    });
    expect(overlayAttrs['data-cover-projection-level']).toBe('partial');
    expect(overlayAttrs['data-cover-projection-partial-cover']).toBe('true');
    expect(overlayAttrs['data-cover-projection-modifier']).toBe(0);
    expect(overlayAttrs['data-cover-projection-hull-down-modifier']).toBe(2);

    expect(formatCombatCoverBadgeLabel(hullDownCovered)).toBe('HD+2');

    const hexLabel = formatCombatLabel(hullDownCovered);
    expect(hexLabel).toContain(
      'Target behind elevation +1 partial cover at (1, 0); Target in hull-down position: +2',
    );
    expect(hexLabel).not.toContain('(+1)');
  });

  it('preserves ordinary partial cover +1 display when target is not hull-down', () => {
    const partialOnly = buildProjectedTargetHex({
      hullDown: false,
      withCover: true,
    });

    expect(formatCombatCoverLabel(partialOnly)).toBe(
      'Cover: partial +1 - Target behind elevation +1 partial cover at (1, 0) (+1)',
    );
    expect(
      coverProjectionOverlayTitleParts({ combatInfo: partialOnly }),
    ).toEqual([
      'Projected combat cover: partial +1',
      'target partial cover true',
      'Target behind elevation +1 partial cover at (1, 0) (+1)',
    ]);
    expect(formatCombatCoverBadgeLabel(partialOnly)).toBe('P+1');
  });

  it('keeps hull-down without cover at +0 with no partial cover modifier', () => {
    const hullDownExposed = buildProjectedTargetHex({
      hullDown: true,
      withCover: false,
    });

    expect(hullDownExposed.targetPartialCover).toBe(false);
    expect(hullDownExposed.targetCoverModifier).toBe(0);
    expect(hullDownExposed.targetHullDownModifier).toBeUndefined();
    expect(formatCombatCoverLabel(hullDownExposed)).toBe(
      'Cover: none - Target is hull-down, but MegaMek applies the hull-down modifier only when LOS/terrain cover is present',
    );
    expect(
      coverProjectionOverlayTitleParts({ combatInfo: hullDownExposed }),
    ).toEqual([
      'Projected combat cover: none +0',
      'target partial cover false',
      'Target is hull-down, but MegaMek applies the hull-down modifier only when LOS/terrain cover is present',
    ]);
  });

  it('renders consistent +2 hull-down badge, overlay, hex attributes, and tooltip in HexMapDisplay', () => {
    const selected = makeToken({
      unitId: 'selected',
      isSelected: true,
      position: { q: 0, r: 0 },
    });
    const enemy = makeToken({
      unitId: 'enemy',
      side: GameSide.Opponent,
      position: { q: 2, r: 0 },
    });

    render(
      <HexMapDisplay
        mapId="r5-hull-down-map"
        radius={2}
        tokens={[selected, enemy]}
        selectedHex={null}
        unitWeapons={{ selected: [makeWeapon()] }}
        combatState={makeCombatState({
          selected: { side: GameSide.Player, position: { q: 0, r: 0 } },
          enemy: {
            side: GameSide.Opponent,
            position: { q: 2, r: 0 },
            hullDown: true,
          },
        })}
        hexTerrain={[
          {
            coordinate: { q: 1, r: 0 },
            elevation: 0,
            features: [{ type: TerrainType.Building, level: 1 }],
          },
        ]}
      />,
    );

    fireEvent.click(screen.getByTestId('overlay-toggle-cover'));

    const targetHex = screen.getByTestId('hex-2-0');
    expect(targetHex).toHaveAttribute(
      'data-combat-target-cover-level',
      'partial',
    );
    expect(targetHex).toHaveAttribute(
      'data-combat-target-partial-cover',
      'true',
    );
    expect(targetHex).toHaveAttribute('data-combat-cover-modifier', '0');
    expect(targetHex).toHaveAttribute('data-combat-target-hull-down', 'true');
    expect(targetHex).toHaveAttribute('data-combat-hull-down-modifier', '2');
    expect(targetHex).toHaveAttribute(
      'data-combat-hull-down-reason',
      'Target in hull-down position: +2',
    );
    expect(targetHex).toHaveAttribute('data-combat-to-hit-number', '6');
    expect(targetHex).toHaveAttribute(
      'data-combat-to-hit-modifiers',
      expect.stringContaining('Hull-Down:2'),
    );
    expect(
      targetHex.getAttribute('data-combat-to-hit-modifiers'),
    ).not.toContain('Partial Cover');

    const coverBadge = screen.getByTestId('hex-cover-badge-2-0');
    expect(coverBadge).toHaveTextContent('HD+2');
    expect(coverBadge).toHaveAttribute('data-combat-cover-badge-label', 'HD+2');
    expect(coverBadge).toHaveAttribute(
      'data-combat-cover-badge-level',
      'partial',
    );
    expect(coverBadge).toHaveAttribute('data-combat-cover-badge-modifier', '2');
    expect(coverBadge.getAttribute('aria-label')).not.toContain('(+1)');

    const coverOverlay = screen.getByTestId('cover-overlay-hex-2-0');
    expect(coverOverlay).toHaveAttribute('data-cover-level', 'partial');
    expect(coverOverlay).toHaveAttribute(
      'data-cover-projection-partial-cover',
      'true',
    );
    expect(coverOverlay).toHaveAttribute('data-cover-projection-modifier', '0');
    expect(coverOverlay).toHaveAttribute(
      'data-cover-projection-target-hull-down',
      'true',
    );
    expect(coverOverlay).toHaveAttribute(
      'data-cover-projection-hull-down-modifier',
      '2',
    );
    expect(coverOverlay).toHaveAttribute(
      'aria-label',
      expect.stringContaining(
        'Projected combat cover: partial +2; target partial cover true',
      ),
    );
    expect(coverOverlay.getAttribute('aria-label')).not.toContain('(+1)');

    fireEvent.mouseEnter(targetHex);
    const coverRows = screen.getByTestId('hex-combat-tooltip-cover');
    expect(coverRows).toHaveAttribute('data-combat-cover-level', 'partial');
    expect(coverRows).toHaveAttribute('data-combat-cover-partial', 'true');
    expect(coverRows).toHaveAttribute('data-combat-cover-modifier', '0');
    expect(coverRows).toHaveAttribute('data-combat-target-hull-down', 'true');
    expect(coverRows).toHaveAttribute('data-combat-hull-down-modifier', '2');
    expect(coverRows).toHaveTextContent(
      'Cover: partial +2 - Target behind building partial cover at (1, 0); Target in hull-down position: +2',
    );
    expect(coverRows.textContent).not.toContain('+1');
  });
});
