/**
 * A synthetic gallery body as the pack tool writes it, and a browser fetch
 * which serves it. No model files. A test which calls `serve` must mock
 * `mountBodyForBase` of the catalog.
 */
import { sha256 } from 'js-sha256';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IChassisHardpointTable } from '../../miniatureHierarchy/hardpoints';
import type { MiniatureLevel } from '../format';
import type { IMountBodyFiles } from '../pack';

import { IDENTITY_FRAME } from '../../miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
} from '../../miniatureHierarchy/hardpoints';
import {
  SECTION_TREE,
  SectionId,
} from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup, MechPartMaterial } from '../../tabletop/mechKitParts';
import { mountBodyForBase } from '../catalog';
import { encodeMiniature } from '../encode';
import { surfaceDigest } from '../surfaces';
import { MountLevel, sculpt, surfaces } from '../weaponGeometry';
import { print } from './printGallery.test-support';

export { print };
export const id = print + '-bare';

/** One seat per side torso, at a height that differs by detail level. */
export function table(level: MiniatureLevel): IChassisHardpointTable {
  const z = level === 'board' ? 36 : 37;
  const seat = (
    seatId: string,
    location: MechLocation,
    section: SectionId,
    x: number,
  ) => ({
    id: seatId,
    location,
    section,
    group: MechPartGroup.Upper,
    facing: HardpointFacing.FRONT,
    anchor: {
      kind: HardpointAnchorKind.SEAT as const,
      seatId,
      rest: { ...IDENTITY_FRAME, origin: [x, 4, z] as const, scale: 1 },
    },
  });
  return {
    version: 1,
    chassisId: print,
    configuration: MechConfiguration.BIPED,
    source: ChassisSource.GALLERY_CANDIDATE,
    sections: SECTION_TREE.map((s) => s.id),
    joints: [],
    hardpoints: [
      seat('lt-front', MechLocation.LEFT_TORSO, SectionId.LEFT_TORSO, -5),
      seat('rt-front', MechLocation.RIGHT_TORSO, SectionId.RIGHT_TORSO, 5),
    ],
  };
}

const block = (name: MountLevel, group: MechPartGroup, z: number) =>
  surfaces(
    sculpt(name, (f) => {
      f.block('b', MechPartMaterial.Armor, [0, 0, z], [16, 8, 12], 0.4, 0.1);
    }),
    group,
  );

/** The two files of a gallery body. Loads are cached by their digest, so a
 * test which breaks its files needs a `credit` of its own. */
export function packed(
  change?: (t: IChassisHardpointTable) => unknown,
  credit = 'test',
) {
  const files = new Map<string, Buffer>();
  const level = (name: MountLevel) => {
    const body = [
      ...block(name, MechPartGroup.Lower, 10),
      ...block(name, MechPartGroup.Upper, 36),
    ];
    const sourceHash = surfaceDigest(body);
    const points = change ? change(table(name)) : table(name);
    const bytes = encodeMiniature(body, {
      id,
      level: name,
      sourceHash,
      credit,
      points: points as IChassisHardpointTable,
    });
    files.set(id + '.' + name + '.glb', bytes);
    return {
      sha256: sha256(bytes),
      bytes: bytes.length,
      surfaceHash: sourceHash,
    };
  };
  const body: IMountBodyFiles = {
    id,
    baseId: print,
    board: level(MountLevel.Board),
    studio: level(MountLevel.Studio),
    points: true,
  };
  return { body, files };
}

/** The ways a file of the pack can be bad on the player's side. */
export const DAMAGE: Readonly<
  Record<string, (bytes: Buffer) => Buffer | undefined>
> = {
  missing: () => undefined,
  corrupt: (bytes) => {
    const copy = Buffer.from(bytes);
    copy[copy.length - 1] ^= 1;
    return copy;
  },
  'cut short': (bytes) => bytes.subarray(0, bytes.length - 100),
};

/** The browser's fetch, answered from the staged files. */
export function serve(
  { body, files }: ReturnType<typeof packed>,
  damage: (bytes: Buffer) => Buffer | undefined = (bytes) => bytes,
): void {
  jest
    .mocked(mountBodyForBase)
    .mockImplementation((base) => (base === print ? body : undefined));
  global.fetch = jest.fn(async (url: string) => {
    const staged = files.get(url.split('/').pop()!.split('?')[0]);
    const file = staged && damage(staged);
    return {
      ok: !!file,
      arrayBuffer: async () => new Uint8Array(file!).buffer,
    };
  }) as unknown as typeof fetch;
}
