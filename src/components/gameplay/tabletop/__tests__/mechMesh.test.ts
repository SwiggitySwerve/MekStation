/**
 * Tabletop mech mesh: bevelled parts rotate with heading through the shared
 * vertex projector, hidden faces are culled, near parts paint last and faces
 * are shaded by a camera-fixed light.
 *
 * The projector here is a reference built from the integration contract
 * (rotate by steps × 60° clockwise, foreshorten ground y by 0.76, lift by
 * height × sqrt(1 − 0.76²)), not from the implementation.
 */

import {
  MechPartGroup,
  MechPartMaterial,
  scaleMechParts,
  type IMechPart,
} from '../mechKit';
import {
  MechPosture,
  measureMechModelBounds,
  projectMechModel,
  type IMechMaterialPalette,
  type IMechPose,
  type TabletopVertexProjector,
} from '../mechMesh';

function projectorAt(depth: number): TabletopVertexProjector {
  const vertical = Math.sqrt(1 - depth ** 2);
  return (x, y, height, steps) => {
    const a = (steps * Math.PI) / 3;
    const rx = x * Math.cos(a) - y * Math.sin(a);
    const ry = x * Math.sin(a) + y * Math.cos(a);
    return { x: rx, y: ry * depth - height * vertical };
  };
}

const referenceProject = projectorAt(0.76);

const PALETTE: IMechMaterialPalette = {
  [MechPartMaterial.Armor]: '#808080',
  [MechPartMaterial.Trim]: '#a0a0a0',
  [MechPartMaterial.Frame]: '#404040',
  [MechPartMaterial.Helmet]: '#e0e0e0',
  [MechPartMaterial.Eye]: '#00ffee',
  [MechPartMaterial.Weapon]: '#202020',
  [MechPartMaterial.Glint]: '#ffffff',
};

const STAND: IMechPose = {
  headingSteps: 0,
  twistSteps: 0,
  posture: MechPosture.Standing,
};

function box(
  id: string,
  center: [number, number, number],
  bevel = 0,
  material = MechPartMaterial.Armor,
): IMechPart {
  return {
    id,
    material,
    group: MechPartGroup.Lower,
    center,
    size: [10, 10, 10],
    bevel,
  };
}

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) & 255) + ((n >> 8) & 255) + (n & 255);
}

function part(
  id: string,
  material: MechPartMaterial,
  group: MechPartGroup,
  center: [number, number, number],
  size: [number, number, number],
): IMechPart {
  return { id, material, group, center, size, bevel: 1 };
}

const { Armor, Eye, Frame, Helmet, Weapon } = MechPartMaterial;
const { Lower, Upper } = MechPartGroup;

/** Box figure: a stride, a torso, a face looking forward and a tilted gun. */
const FIGURE: readonly IMechPart[] = [
  part('foot-l', Frame, Lower, [-5.5, 4.5, 1.5], [6.5, 9, 3]),
  part('foot-r', Frame, Lower, [5.5, -1.5, 1.5], [6.5, 9, 3]),
  part('leg-l', Armor, Lower, [-5.5, 2, 11.5], [6, 6, 17]),
  part('leg-r', Armor, Lower, [5.5, -1, 11.5], [6, 6, 17]),
  part('torso', Armor, Upper, [0, 0, 26], [17, 12, 11]),
  part('head', Helmet, Upper, [0, 1, 35.5], [11, 10, 7.5]),
  part('visor', Weapon, Upper, [0, 6.4, 36], [9.7, 1, 3.3]),
  part('eye', Eye, Upper, [0, 7.1, 36], [7.8, 0.6, 2]),
  {
    ...part('gun', Weapon, Upper, [12, 8, 26], [4, 16, 4]),
    pitch: 10,
    roll: 8,
    yaw: 12,
  },
];

describe('projectMechModel', () => {
  it('culls faces turned away from the camera', () => {
    const mesh = projectMechModel(
      [box('a', [0, 0, 5])],
      STAND,
      PALETTE,
      referenceProject,
    );
    // A plain box shows only its top and the near (south) side.
    expect(mesh.faces).toHaveLength(2);
  });

  it('lights tops brighter than sides with a camera-fixed light', () => {
    const fills = (steps: number): string[] =>
      projectMechModel(
        [box('a', [0, 0, 5])],
        { ...STAND, headingSteps: steps },
        PALETTE,
        referenceProject,
      ).faces.map((f) => f.fill);
    const [first, second] = fills(0);
    expect(luminance(first!)).not.toBe(luminance(second!));
    const top = fills(0).reduce((a, b) =>
      luminance(a) > luminance(b) ? a : b,
    );
    // Turning the model by a whole step leaves the top face shade unchanged.
    expect(fills(1)).toContain(top);
  });

  it('paints near parts after far parts', () => {
    const mesh = projectMechModel(
      [box('near', [0, -20, 5]), box('far', [0, 20, 5])],
      STAND,
      PALETTE,
      referenceProject,
    );
    // Model y is forward (north, away from the camera at heading 0).
    const order = mesh.faces.map((f) => f.partId);
    expect(order.lastIndexOf('far')).toBeLessThan(order.indexOf('near'));
  });

  it('shows the bright eye over the helmet only when facing the camera', () => {
    const order = (steps: number): string[] =>
      projectMechModel(
        FIGURE,
        { ...STAND, headingSteps: steps },
        PALETTE,
        referenceProject,
      ).faces.map((f) => f.partId);
    const facing = order(3);
    expect(facing.indexOf('eye')).toBeGreaterThan(facing.indexOf('head'));
    const away = order(0);
    expect(away.indexOf('eye')).toBeLessThan(away.indexOf('head'));
    const mesh = projectMechModel(
      FIGURE,
      { ...STAND, headingSteps: 3 },
      PALETTE,
      referenceProject,
    );
    expect(
      mesh.faces
        .filter((f) => f.partId === 'eye')
        .every((f) => f.fill === '#00ffee'),
    ).toBe(true);
  });

  it('turns only upper parts with torso twist', () => {
    const points = (twist: number, id: string): string =>
      projectMechModel(
        FIGURE,
        { ...STAND, twistSteps: twist },
        PALETTE,
        referenceProject,
      )
        .faces.filter((f) => f.partId === id)
        .map((f) => f.d)
        .join(' ');
    expect(points(1, 'torso')).not.toBe(points(0, 'torso'));
    expect(points(1, 'foot-l')).toBe(points(0, 'foot-l'));
  });

  it('lays a prone figure low and slumps a wreck', () => {
    // Side-on (90°) so the lying body's ground length adds no screen rise.
    const rise = (posture: MechPosture): number =>
      -projectMechModel(
        FIGURE,
        { ...STAND, headingSteps: 1.5, posture },
        PALETTE,
        referenceProject,
      ).bounds.minY;
    expect(rise(MechPosture.Prone)).toBeLessThan(
      rise(MechPosture.Standing) * 0.65,
    );
    expect(rise(MechPosture.Wrecked)).toBeLessThan(rise(MechPosture.Standing));
  });

  it('emits one outline covering every visible face', () => {
    const mesh = projectMechModel(FIGURE, STAND, PALETTE, referenceProject);
    const subpaths = (d: string): number => (d.match(/M/g) ?? []).length;
    const faceCount = mesh.faces.reduce((n, f) => n + subpaths(f.d), 0);
    expect(subpaths(mesh.outline)).toBe(faceCount);
  });
});

describe('projectMechModel depth order', () => {
  it('paints a block standing on a long plate after the plate', () => {
    // The plate centre is nearer the camera than the block, but the block
    // sits wholly above the plate's camera-facing top.
    const plate: IMechPart = {
      ...box('plate', [0, 0, 1]),
      size: [10, 40, 2],
    };
    const block = box('block', [0, 15, 7]);
    const order = projectMechModel(
      [block, plate],
      STAND,
      PALETTE,
      referenceProject,
    ).faces.map((f) => f.partId);
    expect(order.lastIndexOf('plate')).toBeLessThan(order.indexOf('block'));
  });

  it('turns a part about its own vertical axis by yaw', () => {
    const plank: IMechPart = { ...box('plank', [0, 0, 5]), size: [2, 20, 2] };
    const width = (part: IMechPart): number => {
      const b = projectMechModel(
        [part],
        STAND,
        PALETTE,
        referenceProject,
      ).bounds;
      return b.maxX - b.minX;
    };
    expect(width({ ...plank, yaw: 90 })).toBeGreaterThan(width(plank) * 4);
  });
});

describe('measureMechModelBounds', () => {
  const TWISTS = [-2, -1, 0, 1, 2, 3];

  it('matches the full mesh bounds of a tilted figure at every pose', () => {
    const parts = scaleMechParts(FIGURE, 1.4);
    for (const posture of Object.values(MechPosture))
      for (let headingSteps = 0; headingSteps < 6; headingSteps++)
        for (const twistSteps of TWISTS) {
          const pose = { headingSteps, twistSteps, posture };
          expect(measureMechModelBounds(parts, pose, referenceProject)).toEqual(
            projectMechModel(parts, pose, PALETTE, referenceProject).bounds,
          );
        }
  });

  it('matches a single bevelled part under a steep camera', () => {
    const part: IMechPart = { ...box('a', [3, -4, 6], 1.5), yaw: 30 };
    const steep = projectorAt(0.97);
    for (let headingSteps = 0; headingSteps < 6; headingSteps++) {
      const pose = { ...STAND, headingSteps };
      expect(measureMechModelBounds([part], pose, steep)).toEqual(
        projectMechModel([part], pose, PALETTE, steep).bounds,
      );
    }
  });

  it('returns empty bounds for no parts, like the full mesh', () => {
    expect(measureMechModelBounds([], STAND, referenceProject)).toEqual(
      projectMechModel([], STAND, PALETTE, referenceProject).bounds,
    );
  });
});
