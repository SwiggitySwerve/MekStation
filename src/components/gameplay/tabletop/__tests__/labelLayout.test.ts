import {
  chipSize,
  DEFAULT_LABEL_MODEL_BOUNDS,
  LABEL_KEEPOUT_GAP_PX,
  LABEL_KEEPOUT_MAX_LIFT_PX,
  LABEL_MIN_FONT_PX,
  LABEL_TARGET_MARKER,
  labelMarkerFootprint,
  LABEL_PLATE_COMPACT,
  LABEL_PLATE_NORMAL,
  LabelDetail,
  LabelSlot,
  layoutTabletopScene,
  rectsOverlap,
  type ILabelLayoutItem,
  type ILabelLayoutMetrics,
  type ILabelModelBounds,
  type ILabelPlacement,
  type ILabelPlateMetrics,
  type ILabelRect,
} from '../labelLayout';
import { verticalLeader } from '../labelSlots';

const layoutTabletopLabels = (
  items: readonly ILabelLayoutItem[],
  metrics: ILabelLayoutMetrics,
) => layoutTabletopScene(items, metrics).placements;

/** Measured light scout (Wasp) silhouette incl. keyline, world units. */
const SCOUT: ILabelModelBounds = { top: -47.4, bottom: 13, halfWidth: 22 };
/** Measured assault juggernaut (Atlas). */
const ASSAULT: ILabelModelBounds = { top: -61.2, bottom: 16, halfWidth: 33 };

const item = (
  id: string,
  x: number,
  y: number,
  overrides: Partial<ILabelLayoutItem> = {},
): ILabelLayoutItem => ({
  id,
  anchor: { x, y },
  priority: 4,
  fullText: id === 'stinger' ? 'Stinger' : 'Wasp',
  shortText: id === 'stinger' ? 'Stin' : 'Wasp',
  namesAllowed: true,
  ...overrides,
});

/** Model box of an item at `scale`, in screen CSS px. */
const modelOf = (entry: ILabelLayoutItem, scale = 1): ILabelRect => {
  const m = entry.model ?? DEFAULT_LABEL_MODEL_BOUNDS;
  return {
    x: entry.anchor.x - m.halfWidth * scale,
    y: entry.anchor.y + m.top * scale,
    width: m.halfWidth * 2 * scale,
    height: (m.bottom - m.top) * scale,
  };
};

/** Clear CSS px between the plate's bottom edge and the model's head. */
const headroom = (p: ILabelPlacement, entry: ILabelLayoutItem, scale = 1) =>
  modelOf(entry, scale).y - (p.rect.y + p.rect.height);

function expectNoClashes(
  placements: readonly ILabelPlacement[],
  items: readonly ILabelLayoutItem[],
  scale = 1,
): void {
  for (const a of placements) {
    for (const b of placements) {
      if (a !== b) expect(rectsOverlap(a.rect, b.rect)).toBe(false);
    }
    for (const other of items) {
      if (other.id === a.id) continue;
      expect(rectsOverlap(a.rect, modelOf(other, scale))).toBe(false);
    }
  }
}

const byId = (placements: readonly ILabelPlacement[], id: string) =>
  placements.find((p) => p.id === id)!;

describe('measured plate widths', () => {
  // Real Chromium widths of 13px bold at 1920x1080 (urban board fixture).
  const REAL: Record<string, number> = { Commando: 71.5, Griffin: 49.2 };
  const measureText = (text: string, plate: ILabelPlateMetrics): number =>
    (REAL[text] ?? text.length * 9) * (plate.fontPx / 13);

  it('sizes each plate from the measured font, not the character count', () => {
    const [wide] = layoutTabletopLabels(
      [item('c', 0, 300, { fullText: 'Commando', shortText: 'Comm' })],
      { scale: 1, measureText },
    );
    const n = LABEL_PLATE_NORMAL;
    expect(wide.plate).toBe(n);
    // Character estimate was 61; the real glyphs need 71.5.
    expect(wide.rect.width).toBe(n.textLeft + 72 + n.rightPad);
    expect(wide.rect.width - n.textLeft - n.rightPad).toBeGreaterThanOrEqual(
      71.5,
    );
    const [narrow] = layoutTabletopLabels(
      [item('g', 0, 300, { fullText: 'Griffin', shortText: 'Grif' })],
      { scale: 1, measureText },
    );
    // A narrow name gets a tighter plate rather than everything expanding.
    expect(narrow.rect.width).toBe(n.textLeft + 50 + n.rightPad);
  });

  it('keeps the deterministic character estimate without a measurer', () => {
    const [p] = layoutTabletopLabels(
      [item('c', 0, 300, { fullText: 'Commando', shortText: 'Comm' })],
      { scale: 1 },
    );
    const n = LABEL_PLATE_NORMAL;
    expect(p.rect.width).toBe(
      n.textLeft + Math.ceil(8 * n.charPx) + n.rightPad,
    );
  });

  it('falls back to the estimate when a measurement is unusable', () => {
    const [p] = layoutTabletopLabels(
      [item('c', 0, 300, { fullText: 'Commando', shortText: 'Comm' })],
      { scale: 1, measureText: () => Number.NaN },
    );
    const n = LABEL_PLATE_NORMAL;
    expect(p.rect.width).toBe(
      n.textLeft + Math.ceil(8 * n.charPx) + n.rightPad,
    );
  });
});

describe('layoutTabletopLabels', () => {
  it('uses a direction marker when only a fragment of a secondary name fits', () => {
    const hunchback = item('hunchback', 43, 85, {
      fullText: 'Hunchback',
      shortText: 'Hunc…',
      model: SCOUT,
    });
    const scene = {
      scale: 1,
      controls: [],
      viewport: { x: 0, y: 0, width: 86, height: 150 },
    };
    expect(layoutTabletopLabels([hunchback], scene)[0].detail).toBe(
      LabelDetail.Arrow,
    );
    // The acting unit keeps its name even in the same narrow gap.
    expect(
      layoutTabletopLabels([{ ...hunchback, priority: 1 }], scene)[0].detail,
    ).toBe(LabelDetail.Short);
  });

  it('ends a leader from below at the base rim instead of the head', () => {
    const unit = item('catapult', 56, 53, {
      model: SCOUT,
      fullText: 'Catapult',
    });
    const [tag] = layoutTabletopLabels([unit], {
      scale: 1,
      controls: [],
      viewport: { x: 0, y: 0, width: 112, height: 200 },
    });
    expect(tag.slot).toBe(LabelSlot.Below);
    expect(tag.leader?.to).toEqual({
      x: unit.anchor.x,
      y: unit.anchor.y + SCOUT.bottom,
    });
  });

  it('stops an outlined movement connector before its bend can cross the base', () => {
    const anchor = { x: 75, y: 60 };
    const leader = verticalLeader(
      { x: 65, y: 120, width: 98, height: 20 },
      anchor,
      SCOUT,
      [],
    )!;
    expect(leader.to.y).toEqual(anchor.y + SCOUT.bottom);
    expect(leader.bends?.every((p) => p.y >= leader.to.y)).toBe(true);
  });

  it('drops a line when another token stands between the plate and the rim', () => {
    const units = [
      item('actor', 56, 53, { model: SCOUT, priority: 0 }),
      item('nearby', 56, 60, { model: { halfWidth: 6, top: -8, bottom: 8 } }),
    ];
    const tags = layoutTabletopLabels(units, {
      scale: 1,
      controls: [],
      viewport: { x: 0, y: 0, width: 112, height: 200 },
    });
    expect(byId(tags, 'actor')).toMatchObject({
      slot: LabelSlot.Below,
      detail: LabelDetail.Full,
      leader: null,
    });
  });

  it('keeps both names for two diagonally adjacent scouts without overlap', () => {
    // Flat-top neighbours: 60 apart in x, half the 52.65 row spacing in y.
    const items = [
      item('wasp', 0, 0, { model: SCOUT }),
      item('stinger', 60, 26.33, { model: SCOUT }),
    ];
    const placements = layoutTabletopLabels(items, { scale: 1 });
    expectNoClashes(placements, items);
    expect(placements.map((p) => p.detail)).toEqual([
      LabelDetail.Full,
      LabelDetail.Full,
    ]);
  });

  it('moves the near unit tag off a steep cliff onto a side slot with a leader', () => {
    // Front neighbour raised 22 units: its lifted centre is 30.65 below.
    const items = [item('back', 0, 0), item('front', 0, 30.65)];
    const placements = layoutTabletopLabels(items, { scale: 1 });
    expectNoClashes(placements, items);
    const front = byId(placements, 'front');
    expect(front.slot).not.toBe(LabelSlot.Above);
    expect(front.leader).not.toBeNull();
    expect(front.leader?.from.y).toBeCloseTo(
      front.rect.y + front.rect.height / 2,
    );
    expect(front.leader?.to.y).toBe(front.leader?.from.y);
    expect(Math.abs(front.leader!.from.x - front.leader!.to.x)).toBeLessThan(
      18,
    );
    expect(front.detail).not.toBe(LabelDetail.Arrow);
  });

  it('gives the selected unit first choice even when listed last', () => {
    // Close enough that both head slots cannot be taken at once.
    const contested = [item('other', 0, 0), item('front', 55, 0)];
    const unranked = layoutTabletopLabels(contested, { scale: 1 });
    expect(byId(unranked, 'other').slot).toBe(LabelSlot.Above);
    expect(byId(unranked, 'front').slot).not.toBe(LabelSlot.Above);

    const items = contested.map((entry) =>
      entry.id === 'front' ? { ...entry, priority: 0 } : entry,
    );
    const placements = layoutTabletopLabels(items, { scale: 1 });
    expectNoClashes(placements, items);
    expect(byId(placements, 'front')).toMatchObject({
      detail: LabelDetail.Full,
      slot: LabelSlot.Above,
    });
    // Paint order: the selected tag is drawn last, on top.
    expect(placements[placements.length - 1].id).toBe('front');
  });

  it('keeps the selected focus button outside an unbroken ring of prices', () => {
    const target = item('atlas', 420, 220, {
      priority: 0,
      model: ASSAULT,
      interactive: true,
      protectCosts: true,
      fullText: 'Atlas',
      shortText: 'Atla…',
    });
    // At overview scale the tap areas and prices can join up around the
    // piece. There is no route for a leader, but room for a name beside it.
    const ring = [
      { x: 300, y: 120, width: 250, height: 72 },
      { x: 300, y: 192, width: 100, height: 44 },
      { x: 440, y: 192, width: 110, height: 44 },
      { x: 300, y: 236, width: 250, height: 84 },
    ];
    const metrics = {
      scale: 0.4,
      viewport: { x: 0, y: 0, width: 720, height: 320 },
      nearbyNames: true,
      requireClearNames: true,
      keepouts: ring,
    };
    const [placed] = layoutTabletopLabels([target], metrics);
    expect(placed).toMatchObject({ detail: LabelDetail.Full, leader: null });
    expect(placed.rect.height).toBeGreaterThanOrEqual(24);
    expect(ring.some((cost) => rectsOverlap(cost, placed.rect))).toBe(false);
    // No selection outline links an ordinary ally to a detached plate.
    const [other] = layoutTabletopLabels([{ ...target, priority: 4 }], metrics);
    expect(other?.plate ?? null).toBeNull();
  });

  it('drops names before arrows when crowded, and every unit keeps an arrow', () => {
    const scale = 0.25;
    const items = Array.from({ length: 7 }, (_, i) =>
      item(`u${i}`, (i % 3) * 15, Math.floor(i / 3) * 13, {
        namesAllowed: i === 0,
      }),
    );
    const placements = layoutTabletopLabels(items, { scale });
    expect(placements).toHaveLength(7);
    for (const placement of placements) {
      expect(placement.wellSize).toBeGreaterThanOrEqual(14);
      if (placement.id !== 'u0')
        expect(placement.detail).toBe(LabelDetail.Arrow);
    }
  });

  it('never lets a chip exceed the unit spacing beyond the 14px floor', () => {
    expect(chipSize(1)).toBe(20);
    expect(chipSize(0.2)).toBe(14);
    expect(chipSize(0.35)).toBeLessThanOrEqual(52.65 * 0.35);
  });
  it.each([0.6, 1, 1.5, 2.5])(
    'clears the measured head by 4-6 CSS px at scale %p',
    (scale) => {
      for (const model of [SCOUT, ASSAULT]) {
        const entry = item('wasp', 300, 300, { model });
        const [tag] = layoutTabletopLabels([entry], { scale });
        expect(tag.slot).toBe(LabelSlot.Above);
        expect(headroom(tag, entry, scale)).toBeGreaterThanOrEqual(4);
        expect(headroom(tag, entry, scale)).toBeLessThanOrEqual(6);
      }
    },
  );

  it('keeps an unmodelled unit clear of the tallest measured kit', () => {
    // Tallest measured silhouette: assault missile carrier, -66.4 + keyline.
    expect(DEFAULT_LABEL_MODEL_BOUNDS.top).toBeLessThanOrEqual(-67.5);
    const entry = item('wasp', 0, 0);
    const [tag] = layoutTabletopLabels([entry], { scale: 1 });
    expect(tag.rect.y + tag.rect.height).toBeLessThanOrEqual(-67.5 - 4);
  });

  it('reads at 13px bold on a 24px plate at normal zoom', () => {
    const [tag] = layoutTabletopLabels([item('wasp', 0, 0, { model: SCOUT })], {
      scale: 1,
    });
    expect(tag.detail).toBe(LabelDetail.Full);
    expect(tag.plate).toBe(LABEL_PLATE_NORMAL);
    expect(tag.rect.height).toBeGreaterThanOrEqual(23);
    expect(tag.rect.height).toBeLessThanOrEqual(25);
    expect(LABEL_PLATE_NORMAL.fontPx).toBeGreaterThanOrEqual(12.5);
    expect(LABEL_PLATE_NORMAL.fontPx).toBeLessThanOrEqual(13);
  });

  it.each([
    ['normal', LABEL_PLATE_NORMAL],
    ['compact', LABEL_PLATE_COMPACT],
  ] as const)(
    'leaves room between the arrow well, side glyph and name (%s)',
    (_name, plate: ILabelPlateMetrics) => {
      const wellRight = plate.wellInset + plate.wellPx;
      expect(
        plate.glyphCx - plate.glyphHalf - wellRight,
      ).toBeGreaterThanOrEqual(4);
      expect(
        plate.textLeft - (plate.glyphCx + plate.glyphHalf),
      ).toBeGreaterThanOrEqual(4);
      expect(plate.fontPx).toBeGreaterThanOrEqual(LABEL_MIN_FONT_PX);
      expect(plate.wellPx).toBeGreaterThanOrEqual(14);
    },
  );

  it('shrinks to the compact plate before giving up the full name', () => {
    // Wolverine: 117px normal, 101px compact. Selected neighbours 112px
    // either side take their head slots first; the middle unit keeps its
    // full name on a compact plate over its own head.
    const wolverine = (id: string, x: number, priority: number) =>
      item(id, x, 0, { fullText: 'Wolverine', model: SCOUT, priority });
    const items = [
      wolverine('left', -112, 0),
      wolverine('middle', 0, 4),
      wolverine('right', 112, 0),
    ];
    const placements = layoutTabletopLabels(items, { scale: 1 });
    expectNoClashes(placements, items);
    const middle = byId(placements, 'middle');
    expect(middle.detail).toBe(LabelDetail.Full);
    expect(middle.plate).toBe(LABEL_PLATE_COMPACT);
    expect(middle.slot).toBe(LabelSlot.Above);
    expect(headroom(middle, items[1])).toBeGreaterThanOrEqual(4);
    expect(LABEL_PLATE_COMPACT.fontPx).toBeGreaterThanOrEqual(11);
  });

  describe('inside the visible viewport', () => {
    /** Map viewport of the 1920x1080 repro (phase rail above it), CSS px. */
    const VIEW: ILabelRect = { x: 0, y: 0, width: 1660, height: 750 };
    const inside = (rect: ILabelRect, view = VIEW) =>
      rect.x >= view.x &&
      rect.y >= view.y &&
      rect.x + rect.width <= view.x + view.width &&
      rect.y + rect.height <= view.y + view.height;

    it('moves a top-edge figure tag to a slot that shows, keeping a name', () => {
      // Two zoom clicks: the Stinger's head is 4px under the top edge, the
      // Wasp one hex to its lower left (the 2026-12-16 repro).
      const scale = 1.4;
      const stingerY = 4 - SCOUT.top * scale;
      const items = [
        item('stinger', 640, stingerY, { model: SCOUT }),
        item('wasp', 556, stingerY + 37, { model: SCOUT }),
      ];
      const unbounded = byId(layoutTabletopLabels(items, { scale }), 'stinger');
      expect(inside(unbounded.rect)).toBe(false);

      const placements = layoutTabletopLabels(items, {
        scale,
        viewport: VIEW,
      });
      expectNoClashes(placements, items, scale);
      expect(placements).toHaveLength(2);
      for (const p of placements) expect(inside(p.rect)).toBe(true);
      const stinger = byId(placements, 'stinger');
      expect(stinger.detail).not.toBe(LabelDetail.Arrow);
      expect(stinger.overlapped).toBe(false);
      expect(stinger.leader).not.toBeNull();
    });

    it.each([
      ['left', { x: 6, y: 300 }],
      ['right', { x: 1654, y: 300 }],
      ['bottom', { x: 800, y: 760 }],
    ] as const)('keeps a %s-edge tag on screen', (_edge, at) => {
      const scale = 1.4;
      const entry = item('stinger', at.x, at.y, { model: SCOUT });
      const [tag] = layoutTabletopLabels([entry], { scale, viewport: VIEW });
      expect(tag).toBeDefined();
      expect(inside(tag.rect)).toBe(true);
      expect(tag.overlapped).toBe(false);
    });

    it('draws no tag for units panned wholly out of view, and pins none to the edge', () => {
      const scale = 1.4;
      const off = [
        item('above', 400, -60, { model: SCOUT }),
        item('left', -80, 300, { model: SCOUT }),
        item('right', 1760, 300, { model: SCOUT }),
        item('below', 900, 900, { model: SCOUT }),
        item('corner', -100, -100, { model: SCOUT }),
      ];
      const shown = item('shown', 800, 400, { model: SCOUT });
      const placements = layoutTabletopLabels([...off, shown], {
        scale,
        viewport: VIEW,
      });
      expect(placements.map((p) => p.id)).toEqual(['shown']);
    });

    it('still tags a figure whose silhouette only just reaches into view', () => {
      const scale = 1.4;
      // Feet 6px inside the top edge; the body is above the viewport.
      const entry = item('stinger', 700, 6 - SCOUT.bottom * scale, {
        model: SCOUT,
      });
      const [tag] = layoutTabletopLabels([entry], { scale, viewport: VIEW });
      expect(tag).toBeDefined();
      expect(inside(tag.rect)).toBe(true);
    });

    it('forces a crowded chip onto a visible slot, not off the edge', () => {
      const scale = 1.4;
      // A tight band at the top: head slots are off screen, side and below
      // slots are taken by neighbours' bodies.
      const y = 4 - SCOUT.top * scale;
      const items = [
        item('a', 300, y, { model: SCOUT, priority: 0 }),
        item('b', 300 - 62, y, { model: SCOUT }),
        item('c', 300 + 62, y, { model: SCOUT }),
        item('d', 300, y + 86, { model: SCOUT }),
      ];
      const placements = layoutTabletopLabels(items, {
        scale,
        viewport: VIEW,
      });
      expect(placements).toHaveLength(4);
      for (const p of placements) expect(inside(p.rect)).toBe(true);
    });

    it('is unchanged in open board away from the edges', () => {
      const items = [
        item('wasp', 600, 400, { model: SCOUT }),
        item('stinger', 660, 426.33, { model: SCOUT }),
      ];
      expect(layoutTabletopLabels(items, { scale: 1, viewport: VIEW })).toEqual(
        layoutTabletopLabels(items, { scale: 1 }),
      );
    });
  });

  it('never covers a foreground unit raised on a steep cliff', () => {
    // Back unit 26px up the screen, front unit on a cliff in front of it.
    for (const scale of [0.75, 1, 1.5]) {
      const items = [
        item('back', 0, 0, { model: ASSAULT }),
        item('front', 30 * scale, 34 * scale, { model: SCOUT }),
      ];
      const placements = layoutTabletopLabels(items, { scale });
      expectNoClashes(placements, items, scale);
      for (const p of placements) {
        if (p.detail !== LabelDetail.Arrow) {
          expect(p.plate!.fontPx).toBeGreaterThanOrEqual(LABEL_MIN_FONT_PX);
        }
      }
    }
  });
});

describe('movement cost chip keep-outs (compact view)', () => {
  /** A compact cost chip centred at (cx, cy): 24 x 14 world units. */
  const chipAt = (cx: number, cy: number, scale = 1): ILabelRect => ({
    x: cx - 12 * scale,
    y: cy - 7 * scale,
    width: 24 * scale,
    height: 14 * scale,
  });
  const clearOf = (p: ILabelPlacement, rects: readonly ILabelRect[]) =>
    rects.every((r) => !rectsOverlap(p.rect, r));

  it('lifts a head plate a few px above a chip it would cover, keeping the name', () => {
    // The 2026-12-16 repro: the hex behind the unit shows W2 right under
    // where the plate's head slot sits.
    const entry = item('wolverine', 600, 400, {
      fullText: 'Wolverine',
      model: SCOUT,
    });
    const [plain] = layoutTabletopLabels([entry], { scale: 1 });
    const chip = chipAt(600, plain.rect.y + plain.rect.height - 4);
    expect(rectsOverlap(plain.rect, chip)).toBe(true);

    const [tag] = layoutTabletopLabels([entry], {
      scale: 1,
      keepouts: [chip],
    });
    expect(tag.detail).toBe(LabelDetail.Full);
    expect(clearOf(tag, [chip])).toBe(true);
    // A head slot still: the well stays over the head, no leader.
    expect([
      LabelSlot.Above,
      LabelSlot.AboveRight,
      LabelSlot.AboveLeft,
    ]).toContain(tag.slot);
    expect(tag.leader).toBeNull();
    // A few px above the chip, never more than the bounded lift.
    const gap = chip.y - (tag.rect.y + tag.rect.height);
    expect(gap).toBeGreaterThanOrEqual(1);
    expect(gap).toBeLessThanOrEqual(LABEL_KEEPOUT_GAP_PX + 1);
    expect(plain.rect.y - tag.rect.y).toBeLessThanOrEqual(
      LABEL_KEEPOUT_MAX_LIFT_PX,
    );
  });

  it('never lifts a head plate past the bound to clear a column of chips', () => {
    const entry = item('wasp', 600, 400, { model: SCOUT });
    const [plain] = layoutTabletopLabels([entry], { scale: 1 });
    const bottom = plain.rect.y + plain.rect.height;
    // Three wide chips stacked 16 px apart over the head: clearing all of
    // them would need a 39 px lift.
    const keepouts = [0, 1, 2].map((i) => ({
      x: 500,
      y: bottom - 4 - 16 * i,
      width: 200,
      height: 14,
    }));
    const [tag] = layoutTabletopLabels([entry], { scale: 1, keepouts });
    const head = [LabelSlot.Above, LabelSlot.AboveRight, LabelSlot.AboveLeft];
    if (head.includes(tag.slot)) {
      expect(plain.rect.y - tag.rect.y).toBeLessThanOrEqual(
        LABEL_KEEPOUT_MAX_LIFT_PX,
      );
    }
    expect(tag.detail).not.toBe(LabelDetail.Arrow);
  });

  it('takes an unlifted free head slot before lifting', () => {
    const entry = item('wasp', 600, 400, { model: SCOUT });
    const [plain] = layoutTabletopLabels([entry], { scale: 1 });
    // A chip only under the left part of the centred plate.
    const chip = chipAt(plain.rect.x + 4, plain.rect.y + 12);
    const [tag] = layoutTabletopLabels([entry], {
      scale: 1,
      keepouts: [chip],
    });
    expect(clearOf(tag, [chip])).toBe(true);
    expect(tag.rect.y).toBe(plain.rect.y);
    expect(tag.slot).toBe(LabelSlot.AboveRight);
  });

  it('falls back to the plain layout when every named slot meets a chip, so names never disappear', () => {
    const scale = 0.6;
    const entry = item('wasp', 600, 400, { model: SCOUT });
    // Chips everywhere around the figure.
    const keepouts: ILabelRect[] = [];
    for (let dx = -240; dx <= 240; dx += 10)
      for (let dy = -240; dy <= 120; dy += 8)
        keepouts.push(chipAt(600 + dx, 400 + dy, scale));
    const [plain] = layoutTabletopLabels([entry], { scale });
    const [tag] = layoutTabletopLabels([entry], { scale, keepouts });
    expect(tag).toEqual(plain);
  });

  it('protects a focused movement destination even when every tap-enabled name would cover a chip', () => {
    const entry = item('ally', 600, 400, { model: SCOUT, interactive: true });
    const [placement] = layoutTabletopLabels([entry], {
      scale: 1,
      keepouts: [{ x: 450, y: 200, width: 300, height: 300 }],
    });
    expect(placement.detail).toBe(LabelDetail.Arrow);
    expect(placement.plate).toBeNull();
  });

  it.each([
    [720, 320],
    [320, 720],
  ])(
    'keeps the focused name tappable beyond crowded nearby slots at %i by %i',
    (width, height) => {
      const entry = item('atlas', width / 2, height / 2, {
        fullText: 'Atlas',
        shortText: 'Atlas',
        model: ASSAULT,
        interactive: true,
        focused: true,
      });
      const viewport = { x: 0, y: 0, width, height };
      // The open space is beyond all the normal slots. The name must not
      // rest on the cells behind the model or the more distant third ring.
      const keepouts = [
        { x: width / 2 - 88, y: height / 2 - 143, width: 176, height: 210 },
        { x: width / 2 + 88, y: height / 2 - 80, width: 46, height: 70 },
      ];
      const [tag] = layoutTabletopLabels([entry], {
        scale: 1,
        viewport,
        keepouts,
      });
      expect(tag.detail).toBe(LabelDetail.Full);
      expect(clearOf(tag, keepouts)).toBe(true);
      expect(tag.rect.x).toBeGreaterThanOrEqual(0);
      expect(tag.rect.y).toBeGreaterThanOrEqual(0);
      expect(tag.rect.x + tag.rect.width).toBeLessThanOrEqual(width);
      expect(tag.rect.y + tag.rect.height).toBeLessThanOrEqual(height);
      expect(rectsOverlap(tag.rect, modelOf(entry))).toBe(false);
    },
  );

  it('uses a passive direction chip when every position on the screen is a movement target', () => {
    const viewport = { x: 0, y: 0, width: 320, height: 320 };
    const [placement] = layoutTabletopLabels(
      [
        item('ally', 160, 160, {
          model: SCOUT,
          interactive: true,
          focused: true,
        }),
      ],
      { scale: 1, viewport, keepouts: [viewport] },
    );
    expect(placement.detail).toBe(LabelDetail.Arrow);
  });

  it('is identical to the plain layout with no keep-outs', () => {
    const items = [
      item('wasp', 0, 0, { model: SCOUT }),
      item('stinger', 60, 26.33, { model: SCOUT }),
    ];
    expect(layoutTabletopLabels(items, { scale: 1, keepouts: [] })).toEqual(
      layoutTabletopLabels(items, { scale: 1 }),
    );
  });

  it('never covers another unit model or tag while dodging a chip', () => {
    const items = [
      item('wasp', 600, 400, { model: SCOUT }),
      item('stinger', 660, 426.33, { model: SCOUT }),
    ];
    const plain = layoutTabletopLabels(items, { scale: 1 });
    const chip = chipAt(600, byId(plain, 'wasp').rect.y + 20);
    const placements = layoutTabletopLabels(items, {
      scale: 1,
      keepouts: [chip],
    });
    expectNoClashes(placements, items);
    for (const p of placements) expect(p.detail).not.toBe(LabelDetail.Arrow);
  });

  it('drops a leader that would strike through a chip between the tag and the head', () => {
    // The 2026-12-16 1920x1080 crop: the plate clears W5 by taking the high
    // slot, but its leader ran straight down through the W5 chip.
    const entry = item('wolverine', 600, 400, {
      fullText: 'Wolverine',
      model: SCOUT,
    });
    const w5 = chipAt(600, 340);
    const keepouts = [
      w5,
      chipAt(530, 318),
      chipAt(670, 318),
      chipAt(556, 372),
      chipAt(644, 372),
      chipAt(600, 425),
    ];
    const [tag] = layoutTabletopLabels([entry], { scale: 1, keepouts });
    expect(tag.slot).toBe(LabelSlot.AboveHigh);
    expect(tag.detail).toBe(LabelDetail.Full);
    expect(tag.rect).toEqual({ x: 549.5, y: 303.6, width: 101, height: 20 });
    expect(clearOf(tag, keepouts)).toBe(true);
    expect(tag.leader).toBeNull();
  });

  it('keeps a leader that meets no chip', () => {
    const entry = item('wolverine', 600, 400, {
      fullText: 'Wolverine',
      model: SCOUT,
    });
    // Same blocked head slots, but nothing on the line down to the head.
    const keepouts = [
      chipAt(560, 340),
      chipAt(640, 340),
      chipAt(530, 318),
      chipAt(670, 318),
      chipAt(556, 372),
      chipAt(644, 372),
      chipAt(600, 425),
    ];
    const [tag] = layoutTabletopLabels([entry], { scale: 1, keepouts });
    expect(tag.slot).toBe(LabelSlot.AboveHigh);
    expect(tag.leader).toEqual({
      from: { x: 600, y: tag.rect.y + tag.rect.height },
      to: { x: 600, y: 400 + SCOUT.top },
    });
  });
});

describe('chosen target marker reserve', () => {
  const VIEW: ILabelRect = { x: 0, y: 0, width: 1660, height: 750 };

  it('reserves the Target tab above the plate so it is not cut by the top edge', () => {
    const scale = 1;
    // Plate fits under the top edge, but the 19 px tab above it would not.
    const y = 12 - (SCOUT.top - 5 - 24) * scale;
    const entry = item('stinger', 600, y, { model: SCOUT, marked: true });
    const [unmarked] = layoutTabletopLabels([{ ...entry, marked: false }], {
      scale,
      viewport: VIEW,
    });
    expect(unmarked.slot).toBe(LabelSlot.Above);
    const [tag] = layoutTabletopLabels([entry], { scale, viewport: VIEW });
    const footprint = labelMarkerFootprint(tag.rect);
    expect(footprint.y).toBeGreaterThanOrEqual(0);
    expect(tag.detail).not.toBe(LabelDetail.Arrow);
    expect(tag.overlapped).toBe(false);
  });

  it('keeps the Target tab off a neighbour tag above it', () => {
    const scale = 1;
    // Back plate (Stinger, 102 px) would sit 6 px over the front plate,
    // exactly where the front target's tab draws.
    const items = [
      item('wasp', 600, 400, { model: SCOUT, priority: 2, marked: true }),
      item('stinger', 664, 370, { model: SCOUT, priority: 4 }),
    ];
    const placements = layoutTabletopLabels(items, { scale });
    const front = byId(placements, 'wasp');
    const back = byId(placements, 'stinger');
    expect(front.slot).toBe(LabelSlot.Above);
    expect(back.detail).not.toBe(LabelDetail.Arrow);
    expect(rectsOverlap(labelMarkerFootprint(front.rect), back.rect)).toBe(
      false,
    );
  });

  it('covers the brackets and the centred 50 px tab', () => {
    const rect = { x: 100, y: 100, width: 20, height: 20 };
    expect(labelMarkerFootprint(rect)).toEqual({
      x: 110 - LABEL_TARGET_MARKER.captionWidth / 2,
      y:
        100 -
        LABEL_TARGET_MARKER.gap -
        LABEL_TARGET_MARKER.captionHeight -
        LABEL_TARGET_MARKER.captionGap,
      width: LABEL_TARGET_MARKER.captionWidth,
      height:
        20 +
        2 * LABEL_TARGET_MARKER.gap +
        LABEL_TARGET_MARKER.captionHeight +
        LABEL_TARGET_MARKER.captionGap,
    });
  });
});

it('drops a name with its covered model, leaving the selected unit readable', () => {
  const cover = { x: 0, y: 0, width: 160, height: 160 };
  const view = { x: 0, y: 0, width: 350, height: 350 };
  const labels = layoutTabletopLabels(
    [
      item('behind', 80, 95, { interactive: true }),
      item('selected', 200, 210, { priority: 0, interactive: true }),
    ],
    {
      scale: 1,
      viewport: view,
      nearbyNames: true,
      keepouts: [cover],
      windows: [cover],
    },
  );
  expect(labels.map((tag) => tag.id)).toEqual(['selected']);
  expect(labels[0].plate).not.toBeNull();
});

it('keeps a second unit in a narrow lane as a local arrow instead of a distant name', () => {
  const view = { x: 0, y: 0, width: 320, height: 568 };
  const keepouts = [
    { x: 0, y: 172, width: 140, height: 220 },
    { x: 180, y: 172, width: 140, height: 220 },
  ];
  const scene = {
    scale: 0.5,
    viewport: view,
    keepouts,
    windows: keepouts,
    nearbyNames: true,
  };
  const model = item('wasp', 160, 280, { interactive: true, model: SCOUT });
  const [secondary] = layoutTabletopLabels([model], scene);
  expect(secondary.detail).toBe(LabelDetail.Arrow);
  expect(secondary.rect.y).toBeGreaterThan(210);
  const [selected] = layoutTabletopLabels([{ ...model, priority: 0 }], scene);
  expect(selected.plate).not.toBeNull();
});
it('keeps damage legible outside a ring of neighbours that blocks every direct leader', () => {
  const hit = item('wasp', 160, 275, {
    priority: 2,
    protectCosts: true,
    reading: true,
    fullText: 'Wasp -15',
    shortText: 'Wasp -15',
    model: SCOUT,
  });
  const units = [
    hit,
    ...[
      [160, 242],
      [160, 308],
      [134, 275],
      [186, 275],
    ].map(([x, y], index) =>
      item('neighbour-' + index, x, y, { namesAllowed: false, model: SCOUT }),
    ),
  ];
  const { placements, modelRects } = layoutTabletopScene(units, {
    viewport: { x: 0, y: 0, width: 320, height: 568 },
    scale: 0.5,
    nearbyNames: true,
    requireClearNames: true,
    keepouts: [
      { x: 0, y: 212, width: 320, height: 38 },
      { x: 0, y: 284, width: 320, height: 44 },
    ],
  });
  const tag = placements.find(({ id }) => id === hit.id);
  expect(tag?.detail).toBe(LabelDetail.Full);
  for (const rect of Array.from(modelRects.values()))
    expect(rectsOverlap(tag!.rect, rect)).toBe(false);
  for (const other of placements)
    if (other !== tag) expect(rectsOverlap(tag!.rect, other.rect)).toBe(false);
});

it('keeps a full acting name near its model when only movement prices fill the space', () => {
  const actor = item('executioner', 160, 280, {
    fullText: 'Executioner',
    shortText: 'Exec…',
    interactive: true,
    priority: 0,
    protectCosts: true,
    model: SCOUT,
  });
  const [tag] = layoutTabletopLabels([actor], {
    viewport: { x: 0, y: 0, width: 320, height: 568 },
    scale: 0.5,
    nearbyNames: true,
    keepouts: [{ x: 0, y: 180, width: 320, height: 200 }],
    controls: [],
  });
  expect(tag.detail).toBe(LabelDetail.Full);
  expect(Math.abs(tag.rect.y - 280)).toBeLessThan(65);
});

it('slides the acting name under the miniature beside Shot Details', () => {
  const actor = item('atlas', 126, 308, {
    priority: 1,
    fullText: 'Atlas',
    shortText: 'Atl',
    model: ASSAULT,
  });
  const controls = [
    { x: 154, y: 282, width: 162, height: 228 },
    { x: 0, y: 0, width: 320, height: 290 },
  ];
  const [tag] = layoutTabletopLabels([actor], {
    viewport: { x: 0, y: 0, width: 320, height: 568 },
    scale: 0.6,
    controls,
    keepouts: controls,
    requireClearNames: true,
  });
  expect(tag.detail).toBe(LabelDetail.Full);
  expect(tag.rect.y).toBeGreaterThan(308);
  expect(tag.rect.x + tag.rect.width).toBeLessThan(154);
  expect(tag.rect.x + tag.rect.width).toBeGreaterThan(126);
});

it.each(['left', 'right'])(
  'keeps the whole Marauder name above its crowded firing line on the %s edge',
  (edge) => {
    const scale = 0.296;
    const viewport = { x: 0, y: 0, width: 320, height: 568 };
    const x = (px: number) => (edge === 'left' ? px : viewport.width - px);
    const model = { top: -22, bottom: 22, halfWidth: 32 };
    const actor = item('marauder', x(42.65), 418, {
      model,
      priority: 0,
      protectCosts: true,
      fullText: 'Marauder',
      shortText: 'Mara…',
    });
    const allies = [1, 2, 3].map((i) =>
      item(String(i), x(42.65 + i * 18), 418 + i * 8, {
        model,
        namesAllowed: false,
      }),
    );
    const controls = [
      { x: edge === 'left' ? 124 : 4, y: 344, width: 192, height: 142 },
      { x: 4, y: 518, width: 312, height: 46 },
    ];
    const units = [actor, ...allies];
    const tags = layoutTabletopLabels(units, {
      scale,
      viewport,
      controls,
      keepouts: controls,
      requireClearNames: true,
    });
    const tag = byId(tags, actor.id);
    expect(tag.detail).toBe(LabelDetail.Full);
    expect(headroom(tag, actor, scale)).toBeGreaterThan(0);
    expect(headroom(tag, actor, scale)).toBeLessThan(24);
    expect(tag.rect.x).toBeGreaterThanOrEqual(2);
    expect(tag.rect.x + tag.rect.width).toBeLessThanOrEqual(318);
    expect(controls.some((r) => rectsOverlap(r, tag.rect))).toBe(false);
    expectNoClashes(tags, units, scale);
  },
);
