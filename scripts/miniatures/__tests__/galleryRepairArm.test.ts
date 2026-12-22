/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as Config } from '@/types/unit/BattleMechInterfaces';

import { moveShells } from '../gallery/moveShells';
import { repairArm } from '../gallery/repairArm';
import { stripMesh } from '../gallery/stripMesh';

function box(
  group: G,
  at: FrameVec3,
  size: FrameVec3,
  material = M.Armor,
): IMiniatureSurface {
  const mesh = new BoxGeometry(...size).translate(...at);
  return {
    group,
    material,
    positions: new Float32Array(mesh.getAttribute('position').array),
    normals: new Float32Array(mesh.getAttribute('normal').array),
    indices: new Uint32Array(mesh.getIndex()!.array),
  };
}

function fixture(sign: number) {
  const left = sign < 0;
  const base = box(G.Lower, [0, 0, 2.5], [6, 6, 5], M.Frame);
  const chest = box(G.Upper, [0, 0, 8], [10, 4, 6]);
  const shoulder = box(G.Upper, [6 * sign, 0, 8], [3, 3, 4]);
  const link = box(G.Upper, [7 * sign, 3.5, 5.75], [3, 8, 2.5], M.Weapon);
  const tip = (y: number, high: boolean) =>
    box(
      high ? G.Upper : G.Lower,
      [7 * sign, y, high ? 5.5 : 4.5],
      [1, 1, 1],
      M.Trim,
    );
  const fingers = [tip(6.5, false), tip(8.5, false)];
  // Two upper loops join only below the waist, at the base of the palm.
  const bridge = box(G.Lower, [7 * sign, 7.5, 3.5], [1, 1, 1], M.Trim);
  const caps = [tip(6.5, true), tip(8.5, true)];
  const arm = left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM;
  const torso = left ? S.LEFT_TORSO : S.RIGHT_TORSO;
  const elbow = left ? S.LEFT_FOREARM : S.RIGHT_FOREARM;
  const hand = left ? S.LEFT_HAND : S.RIGHT_HAND;
  const cuts: ISectionCut[] = [
    {
      section: torso,
      group: G.Upper,
      mode: Mode.CLIP_AND_CAP,
      plane: { point: [3 * sign, 0, 0], normal: [sign, 0, 0] },
    },
    {
      section: arm,
      group: G.Upper,
      mode: Mode.REMOVE_SHELLS,
      plane: { point: [5.8 * sign, 0, 0], normal: [sign, 0, 0] },
    },
    ...[elbow, hand].map(
      (section, i): ISectionCut => ({
        section,
        group: G.Upper,
        mode: Mode.CLIP_AND_CAP,
        clipBounds: true,
        plane: { point: [0, i ? 5.7 : 3, 0], normal: [0, 1, 0] },
        bounds: {
          lo: [left ? -10 : 5.8, -4, 4.5],
          hi: [left ? -5.8 : 10, 10, 11],
        },
      }),
    ),
  ];
  const core = [base, chest, shoulder, link, ...fingers, bridge];
  return {
    base,
    chest,
    shoulder,
    link,
    bridge,
    tip,
    fingers,
    caps,
    core,
    body: [...core, ...caps],
    cuts,
    arm,
    elbow,
    hand,
    torso,
  };
}

describe('exact waist rims on a hanging part of the artist arm', () => {
  it('lets one palm rejoin its two upper patches only on the arm path', () => {
    const { body } = fixture(-1);
    const before = surfaceDigest(body);
    expect(moveShells(body, G.Lower, [1])).toBeUndefined();
    expect(moveShells(body, G.Lower, [1], 'waist-rim')).toBeUndefined();
    const result = moveShells(body, G.Lower, [1], 'arm-rim');
    expect(result?.triangles).toBe(36);
    expect(stripMesh(result!.surfaces, G.Upper).shells.length).toBe(
      stripMesh(body, G.Upper).shells.length - 1,
    );
    expect(surfaceDigest(body)).toBe(before);
  });
  it('requires a complete matching rim for each of several independent wrist pieces', () => {
    const { body, bridge, tip } = fixture(1);
    const separate = body.filter((s) => s !== bridge);
    expect(moveShells(separate, G.Lower, [1, 2], 'arm-rim')?.triangles).toBe(
      24,
    );
    // This extension touches the first upper patch at its edge, but it
    // has no matching lower wall. Counting welded shells alone misses it.
    const extended = [...separate, tip(5.5, true)];
    expect(moveShells(extended, G.Lower, [1, 2], 'arm-rim')).toBeUndefined();
  });
  it.each(['missing', 'co-wound', 'duplicate'])(
    'rejects a single %s side edge, even with both caps present',
    (kind) => {
      const { core, caps } = fixture(1);
      const [a, b] = caps;
      const indices = [...a.indices];
      const side = indices.findIndex(
        (_, i) =>
          i % 3 === 0 &&
          indices.slice(i, i + 3).filter((v) => a.positions[3 * v + 2] === 5)
            .length === 2,
      );
      expect(side).toBeGreaterThanOrEqual(0);
      if (kind === 'missing') indices.splice(side, 3);
      if (kind === 'co-wound')
        [indices[side], indices[side + 1]] = [indices[side + 1], indices[side]];
      if (kind === 'duplicate') indices.push(...indices.slice(side, side + 3));
      const damaged = [
        ...core,
        { ...a, indices: Uint32Array.from(indices) },
        b,
      ];
      expect(moveShells(damaged, G.Lower, [1], 'arm-rim')).toBeUndefined();
    },
  );
  it('rejects a vertex-only weld, a third patch, or a transfer in reverse', () => {
    const { core, caps, body, tip } = fixture(-1);
    const corner = box(G.Upper, [-6, 8.5, 6], [1, 1, 2]);
    expect(
      moveShells([...core, caps[0], corner], G.Lower, [1], 'arm-rim'),
    ).toBeUndefined();
    // Attach a third palm patch through a second low bridge.
    const extra = box(G.Lower, [-7, 9.5, 3.5], [1, 1, 1], M.Trim);
    const more = [...body, extra, tip(10.5, false), tip(10.5, true)];
    expect(moveShells(more, G.Lower, [1], 'arm-rim')).toBeUndefined();
    expect(moveShells(body, G.Upper, [3], 'arm-rim')).toBeUndefined();
  });
});

describe('anatomical ownership across a conversion waist', () => {
  it.each([-1, 1])(
    'reconstructs the whole fist and forearm on side %s without touching the body',
    (sign) => {
      const {
        body,
        cuts,
        hand,
        arm,
        torso,
        elbow,
        base,
        chest,
        shoulder,
        link,
      } = fixture(sign);
      const before = surfaceDigest(body);
      const result = repairArm(body, cuts, Config.BIPED)!;
      expect(result?.repairs).toEqual([
        { section: hand, shells: [1], triangles: 36 },
      ]);
      expect(surfaceDigest(body)).toBe(before);
      expect(result.surfaces.reduce((n, s) => n + s.indices.length, 0)).toBe(
        body.reduce((n, s) => n + s.indices.length, 0),
      );
      expect(result.surfaces.filter((s) => s.group === G.Lower)).toEqual([
        base,
      ]);
      expect(result.cuts[0]).toBe(cuts[0]);
      expect(result.cuts[1]).toBe(cuts[1]);
      for (const c of result.cuts.slice(2)) {
        expect(c.mode).toBe(Mode.REMOVE_SHELLS);
        expect(c.clipBounds).toBeUndefined();
      }
      for (const [section, kept] of [
        [hand, [base, chest, shoulder, link]],
        [elbow, [base, chest, shoulder]],
        [arm, [base, chest]],
      ] as const) {
        const lost = segmentBodySurfaces(
          result.surfaces,
          sectionSubtree(section, Config.BIPED),
          result.cuts,
        );
        expect(lost.capTriangles).toBe(0);
        expect(lost.surfaces.map((s) => s.indices.length)).toEqual(
          kept.map((s) => s.indices.length),
        );
        expect(lost.surfaces.some((s) => s.material === M.Trim)).toBe(false);
        expect(lost.surfaces.filter((s) => s.group === G.Lower)).toEqual([
          base,
        ]);
      }
      const damaged = segmentBodySurfaces(
        result.surfaces,
        sectionSubtree(torso, Config.BIPED),
        result.cuts,
      );
      expect(damaged.surfaces.some((s) => s.material === M.Trim)).toBe(false);
      expect(
        repairArm(result.surfaces, result.cuts, Config.BIPED),
      ).toBeUndefined();
    },
  );
  it('rejects a free-floating forearm panel or an unsupported elbow', () => {
    const { body, cuts, shoulder } = fixture(1);
    const panel = box(G.Upper, [7, 4, 9], [1, 1, 1]);
    expect(repairArm([...body, panel], cuts, Config.BIPED)).toBeUndefined();
    expect(
      repairArm(
        body.filter((s) => s !== shoulder),
        cuts,
        Config.BIPED,
      ),
    ).toBeUndefined();
  });
  it('does not move lower armor, add an unrelated panel, or claim an absent hand', () => {
    const { body, cuts, base, link } = fixture(-1);
    const lower = box(G.Lower, [-7, 7, 1.75], [3, 2, 3.5], M.Frame);
    const panel = box(G.Upper, [-7, 8, 9], [1, 1, 1]);
    for (const other of [lower, panel])
      expect(repairArm([...body, other], cuts, Config.BIPED)).toBeUndefined();
    expect(
      repairArm(
        body.filter((s) => s !== link),
        cuts,
        Config.BIPED,
      ),
    ).toBeUndefined();
    expect(repairArm(body, cuts.slice(0, 3), Config.BIPED)).toBeUndefined();
    expect(repairArm(body, cuts, Config.QUAD)).toBeUndefined();
    const leg: ISectionCut = {
      section: S.LEFT_THIGH,
      group: G.Lower,
      mode: Mode.CLIP_AND_CAP,
      plane: { point: [0, 0, 4], normal: [0, 0, -1] },
    };
    expect(repairArm(body, [...cuts, leg], Config.BIPED)).toBeUndefined();
    expect(repairArm([base], cuts, Config.BIPED)).toBeUndefined();
  });
});
