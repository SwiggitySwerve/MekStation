/**
 * Selected-target firing preview: exact projected target number, the cover
 * penalty that actually applied (hull-down replacing partial cover), target
 * woods kept apart from cover, and a blocked-LOS mark at a known blocker.
 */

import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import React from 'react';

import type {
  IUnitToken,
  ICombatRangeHex,
  ICombatWeaponRangeOption,
  IHexCoordinate,
  IToHitModifier,
} from '@/types/gameplay';

import {
  Facing,
  GameSide,
  RangeBracket,
  TokenUnitType,
} from '@/types/gameplay';
import { CoverLevel, TerrainType } from '@/types/gameplay/TerrainTypes';

import type { ITabletopProjection } from '../tabletopProjection';

import { BattleShotMarkers } from '../../compactBattle/BattleShotLayers';
import {
  BattleSurface,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import { CoverShotPreview } from '../CoverShotPreview';
import { buildCoverShotPreviewModel } from '../CoverShotPreview.model';
import { MapHeadingPlates } from '../HexMapDisplay.tabletop';
import { hexToPixel } from '../renderHelpers';
import {
  TabletopFootprintsContext,
  TabletopProjectionContext,
  TabletopScaleContext,
} from '../TabletopContext';
import { createTabletopProjection } from '../tabletopProjection';

const TARGET: IHexCoordinate = { q: 4, r: 0 };
const BLOCKER: IHexCoordinate = { q: 3, r: 0 };

const OPEN_MODIFIERS: readonly IToHitModifier[] = [
  { name: 'Gunnery Skill', value: 4, source: 'base' },
  { name: 'Range (medium)', value: 2, source: 'range' },
  { name: 'Attacker Movement', value: 1, source: 'attacker_movement' },
  { name: 'Target Movement (TMM)', value: 0, source: 'target_movement' },
  { name: 'Heat', value: 0, source: 'heat' },
];
const PARTIAL: IToHitModifier = {
  name: 'Partial Cover',
  value: 1,
  source: 'terrain',
};
const HULL_DOWN: IToHitModifier = {
  name: 'Hull-Down',
  value: 2,
  source: 'terrain',
};
const LIGHT_WOODS: IToHitModifier = {
  name: 'Target Terrain',
  value: 1,
  source: 'terrain',
  description: 'Target in light woods: +1',
};

function weapon(
  overrides: Partial<ICombatWeaponRangeOption> = {},
): ICombatWeaponRangeOption {
  return {
    weaponId: 'ml-1',
    weaponName: 'Medium Laser',
    heat: 3,
    damage: 5,
    ammoConsumed: 0,
    rangeBracket: RangeBracket.Medium,
    inRange: true,
    inArc: true,
    environmentLegal: true,
    available: true,
    ...overrides,
  };
}

function combat(overrides: Partial<ICombatRangeHex> = {}): ICombatRangeHex {
  const modifiers = overrides.toHitModifiers ?? OPEN_MODIFIERS;
  const tn = modifiers.reduce((sum, m) => sum + m.value, 0);
  return {
    hex: TARGET,
    distance: 4,
    rangeBracket: RangeBracket.Medium,
    inRange: true,
    inArc: true,
    losState: 'clear',
    targetCoverLevel: CoverLevel.None,
    targetPartialCover: false,
    targetCoverModifier: 0,
    toHitNumber: tn,
    toHitModifiers: modifiers,
    firingArc: 'front',
    hasTarget: true,
    targetVisibilityState: 'visible',
    visibleTargetUnitIds: ['red-1'],
    obscuredTargetUnitIds: [],
    attackable: true,
    weaponIdsInRange: ['ml-1'],
    weaponIdsInArc: ['ml-1'],
    weaponIdsAvailable: ['ml-1'],
    weaponRangeOptions: [
      weapon({ toHitNumber: tn, toHitModifiers: modifiers }),
    ],
    availableWeaponImpacts: [],
    availableWeaponHeat: 3,
    availableWeaponDamage: 5,
    targetUnitIds: ['red-1'],
    validTargetUnitIds: ['red-1'],
    ...overrides,
  };
}

function partialCover(overrides: Partial<ICombatRangeHex> = {}) {
  const modifiers = [...OPEN_MODIFIERS, PARTIAL];
  return combat({
    losState: 'partial',
    targetCoverHex: BLOCKER,
    lineOfSightBlocker: {
      hex: BLOCKER,
      kind: 'cover',
      terrain: TerrainType.Building,
      reason: 'Building gives partial cover',
    },
    targetCoverLevel: CoverLevel.Partial,
    targetPartialCover: true,
    targetCoverModifier: 1,
    toHitModifiers: modifiers,
    toHitNumber: 8,
    weaponRangeOptions: [weapon({ toHitNumber: 8, toHitModifiers: modifiers })],
    ...overrides,
  });
}

describe('buildCoverShotPreviewModel', () => {
  it('shows the real partial cover penalty at the known blocker', () => {
    const model = buildCoverShotPreviewModel(partialCover());
    expect(model).toMatchObject({
      kind: 'shot',
      targetNumber: 8,
      openTargetNumber: 7,
      cover: { penalty: 1, kind: 'partial', anchor: BLOCKER, at: 'blocker' },
    });
    expect(model?.kind === 'shot' && model.terrain).toBeUndefined();
  });

  it('uses the hull-down replacement, not partial cover plus hull-down', () => {
    const modifiers = [...OPEN_MODIFIERS, HULL_DOWN];
    const model = buildCoverShotPreviewModel(
      partialCover({
        targetCoverModifier: 0,
        targetHullDown: true,
        targetHullDownModifier: 2,
        toHitModifiers: modifiers,
        toHitNumber: 9,
        weaponRangeOptions: [
          weapon({ toHitNumber: 9, toHitModifiers: modifiers }),
        ],
      }),
    );
    expect(model).toMatchObject({
      kind: 'shot',
      targetNumber: 9,
      openTargetNumber: 7,
      cover: { penalty: 2, kind: 'hull-down', anchor: TARGET, at: 'target' },
    });
  });

  it('keeps target woods apart from cover', () => {
    const modifiers = [...OPEN_MODIFIERS, LIGHT_WOODS];
    const model = buildCoverShotPreviewModel(
      combat({ toHitModifiers: modifiers }),
    );
    expect(model).toMatchObject({
      kind: 'shot',
      targetNumber: 8,
      openTargetNumber: 7,
      terrain: { penalty: 1, label: 'Woods', anchor: TARGET },
    });
    expect(model?.kind === 'shot' && model.cover).toBeUndefined();
  });

  it('anchors the penalty at the building even when intervening woods are the first LOS annotation', () => {
    const woods = {
      hex: { q: -3, r: 5 },
      kind: 'cover' as const,
      terrain: TerrainType.LightWoods,
      reason: 'Intervening woods',
    };
    expect(
      buildCoverShotPreviewModel(partialCover({ lineOfSightBlocker: woods })),
    ).toMatchObject({
      cover: { anchor: BLOCKER, at: 'blocker' },
    });
    expect(
      buildCoverShotPreviewModel(
        partialCover({ losState: 'clear', lineOfSightBlocker: undefined }),
      ),
    ).toMatchObject({
      cover: { anchor: BLOCKER, at: 'blocker' },
    });
  });

  it('anchors cover at the target when no intervening cover is known', () => {
    const model = buildCoverShotPreviewModel(
      partialCover({ targetCoverHex: undefined }),
    );
    expect(model).toMatchObject({
      kind: 'shot',
      cover: { anchor: TARGET, at: 'target' },
    });
  });

  it('drops the target number when selected weapons disagree', () => {
    const modifiers = [...OPEN_MODIFIERS, PARTIAL];
    const model = buildCoverShotPreviewModel(
      partialCover({
        weaponRangeOptions: [
          weapon({ toHitNumber: 8, toHitModifiers: modifiers }),
          weapon({ weaponId: 'lrm', toHitNumber: 10 }),
        ],
      }),
    );
    expect(model).toMatchObject({ kind: 'shot', cover: { penalty: 1 } });
    expect(model?.kind === 'shot' && model.targetNumber).toBeUndefined();
    expect(model?.kind === 'shot' && model.openTargetNumber).toBeUndefined();
  });

  it('ignores unavailable weapons when checking agreement', () => {
    const model = buildCoverShotPreviewModel(
      partialCover({
        weaponRangeOptions: [
          weapon({ toHitNumber: 8 }),
          weapon({ weaponId: 'ppc', available: false, toHitNumber: 11 }),
        ],
      }),
    );
    expect(model).toMatchObject({ targetNumber: 8, openTargetNumber: 7 });
  });

  it('shows no open comparison when the target number is capped', () => {
    const modifiers = [
      ...OPEN_MODIFIERS,
      { name: 'Range (long)', value: 6, source: 'range' },
      PARTIAL,
    ];
    const model = buildCoverShotPreviewModel(
      partialCover({
        toHitModifiers: modifiers,
        toHitNumber: 13,
        weaponRangeOptions: [weapon({ toHitNumber: 13 })],
      }),
    );
    expect(model).toMatchObject({ kind: 'shot', targetNumber: 13 });
    expect(model?.kind === 'shot' && model.openTargetNumber).toBeUndefined();
  });

  it('shows no open comparison when the modifier stack is inconsistent', () => {
    const model = buildCoverShotPreviewModel(
      partialCover({ toHitModifiers: OPEN_MODIFIERS }),
    );
    expect(model).toMatchObject({ kind: 'shot', targetNumber: 8 });
    expect(model?.kind === 'shot' && model.openTargetNumber).toBeUndefined();
  });

  it('marks a known blocker when LOS is blocked and no attack exists', () => {
    const model = buildCoverShotPreviewModel(
      combat({
        losState: 'blocked',
        attackable: false,
        toHitNumber: undefined,
        lineOfSightBlocker: {
          hex: BLOCKER,
          kind: 'terrain',
          terrain: TerrainType.HeavyWoods,
          reason: 'Heavy woods block line of sight',
        },
      }),
    );
    expect(model).toEqual({
      kind: 'blocked',
      anchor: BLOCKER,
      reason: 'Heavy woods block line of sight',
    });
  });

  it('draws nothing for blocked LOS that indirect fire can still use', () => {
    const model = buildCoverShotPreviewModel(
      combat({
        losState: 'blocked',
        attackable: false,
        indirectFireAvailable: true,
        lineOfSightBlocker: {
          hex: BLOCKER,
          kind: 'terrain',
          reason: 'Hill blocks line of sight',
        },
      }),
    );
    expect(model?.kind).not.toBe('blocked');
  });

  it('draws nothing for an unknown blocker', () => {
    expect(
      buildCoverShotPreviewModel(
        combat({ losState: 'blocked', attackable: false }),
      ),
    ).toBeNull();
  });

  it('draws nothing for hidden or last-known contacts', () => {
    for (const state of ['hidden', 'lastKnown'] as const) {
      expect(
        buildCoverShotPreviewModel(
          partialCover({
            targetVisibilityState: state,
            visibleTargetUnitIds: [],
            obscuredTargetUnitIds: ['red-1'],
          }),
        ),
      ).toBeNull();
    }
  });

  it('draws nothing without a combat projection or target', () => {
    expect(buildCoverShotPreviewModel(undefined)).toBeNull();
    expect(
      buildCoverShotPreviewModel(
        combat({ hasTarget: false, visibleTargetUnitIds: [] }),
      ),
    ).toBeNull();
  });
});

const UPRIGHT = 'rotate(-120) scale(1 1.3157894736842106)';

function lifted(hex: IHexCoordinate): { x: number; y: number } {
  const flat = hexToPixel(hex);
  return { x: flat.x + 5 + hex.q, y: flat.y - 9 - hex.r };
}

const stubProjection = {
  upright: UPRIGHT,
  center: lifted,
  screen: lifted,
} as unknown as ITabletopProjection;

function renderSvg(info: ICombatRangeHex | undefined, tabletop = false) {
  return render(
    <TabletopProjectionContext.Provider
      value={tabletop ? stubProjection : null}
    >
      <svg>
        <CoverShotPreview combat={info} />
      </svg>
    </TabletopProjectionContext.Provider>,
  );
}

function uprightAnchor(element: Element | null): { x: number; y: number } {
  const outer = element?.closest('[data-tabletop-upright="true"]');
  expect(outer).not.toBeNull();
  expect(outer?.firstElementChild?.getAttribute('transform')).toBe(UPRIGHT);
  const match = /translate\(([-\d.e]+) ([-\d.e]+)\)/.exec(
    outer?.getAttribute('transform') ?? '',
  );
  return { x: Number(match?.[1]), y: Number(match?.[2]) };
}

describe('CoverShotPreview', () => {
  it('renders nothing without a visible target', () => {
    const { container } = renderSvg(
      partialCover({
        targetVisibilityState: 'hidden',
        visibleTargetUnitIds: [],
      }),
    );
    expect(
      container.querySelector('[data-testid="cover-shot-preview"]'),
    ).toBeNull();
  });

  it('renders the honest target-number change and the cover badge', () => {
    const { getByTestId } = renderSvg(partialCover());
    const root = getByTestId('cover-shot-preview');
    expect(root).toHaveAttribute('pointer-events', 'none');
    expect(root).toHaveAttribute('aria-hidden', 'true');
    expect(getByTestId('cover-shot-preview-need')).toHaveTextContent('7+ → 8+');
    const cover = getByTestId('cover-shot-preview-cover');
    expect(cover).toHaveTextContent('+1');
    expect(cover).toHaveAttribute('data-cover-kind', 'partial');
    expect(cover).toHaveAttribute('data-shot-symbol', 'cover');
    expect(cover.querySelector('svg')).toBeInTheDocument();
    expect(cover).toHaveAttribute('data-anchor', 'blocker');
    expect(cover).toHaveAttribute('data-hex', '3,0');
  });

  it('shows only the projected number when weapons disagree', () => {
    const { getByTestId, queryByTestId } = renderSvg(
      partialCover({
        weaponRangeOptions: [
          weapon({ toHitNumber: 8 }),
          weapon({ weaponId: 'lrm', toHitNumber: 10 }),
        ],
      }),
    );
    expect(queryByTestId('cover-shot-preview-need')).toBeNull();
    expect(getByTestId('cover-shot-preview-cover')).toHaveTextContent('+1');
  });

  it('labels target woods as terrain, never as cover', () => {
    const { getByTestId, queryByTestId } = renderSvg(
      combat({ toHitModifiers: [...OPEN_MODIFIERS, LIGHT_WOODS] }),
    );
    expect(queryByTestId('cover-shot-preview-cover')).toBeNull();
    const terrain = getByTestId('cover-shot-preview-terrain');
    expect(terrain).toHaveAttribute('data-shot-symbol', 'light_woods');
    expect(terrain.querySelector('svg')).toBeInTheDocument();
    expect(terrain).toHaveTextContent(/^\+1$/);
    expect(getByTestId('cover-shot-preview-need')).toHaveTextContent('7+ → 8+');
  });

  it('marks the blocker when LOS is blocked with no attack', () => {
    const { getByTestId, queryByTestId } = renderSvg(
      combat({
        losState: 'blocked',
        attackable: false,
        lineOfSightBlocker: {
          hex: BLOCKER,
          kind: 'terrain',
          reason: 'Heavy woods block line of sight',
        },
      }),
    );
    const mark = getByTestId('cover-shot-preview-los-blocked');
    expect(mark).toHaveAttribute('data-hex', '3,0');
    expect(queryByTestId('cover-shot-preview-need')).toBeNull();
  });

  it('keeps badges upright on the lifted tabletop centre', () => {
    const { getByTestId } = renderSvg(partialCover(), true);
    expect(
      uprightAnchor(
        getByTestId('cover-shot-preview-cover').querySelector('text'),
      ),
    ).toEqual(lifted(BLOCKER));
    expect(
      uprightAnchor(
        getByTestId('cover-shot-preview-need').querySelector('text'),
      ),
    ).toEqual(lifted(TARGET));
  });

  it('uses the flat hex centre outside tabletop mode', () => {
    const { getByTestId } = renderSvg(partialCover());
    const need = getByTestId('cover-shot-preview-need');
    expect(need.closest('[data-tabletop-upright]')).toBeNull();
    const rect = need.querySelector('rect')!;
    const width = Number(rect.getAttribute('width'));
    expect(Number(rect.getAttribute('x')) + width / 2).toBeCloseTo(
      hexToPixel(TARGET).x,
    );
  });
});

it('keeps the roll and terrain in separate gaps when the map key leaves no room for both in one row', () => {
  const { x, y } = lifted(TARGET);
  const occupied = [{ x: x - 10, y: y - 10, width: 20, height: 20 }];
  const viewport = { x: x - 40, y: y - 55, width: 80, height: 110 };
  const { getByTestId } = render(
    <TabletopProjectionContext.Provider value={stubProjection}>
      <TabletopFootprintsContext.Provider value={{ occupied, viewport }}>
        <svg>
          <CoverShotPreview
            combat={combat({
              toHitModifiers: [...OPEN_MODIFIERS, LIGHT_WOODS],
            })}
          />
        </svg>
      </TabletopFootprintsContext.Provider>
    </TabletopProjectionContext.Provider>,
  );
  const roll = getByTestId('cover-shot-preview-need');
  const terrain = getByTestId('cover-shot-preview-terrain');
  expect(roll).toHaveTextContent('7+ → 8+');
  expect(terrain).toHaveTextContent('+1');
  const top = (el: Element) =>
    Number(el.querySelector('rect')!.getAttribute('y'));
  expect(Math.abs(top(roll) - top(terrain))).toBeGreaterThanOrEqual(18);
});

it('slides the roll into a narrow gap between the portrait controls and a second unit', () => {
  const { x, y } = lifted(TARGET);
  const occupied = [
    { x: x - 200, y: y - 120, width: 400, height: 73 },
    { x: x - 200, y: y - 22, width: 400, height: 142 },
    { x: x - 33, y: y - 60, width: 200, height: 70 },
  ];
  const viewport = { x: x - 120, y: y - 140, width: 240, height: 280 };
  const { getByTestId } = render(
    <TabletopProjectionContext.Provider value={stubProjection}>
      <TabletopFootprintsContext.Provider value={{ occupied, viewport }}>
        <svg>
          <CoverShotPreview
            combat={partialCover({ targetCoverHex: BLOCKER })}
          />
        </svg>
      </TabletopFootprintsContext.Provider>
    </TabletopProjectionContext.Provider>,
  );
  const roll = getByTestId('cover-shot-preview-need');
  const rect = roll.querySelector('rect')!;
  expect(
    Number(rect.getAttribute('x')) + Number(rect.getAttribute('width')),
  ).toBeLessThan(-33);
  expect(Number(rect.getAttribute('y'))).toBeGreaterThan(-47);
  expect(Number(rect.getAttribute('y')) + 18).toBeLessThan(-22);
});

it('keeps the full cover glyph and penalty in a 39px gap between the shot header and a unit', () => {
  const { x, y } = lifted(BLOCKER);
  // In short landscape the focused target and header flank the cover hex.
  const occupied = [
    { x: x - 105, y: y - 90, width: 75, height: 180 },
    { x: x + 9, y: y - 90, width: 110, height: 180 },
    { x: x - 11, y: y - 11, width: 22, height: 22 },
  ];
  const viewport = { x: x - 160, y: y - 140, width: 320, height: 280 };
  const { getByTestId } = render(
    <TabletopProjectionContext.Provider value={stubProjection}>
      <TabletopFootprintsContext.Provider value={{ occupied, viewport }}>
        <svg>
          <CoverShotPreview combat={partialCover()} />
        </svg>
      </TabletopFootprintsContext.Provider>
    </TabletopProjectionContext.Provider>,
  );
  const chip = getByTestId('cover-shot-preview-cover');
  expect(chip).toHaveTextContent('+1');
  expect(chip.querySelector('svg')).toBeInTheDocument();
  expect(chip.parentElement?.querySelector('line')).toBeInTheDocument();
  const rect = chip.querySelector('rect')!;
  const left = Number(rect.getAttribute('x'));
  expect(left).toBeGreaterThan(-30);
  expect(left + Number(rect.getAttribute('width'))).toBeLessThan(9);
});

it('keeps the focused roll beside its Mech instead of lifting it over an entire enemy formation', () => {
  const { x, y } = lifted(TARGET);
  const occupied = [
    { x: x - 11, y: y - 12, width: 22, height: 21 },
    { x: x - 12, y: y + 14, width: 24, height: 16 },
    { x: x - 9, y: y - 41, width: 18, height: 20 },
    { x: x - 10, y: y - 60, width: 20, height: 19 },
  ];
  const { getByTestId } = render(
    <TabletopProjectionContext.Provider value={stubProjection}>
      <TabletopFootprintsContext.Provider value={{ occupied, viewport: null }}>
        <svg>
          <CoverShotPreview combat={combat()} />
        </svg>
      </TabletopFootprintsContext.Provider>
    </TabletopProjectionContext.Provider>,
  );
  const chip = getByTestId('cover-shot-preview-need');
  const reading = chip.querySelector('text')!;
  expect(Math.abs(Number(reading.getAttribute('y')))).toBeLessThan(20);
  expect(Math.abs(Number(reading.getAttribute('x')))).toBeGreaterThan(22);
  expect(chip.parentElement?.querySelector('line')).toBeInTheDocument();
});

it('keeps the cover price clear of a visible neighbour without responding to a hidden unit', () => {
  const projection = createTabletopProjection([TARGET, BLOCKER], new Map(), 0);
  const current = partialCover();
  const surface = {
    panel: null,
    shooting: {
      choices: new Map([
        ['red-1', { combat: current, option: current.weaponRangeOptions[0] }],
      ]),
    },
    aim: { intent: { focusedTargetId: 'red-1' } },
    canFocus: () => false,
  } as unknown as IBattleSurface;
  const unit = {
    unitId: 'red-1',
    name: 'Thunderbolt',
    position: TARGET,
    unitType: TokenUnitType.Mech,
    side: GameSide.Opponent,
    facing: Facing.South,
    fogStatus: 'visible',
  } as IUnitToken;
  const board = (fogStatus?: 'visible' | 'lastKnown' | 'hidden') => {
    const tokens = [unit];
    if (fogStatus)
      tokens.push({
        ...unit,
        unitId: 'red-2',
        name: 'Awesome',
        position: BLOCKER,
        fogStatus,
      });
    return (
      <BattleSurface.Provider value={surface}>
        <TabletopProjectionContext.Provider value={projection}>
          <svg>
            <MapHeadingPlates tokens={tokens} moving={new Map()}>
              <BattleShotMarkers tokens={tokens} mapId="board" />
            </MapHeadingPlates>
          </svg>
        </TabletopProjectionContext.Provider>
      </BattleSurface.Provider>
    );
  };
  const { getByTestId, rerender } = render(board());
  const center = () => {
    const cover = getByTestId('cover-shot-preview-cover');
    expect(cover).toHaveAttribute('data-hex', '3,0');
    const rect = cover.querySelector('rect')!;
    return [
      Number(rect.getAttribute('x')) + Number(rect.getAttribute('width')) / 2,
      Number(rect.getAttribute('y')) + Number(rect.getAttribute('height')) / 2,
    ];
  };
  const original = center();
  expect(original).toEqual([0, 0]);
  rerender(board('visible'));
  const [x, y] = center();
  expect(Math.abs(x) > 12 || Math.abs(y) > 9).toBe(true);
  rerender(board('lastKnown'));
  expect(center()).toEqual(original);
  rerender(board('hidden'));
  expect(center()).toEqual(original);
});

it('keeps every assigned number on the zoomed desktop map when the roll fills the gap below', () => {
  const scale = 1.4;
  const viewport = { x: 0, y: 0, width: 1440, height: 900 };
  // Adjacent Awesome and Thunderbolt. Their heading darts extend beyond
  // the 40px sights, and the focused target has its roll just below it.
  const occupied = [
    { x: 210, y: 172, width: 96, height: 99 },
    { x: 296, y: 215, width: 92, height: 93 },
    { x: 205, y: 144, width: 106, height: 24 },
  ];
  const screen = (hex: IHexCoordinate) =>
    hex.q === TARGET.q
      ? { x: 342 / scale, y: 275 / scale }
      : { x: 258 / scale, y: 238 / scale };
  const projection = { ...stubProjection, screen, center: screen };
  const splitTargets = [
    { id: 'awesome', position: BLOCKER, number: 1 },
    { id: 'thunderbolt', position: TARGET, number: 2 },
  ];
  const { container, getByTestId } = render(
    <TabletopScaleContext.Provider value={scale}>
      <TabletopProjectionContext.Provider value={projection}>
        <TabletopFootprintsContext.Provider value={{ occupied, viewport }}>
          <svg>
            <CoverShotPreview
              combat={partialCover({ targetCoverHex: undefined })}
              splitTargets={splitTargets}
            />
          </svg>
        </TabletopFootprintsContext.Provider>
      </TabletopProjectionContext.Provider>
    </TabletopScaleContext.Provider>,
  );
  expect(getByTestId('cover-shot-preview-need')).toBeVisible();
  expect(getByTestId('cover-shot-preview-cover')).toBeVisible();
  for (const { id, number } of splitTargets) {
    const digit = container.querySelector(`[data-split-target="${id}"]`)!;
    expect(digit).toHaveTextContent(String(number));
    expect(digit).toBeVisible();
    const dx = Number(digit.getAttribute('x'));
    const dy = Number(digit.getAttribute('y'));
    expect(Math.hypot(dx, dy)).toBeLessThanOrEqual(60);
    if (id === 'thunderbolt') expect(dx).toBeGreaterThan(51);
  }
});

it.each([43, 277])(
  'keeps both split numbers beside adjacent units and clear of the roll at x=%i on a 320px board',
  (x) => {
    const scale = 0.3;
    const screen = (hex: IHexCoordinate) => ({
      x: x / scale,
      y: (hex.q === TARGET.q ? 304 : 288) / scale,
    });
    const projection = { ...stubProjection, screen, center: screen };
    const occupied = [
      // The facing arrow, two models and the next row rule out a vertical roll.
      { x: x - 10, y: 275, width: 20, height: 37 },
      { x: 0, y: 235, width: 320, height: 38 },
      { x: 0, y: 317, width: 320, height: 40 },
    ];
    const current = combat({
      toHitModifiers: [...OPEN_MODIFIERS, LIGHT_WOODS],
    });
    const surface = {
      panel: null,
      shooting: {
        choices: new Map([['red-1', { combat: current }]]),
        targetNumbers: new Map([
          ['red-1', 1],
          ['red-2', 2],
        ]),
      },
      aim: { intent: { focusedTargetId: 'red-1' } },
    } as unknown as IBattleSurface;
    const tokens = [TARGET, BLOCKER].map((position, i) => ({
      unitId: 'red-' + (i + 1),
      position,
      fogStatus: 'visible',
    })) as IUnitToken[];
    const viewport = { x: 0, y: 0, width: 320, height: 568 };
    const { container, getByTestId } = render(
      <BattleSurface.Provider value={surface}>
        <TabletopScaleContext.Provider value={scale}>
          <TabletopProjectionContext.Provider value={projection}>
            <TabletopFootprintsContext.Provider value={{ occupied, viewport }}>
              <svg>
                <BattleShotMarkers tokens={tokens} mapId="board" />
              </svg>
            </TabletopFootprintsContext.Provider>
          </TabletopProjectionContext.Provider>
        </TabletopScaleContext.Provider>
      </BattleSurface.Provider>,
    );
    const roll = getByTestId('cover-shot-preview-need').querySelector('rect')!;
    const rollX = Number(roll.getAttribute('x'));
    const side = x < 160 ? 1 : -1;
    expect(rollX * side).toBeGreaterThan(0);
    const digits = container.querySelectorAll('[data-split-target]');
    expect(digits).toHaveLength(2);
    for (const digit of digits) {
      // Relative to each upright hex anchor, beyond the 12px reticle and
      // on the opposite side from the roll. Keep both near their own units.
      const dx = Number(digit.getAttribute('x'));
      expect(dx * -side).toBeGreaterThanOrEqual(17);
      expect(Math.abs(dx)).toBeLessThanOrEqual(24);
      expect(Math.abs(Number(digit.getAttribute('y')))).toBeLessThanOrEqual(4);
    }
  },
);

it('rings visible eligible targets only until focus', () => {
  const current = partialCover();
  const option = current.weaponRangeOptions[0];
  const choices = new Map([['red-1', { combat: current, option }]]);
  const tokens = [{ unitId: 'red-1', position: TARGET, fogStatus: 'visible' }];
  const board = (focused: boolean, visibility = 'visible') => {
    const visible = tokens.map((t) => ({ ...t, fogStatus: visibility }));
    const surface = {
      panel: null,
      shooting: {
        choices,
        reach: new Map([
          [option.weaponId, new Map([['red-1', { chance: 42 }]])],
        ]),
        targets: tokens,
        weaponId: option.weaponId,
      },
      aim: focused
        ? { intent: { focusedTargetId: 'red-1' }, combat: combat() }
        : undefined,
    } as unknown as IBattleSurface;
    return (
      <BattleSurface.Provider value={surface}>
        <svg>
          <BattleShotMarkers tokens={visible as IUnitToken[]} mapId="board" />
        </svg>
      </BattleSurface.Provider>
    );
  };
  const { queryByTestId, getByTestId, rerender } = render(board(false));
  const odds = () => queryByTestId('eligible-target-red-1');
  expect(odds()?.querySelector('circle')).toHaveAttribute(
    'stroke-dasharray',
    '4 4',
  );
  expect(odds()).toHaveTextContent(/^$/);
  expect(odds()?.closest('[pointer-events="none"]')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  expect(queryByTestId('cover-shot-preview')).toBeNull();
  for (const fog of ['hidden', 'lastKnown']) {
    rerender(board(false, fog));
    expect(odds()).toBeNull();
  }
  rerender(board(true));
  expect(odds()).toBeNull();
  expect(getByTestId('cover-shot-preview-need')).toHaveAttribute(
    'data-target-number',
    '8',
  );
  expect(getByTestId('cover-shot-preview-cover')).toHaveAttribute(
    'data-hex',
    '3,0',
  );
  expect(getByTestId('compact-target-reticle')).toHaveAttribute(
    'data-hex',
    '4,0',
  );
  rerender(board(true, 'lastKnown'));
  expect(queryByTestId('compact-target-reticle')).toBeNull();
  expect(queryByTestId('cover-shot-preview')).toBeNull();
});
