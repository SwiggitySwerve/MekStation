/**
 * Fogged contacts never reach player-facing text by unit id. A skirmish id
 * is `${side}-${index}-${catalogUnitId}` (`lobbySessionBuilder`), so an
 * unseen Atlas would read `opponent-0-atlas-as7-d`. Every detailed text
 * surface names only ids positively listed in `visibleTargetUnitIds` and
 * counts the rest, including mixed-hex contacts in neither subset.
 *
 * @spec openspec/specs/fog-of-war/spec.md
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type { ICombatRangeHex } from '@/types/gameplay';
import type { ProjectionExplanationInput } from '@/utils/gameplay/tacticalMapProjection.types';

import { createTacticalMapMechToken } from '@/testing/tactical-map.fixture-helpers';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';
import {
  discloseCombatTargets,
  formatDisclosedCombatTargets,
} from '@/utils/gameplay/combatTargetDisclosure';
import { appendCombatProjectionExplanation } from '@/utils/gameplay/tacticalMapProjection.combatExplanation';

import {
  combatProjectionDataAttributes,
  combatProjectionSummary,
} from '../../overlays/LineOfSightOverlay.combatProjection';
import { formatCombatLabel } from '../HexCell.labels';
import { formatCompactCombatTargetLabel } from '../HexMapDisplay.compactTargetLabel';
import { formatIsometricSceneTokenLabel } from '../HexMapDisplay.isometricSceneLabels';
import {
  formatCombatHoverTargetLabel,
  formatCombatVisibilityLabel,
} from '../HexMapDisplay.tooltipFormatters';

const CATALOG_UNIT_ID = 'atlas-as7-d';
const HIDDEN_ID = `opponent-0-${CATALOG_UNIT_ID}`;
const LAST_KNOWN_ID = 'opponent-1-locust-lct-1v';
const VISIBLE_ID = 'opponent-2-wasp-wsp-1a';
const HEX = { q: 1, r: 0 };

function combat(overrides: Partial<ICombatRangeHex>): ICombatRangeHex {
  return {
    rangeBracket: 'short',
    distance: 1,
    losState: 'clear',
    firingArc: 'front',
    hasTarget: true,
    targetUnitIds: [],
    visibleTargetUnitIds: [],
    obscuredTargetUnitIds: [],
    targetVisibilityState: 'none',
    weaponIdsAvailable: [],
    weaponIdsInRange: [],
    weaponIdsInArc: [],
    weaponRangeOptions: [],
    availableWeaponImpacts: [],
    availableWeaponHeat: 0,
    availableWeaponDamage: 0,
    targetCoverModifier: 0,
    ...overrides,
  } as ICombatRangeHex;
}

const hiddenOnly = combat({
  targetUnitIds: [HIDDEN_ID],
  obscuredTargetUnitIds: [HIDDEN_ID],
  targetVisibilityState: 'hidden',
});

// Mixed hex with the visible Wasp selected: the projection lists only the
// selection, so the hidden Atlas and last-known Locust are in neither subset.
const mixedSelected = combat({
  targetUnitIds: [VISIBLE_ID, HIDDEN_ID, LAST_KNOWN_ID],
  visibleTargetUnitIds: [VISIBLE_ID],
  obscuredTargetUnitIds: [],
  targetVisibilityState: 'visible',
});

// Mixed hex with a fogged contact selected: neither subset lists the Wasp.
const mixedFogSelected = combat({
  targetUnitIds: [VISIBLE_ID, HIDDEN_ID],
  visibleTargetUnitIds: [],
  obscuredTargetUnitIds: [HIDDEN_ID],
  targetVisibilityState: 'hidden',
});

function explanation(info: ICombatRangeHex): string {
  const parts: string[] = [];
  appendCombatProjectionExplanation(parts, {
    combat: info,
  } as ProjectionExplanationInput);
  return parts.join('; ');
}

function expectNoHiddenIds(text: string | null): void {
  expect(text).not.toContain(CATALOG_UNIT_ID);
  expect(text).not.toContain('locust');
}

describe('discloseCombatTargets', () => {
  it('discloses only positive visible membership and counts the rest', () => {
    expect(discloseCombatTargets(mixedSelected)).toEqual({
      disclosedUnitIds: [VISIBLE_ID],
      unknownContactCount: 2,
    });
    expect(discloseCombatTargets(mixedFogSelected)).toEqual({
      disclosedUnitIds: [],
      unknownContactCount: 2,
    });
    expect(formatDisclosedCombatTargets(combat({}))).toBeNull();
  });
});

describe('detailed hover target label', () => {
  it.each([
    [hiddenOnly, 'unknown contact'],
    [mixedSelected, `${VISIBLE_ID}, 2 unknown contacts`],
    [mixedFogSelected, '2 unknown contacts'],
    [combat({}), 'No target'],
  ])('%#', (info, expected) => {
    const label = formatCombatHoverTargetLabel(info);
    expect(label).toBe(expected);
    expectNoHiddenIds(label);
  });
});

describe('visibility label', () => {
  it('counts obscured and unlisted contacts without naming them', () => {
    expect(formatCombatVisibilityLabel(hiddenOnly)).toBe(
      'Visibility: hidden (unknown contact)',
    );
    expect(formatCombatVisibilityLabel(mixedSelected)).toBe(
      `Visibility: visible (visible ${VISIBLE_ID}; 2 unknown contacts)`,
    );
    expect(formatCombatVisibilityLabel(mixedFogSelected)).toBe(
      'Visibility: hidden (2 unknown contacts)',
    );
  });
});

describe('compact target label', () => {
  it('names a visible tag and counts unlisted mixed-hex contacts', () => {
    const tokens = [
      createTacticalMapMechToken({
        unitId: VISIBLE_ID,
        name: 'Wasp WSP-1A',
        designation: '',
        position: HEX,
      }),
      createTacticalMapMechToken({
        unitId: HIDDEN_ID,
        name: 'Atlas AS7-D',
        designation: '',
        position: HEX,
        fogStatus: 'visible',
      }),
    ];
    const selected = formatCompactCombatTargetLabel(mixedSelected, tokens);
    expect(selected).toBe('Wasp + 2 unknown contacts');
    expect(selected).not.toMatch(/Atlas/);
    const fogSelected = formatCompactCombatTargetLabel(
      mixedFogSelected,
      tokens,
    );
    expect(fogSelected).toBe('2 unknown contacts');
    expect(fogSelected).not.toMatch(/Atlas|Wasp/);
  });
});

describe('aria, projection explanation and LOS summary', () => {
  it.each([hiddenOnly, mixedSelected, mixedFogSelected])(
    'never names a withheld id (%#)',
    (info) => {
      expectNoHiddenIds(formatCombatLabel(info));
      expectNoHiddenIds(explanation(info));
      expectNoHiddenIds(combatProjectionSummary(info));
    },
  );

  it('keeps the visible id and the count in each surface', () => {
    expect(formatCombatLabel(mixedSelected)).toContain(
      `, targets ${VISIBLE_ID}, 2 unknown contacts`,
    );
    expect(explanation(mixedSelected)).toContain(
      `targets ${VISIBLE_ID},2 unknown contacts`,
    );
    expect(combatProjectionSummary(hiddenOnly)).toContain(
      'targets unknown contact',
    );
    expect(combatProjectionSummary(combat({ hasTarget: false }))).toContain(
      'targets none',
    );
  });

  it('keeps raw ids in technical LOS data attributes', () => {
    expect(
      combatProjectionDataAttributes(mixedSelected)[
        'data-combat-projection-target-ids'
      ],
    ).toBe(`${VISIBLE_ID},${HIDDEN_ID},${LAST_KNOWN_ID}`);
  });
});

describe('isometric token label', () => {
  const base = {
    unitId: HIDDEN_ID,
    name: 'Atlas AS7-D',
    side: GameSide.Opponent,
    position: { q: 3, r: -1 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'AS7',
    unitType: TokenUnitType.Mech,
  } as const;

  it.each(['hidden', 'lastKnown'] as const)(
    'omits the raw id of a %s contact',
    (fogStatus) => {
      const label = formatIsometricSceneTokenLabel({
        token: { ...base, fogStatus, lastKnownPosition: HEX },
        displayPosition: HEX,
        occlusionInfo: undefined,
        foregroundBoost: false,
        combatProjectionValidTarget: false,
      });
      expectNoHiddenIds(label);
      expect(label).not.toContain('id ');
    },
  );

  it('keeps the id of a visible unit', () => {
    const label = formatIsometricSceneTokenLabel({
      token: { ...base, fogStatus: 'visible' },
      displayPosition: base.position,
      occlusionInfo: undefined,
      foregroundBoost: false,
      combatProjectionValidTarget: true,
    });
    expect(label).toContain(`id ${HIDDEN_ID}`);
  });
});
