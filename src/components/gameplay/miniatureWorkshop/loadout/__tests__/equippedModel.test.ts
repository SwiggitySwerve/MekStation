/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IMiniatureMount } from '../types';

import { MechPartGroup } from '../../../tabletop/mechKitParts';
import { buildWorkshopModel } from '../../buildModel';
import { workshopRoster } from '../../catalog';
import { buildEquippedModel, type IEquippedPart } from '../equippedModel';

const body = (id: string) => workshopRoster.find((m) => m.referenceId === id)!;
const atlas = body('atlas-as7-d');
const mad = body('marauder-mad-3r');
const mount = (
  instanceId: string,
  equipmentId: string,
  location?: L,
  extra: Partial<IMiniatureMount> = {},
): IMiniatureMount => ({
  instanceId,
  equipmentId,
  location,
  name: equipmentId,
  ...extra,
});
const partsOf = (parts: readonly IEquippedPart[], id: string) =>
  parts.filter((p) => p.mount?.instanceId === id);
const join = (parts: readonly IEquippedPart[], id: string) =>
  partsOf(parts, id).find((p) => p.id.endsWith('/join'))!;
const stock = [
  mount('l1', 'ppc', L.LEFT_ARM, { slots: [0, 1, 2] }),
  mount('l2', 'medium-laser', L.LEFT_ARM, { slots: [3] }),
  mount('r1', 'ppc', L.RIGHT_ARM, { slots: [0, 1, 2] }),
  mount('r2', 'medium-laser', L.RIGHT_ARM, { slots: [3] }),
  mount('top', 'ac-5', L.RIGHT_TORSO),
];

it('removes the gallery fittings when an explicit empty design is supplied', () => {
  for (const [recipe, ornament] of [
    [atlas, 'rack'],
    [mad, 'crest'],
  ] as const) {
    expect(buildWorkshopModel(recipe).some((p) => p.id === ornament)).toBe(
      true,
    );
    const bare = buildEquippedModel(recipe, { equipment: [], detail: 4 });
    expect(bare.map((p) => p.id)).toEqual(
      expect.arrayContaining(['torso', 'forearm-l', 'forearm-r', 'head']),
    );
    expect(
      bare.some(
        (p) =>
          p.mount ||
          /^(rack|port-|socket$|accent-0$|inner-|outer-|saddle|crest|tip$)/.test(
            p.id,
          ),
      ),
    ).toBe(false);
    expect(
      bare.some((p) =>
        p.id.startsWith(
          recipe === mad ? 'fine-canopy-sill' : 'fine-brow-ridge',
        ),
      ),
    ).toBe(true);
  }
});
it('keeps characteristic housings but removes fixed accessories from every configurable recipe', () => {
  const offenders: string[] = [];
  for (const recipe of workshopRoster) {
    const bare = buildEquippedModel(recipe, { equipment: [], detail: 1 });
    const ghost = bare.find((p) =>
      /^(barrel[0-9-]+(?:\.[0-9]+)?-[lr]$|sleeve|port[-1]|pod-front|rack|hub-|mouth-|tube-|nozzle-|buckler-|hammer-|blade-|grip-|tine|jet-|lens-[lr]$)/.test(
        p.id,
      ),
    );
    if (ghost) offenders.push(recipe.referenceId + '/' + ghost.id);
  }
  expect(offenders).toEqual([]);
});
it('uses the actual pair at each arm and a single, different right torso fitting per design', () => {
  const threeR = buildEquippedModel(mad, { equipment: stock, detail: 4 });
  const threeD = buildEquippedModel(mad, {
    equipment: [
      ...stock.slice(0, 4),
      mount('top', 'large-laser', L.RIGHT_TORSO),
    ],
    detail: 4,
  });
  expect(
    [
      ...new Set(threeR.flatMap((p) => (p.mount ? [p.mount.instanceId] : []))),
    ].sort(),
  ).toEqual(['l1', 'l2', 'r1', 'r2', 'top']);
  expect(join(threeR, 'l1').center[0]).toBeLessThan(0);
  expect(join(threeR, 'r1').center[0]).toBeGreaterThan(0);
  expect(join(threeR, 'top').center[0]).toBeGreaterThan(0);
  expect(join(threeR, 'top').center[2]).toBeGreaterThan(34);
  expect(join(threeR, 'top').style?.family).toBe('autocannon');
  expect(join(threeD, 'top').style?.family).toBe('laser');
  expect(partsOf(threeR, 'top').map((p) => p.size)).not.toEqual(
    partsOf(threeD, 'top').map((p) => p.size),
  );
  expect(partsOf(threeR, 'l1')).toEqual(partsOf(threeD, 'l1'));
  expect(
    threeR.filter((p) => p.style?.family === 'ppc' && p.id.endsWith('/join')),
  ).toHaveLength(2);
  expect(threeR.map((p) => p.id)).not.toContain('crest');
});
it('keeps both Atlas arrays separate, on the left, with two distinct rear fittings', () => {
  const equipment = [
    mount('lt-big', 'lrm-20', L.LEFT_TORSO),
    mount('lt-small', 'srm-6', L.LEFT_TORSO),
    mount('rt', 'ac-20', L.RIGHT_TORSO),
    ...['a', 'b'].map((instance) =>
      mount(instance, 'medium-laser', L.CENTER_TORSO, { isRearMounted: true }),
    ),
  ];
  const frame = buildEquippedModel(atlas, { equipment, detail: 4 });
  const count = (id: string) =>
    partsOf(frame, id).filter((p) => p.id.includes('/tile-')).length;
  expect([count('lt-big'), count('lt-small')]).toEqual([20, 6]);
  expect(join(frame, 'lt-big').center[0]).toBeLessThan(-14);
  expect(join(frame, 'lt-small').center[0]).toBeLessThan(0);
  expect(join(frame, 'rt').center[0]).toBeGreaterThan(0);
  expect(join(frame, 'a').center[0]).not.toBe(join(frame, 'b').center[0]);
  for (const id of ['a', 'b']) {
    const rear = join(frame, id);
    expect(rear.center[1]).toBeLessThan(-9);
    expect(
      partsOf(frame, id).find((p) => p.id.endsWith('/lens'))!.center[1],
    ).toBeLessThan(rear.center[1]);
  }
});
it('moves and removes one item without a guessed position or a duplicate for split cells', () => {
  const make = (location?: L) =>
    buildEquippedModel(mad, {
      detail: 2,
      equipment: [
        mount('one', 'ppc', location, {
          splitSlots: { location: L.LEFT_TORSO, slots: [2] },
        }),
      ],
    });
  expect(join(make(L.RIGHT_ARM), 'one').center[0]).toBeGreaterThan(0);
  expect(join(make(L.LEFT_ARM), 'one').center[0]).toBeLessThan(0);
  expect(make(L.LEFT_ARM).filter((p) => p.id.endsWith('/join'))).toHaveLength(
    1,
  );
  expect(make().some((p) => p.mount)).toBe(false);
});
it('exposes internals only on request without moving body fittings', () => {
  const equipment = [
    ...stock,
    mount('cool', 'double-heat-sink', L.LEFT_ARM),
    mount('x', 'unknown-item', L.RIGHT_TORSO),
  ];
  const outside = buildEquippedModel(mad, { equipment, detail: 2 });
  const inside = buildEquippedModel(mad, {
    equipment,
    detail: 2,
    showInternals: true,
  });
  expect(partsOf(outside, 'cool')).toHaveLength(0);
  expect(join(inside, 'cool').style?.internal).toBe(true);
  expect(join(inside, 'x').style?.family).toBe('utility');
  expect(partsOf(inside, 'l1')).toEqual(partsOf(outside, 'l1'));
  expect(partsOf(inside, 'top')).toEqual(partsOf(outside, 'top'));
});
it('uses smaller real features at each level and keeps the frame and attachments stable', () => {
  const levels = ([1, 2, 4] as const).map((detail) =>
    buildEquippedModel(mad, { detail, equipment: stock }),
  );
  const [coarse, medium, fine] = levels;
  for (const [i, parts] of levels.entries()) {
    expect(parts.find((p) => p.id === 'torso')).toEqual(
      coarse.find((p) => p.id === 'torso'),
    );
    expect(join(parts, 'top').center).toEqual(join(coarse, 'top').center);
    expect(
      Math.min(
        ...parts
          .filter((p) => p.id.startsWith('fine-') || !p.mount)
          .flatMap((p) => p.size),
      ),
    ).toBe(1 / 2 ** i);
  }
  expect(partsOf(fine, 'l1').length).toBeGreaterThan(
    partsOf(medium, 'l1').length,
  );
  expect(partsOf(medium, 'l1').length).toBeGreaterThan(
    partsOf(coarse, 'l1').length,
  );
});
it('orders dense locations by critical slot independently of input order, without stacking duplicates', () => {
  const mounts = Array.from({ length: 12 }, (_, i) =>
    mount('part' + i, 'small-laser', L.RIGHT_TORSO, { slots: [(i + 1) % 12] }),
  );
  const a = buildEquippedModel(mad, { equipment: mounts, detail: 4 });
  const b = buildEquippedModel(mad, {
    equipment: [...mounts].reverse(),
    detail: 4,
  });
  expect(a).toEqual(b);
  expect(new Set(a.map((p) => p.id)).size).toBe(a.length);
  expect(
    new Set(mounts.map((m) => join(a, m.instanceId).center.join(','))).size,
  ).toBe(12);
  const swapped = buildEquippedModel(mad, {
    equipment: mounts.map((m) => ({ ...m, slots: [11 - m.slots![0]] })),
    detail: 4,
  });
  expect(join(swapped, 'part1').center).not.toEqual(join(a, 'part1').center);
});
it.each([
  ['tripod', [L.LEFT_LEG, L.CENTER_LEG, L.RIGHT_LEG]],
  [
    'carrier',
    [L.FRONT_LEFT_LEG, L.REAR_LEFT_LEG, L.FRONT_RIGHT_LEG, L.REAR_RIGHT_LEG],
  ],
  ['treads', [L.FRONT_LEFT_LEG, L.REAR_RIGHT_LEG]],
  ['winged', [L.NOSE, L.RIGHT_WING, L.LEFT_WING, L.AFT, L.FUSELAGE]],
  [
    'stride',
    [
      L.LEFT_ARM,
      L.RIGHT_ARM,
      L.HEAD,
      L.CENTER_TORSO,
      L.LEFT_TORSO,
      L.RIGHT_TORSO,
      L.LEFT_LEG,
      L.RIGHT_LEG,
    ],
  ],
] as const)('anchors the correct body groups on %s', (stance, locations) => {
  const sample = workshopRoster.find((item) => item.stance === stance)!;
  const equipment = locations.map((l) => mount(l, 'medium-laser', l));
  const result = buildEquippedModel(sample, { equipment, detail: 4 });
  for (const m of equipment) {
    const p = join(result, m.instanceId);
    expect(p.group).toBe(
      m.location!.includes('Leg') ? MechPartGroup.Lower : MechPartGroup.Upper,
    );
    expect(p.center[2] - p.size[2] / 2).toBeGreaterThan(0);
    if (m.location!.includes('Right')) expect(p.center[0]).toBeGreaterThan(0);
    if (m.location!.includes('Left')) expect(p.center[0]).toBeLessThan(0);
  }
  expect(
    new Set(equipment.map((m) => join(result, m.instanceId).center.join(',')))
      .size,
  ).toBe(equipment.length);
});

it.each([
  ['hunchback-hbk-4g', L.RIGHT_TORSO, 'ac-20', 6.5, 41.5],
  ['archer-arc-2r', L.LEFT_TORSO, 'lrm-20', -17, 49],
  ['archer-arc-2r', L.RIGHT_TORSO, 'lrm-20', 17, 49],
  ['griffin-grf-1n', L.RIGHT_TORSO, 'lrm-10', 15.5, 48],
  ['thunderbolt-tdr-5s', L.RIGHT_TORSO, 'lrm-15', 14.5, 43],
  ['shadow-hawk-shd-2h', L.LEFT_TORSO, 'ac-5', -14.5, 35],
  ['shadow-hawk-shd-2h', L.RIGHT_TORSO, 'lrm-5', 14.5, 35],
  ['catapult-cplt-c1', L.LEFT_ARM, 'lrm-15', -17.5, 41.5],
  ['catapult-cplt-c1', L.RIGHT_ARM, 'lrm-15', 17.5, 41.5],
  ['battlemaster-blr-1g', L.LEFT_TORSO, 'srm-6', -14.5, 50],
  ['warhammer-whm-6r', L.RIGHT_TORSO, 'srm-6', 19, 42.5],
  ['wolverine-wvr-6r', L.HEAD, 'medium-laser', 5, 43],
  ['locust-lct-1v', L.CENTER_TORSO, 'medium-laser', 0, 28],
] as const)(
  'places %s %s on its own fitting and removes the support on reversal',
  (id, location, equipmentId, x, z) => {
    const model = (rear: boolean) =>
      buildEquippedModel(body(id), {
        detail: 4,
        equipment: [mount('a', equipmentId, location, { isRearMounted: rear })],
      });
    const front = model(false);
    expect(join(front, 'a').center).toEqual([x, expect.any(Number), z]);
    const rear = model(true);
    expect(join(rear, 'a').center[1]).toBeLessThan(join(front, 'a').center[1]);
    expect(partsOf(rear, 'a').some((p) => p.id.endsWith('/plinth'))).toBe(
      false,
    );
  },
);

it('reserves the Wolverine upper launcher row only while the launcher is fitted', () => {
  const frame = body('wolverine-wvr-6r');
  const laser = mount('secondary', 'medium-laser', L.LEFT_TORSO);
  const alone = buildEquippedModel(frame, { equipment: [laser], detail: 4 });
  const both = buildEquippedModel(frame, {
    equipment: [laser, mount('primary', 'srm-4', L.LEFT_TORSO)],
    detail: 4,
  });
  const top = Math.max(
    ...partsOf(both, 'secondary').map((p) => p.center[2] + p.size[2] / 2),
  );
  const bottom = Math.min(
    ...partsOf(both, 'primary').map((p) => p.center[2] - p.size[2] / 2),
  );
  expect(top).toBeLessThanOrEqual(bottom);
  expect(join(alone, 'secondary').center[2]).toBeGreaterThan(
    join(both, 'secondary').center[2],
  );
});

it('seats left torso weapons below the Hunchback cockpit, even with a head laser', () => {
  const model = buildEquippedModel(body('hunchback-hbk-4g'), {
    equipment: [
      mount('laser', 'small-laser', L.HEAD),
      mount('missiles', 'srm-6', L.LEFT_TORSO),
    ],
    detail: 4,
  });
  const head = model.find((p) => p.id === 'head')!;
  const low = head.center[2] - head.size[2] / 2;
  expect(
    Math.max(
      ...partsOf(model, 'missiles').map((p) => p.center[2] + p.size[2] / 2),
    ),
  ).toBeLessThanOrEqual(low);
  const socket = join(model, 'missiles');
  expect(socket.center[1] - socket.size[1] / 2).toBeLessThanOrEqual(7);
});
it('keeps replacement weapons between both King Crab pincer tips', () => {
  const model = buildEquippedModel(body('king-crab-kgc-0000'), {
    equipment: [
      mount('left', 'gauss-rifle', L.LEFT_ARM),
      mount('right', 'gauss-rifle', L.RIGHT_ARM),
    ],
    detail: 4,
  });
  for (const side of ['left', 'right']) {
    const socket = join(model, side);
    expect(socket.center[1] - socket.size[1] / 2).toBeCloseTo(8);
    for (const part of partsOf(model, side)) {
      expect(
        Math.abs(part.center[0]) - part.size[0] / 2,
      ).toBeGreaterThanOrEqual(19);
      expect(Math.abs(part.center[0]) + part.size[0] / 2).toBeLessThanOrEqual(
        23,
      );
    }
  }
});
