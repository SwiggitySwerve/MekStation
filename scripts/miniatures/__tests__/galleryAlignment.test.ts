/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { fireEvent, within } from '@testing-library/react';

import type { ICustomWeaponPlacement } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  applyFrame,
  IDENTITY_FRAME,
  invertFrame,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { forwardBoreSlope } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from '../gallery/types';

import { stockAlignment, swapAlignment } from '../gallery/alignment';
import { fitBarrels } from '../gallery/barrels';
import { detailComparison } from '../gallery/registration';
import {
  renderGalleryReview,
  summarizeGalleryReview,
  type IReviewRow,
} from '../gallery/review';
import { HEEL_INSET } from '../gallery/seats';

const rack: IMiniatureMount = {
  instanceId: 'rack-1',
  equipmentId: 'srm-2',
  name: 'SRM 2',
  location: MechLocation.LEFT_ARM,
};
const laser: IMiniatureMount = {
  ...rack,
  instanceId: 'laser',
  equipmentId: 'medium-laser',
  name: 'Medium Laser',
};
const station = 'la-front';
const placed = (mount: IMiniatureMount): ICustomWeaponPlacement => ({
  instanceId: mount.instanceId,
  hardpointId: station,
  section: SectionId.LEFT_FOREARM,
  style: weaponModuleStyle(mount)!,
});
const report: IReviewRow = {
  referenceId: 'fixture',
  modelId: 'model',
  chassis: 'Fixture',
  configuration: 'Biped',
  stockId: 'fixture-a',
  variantIds: ['fixture-a'],
  variants: 1,
  clear: 1,
  seats: 1,
  removed: 1,
  issues: [],
  views: false,
  checks: {
    registration: true,
    custom: true,
    geometry: true,
    sections: true,
    removals: true,
    paired: 1,
    requested: 1,
  },
};

function measuredRack(rear = false) {
  const sign = rear ? -1 : 1;
  const rest: IFrame = {
    origin: [25, 44, 91],
    scale: 2,
    forward: [sign / 2, sign / 2, sign * Math.SQRT1_2],
    up: [-Math.SQRT1_2, Math.SQRT1_2, 0],
  };
  // Offset the lip so depth cannot be measured as a distance from the pivot.
  const profile = {
    outline: [
      [1, -1],
      [5, -1],
      [5, 2],
      [1, 2],
    ] as const,
    wells: [
      { x: 2, z: 0, radius: 0.8 },
      { x: 4, z: 0, radius: 0.8 },
    ],
  };
  const seat: ISeatHardpoint = {
    id: station,
    section: SectionId.LEFT_FOREARM,
    location: MechLocation.LEFT_ARM,
    facing: rear ? HardpointFacing.REAR : HardpointFacing.FRONT,
    group: MechPartGroup.Upper,
    anchor: { kind: HardpointAnchorKind.SEAT, seatId: station, rest },
    podFace: { width: 4, height: 3, front: 4, profile },
    emptyCover: { width: 4, height: 3, depth: 4.5 },
  };
  const root: IRemoval = {
    kind: 'shell',
    location: seat.location,
    rear,
    center: applyFrame(rest, [0, HEEL_INSET, 0]),
    width: 8,
    height: 6,
    reach: 7.12,
    openings: 2,
    capTriangles: 0,
    removedTriangles: 40,
    face: {
      ...profile,
      width: 8,
      height: 6,
      frame: { ...rest, origin: applyFrame(rest, [0, 4, 0]) },
    },
  };
  return { seat, root };
}

const SIZING = { tonnage: 65 };

/** A reviewed bracket which holds the rack and the laser side by side. */
const bracket = [
  {
    slots: [rack, laser].map((mount, i) => ({
      style: placed(mount).style,
      frame: { ...IDENTITY_FRAME, origin: [i * 8, 0, 0] as const },
    })),
  },
];

describe('stock alignment from final weapon geometry', () => {
  function fixture(rear = false) {
    const { seat, root } = measuredRack(rear);
    const weapon = { ...rack, isRearMounted: rear };
    return {
      level: MountLevel.Studio,
      sizing: SIZING,
      seats: [seat],
      paired: [root],
      placements: [placed(weapon)],
      loadout: [weapon],
      details: detailComparison([seat], [seat]),
    };
  }

  it.each([false, true])(
    'measures the offset lip in its rolled, pitched frame, rear=%s',
    (rear) => {
      const rows = stockAlignment(fixture(rear));
      expect(rows).toHaveLength(1);
      const result = rows[0],
        sign = rear ? -1 : 1;
      expect(result).toMatchObject({
        level: 'studio',
        seat: station,
        style: rack.name,
        instanceId: rack.instanceId,
        source: 'Measured launcher',
      });
      expect(result.issue).toBeUndefined();
      expect(result.yaw).toBeCloseTo(sign * 45);
      expect(result.pitch).toBeCloseTo(sign * 45);
      expect(result.roll).toBeCloseTo(sign * 90);
      expect(result.width).toBeCloseTo(8, 4);
      expect(result.height).toBeCloseTo(6, 4);
      expect(result.depth).toBeCloseTo(7.12, 4);
    },
  );

  it('reports an oblique drill separately from the rotated launcher plate in the viewer', () => {
    const base = fixture();
    const [seat] = base.seats;
    const pod = seat.podFace!;
    const profile = {
      ...pod.profile!,
      boreSlope: forwardBoreSlope(seat.anchor.rest),
    };
    const panel = { ...seat, podFace: { ...pod, profile } };
    const [row] = stockAlignment({ ...base, seats: [panel] });
    expect(row.source).toBe('Measured launcher');
    expect(row.yaw).toBeCloseTo(45);
    expect(row.pitch).toBeCloseTo(45);
    expect(row.bore).toEqual({ yaw: 0, pitch: 0 });
    expect(stockAlignment(base)[0].bore).toBeUndefined();
    const shared = stockAlignment({
      ...base,
      seats: [{ ...panel, weaponLayouts: bracket }],
      placements: [placed(rack), placed(laser)],
    });
    expect(shared.every((m) => m.bore === undefined)).toBe(true);
    document.open();
    document.write(renderGalleryReview([{ ...report, alignment: [row] }]));
    document.close();
    const table = within(document.body).getByRole('table');
    expect(table).toHaveTextContent(/Plate.*Bore yaw 0.0°.*pitch 0.0°/i);
    expect(table).toHaveTextContent('45.0°');
  });

  it('measures the actual custom mesh, its drill and its damage owner separately from stock', () => {
    const base = fixture();
    const [seat] = base.seats;
    const pod = seat.podFace!;
    const panel = {
      ...seat,
      podFace: {
        ...pod,
        profile: {
          ...pod.profile!,
          boreSlope: forwardBoreSlope(seat.anchor.rest),
        },
      },
    };
    const lrm = {
      ...rack,
      instanceId: 'custom-launcher',
      equipmentId: 'lrm-20',
      name: 'LRM 20',
    };
    const order = [placed(lrm)];
    const hardware = seatHardware(panel, [order[0].style], base.level, SIZING);
    const box = { hero: { x: 19, y: 2, width: 40, height: 31 } };
    const locate = jest.fn(() => box);
    const input = {
      ...base,
      seats: [panel],
      placements: order,
      loadout: [lrm],
      locate,
    };
    const [mounted] = swapAlignment(input, [lrm.instanceId]);
    expect(locate).toHaveBeenCalledWith(hardware.weapons[0]);
    expect(mounted).toMatchObject({
      seat: station,
      style: 'LRM 20',
      instanceId: 'custom-launcher',
      level: 'studio',
      section: SectionId.LEFT_FOREARM,
      lost: true,
      focus: box,
      bore: { yaw: 0, pitch: 0 },
    });
    expect(mounted.yaw).toBeCloseTo(45);
    expect(mounted.width).toBeCloseTo(8, 4);
    // The back of a slanted sleeve can extend past the face. Measure the
    // actual emitted points in the seat frame rather than the flat outline.
    const inverse = invertFrame(seat.anchor.rest);
    const heights = hardware.weapons[0].flatMap(({ positions, indices }) =>
      Array.from(
        indices,
        (i) =>
          applyFrame(inverse, [
            positions[i * 3],
            positions[i * 3 + 1],
            positions[i * 3 + 2],
          ])[2] * seat.anchor.rest.scale,
      ),
    );
    expect(mounted.height).toBeCloseTo(
      Math.max(...heights) - Math.min(...heights),
      5,
    );
    expect(mounted.height).toBeGreaterThan(pod.height * seat.anchor.rest.scale);
    expect(mounted.depth).toBeCloseTo(7.12, 4);
    const [intact] = swapAlignment({ ...input, locate: undefined }, []);
    expect(intact.lost).toBe(false);
    expect(intact.focus).toBeUndefined();
    expect(stockAlignment(base)[0].style).toBe('SRM 2');
  });

  it('keeps an inferred launcher on an empty armor outline visibly unmeasured', () => {
    const base = fixture();
    const [seat] = base.seats;
    const pod = seat.podFace!;
    const panel = {
      ...seat,
      podFace: { ...pod, profile: { outline: pod.profile!.outline } },
    };
    const [row] = stockAlignment({ ...base, paired: [], seats: [panel] });
    expect(row.source).toBe('Fitted seat');
    expect(row.issue).toContain('Original axis unmeasured');
    expect(row.width).toBeGreaterThan(0);
  });

  it('flags a stepped launcher flattened to one plane despite the measured bore centers', () => {
    const base = fixture();
    const origin = base.paired[0];
    const face = { ...origin.face!, projected: true as const };
    const [record] = stockAlignment({ ...base, paired: [{ ...origin, face }] });
    expect(record.source).toBe('Measured launcher');
    expect(record.issue).toMatch(/stepped wells.*main launcher face/i);
    expect(stockAlignment(base)[0].issue).toBeUndefined();
  });

  it('projects each actual fitted weapon separately in a shared seat only when views are requested', () => {
    const base = fixture();
    const seat = {
      ...base.seats[0],
      podFace: undefined,
      emptyCover: undefined,
      weaponLayouts: bracket,
    };
    const placements = [placed(rack), placed(laser)];
    const input = {
      ...base,
      seats: [seat],
      placements,
      loadout: [laser, rack],
      paired: [],
    };
    const rendered = seatHardware(
      seat,
      placements.map((p) => p.style),
      input.level,
      SIZING,
    );
    const frames = [
      { front: { x: 33, y: 89, width: 36, height: 19 } },
      { front: { x: 76, y: 85, width: 13, height: 18 } },
    ];
    const locate = jest
      .fn()
      .mockReturnValueOnce(frames[0])
      .mockReturnValueOnce(frames[1]);
    const rows = stockAlignment({ ...input, locate });
    expect(locate).toHaveBeenCalledTimes(2);
    for (const [index, row] of rows.entries()) {
      expect(locate).toHaveBeenNthCalledWith(
        index + 1,
        rendered.weapons[index],
      );
      expect(row.focus).toEqual(frames[index]);
    }
    expect(stockAlignment(input).every((row) => !row.focus)).toBe(true);
  });

  it('reports a measured barrel at its actual pivot, and leaves a vertical bore’s yaw and roll undefined', () => {
    const base = fixture();
    const original = base.seats[0];
    const rest = original.anchor.rest;
    const seat = { ...original, podFace: undefined, emptyCover: undefined };
    const axis = {
      frame: {
        ...rest,
        scale: 1,
        origin: applyFrame(rest, [0, HEEL_INSET + 3, 0]),
      },
      reach: 6,
      width: 2,
      height: 1.5,
    };
    const root = {
      ...base.paired[0],
      openings: undefined,
      face: undefined,
      axis,
    };
    const [gun] = fitBarrels([root], [seat]);
    const input = {
      ...base,
      paired: [root],
      seats: [gun],
      placements: [placed(laser)],
      loadout: [laser],
      details: detailComparison([gun], [gun]),
    };
    const [measurement] = stockAlignment(input);
    expect(measurement.source).toBe('Measured barrel');
    expect(measurement.issue).toBeUndefined();
    // Thickness comes from the table, the muzzle from the artist's print.
    const table = gunExtents(placed(laser).style, base.level, SIZING);
    expect(measurement.width).toBeCloseTo(table.width, 4);
    expect(measurement.height).toBeCloseTo(table.height, 4);
    expect(measurement.depth).toBeCloseTo(6, 4);
    // Its twin on a plain seat is reported at the length it is drawn with.
    const twin = {
      ...seat,
      id: 'ra-front',
      section: SectionId.RIGHT_FOREARM,
      location: MechLocation.RIGHT_ARM,
    };
    const other = { ...laser, instanceId: 'twin', location: twin.location };
    const { id: hardpointId, section } = twin;
    const [, second] = stockAlignment({
      ...input,
      seats: [gun, twin],
      placements: [placed(laser), { ...placed(other), hardpointId, section }],
      loadout: [laser, other],
      details: detailComparison([gun, twin], [gun, twin]),
    });
    expect(second.seat).toBe(hardpointId);
    expect(second.depth).toBeCloseTo(6, 4);
    const envelope = {
      ...gun,
      barrelFit: { ...gun.barrelFit!, estimated: true as const },
    };
    const [estimated] = stockAlignment({ ...input, seats: [envelope] });
    expect(estimated.source).toBe('Barrel envelope');
    expect(estimated.issue).toMatch(/axis unmeasured/i);
    const vertical: IFrame = { ...rest, forward: [0, 0, 1], up: [0, -1, 0] };
    const [up] = stockAlignment({
      ...input,
      seats: [{ ...gun, anchor: { ...gun.anchor, rest: vertical } }],
    });
    expect(up).toMatchObject({
      yaw: null,
      pitch: 90,
      roll: null,
      issue: expect.stringMatching(/vertical bore/i),
    });
  });

  it('draws a bell at the table thickness whatever face the socket describes', () => {
    const base = fixture(),
      rest = base.seats[0].anchor.rest;
    const flamer = {
      ...laser,
      name: 'Flamer',
      instanceId: 'flame',
      equipmentId: 'flamer',
    };
    const seat = {
      ...base.seats[0],
      podFace: undefined,
      emptyCover: undefined,
    };
    function at(width: number, reach: number) {
      const root = {
        ...base.paired[0],
        openings: undefined,
        face: undefined,
        axis: {
          frame: {
            ...rest,
            scale: 1,
            origin: applyFrame(rest, [0, HEEL_INSET + reach / rest.scale, 0]),
          },
          reach,
          width,
          height: width,
        },
      };
      const [gun] = fitBarrels([root], [seat]);
      return stockAlignment({
        ...base,
        paired: [root],
        seats: [gun],
        placements: [placed(flamer)],
        loadout: [flamer],
        details: detailComparison([gun], [gun]),
      })[0];
    }
    const table = gunExtents(placed(flamer).style, base.level, SIZING);
    for (const [width, reach] of [
      [2, 7],
      [8, 8],
      [6, 1],
    ]) {
      const bell = at(width, reach);
      expect(bell.width).toBeCloseTo(table.width, 4);
      expect(bell.height).toBeCloseTo(table.height, 4);
      expect(bell.depth).toBeCloseTo(reach, 4);
      expect(bell.issue).toBeUndefined();
    }
  });

  it('replays shared occupancy and excludes socket support, preserving stock instance labels and physical scale', () => {
    const base = fixture();
    const socket = {
      ...base.seats[0],
      podFace: undefined,
      emptyCover: undefined,
      weaponLayouts: bracket,
    };
    const placements = [placed(rack), placed(laser)];
    const rows = stockAlignment({
      ...base,
      level: MountLevel.Board,
      seats: [socket],
      placements,
      loadout: [laser, rack],
      paired: [],
    });
    expect(rows.map((r) => r.style)).toEqual([rack.name, laser.name]);
    const rest = { ...IDENTITY_FRAME, scale: socket.anchor.rest.scale };
    const flat = { ...socket, anchor: { ...socket.anchor, rest } };
    const { weapons } = seatHardware(
      flat,
      placements.map((p) => p.style),
      MountLevel.Board,
      SIZING,
    );
    for (const [i, result] of rows.entries()) {
      const { lo, hi } = groupBounds(weapons[i], socket.group);
      expect(result.width).toBeCloseTo(hi[0] - lo[0], 4);
      expect(result.height).toBeCloseTo(hi[2] - lo[2], 4);
      expect(result.depth).toBeCloseTo(hi[1] - HEEL_INSET * rest.scale, 4);
      expect(result.level).toBe('board');
      expect(result.issue).toMatch(/axis unmeasured/i);
    }
  });

  it('attributes detail, registration and style diagnostics without claiming successful measurements', () => {
    const base = fixture(),
      seat = base.seats[0],
      root = base.paired[0];
    const different = {
      ...seat,
      anchor: { ...seat.anchor, rest: IDENTITY_FRAME },
    };
    const details = detailComparison([seat], [different]);
    expect(stockAlignment({ ...base, details })[0].issue).toMatch(
      /rotation.*scale.*depth/i,
    );
    const shifted = { ...root, center: [0, 0, 0] as const };
    expect(stockAlignment({ ...base, paired: [shifted] })[0].issue).toMatch(
      /socket/i,
    );
    expect(
      stockAlignment({ ...base, paired: [{ ...root, openings: 3 }] })[0].issue,
    ).toMatch(/style/i);
    expect(
      stockAlignment({
        ...base,
        placements: [placed(laser)],
        loadout: [laser],
      })[0].issue,
    ).toMatch(/style/i);
    const changed = stockAlignment({
      ...base,
      loadout: [{ ...laser, instanceId: rack.instanceId }],
    })[0];
    expect(changed.issue).toMatch(/style/i);
    expect(changed.style).not.toBe(laser.name);
    expect(stockAlignment({ ...base, paired: [] })[0].issue).toMatch(/socket/i);
  });

  it('never invents a measurement for a missing weapon, or a placement for internal equipment', () => {
    const base = fixture();
    const missing = stockAlignment({
      ...base,
      placements: [],
      loadout: [
        rack,
        {
          ...laser,
          instanceId: 'sink',
          name: 'Heat Sink',
          equipmentId: 'heat-sink',
        },
      ],
    });
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatchObject({
      instanceId: rack.instanceId,
      width: null,
      depth: null,
      yaw: null,
      issue: expect.stringMatching(/missing/i),
    });
    const bad = stockAlignment({ ...base, seats: [], paired: [] });
    expect(bad[0]).toMatchObject({
      instanceId: rack.instanceId,
      height: null,
      issue: expect.stringMatching(/missing/i),
    });
  });
});

describe('measured stock hardware in the offline viewer', () => {
  it('includes unresolved registration even when the socket has no fitted weapon to measure', () => {
    const row = {
      ...report,
      checks: { ...report.checks!, registration: false, geometry: false },
      issues: ['studio:seat-collar:Left Arm:front@0'],
    };
    document.open();
    document.write(renderGalleryReview([row]));
    document.close();
    const screen = within(document.body);
    fireEvent.change(
      screen.getByRole('combobox', { name: /filter by result/i }),
      { target: { value: 'alignment' } },
    );
    expect(screen.getByText('Candidate 1 of 1')).toBeVisible();
    expect(
      screen.getByText(/check weapon size and socket alignment/i),
    ).toBeVisible();
  });

  it('shows the requested detail level even with no sheets, without crediting alignment as a placement or geometry decision', () => {
    const high = {
      level: 'studio' as const,
      seat: station,
      style: rack.name,
      yaw: 10,
      pitch: 0,
      roll: 0,
      width: 3,
      height: 4,
      depth: 5,
      source: 'Measured launcher',
      instanceId: rack.instanceId,
    };
    const low = {
      ...high,
      level: 'board' as const,
      depth: 8,
      issue: 'Check scale and depth',
    };
    const row = { ...report, alignment: [high, low] };
    expect(summarizeGalleryReview([row])).toEqual(
      summarizeGalleryReview([report]),
    );
    document.open();
    document.write(renderGalleryReview([row]));
    document.close();
    const screen = within(document.body);
    const table = screen.getByRole('table', { name: /stock.*studio/i });
    expect(table).toHaveTextContent('5.00');
    expect(table).not.toHaveTextContent('8.00');
    expect(table).toHaveTextContent(/measured launcher/i);
    expect(table.querySelector('tbody th')).toHaveAttribute(
      'title',
      expect.stringContaining(rack.instanceId),
    );
    expect(screen.getByText(/armor contact.*muzzle/i)).toBeVisible();
    expect(screen.getByText(/board.*flag|flag.*board/i)).toBeVisible();
    fireEvent.change(screen.getByRole('combobox', { name: /detail level/i }), {
      target: { value: 'board' },
    });
    expect(
      screen.getByRole('table', { name: /stock.*board/i }),
    ).toHaveTextContent('8.00');
    expect(table).not.toHaveTextContent('5.00');
    expect(table).toHaveTextContent('Check scale and depth');
    expect(screen.getByText('1 of 1 stock fits clear')).toBeVisible();
  });
});
