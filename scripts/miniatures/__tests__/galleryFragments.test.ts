/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  ChassisSource,
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { createGalleryVerifier } from '../gallery/verify';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;

function box(group: G, center: FrameVec3, size: FrameVec3): IMiniatureSurface {
  const mesh = new BoxGeometry(...size).translate(...center);
  return {
    group,
    material: M.Armor,
    indices: new Uint32Array(mesh.getIndex()!.array),
    positions: new Float32Array(mesh.getAttribute('position').array),
    normals: new Float32Array(mesh.getAttribute('normal').array),
  };
}

const lower = box(G.Lower, [0, 0, 2], [6, 4, 4]);
const upper = box(G.Upper, [0, 0, 7], [16, 6, 6]);
const torso: ISectionCut = {
  section: S.LEFT_TORSO,
  group: G.Upper,
  mode: SectionCutMode.CLIP_AND_CAP,
  plane: { point: [-3, 0, 0], normal: [-1, 0, 0] },
};
const arm: ISectionCut = {
  ...torso,
  section: S.LEFT_UPPER_ARM,
  plane: { ...torso.plane, point: [-4, 0, 0] },
};
const hand = box(G.Lower, [-6, 0, 4], [2, 2, 2]);
const joint = box(G.Lower, [-6, 0, 2.75], [1, 1, 1]);
const finger = box(G.Lower, [-6, 0, 2], [0.8, 0.8, 1]);

function inspect(body: IMiniatureSurface[], cuts: ISectionCut[] = [torso]) {
  const verifier = createGalleryVerifier(
    body,
    {
      version: 1,
      chassisId: 'fragments',
      source: ChassisSource.GALLERY_CANDIDATE,
      configuration: MechConfiguration.BIPED,
      sections: cuts.map((c) => c.section),
      joints: [],
      hardpoints: [],
      sectionCuts: cuts,
    },
    MountLevel.Board,
    TONNAGE,
  );
  return verifier.checkSections().filter((s) => s.startsWith('cut-fragment:'));
}

describe('artist geometry stranded across pose groups', () => {
  it('reports a newly stranded hand once per loss across materials and overlapping neighbors', () => {
    const base = { ...hand, indices: hand.indices.slice(0, -6) };
    const panel = {
      ...hand,
      material: M.Frame,
      indices: hand.indices.slice(-6),
    };
    const body = [lower, upper, base, joint, finger, panel];
    const expected = [
      'cut-fragment:left-torso@lower[1,2,3]',
      'cut-fragment:left-upper-arm@lower[1,2,3]',
    ];
    expect(inspect(body, [torso, arm])).toEqual(expected);
    expect(inspect(body, [torso, arm])).toEqual(expected);
    expect(
      inspect(body, [
        { ...torso, plane: { point: [3, 0, 0], normal: [1, 0, 0] } },
      ]),
    ).toEqual([]);
  });

  it('requires original surface contact, including when a detail lies entirely inside the other bounds', () => {
    const enclosed = box(G.Lower, [-6, 0, 7], [1, 1, 1]);
    const loose = box(G.Lower, [-6, 8, 4], [1, 1, 1]);
    expect(inspect([lower, upper, enclosed, loose])).toEqual([]);
  });

  it('keeps an entire overlapping cluster when another piece stays supported', () => {
    const core = box(G.Lower, [0, 0, 1], [4, 4, 2]);
    const shared = box(G.Lower, [-4, 0, 4], [3, 2, 1]);
    expect(inspect([core, upper, hand, joint, finger])).toHaveLength(1);
    expect(inspect([core, upper, hand, joint, finger, shared])).toEqual([]);
  });

  it('protects a raised leg that reaches the fitted foot region above the ground', () => {
    const step = box(G.Lower, [-6, 0, 2.5], [1, 1, 4]);
    const foot: ISectionCut = {
      ...torso,
      section: S.LEFT_FOOT,
      group: G.Lower,
      plane: { point: [0, 0, 1], normal: [0, 0, -1] },
      clipBounds: true,
      bounds: { lo: [-8, -1, 0], hi: [-4, 1, 2] },
    };
    expect(inspect([lower, upper, step], [torso, foot])).toEqual([]);
  });

  it('excludes grounded feet, the largest body cluster, and geometry removed by its own cut', () => {
    const foot = box(G.Lower, [-6, 0, 2.25], [1, 1, 4.5]);
    expect(inspect([lower, upper, foot])).toEqual([]);
    const core = box(G.Lower, [-6, 0, 3.5], [4, 4, 4]);
    expect(inspect([core, upper, box(G.Lower, [2, 0, 1], [1, 1, 2])])).toEqual(
      [],
    );
    const head = box(G.Upper, [-6, 0, 4], [2, 2, 2]);
    const ownCut = { ...torso, section: S.HEAD };
    expect(
      inspect(
        [lower, foot, box(G.Upper, [2, 0, 7], [6, 6, 6]), head],
        [ownCut],
      ),
    ).toEqual([]);
    expect(
      inspect([lower, hand, finger], [{ ...torso, group: G.Lower }]),
    ).toEqual([]);
  });

  it('also catches an upper piece supported only on a leg that was removed', () => {
    const small = box(G.Upper, [-3, 0, 2], [1, 1, 1]);
    const thigh: ISectionCut = {
      ...torso,
      group: G.Lower,
      section: S.LEFT_THIGH,
      plane: { point: [-1, 0, 0], normal: [-1, 0, 0] },
    };
    expect(inspect([lower, upper, small], [thigh])).toEqual([
      'cut-fragment:left-thigh@upper[1]',
    ]);
    const other = box(G.Upper, [-3, 1.5, 2], [1, 1, 1]);
    const detail: ISectionCut = {
      ...thigh,
      group: G.Upper,
      mode: SectionCutMode.REMOVE_SHELLS,
      plane: { point: [0, 0, 3], normal: [0, 0, -1] },
      bounds: { lo: [-4, -1, 1], hi: [-2, 1, 3] },
    };
    // Taking one upper shell with the lower limb must not excuse another
    // fragment on that limb. Either selector order gives the same loss.
    for (const cuts of [
      [thigh, detail],
      [detail, thigh],
    ]) {
      expect(inspect([lower, upper, small], cuts)).toEqual([]);
      expect(inspect([lower, upper, small, other], cuts)).toEqual([
        'cut-fragment:left-thigh@upper[2]',
      ]);
    }
  });
});
