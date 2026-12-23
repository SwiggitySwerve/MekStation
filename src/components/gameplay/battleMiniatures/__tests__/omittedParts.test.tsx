/**
 * Reference-stable section omission memo, real artist surface segmentation,
 * BattleMiniatures integration, and zero procedural fallback on section loss.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/tactical-map-interface/spec.md
 */
import { render, waitFor } from '@testing-library/react';
import React from 'react';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import {
  Facing,
  FiringArc,
  GameSide,
  TokenUnitType,
  type IMechToken,
} from '@/types/gameplay';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IMiniatureSurface } from '../../miniatureAssets/format';
import type {
  IChassisHardpointTable,
  ISectionCut,
} from '../../miniatureHierarchy/hardpoints';
import type { IBattleMiniature } from '../types';

import { assembleCustomMount } from '../../miniatureAssets/assembleCustomMount';
import { partsFromSurfaces } from '../../miniatureAssets/decode';
import { loadAssetSurfaces, loadModel } from '../../miniatureAssets/load';
import {
  MountLevel,
  sculpt,
  surfaces,
} from '../../miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '../../miniatureHierarchy/bodySegmentation';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  SeatRole,
  SectionCutMode,
} from '../../miniatureHierarchy/hardpoints';
import {
  SectionId,
  omittedSectionsForLocations,
} from '../../miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../../tabletop/mechKitParts';
import { BattleMiniatures, useBattleMiniatures } from '../BattleMiniatures';
import { boardScale } from '../boardScale';
import { loadBattleParts } from '../loadBattleParts';
import { omittedParts, registerArtistSurfaces } from '../omittedParts';
import { displayModels, type IBattleRoster } from '../requests';
import {
  createBodyResolver,
  resolveBody,
  resolveCustomBody,
} from '../resolveBody';

jest.mock('../resolveBody', () => ({
  ...jest.requireActual('../resolveBody'),
  resolveBody: jest.fn(),
  resolveCustomBody: jest.fn(),
}));
jest.mock('../../miniatureAssets/load', () => {
  const actual = jest.requireActual<
    typeof import('../../miniatureAssets/load')
  >('../../miniatureAssets/load');
  return {
    ...actual,
    loadModel: jest.fn(actual.loadModel),
    loadAssetSurfaces: jest.fn(actual.loadAssetSurfaces),
  };
});

const part = (id: string, section: SectionId): IMechPart => ({
  id,
  section,
  size: [2, 2, 2],
  center: [0, 0, 1],
  bevel: 0,
  group:
    section === SectionId.LEFT_THIGH || section === SectionId.LEFT_SHIN
      ? MechPartGroup.Lower
      : MechPartGroup.Upper,
  material: MechPartMaterial.Armor,
});

function syntheticArtistSurfaces(): IMiniatureSurface[] {
  const upper = surfaces(
    sculpt(MountLevel.Board, (f) => {
      f.block('ct', MechPartMaterial.Armor, [0, 0, 36], [8, 8, 12], 0.4, 0.1);
      f.block('la', MechPartMaterial.Armor, [-12, 0, 35], [5, 5, 10], 0.3, 0.1);
      f.block('ra', MechPartMaterial.Armor, [12, 0, 35], [5, 5, 10], 0.3, 0.1);
    }),
    MechPartGroup.Upper,
  );
  const lower = surfaces(
    sculpt(MountLevel.Board, (f) => {
      f.block(
        'pelvis',
        MechPartMaterial.Armor,
        [0, 0, 22],
        [8, 6, 6],
        0.3,
        0.1,
      );
      f.block('ll', MechPartMaterial.Armor, [-6, 0, 10], [4, 5, 20], 0.3, 0.1);
      f.block('rl', MechPartMaterial.Armor, [6, 0, 10], [4, 5, 20], 0.3, 0.1);
    }),
    MechPartGroup.Lower,
  );
  return [...lower, ...upper];
}

function triangleCount(parts: readonly IMechPart[]): number {
  return parts.reduce((sum, p) => sum + (p.skin?.indices.length ?? 0) / 3, 0);
}

describe('omittedParts memo', () => {
  const base: readonly IMechPart[] = [
    part('torso', SectionId.CENTER_TORSO),
    part('bicep-l', SectionId.LEFT_UPPER_ARM),
    part('forearm-l', SectionId.LEFT_FOREARM),
    part('hand-l', SectionId.LEFT_HAND),
    part('thigh-l', SectionId.LEFT_THIGH),
  ];

  it('returns the exact same reference when nothing is omitted or when called repeatedly with equal omitted sets', () => {
    expect(omittedParts(base, [])).toBe(base);

    const armOmitted = omittedSectionsForLocations(['left_arm']);
    const first = omittedParts(base, armOmitted);
    const second = omittedParts(base, [...armOmitted]);
    expect(first).toBe(second);
    expect(first.map((p) => p.id)).toEqual(['torso', 'thigh-l']);

    const armAndLeg = omittedSectionsForLocations(['left_arm', 'left_leg']);
    const third = omittedParts(base, armAndLeg);
    expect(third).not.toBe(first);
    expect(third.map((p) => p.id)).toEqual(['torso']);
    expect(omittedParts(base, [...armAndLeg])).toBe(third);
    // Earlier key stays memoised too.
    expect(omittedParts(base, armOmitted)).toBe(first);
  });

  it('segments registered real artist surfaces via segmentBodySurfaces with WeakMap reference stability', () => {
    const raw = syntheticArtistSurfaces();
    const intact = registerArtistSurfaces(
      boardScale(partsFromSurfaces('artist-wasp', raw), 20),
      {
        kind: 'surfaces',
        assetId: 'artist-wasp',
        surfaces: raw,
        tonnage: 20,
      },
    );
    expect(omittedParts(intact, [])).toBe(intact);

    const armOmitted = omittedSectionsForLocations(['left_arm']);
    const afterArm = omittedParts(intact, armOmitted);
    expect(omittedParts(intact, [...armOmitted])).toBe(afterArm);
    expect(afterArm).not.toBe(intact);
    expect(afterArm.every((p) => p.assetId === 'artist-wasp')).toBe(true);
    expect(triangleCount(afterArm)).toBeLessThan(triangleCount(intact));

    const armAndLeg = omittedSectionsForLocations(['left_arm', 'left_leg']);
    const afterLeg = omittedParts(intact, armAndLeg);
    expect(omittedParts(intact, [...armAndLeg])).toBe(afterLeg);
    expect(afterLeg).not.toBe(afterArm);
    expect(triangleCount(afterLeg)).toBeLessThan(triangleCount(afterArm));
    expect(omittedParts(intact, armOmitted)).toBe(afterArm);
  });

  it('re-assembles registered v2 bare-body custom mounts on disclosed section loss with WeakMap stability', () => {
    const raw = syntheticArtistSurfaces();
    const table: IChassisHardpointTable = {
      version: 1,
      chassisId: 'artist-wasp',
      source: ChassisSource.PREPARED_BODY,
      configuration: MechConfiguration.BIPED,
      sections: [
        SectionId.CENTER_TORSO,
        SectionId.LEFT_UPPER_ARM,
        SectionId.LEFT_FOREARM,
        SectionId.RIGHT_UPPER_ARM,
        SectionId.RIGHT_FOREARM,
      ],
      joints: [],
      hardpoints: [
        {
          id: 'la-seat',
          location: MechLocation.LEFT_ARM,
          section: SectionId.LEFT_FOREARM,
          group: MechPartGroup.Upper,
          facing: HardpointFacing.FRONT,
          role: SeatRole.PRIMARY,
          anchor: {
            kind: HardpointAnchorKind.SEAT,
            seatId: 'la-seat',
            rest: {
              origin: [-12, 0, 35],
              forward: [0, 1, 0],
              up: [0, 0, 1],
              scale: 2,
            },
          },
        },
        {
          id: 'ra-seat',
          location: MechLocation.RIGHT_ARM,
          section: SectionId.RIGHT_FOREARM,
          group: MechPartGroup.Upper,
          facing: HardpointFacing.FRONT,
          role: SeatRole.PRIMARY,
          anchor: {
            kind: HardpointAnchorKind.SEAT,
            seatId: 'ra-seat',
            rest: {
              origin: [12, 0, 35],
              forward: [0, 1, 0],
              up: [0, 0, 1],
              scale: 2,
            },
          },
        },
      ],
    };
    const loadout = [
      {
        instanceId: 'la-ml',
        equipmentId: 'medium-laser',
        name: 'Medium Laser',
        location: MechLocation.LEFT_ARM,
      },
      {
        instanceId: 'ra-ppc',
        equipmentId: 'ppc',
        name: 'PPC',
        location: MechLocation.RIGHT_ARM,
      },
    ];
    const intact = registerArtistSurfaces(
      boardScale(partsFromSurfaces('artist-wasp-bare', raw), 20),
      {
        kind: 'custom',
        assetId: 'artist-wasp-bare',
        bodySurfaces: raw,
        table,
        loadout,
        tonnage: 20,
      },
    );
    const armOmitted = omittedSectionsForLocations(['left_arm']);
    const first = omittedParts(intact, armOmitted);
    const second = omittedParts(intact, [...armOmitted]);
    expect(first).toBe(second);
    expect(first.every((p) => p.assetId === 'artist-wasp-bare')).toBe(true);
    expect(first.length).toBeGreaterThan(0);
  });

  it.each([
    ['surfaces', 'torn', SectionId.RIGHT_UPPER_ARM, true],
    ['custom', 'torn', SectionId.RIGHT_UPPER_ARM, true],
    // The repair would turn what is left of this arm into a slab, but not the
    // side torso.
    ['surfaces', 'rifleman-primitive-50-t', SectionId.RIGHT_UPPER_ARM, false],
    ['surfaces', 'rifleman-primitive-50-t', SectionId.RIGHT_TORSO, true],
  ] as const)(
    'repairs a torn cut of registered %s (%s %s: %s)',
    (kind, assetId, section, repairs) => {
      // The back wall misses the others by more than a plain cut can match.
      const wall = [2, 3, 7, 2, 7, 6];
      const rest = [
        0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5,
        3, 0, 4, 3, 4, 7,
      ];
      const corners = [0, 4].flatMap((z) => [
        [-4, 0, z],
        [3, 0, z],
        [3, 4, z],
        [-4, 4, z],
      ]);
      const raw = [rest, wall].map(
        (indices, n): IMiniatureSurface => ({
          group: MechPartGroup.Upper,
          material: MechPartMaterial.Armor,
          positions: new Float32Array(
            corners.flatMap(([x, y, z]) => [x, y + n * 2 ** -21, z]),
          ),
          normals: Float32Array.from({ length: 24 }, (_, i) => +(i % 3 === 2)),
          indices: new Uint32Array(indices),
        }),
      );
      const sectionCuts: ISectionCut[] = [
        {
          section,
          group: MechPartGroup.Upper,
          mode: SectionCutMode.CLIP_AND_CAP,
          plane: { point: [1, 0, 0], normal: [1, 0, 0] },
        },
      ];
      const table: IChassisHardpointTable = {
        version: 1,
        chassisId: assetId,
        source: ChassisSource.PREPARED_BODY,
        configuration: MechConfiguration.BIPED,
        sections: [SectionId.CENTER_TORSO, section],
        joints: [],
        hardpoints: [],
        sectionCuts,
      };
      const common = { assetId, tonnage: 20 };
      const intact = registerArtistSurfaces(
        partsFromSurfaces(assetId, raw),
        kind === 'surfaces'
          ? { ...common, kind, surfaces: raw, sectionCuts }
          : { ...common, kind, bodySurfaces: raw, loadout: [], table },
      );
      const lost = [section];
      const [plain, repaired] = [false, true].map((repair) =>
        segmentBodySurfaces(raw, lost, sectionCuts, { repair }),
      );
      expect(plain.capTriangles).toBe(0);
      expect(repaired.capTriangles).toBeGreaterThan(0);
      expect(triangleCount(omittedParts(intact, lost))).toBe(
        (repairs ? repaired : plain).surfaces.reduce(
          (n, x) => n + x.indices.length / 3,
          0,
        ),
      );
      // The gallery tools assemble bodies too, and must cut them as before.
      const offline = assembleCustomMount({
        ...common,
        level: 'board',
        bodySurfaces: raw,
        table,
        loadout: [],
        omittedSections: lost,
      });
      expect(offline.surfaces).toEqual(plain.surfaces);
    },
  );
});

describe('BattleMiniatures real-artist section loss and zero procedural fallback', () => {
  const service = getNodeCanonicalUnitService();
  const options = { family: 'battlemechs' as const, strict: true };
  const design = 'wasp-wsp-3s';
  const mount = 'trial-wasp-3s';
  const stock = service.getByIdSync(design, options)!;
  const rows = adaptUnitFromData(stock, options).weapons.map(
    ({ id, name, location }) => ({
      id,
      name,
      location,
      mountingArc: FiringArc.Front,
    }),
  );

  const own: IMechToken = {
    unitType: TokenUnitType.Mech,
    unitId: 'own',
    side: GameSide.Player,
    name: 'Wasp',
    designation: 'P',
    position: { q: 1, r: 1 },
    facing: Facing.North,
    isDestroyed: false,
    isSelected: false,
    isValidTarget: false,
  };

  const baseRoster: IBattleRoster = {
    units: [
      {
        id: 'own',
        side: GameSide.Player,
        unitRef: design,
        tonnage: stock.tonnage,
      },
    ],
    playerSide: GameSide.Player,
    fogOfWar: false,
    weapons: { own: rows },
  };

  beforeAll(() => {
    const resolvers = createBodyResolver({
      load: async () => service.getIndexSync(options),
    });
    jest.mocked(resolveBody).mockImplementation(resolvers.resolveBody);
    jest
      .mocked(resolveCustomBody)
      .mockImplementation(resolvers.resolveCustomBody);
  });

  beforeEach(() => {
    jest.mocked(loadModel).mockReset();
    jest.mocked(loadAssetSurfaces).mockReset();
  });

  it('loads real artist surfaces on sectionLoss and segments them without procedural fallback', async () => {
    const raw = syntheticArtistSurfaces();
    jest.mocked(loadAssetSurfaces).mockResolvedValue(raw);
    const signal = new AbortController().signal;
    const choices = new Map([[design, mount]]);
    const [damaged] = displayModels(
      [own],
      { ...baseRoster, destroyedLocations: { own: ['left_leg'] } },
      choices,
    );
    expect(damaged).toBeDefined();
    expect(damaged!.request.sectionLoss).toBe(true);
    expect(damaged!.omitted).toEqual(omittedSectionsForLocations(['left_leg']));

    const parts = await loadBattleParts(damaged!.request, signal);
    expect(loadAssetSurfaces).toHaveBeenCalledTimes(1);
    expect(loadModel).not.toHaveBeenCalled();
    expect(parts?.length).toBeGreaterThan(0);
    expect(parts!.every((p) => p.assetId === mount)).toBe(true);

    const segmented = omittedParts(parts!, damaged!.omitted);
    expect(segmented.every((p) => p.assetId === mount)).toBe(true);
    expect(triangleCount(segmented)).toBeLessThan(triangleCount(parts!));
  });

  it('returns undefined (tactical token) instead of procedural sculpture when artist surfaces fail to load', async () => {
    jest
      .mocked(loadAssetSurfaces)
      .mockRejectedValue(new Error('offline artist mesh'));
    const unavailable = jest.fn();
    const signal = new AbortController().signal;
    const [damaged] = displayModels(
      [own],
      { ...baseRoster, destroyedLocations: { own: ['left_arm'] } },
      new Map(),
    );
    const parts = await loadBattleParts(damaged!.request, signal, unavailable);
    expect(parts).toBeUndefined();
    expect(unavailable).toHaveBeenCalledTimes(1);
  });

  it('keeps the segmented artist parts reference stable across re-renders and re-segments on a second hit without refetching', async () => {
    const raw = syntheticArtistSurfaces();
    jest.mocked(loadAssetSurfaces).mockResolvedValue(raw);
    const seen: (readonly IMechPart[] | undefined)[] = [];
    function Capture() {
      const models = useBattleMiniatures();
      const mini: IBattleMiniature | undefined = models.get('own');
      seen.push(mini?.parts);
      return null;
    }

    const roster1: IBattleRoster = {
      ...baseRoster,
      destroyedLocations: { own: ['left_arm'] },
    };
    const { rerender } = render(
      <BattleMiniatures roster={roster1} tokens={[own]}>
        <Capture />
      </BattleMiniatures>,
    );

    await waitFor(() =>
      expect(seen.some((p) => p !== undefined && p.length > 0)).toBe(true),
    );
    const afterArm = seen.at(-1)!;
    expect(afterArm.every((p) => p.assetId === 'wasp-wsp-1l')).toBe(true);
    expect(loadAssetSurfaces).toHaveBeenCalledTimes(1);

    // Re-render with a new roster object carrying the same destroyedLocations.
    rerender(
      <BattleMiniatures
        roster={{ ...baseRoster, destroyedLocations: { own: ['left_arm'] } }}
        tokens={[{ ...own, isSelected: true }]}
      >
        <Capture />
      </BattleMiniatures>,
    );
    expect(seen.at(-1)).toBe(afterArm);

    // Second hit (left_leg) keeps the same load key (sectionLoss: true) and re-segments synchronously.
    rerender(
      <BattleMiniatures
        roster={{
          ...baseRoster,
          destroyedLocations: { own: ['left_arm', 'left_leg'] },
        }}
        tokens={[own]}
      >
        <Capture />
      </BattleMiniatures>,
    );
    const afterLeg = seen.at(-1)!;
    expect(afterLeg).not.toBe(afterArm);
    expect(afterLeg.every((p) => p.assetId === 'wasp-wsp-1l')).toBe(true);
    expect(triangleCount(afterLeg)).toBeLessThan(triangleCount(afterArm));
    expect(loadAssetSurfaces).toHaveBeenCalledTimes(1);
    expect(loadModel).not.toHaveBeenCalled();
  });
});
