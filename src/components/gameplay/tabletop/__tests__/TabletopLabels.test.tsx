import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IHexTerrain, IMechToken, IUnitToken } from '@/types/gameplay';

import {
  createTabletopProjection,
  projectTabletopVertex,
  tabletopHeadingDegrees,
} from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { WeightClass } from '@/types/enums/WeightClass';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

import {
  BattleSurface,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import { DamageFloater } from '../../DamageFloater';
import {
  MechPartGroup,
  MechPartMaterial,
  scaleMechParts,
  type IMechPart,
} from '../mechKit';
import { measureMechModelBounds } from '../mechMesh';
import { labelledTokens, TabletopLabels } from '../TabletopLabels';
import {
  headingArrowPoints,
  tabletopSideColor,
} from '../TabletopLabels.headingTag';
import { tabletopLabelModelBounds } from '../TabletopLabels.modelBounds';
import { TabletopMech } from '../TabletopMech';
import { tabletopMiniature } from '../tabletopMiniature';
import { TagFeedbackProvider } from '../TagFeedback';

const hexes = [
  { q: 0, r: 0 },
  { q: 1, r: 0 },
  { q: 0, r: 1 },
  { q: 3, r: 0 },
  { q: 4, r: 0 },
];

/** A torso over feet, with a gun reaching past the plinth so that heading and
 * torso twist both change the outline. */
const FIGURE: readonly IMechPart[] = (
  [
    ['foot', MechPartGroup.Lower, [0, 0, 1.5], [14, 9, 3]],
    ['torso', MechPartGroup.Upper, [0, 0, 26], [17, 12, 24]],
    ['gun', MechPartGroup.Upper, [12, 20, 30], [4, 30, 4]],
  ] as const
).map(([id, group, center, size]) => ({
  id,
  material: MechPartMaterial.Armor,
  group,
  center,
  size,
  bevel: 1,
}));

function mech(overrides: Partial<IMechToken>): IUnitToken {
  return {
    unitType: TokenUnitType.Mech,
    unitId: 'u',
    name: 'Wasp WSP-1A',
    designation: 'WSP-1A',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    ...overrides,
  };
}

function renderLabels(
  tokens: readonly IUnitToken[],
  rotationStep = 0,
  scale = 1,
) {
  const projection = createTabletopProjection(
    hexes,
    new Map(),
    rotationStep as 0,
  );
  return render(
    <svg>
      <TabletopLabels tokens={tokens} projection={projection} scale={scale} />
    </svg>,
  );
}

describe('TabletopLabels', () => {
  it.each([false, true])(
    'shows a reading once when a plate cannot fit (obstructed: %s)',
    (obstructed) => {
      const projection = createTabletopProjection(hexes, new Map(), 0);
      const anchor = projection.screen({ q: 0, r: 0 });
      const small = {
        x: anchor.x - 30,
        y: anchor.y - 100,
        width: 60,
        height: 200,
      };
      const view = (crowded: boolean) => (
        <svg>
          <TagFeedbackProvider enabled>
            <TabletopLabels
              tokens={[mech({})]}
              projection={projection}
              scale={1}
              visibleRect={crowded ? small : null}
              overlayKeepouts={crowded && obstructed ? [small] : []}
              renderUnderlay={() => (
                <DamageFloater
                  unitId="u"
                  entries={[{ id: 'hit', amount: 8 }]}
                  shutdown
                />
              )}
            />
          </TagFeedbackProvider>
        </svg>
      );
      const { rerender } = render(view(true));
      if (obstructed) expect(screen.queryByTestId('tabletop-label')).toBeNull();
      else
        expect(screen.getByTestId('tabletop-label')).toHaveAttribute(
          'data-detail',
          'arrow',
        );
      expect(screen.getByTestId('loose-feedback')).toContainElement(
        screen.getByTestId('damage-floater-entry'),
      );
      rerender(view(false));
      expect(screen.queryByTestId('loose-feedback')).toBeNull();
      expect(screen.getByTestId('tabletop-label')).toContainElement(
        screen.getByTestId('damage-floater-entry'),
      );
    },
  );
  it('keeps an unrelated name in place while another piece takes a hit', () => {
    const projection = createTabletopProjection(hexes, new Map(), 0);
    const other = mech({ unitId: 'other', position: { q: 4, r: 0 } });
    const at = projection.screen(other.position);
    const view = (damage: boolean) => (
      <svg>
        <TagFeedbackProvider enabled>
          <TabletopLabels
            tokens={[mech({}), other]}
            projection={projection}
            scale={1}
            overlayKeepouts={[
              { x: at.x - 125, y: at.y - 125, width: 250, height: 250 },
            ]}
            renderUnderlay={() => (
              <DamageFloater
                unitId="u"
                entries={damage ? [{ id: 'hit', amount: 8 }] : []}
              />
            )}
          />
        </TagFeedbackProvider>
      </svg>
    );
    const { rerender, container } = render(view(false));
    const slot = () =>
      container
        .querySelector('[data-unit-id="other"]')
        ?.getAttribute('data-slot');
    const before = slot();
    expect(before).toBe('above');
    rerender(view(true));
    expect(screen.getByTestId('damage-floater-entry')).toBeInTheDocument();
    expect(slot()).toEqual(before);
  });

  it('counts only marked, visible map tokens for order numbers under fog', () => {
    const visible = mech({ fogStatus: 'visible' });
    const unmarked = mech({ unitId: 'other' });
    const tokens = [
      unmarked,
      visible,
      mech({ unitId: 'old', fogStatus: 'lastKnown' }),
    ];
    expect(labelledTokens(tokens, true)).toEqual([visible]);
    expect(labelledTokens(tokens, false)).toEqual([unmarked, visible]);
  });

  describe('prone units', () => {
    const lying = (id: string, q: number) =>
      mech({
        unitId: id,
        name: 'Griffin GRF-1N',
        isProne: true,
        position: { q, r: 0 },
      });
    const label = (id: string) =>
      screen
        .getAllByTestId('tabletop-label')
        .find((tag) => tag.getAttribute('data-unit-id') === id)!;

    it('says it in the name label of the unit, also far out', () => {
      renderLabels([lying('g', 0), mech({ position: { q: 3, r: 0 } })], 0, 0.5);
      expect(label('g')).toHaveTextContent(/Prone$/);
      expect(label('u')).not.toHaveTextContent('Prone');
      expect(screen.queryByTestId('unit-prone-tag-g')).toBeNull();
    });

    it('gives the word its room on the plate', () => {
      const plate = (id: string) =>
        Number(label(id).querySelector('rect')!.getAttribute('width'));
      renderLabels([
        lying('g', 0),
        { ...lying('s', 3), isProne: false } as IUnitToken,
      ]);
      const [prone, standing] = ['g', 's'].map((id) => label(id).textContent!);
      expect(prone).toContain(' Prone');
      expect(standing).not.toContain('Prone');
      // Six more letters, each at least a third of the text's height wide.
      expect(plate('g') - plate('s')).toBeGreaterThan(6 * 4);
    });

    // The aim takes the name label away and shows the name at the top edge.
    const aimAt = (id: string, tokens: readonly IUnitToken[]) => {
      const aim = { intent: { focusedTargetId: id } };
      const canFocus = () => false;
      const surface = {
        shooting: true,
        aim,
        canFocus,
      } as unknown as IBattleSurface;
      const projection = createTabletopProjection(hexes, new Map(), 0);
      render(
        <BattleSurface.Provider value={surface}>
          <svg>
            <TabletopLabels tokens={tokens} projection={projection} scale={1} />
          </svg>
        </BattleSurface.Provider>,
      );
      return screen.queryByTestId(`unit-prone-tag-${id}`);
    };

    it('stands over the unit itself while its name label is away', () => {
      expect(aimAt('g', [lying('g', 0)])).toHaveTextContent('Prone');
    });

    it('stays away rather than lie on another unit', () => {
      const behind = mech({ position: { q: 0, r: 0 } });
      const g = { ...lying('g', 0), position: { q: 0, r: 1 } } as IUnitToken;
      expect(aimAt('g', [g, behind])).toBeNull();
    });

    it('says nothing of a wreck', () => {
      renderLabels([{ ...lying('g', 0), isDestroyed: true } as IUnitToken]);
      expect(screen.queryByText(/Prone/)).toBeNull();
    });
  });
  describe('chosen target marker', () => {
    const renderTargeted = (
      tokens: readonly IUnitToken[],
      targetUnitId: string | null,
    ) =>
      render(
        <svg>
          <TabletopLabels
            tokens={tokens}
            projection={createTabletopProjection(hexes, new Map(), 0)}
            scale={1}
            targetUnitId={targetUnitId}
          />
        </svg>,
      );
    const enemy = (unitId: string, name: string, q: number) =>
      mech({
        unitId,
        name,
        side: GameSide.Opponent,
        isValidTarget: true,
        position: { q, r: 0 },
      });

    it('marks only the chosen target among valid targets, accessibly', () => {
      const { container } = renderTargeted(
        [
          mech({ unitId: 'w', name: 'Wolverine WVR-6R' }),
          enemy('wasp', 'Wasp WSP-1A', 3),
          enemy('sting', 'Stinger STG-3R', 4),
        ],
        'sting',
      );
      const markers = screen.getAllByTestId('tabletop-label-target-marker');
      expect(markers).toHaveLength(1);
      const tag = markers[0].closest('[data-testid="tabletop-label"]');
      expect(tag?.getAttribute('data-unit-id')).toBe('sting');
      expect(tag?.getAttribute('data-chosen-target')).toBe('true');
      expect(
        screen.getByTestId('tabletop-label-target-caption').textContent,
      ).toBe('Target');
      expect(
        screen.getByRole('img', {
          name: /^Stinger STG-3R, opposing, facing north, chosen target$/,
        }),
      ).toBeTruthy();
      expect(
        screen.getByRole('img', {
          name: /^Wasp WSP-1A, opposing, facing north$/,
        }),
      ).toBeTruthy();
      expect(
        container.querySelectorAll('[data-chosen-target="true"]'),
      ).toHaveLength(1);
      expect(markers[0].getAttribute('pointer-events')).toBe('none');
      // Heading well and name still drawn on the marked tag.
      expect(
        tag?.querySelector('[data-testid="tabletop-heading-arrow"]'),
      ).not.toBeNull();
      expect(tag?.textContent).toContain('Stinger');
    });

    it('never marks hidden, last-known, mounted, destroyed or absent targets', () => {
      const cases: readonly IUnitToken[] = [
        mech({ unitId: 't', side: GameSide.Opponent, fogStatus: 'hidden' }),
        mech({
          unitId: 't',
          side: GameSide.Opponent,
          fogStatus: 'lastKnown',
          lastKnownPosition: { q: 1, r: 0 },
        }),
        mech({ unitId: 't', side: GameSide.Opponent, isDestroyed: true }),
        {
          ...mech({ unitId: 't', side: GameSide.Opponent }),
          unitType: TokenUnitType.BattleArmor,
          mountedOn: 'carrier',
        } as unknown as IUnitToken,
      ];
      for (const token of cases) {
        const { container, unmount } = renderTargeted([token], 't');
        expect(
          container.querySelector(
            '[data-testid="tabletop-label-target-marker"]',
          ),
        ).toBeNull();
        expect(container.innerHTML).not.toMatch(/chosen target/);
        unmount();
      }
      const { container } = renderTargeted(
        [enemy('x', 'Wasp WSP-1A', 3)],
        null,
      );
      expect(
        container.querySelector('[data-testid="tabletop-label-target-marker"]'),
      ).toBeNull();
    });

    it('keeps the tag plate geometry and slot unchanged', () => {
      const plate = (target: string | null) => {
        const { container, unmount } = renderTargeted(
          [enemy('sting', 'Stinger STG-3R', 4)],
          target,
        );
        const tag = container.querySelector('[data-testid="tabletop-label"]');
        const rect = Array.from(tag?.querySelectorAll('rect') ?? []).find(
          (r) => !r.closest('[data-testid="tabletop-label-target-marker"]'),
        );
        const out = {
          slot: tag?.getAttribute('data-slot'),
          detail: tag?.getAttribute('data-detail'),
          width: rect?.getAttribute('width'),
          height: rect?.getAttribute('height'),
          move: tag?.querySelector('g')?.getAttribute('transform'),
        };
        unmount();
        return out;
      };
      expect(plate('sting')).toEqual(plate(null));
    });
  });

  it('draws nothing at all for hidden or last-known contacts', () => {
    const { container } = renderLabels([
      mech({ unitId: 'h', name: 'Secret SCR-1', fogStatus: 'hidden' }),
      mech({
        unitId: 'l',
        name: 'Ghost GST-2',
        fogStatus: 'lastKnown',
        lastKnownPosition: { q: 1, r: 0 },
      }),
    ]);
    expect(
      container.querySelector('[data-testid="tabletop-label"]'),
    ).toBeNull();
    expect(container.textContent).not.toMatch(/Secret|Ghost/);
    expect(container.innerHTML).not.toMatch(/Secret|Ghost|facing/);
  });

  it('names same-design units uniquely and keeps tags non-interactive', () => {
    const { container } = renderLabels([
      mech({ unitId: 'b', position: { q: 1, r: 0 } }),
      mech({ unitId: 'a' }),
      mech({
        unitId: 's',
        name: 'Stinger STG-3R',
        side: GameSide.Opponent,
        position: { q: 4, r: 0 },
      }),
    ]);
    expect(
      screen.getByRole('img', {
        name: /^Wasp WSP-1A 1, allied, facing north$/,
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('img', { name: /^Wasp WSP-1A 2, allied/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole('img', { name: /^Stinger STG-3R, opposing/ }),
    ).toBeTruthy();
    expect(container.textContent).toContain('Wasp 1');
    expect(container.textContent).toContain('Wasp 2');
    expect(container.textContent).toContain('Stinger');
    expect(
      container.querySelector('[data-testid="tabletop-label-side-opposing"]'),
    ).not.toBeNull();
    const root = screen.getByTestId('tabletop-labels');
    expect(root.getAttribute('pointer-events')).toBe('none');
    for (const text of Array.from(container.querySelectorAll('text'))) {
      expect(Number(text.getAttribute('font-size'))).toBeGreaterThanOrEqual(11);
    }
  });

  it('marks and speaks the unit the computer plays, and no other', () => {
    const { container } = renderLabels([
      mech({ unitId: 'own' }),
      mech({
        unitId: 'ally',
        name: 'Griffin GRF-1N',
        playedBy: 'computer',
        position: { q: 4, r: 0 },
      }),
    ]);
    expect(
      screen.getByRole('img', {
        name: /^Griffin GRF-1N, allied, played by the computer, facing north$/,
      }),
    ).toHaveTextContent('Griffin (AI)');
    expect(
      screen.getByRole('img', { name: /^Wasp WSP-1A, allied, facing north$/ }),
    ).toBeTruthy();
    expect(container.textContent?.match(/\(AI\)/g)).toHaveLength(1);
  });

  const renderFromSeat = (viewerSide: GameSide | null) =>
    render(
      <svg>
        <TabletopLabels
          tokens={[
            mech({ unitId: 'host', name: 'Wasp WSP-1A' }),
            mech({
              unitId: 'guest',
              name: 'Stinger STG-3R',
              side: GameSide.Opponent,
              position: { q: 4, r: 0 },
            }),
          ]}
          projection={createTabletopProjection(hexes, new Map(), 0)}
          scale={1}
          viewerSide={viewerSide}
        />
      </svg>,
    );

  it('gives Alpha the third seat square but keeps the Alpha initial', () => {
    renderFromSeat(GameSide.Third);
    const glyph = screen.getByTestId('tabletop-label-side-other');
    expect(glyph).toHaveTextContent(/^A$/);
    expect(glyph).toHaveAttribute('data-side', GameSide.Player);
    expect(glyph.querySelector('rect')).toHaveAttribute('fill', '#a855f7');
  });

  it('names both sides neutrally for a spectator', () => {
    renderFromSeat(null);
    expect(
      screen.getByRole('img', { name: /^Wasp WSP-1A, Player, facing north$/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('img', {
        name: /^Stinger STG-3R, Opponent, facing north$/,
      }),
    ).toBeInTheDocument();
  });

  it('matches spoken sides, colours and shapes for the guest', () => {
    const { container } = renderFromSeat(GameSide.Opponent);
    expect(
      screen.getByRole('img', {
        name: /^Stinger STG-3R, allied, facing north$/,
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('img', {
        name: /^Wasp WSP-1A, opposing, facing north$/,
      }),
    ).toBeTruthy();
    const tagHtml = (unitId: string) =>
      container.querySelector(
        `[data-testid="tabletop-label"][data-unit-id="${unitId}"]`,
      )?.innerHTML ?? '';
    const playerColour = tabletopSideColor(GameSide.Player);
    const opponentColour = tabletopSideColor(GameSide.Opponent);
    expect(tagHtml('host')).toContain(opponentColour);
    expect(tagHtml('host')).not.toContain(playerColour);
    expect(tagHtml('host')).toContain('tabletop-label-side-opposing');
    expect(tagHtml('guest')).toContain(playerColour);
    expect(tagHtml('guest')).not.toContain(opponentColour);
    expect(tagHtml('guest')).toContain('tabletop-label-side-allied');
  });

  it('rotates the arrow with camera and unit facing via the projection owner', () => {
    renderLabels([mech({ unitId: 'a', facing: Facing.Southeast })], 2);
    const arrow = screen.getByTestId('tabletop-heading-arrow');
    const expected = tabletopHeadingDegrees(Facing.Southeast, 2);
    expect(arrow.getAttribute('transform')).toBe(`rotate(${expected})`);
  });

  it('counter-scales tags to fixed CSS pixels', () => {
    const { container } = renderLabels([mech({ unitId: 'a' })], 0, 2);
    expect(container.innerHTML).toContain('scale(0.5)');
  });

  it('hides the plate of a wreck while a unit stands on its hex', () => {
    renderLabels([
      mech({ unitId: 'wreck', isDestroyed: true }),
      mech({ unitId: 'up' }),
    ]);
    expect(screen.queryByRole('img', { name: /destroyed$/ })).toBeNull();
    expect(screen.getAllByRole('img')).toHaveLength(1);
  });

  it('shows no live heading on a wreck', () => {
    renderLabels([mech({ unitId: 'a', isDestroyed: true })]);
    expect(screen.queryByTestId('tabletop-heading-arrow')).toBeNull();
    expect(screen.getByTestId('tabletop-heading-wreck')).toBeTruthy();
    expect(screen.getByRole('img', { name: /destroyed$/ })).toBeTruthy();
  });

  it('keeps the arrow at least 10×10 CSS px in the smallest well', () => {
    const points = headingArrowPoints(14)
      .split(' ')
      .map((pair) => pair.split(',').map(Number));
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThanOrEqual(10);
  });
  it('draws a long-shafted, broad-pointed arrow, not a chevron', () => {
    const size = 14;
    const pts = headingArrowPoints(size)
      .split(' ')
      .map((pair) => pair.split(',').map(Number));
    expect(pts.length).toBeGreaterThanOrEqual(7);
    const ys = pts.map(([, y]) => y);
    const tail = Math.max(...ys);
    const head = Math.max(...pts.map(([x]) => Math.abs(x)));
    const shaft = Math.max(
      ...pts.filter(([, y]) => y === tail).map(([x]) => Math.abs(x)),
    );
    // Broad point at least 2.5x the shaft, shaft reaching well behind centre.
    expect(head).toBeGreaterThanOrEqual(shaft * 2.5);
    expect(tail).toBeGreaterThanOrEqual(size * 0.3);
    // The arrow fits inside the well ring.
    for (const [x, y] of pts) {
      expect(Math.hypot(x, y)).toBeLessThanOrEqual(size / 2 - 1.5);
    }
  });

  describe('clearance over the real miniature silhouettes', () => {
    const MINIS: ReadonlyArray<[string, WeightClass]> = [
      ['Wasp WSP-1A', WeightClass.LIGHT],
      ['Stinger STG-3R', WeightClass.LIGHT],
      ['Wolverine WVR-6R', WeightClass.MEDIUM],
      ['Catapult CPLT-C1', WeightClass.HEAVY],
      ['Longbow LGB-0W', WeightClass.ASSAULT],
      ['Atlas AS7-D', WeightClass.ASSAULT],
    ];

    /** Screen-aligned outline bounds of the drawn model, incl. keyline. */
    function silhouette(
      name: string,
      weightClass: WeightClass,
      rotationStep: number,
      facing: Facing,
    ) {
      const projection = createTabletopProjection(
        hexes,
        new Map(),
        rotationStep as 0,
      );
      const { container, unmount } = render(
        <svg>
          <TabletopMech
            token={
              mech({ unitId: 'm', name, weightClass, facing }) as IMechToken
            }
            projection={projection}
            destroyed={false}
          />
        </svg>,
      );
      const d = container
        .querySelector('[data-testid="tabletop-mech-model"] path')!
        .getAttribute('d')!;
      unmount();
      const nums = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
      const ys = nums.filter((_, i) => i % 2 === 1);
      return { top: Math.min(...ys) - 1.1 };
    }

    /** Plate (or chip) rect of the single tag, CSS px around the anchor. */
    function tagRect(container: HTMLElement) {
      const tag = container.querySelector('[data-testid="tabletop-label"]')!;
      const move = tag.querySelector('g[transform^="translate"]')!;
      const [x, y] = move
        .getAttribute('transform')!
        .match(/-?\d+(?:\.\d+)?/g)!
        .map(Number);
      const rect = move.querySelector('rect');
      const height = rect
        ? Number(rect.getAttribute('height'))
        : Number(tag.getAttribute('data-well-size'));
      return { x, y, height };
    }

    it('reserves the entire outline of a fitted miniature through all six headings and independent torso turns', () => {
      for (const [name, weightClass] of MINIS) {
        const token = mech({ name, weightClass }) as IMechToken;
        const descriptor = tabletopMiniature(token);
        const parts = scaleMechParts(FIGURE, descriptor.scale);
        const box = tabletopLabelModelBounds(token, 0, parts);
        for (let headingSteps = 0; headingSteps < 6; headingSteps++) {
          for (let twistSteps = -2; twistSteps <= 3; twistSteps++) {
            const bounds = measureMechModelBounds(
              parts,
              { headingSteps, twistSteps, posture: descriptor.posture },
              projectTabletopVertex,
            );
            expect(box.top).toBeLessThanOrEqual(bounds.minY - 1);
            expect(box.bottom).toBeGreaterThanOrEqual(bounds.maxY + 1);
            expect(box.halfWidth).toBeGreaterThanOrEqual(
              Math.max(-bounds.minX, bounds.maxX) + 1,
            );
          }
        }
      }
    });

    it('uses compact tactical-base headroom when no artist miniature is loaded', () => {
      const tallest = (name: string, weight: WeightClass) =>
        Math.max(
          ...Array.from(
            { length: 6 },
            (_, step) => -silhouette(name, weight, step, Facing.North).top,
          ),
        );
      const light = tallest('Wasp WSP-1A', WeightClass.LIGHT);
      const assault = tallest('Atlas AS7-D', WeightClass.ASSAULT);
      expect(assault).toBeGreaterThan(light);
      expect(assault).toBeLessThan(30);
    });

    it.each(MINIS)(
      '%s: the plate clears the tactical marker cleanly at every heading',
      (name, weightClass) => {
        for (const scale of [1, 2]) {
          let tightest = Infinity;
          for (let step = 0; step < 6; step += 1) {
            for (const facing of [Facing.North, Facing.Southeast]) {
              const marker = silhouette(name, weightClass, step, facing);
              const { container, unmount } = renderLabels(
                [mech({ unitId: 'm', name, weightClass, facing })],
                step,
                scale,
              );
              const rect = tagRect(container);
              unmount();
              const gap = marker.top * scale - (rect.y + rect.height);
              expect(gap).toBeGreaterThanOrEqual(4);
              tightest = Math.min(tightest, gap);
            }
          }
          expect(tightest).toBeLessThanOrEqual(24);
        }
      },
    );

    it('keeps every plate off adjacent and cliff-top minis at all 6 camera steps', () => {
      const ring = [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
        { q: 1, r: -1 },
        { q: 0, r: -1 },
        { q: -1, r: 0 },
        { q: -1, r: 1 },
        { q: 0, r: 1 },
      ];
      const terrain = new Map<string, IHexTerrain>([
        ['0,1', { coordinate: { q: 0, r: 1 }, elevation: 3, features: [] }],
        ['-1,0', { coordinate: { q: -1, r: 0 }, elevation: 2, features: [] }],
      ]);
      const tokens = [
        mech({
          unitId: 'atlas',
          name: 'Atlas AS7-D',
          weightClass: WeightClass.ASSAULT,
          position: { q: 0, r: 0 },
        }),
        mech({
          unitId: 'wasp',
          name: 'Wasp WSP-1A',
          weightClass: WeightClass.LIGHT,
          position: { q: 0, r: 1 },
          facing: Facing.Southwest,
        }),
        mech({
          unitId: 'stinger',
          name: 'Stinger STG-3R',
          side: GameSide.Opponent,
          weightClass: WeightClass.LIGHT,
          position: { q: 1, r: 0 },
          facing: Facing.Northeast,
        }),
        mech({
          unitId: 'griffin',
          name: 'Griffin GRF-1N',
          weightClass: WeightClass.MEDIUM,
          position: { q: -1, r: 0 },
          isSelected: true,
        }),
      ] as IMechToken[];
      const scale = 1;
      for (let step = 0; step < 6; step += 1) {
        const projection = createTabletopProjection(ring, terrain, step as 0);
        const boxes = tokens.map((token) => {
          const { container, unmount } = render(
            <svg>
              <TabletopMech
                token={token}
                projection={projection}
                destroyed={false}
              />
            </svg>,
          );
          const d = container
            .querySelector('[data-testid="tabletop-mech-model"] path')!
            .getAttribute('d')!;
          const wedge = container
            .querySelector('[data-testid="tabletop-mech-wedge"]')!
            .getAttribute('points')!;
          unmount();
          const nums = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
          const xs = nums.filter((_, i) => i % 2 === 0);
          const ys = nums.filter((_, i) => i % 2 === 1);
          const tip = wedge
            .split(' ')
            .map((point) => point.split(',').map(Number));
          const at = projection.screen(token.position);
          return {
            id: token.unitId,
            tip: tip.map(([x, y]) => ({
              x: (at.x + x) * scale,
              y: (at.y + y) * scale,
            })),
            x: (at.x + Math.min(...xs) - 1.1) * scale,
            y: (at.y + Math.min(...ys) - 1.1) * scale,
            right: (at.x + Math.max(...xs) + 1.1) * scale,
            bottom: (at.y + Math.max(...ys) + 1.1) * scale,
          };
        });
        const { container, unmount } = render(
          <svg>
            <TabletopLabels
              tokens={tokens}
              projection={projection}
              scale={scale}
            />
          </svg>,
        );
        const tags = Array.from(
          container.querySelectorAll('[data-testid="tabletop-label"]'),
        );
        expect(tags).toHaveLength(tokens.length);
        for (const tag of tags) {
          const id = tag.getAttribute('data-unit-id')!;
          const token = tokens.find((t) => t.unitId === id)!;
          const at = projection.screen(token.position);
          const move = tag.querySelector('g[transform^="translate"]')!;
          const [lx, ly] = move
            .getAttribute('transform')!
            .match(/-?\d+(?:\.\d+)?/g)!
            .map(Number);
          const plate = move.querySelector('rect');
          const size = Number(tag.getAttribute('data-well-size'));
          const width = plate ? Number(plate.getAttribute('width')) : size;
          const height = plate ? Number(plate.getAttribute('height')) : size;
          const x = at.x * scale + lx;
          const y = at.y * scale + ly;
          for (const box of boxes) {
            for (const vertex of box.tip) {
              const covered =
                x <= vertex.x &&
                vertex.x <= x + width &&
                y <= vertex.y &&
                vertex.y <= y + height;
              expect({ step, id, obscures: box.id, covered }).toEqual({
                step,
                id,
                obscures: box.id,
                covered: false,
              });
            }
            if (box.id === id) continue;
            const clash =
              x < box.right &&
              box.x < x + width &&
              y < box.bottom &&
              box.y < y + height;
            expect({ step, id, over: box.id, clash }).toEqual({
              step,
              id,
              over: box.id,
              clash: false,
            });
          }
        }
        for (const text of Array.from(container.querySelectorAll('text'))) {
          expect(Number(text.getAttribute('font-size'))).toBeGreaterThanOrEqual(
            11,
          );
        }
        unmount();
      }
    });
  });
});
