/**
 * Tabletop mech mesh: bevelled parts rotate with heading through the shared
 * vertex projector, hidden faces are culled, near parts paint last and faces
 * are shaded by a camera-fixed light.
 *
 * The projector here is a reference built from the integration contract
 * (rotate by steps × 60° clockwise, foreshorten ground y by 0.76, lift by
 * height × sqrt(1 − 0.76²)), not from the implementation.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import {
  MiniatureKit,
  MiniatureProfile,
} from '@/components/gameplay/sprites/mechMiniatureProfiles';

import {
  buildMechModel,
  MechPartGroup,
  MechPartMaterial,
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

const TROOPER = buildMechModel({
  profile: MiniatureProfile.Trooper,
  kit: MiniatureKit.Standard,
  archetype: 'humanoid',
  scale: 1,
});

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
        TROOPER,
        { ...STAND, headingSteps: steps },
        PALETTE,
        referenceProject,
      ).faces.map((f) => f.partId);
    const facing = order(3);
    expect(facing.indexOf('eye')).toBeGreaterThan(facing.indexOf('head'));
    const away = order(0);
    expect(away.indexOf('eye')).toBeLessThan(away.indexOf('head'));
    const mesh = projectMechModel(
      TROOPER,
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
        TROOPER,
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
        TROOPER,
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
    const mesh = projectMechModel(TROOPER, STAND, PALETTE, referenceProject);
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

describe('scout silhouettes', () => {
  const scout = (kit: MiniatureKit): readonly IMechPart[] =>
    buildMechModel({
      profile: MiniatureProfile.Scout,
      kit,
      archetype: 'humanoid',
      scale: 1,
    });
  const bounds = (kit: MiniatureKit, depth: number, heading: number) =>
    projectMechModel(
      scout(kit),
      { ...STAND, headingSteps: heading },
      PALETTE,
      projectorAt(depth),
    ).bounds;

  it('reads fins and pods apart from a high camera', () => {
    // Facing away from a near-overhead camera.
    const fins = bounds(MiniatureKit.Fins, 0.97, 0);
    const pods = bounds(MiniatureKit.Pods, 0.97, 0);
    const plain = bounds(MiniatureKit.Standard, 0.97, 0);
    const offset = (b: typeof fins): number => (b.maxX + b.minX) / 2;
    const width = (b: typeof fins): number => b.maxX - b.minX;
    // Fins: a symmetric chevron spanning past both shoulders.
    expect(Math.abs(offset(fins))).toBeLessThan(1);
    expect(width(fins)).toBeGreaterThan(width(plain) + 4);
    // Pods: one shoulder loaded, so the silhouette leans to one side.
    expect(Math.abs(offset(pods))).toBeGreaterThan(2.5);
  });

  it('reads fins and pods apart from a low side camera', () => {
    // Walking to screen right: fins sweep out behind, the pod rides high.
    const fins = bounds(MiniatureKit.Fins, 0.25, 1.5);
    const pods = bounds(MiniatureKit.Pods, 0.25, 1.5);
    expect(pods.minX - fins.minX).toBeGreaterThan(5);
  });
});

describe('miniature envelope', () => {
  // Measured on the pre-detail kit (envelope-before-grey.json, 16 Dec 2026):
  // model top, projected rise and total face paths over six headings. The
  // standing height and face budget hold exactly; the projected rise may
  // grow by under one unit for the forward lean, since label placement
  // measures the drawn model bounds.
  const BEFORE: ReadonlyArray<
    [
      MiniatureProfile,
      MiniatureKit,
      'humanoid' | 'quad' | 'lam',
      number,
      number,
      number,
    ]
  > = [
    [
      MiniatureProfile.Scout,
      MiniatureKit.Standard,
      'humanoid',
      38.75,
      29.27,
      982,
    ],
    [
      MiniatureProfile.Strider,
      MiniatureKit.Standard,
      'humanoid',
      36,
      30.24,
      610,
    ],
    [
      MiniatureProfile.Trooper,
      MiniatureKit.Standard,
      'humanoid',
      39.25,
      35.5,
      906,
    ],
    [
      MiniatureProfile.Brawler,
      MiniatureKit.Standard,
      'humanoid',
      39.5,
      36.66,
      906,
    ],
    [
      MiniatureProfile.Gunship,
      MiniatureKit.Standard,
      'humanoid',
      35,
      32.21,
      944,
    ],
    [
      MiniatureProfile.MissileCarrier,
      MiniatureKit.Standard,
      'humanoid',
      42.2,
      40.72,
      1020,
    ],
    [
      MiniatureProfile.Juggernaut,
      MiniatureKit.Standard,
      'humanoid',
      41,
      36.84,
      944,
    ],
    [MiniatureProfile.Scout, MiniatureKit.Fins, 'humanoid', 42.35, 35.05, 1019],
    [MiniatureProfile.Scout, MiniatureKit.Pods, 'humanoid', 38.75, 33.51, 982],
    [MiniatureProfile.Brawler, MiniatureKit.Standard, 'quad', 28.5, 30.07, 690],
    [MiniatureProfile.Trooper, MiniatureKit.Standard, 'lam', 39.25, 35.5, 1021],
  ];

  it.each(BEFORE)(
    'keeps %s/%s %s within its standing height and face budget',
    (profile, kit, archetype, top, rise, paths) => {
      const parts = buildMechModel({ profile, kit, archetype, scale: 1 });
      expect(
        Math.max(...parts.map((p) => p.center[2] + p.size[2] / 2)),
      ).toBeLessThanOrEqual(top + 0.01);
      let maxRise = 0;
      let faceCount = 0;
      for (let heading = 0; heading < 6; heading++) {
        const mesh = projectMechModel(
          parts,
          { ...STAND, headingSteps: heading },
          PALETTE,
          referenceProject,
        );
        maxRise = Math.max(maxRise, -mesh.bounds.minY);
        faceCount += mesh.faces.length;
      }
      expect(maxRise).toBeLessThan(rise + 1);
      expect(faceCount).toBeLessThanOrEqual(paths);
    },
  );
});

describe('measureMechModelBounds', () => {
  const KITS: ReadonlyArray<
    [MiniatureProfile, MiniatureKit, 'humanoid' | 'quad' | 'lam']
  > = [
    [MiniatureProfile.Scout, MiniatureKit.Fins, 'humanoid'],
    [MiniatureProfile.Scout, MiniatureKit.Pods, 'humanoid'],
    [MiniatureProfile.Trooper, MiniatureKit.Standard, 'lam'],
    [MiniatureProfile.Brawler, MiniatureKit.Standard, 'quad'],
    [MiniatureProfile.Juggernaut, MiniatureKit.Standard, 'humanoid'],
  ];
  const TWISTS = [-2, -1, 0, 1, 2, 3];

  it.each(KITS)(
    'matches the full mesh bounds for %s/%s %s at every pose',
    (profile, kit, archetype) => {
      const parts = buildMechModel({ profile, kit, archetype, scale: 1.4 });
      for (const posture of Object.values(MechPosture))
        for (let headingSteps = 0; headingSteps < 6; headingSteps++)
          for (const twistSteps of TWISTS) {
            const pose = { headingSteps, twistSteps, posture };
            expect(
              measureMechModelBounds(parts, pose, referenceProject),
            ).toEqual(
              projectMechModel(parts, pose, PALETTE, referenceProject).bounds,
            );
          }
    },
  );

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
