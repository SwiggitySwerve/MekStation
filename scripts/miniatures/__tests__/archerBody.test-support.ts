/**
 * The Archer's variants and its prepared print, shared by the Archer suites.
 * A test that loads it mocks EquipmentFileReader itself.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { type MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';

import { prepareBody } from '../gallery/prepare';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

export const archerId = (code: string): string => 'archer-arc-' + code;
export const ARCHER = archerId('2r');
/** Every variant checked on the Archer body. */
export const ARCHER_VARIANTS = [
  ...['2k', '2r', '2rb', '2s', '2w', '4m', '4m2', '5r', '5s', '5w'],
  ...['6s', '6w', '7l', '7s', '8m', '9k', '9m', '9r'],
].map(archerId);

const print = galleryPrintFixture(ARCHER);
type ArcherRecord = Awaited<ReturnType<typeof prepareBody>>['record'];
type ArcherLevel = ArcherRecord['levels'][MountLevel];

interface ILoadedArcher {
  readonly record: ArcherRecord;
  readonly body: readonly IMiniatureSurface[];
  readonly info: ArcherLevel;
  readonly table: ArcherLevel['table'];
}

async function prepare(): Promise<ArcherRecord> {
  const { job, recipes, directory } = exactGalleryPrint(ARCHER);
  const { record } = await prepareBody(job, recipes, directory, false);
  return record;
}
let cached: Promise<ArcherRecord> | undefined;

/** The prepared record with the body and table it was made from. */
export async function loadArcher(level: MountLevel): Promise<ILoadedArcher> {
  const record = await (cached ??= prepare());
  const body = (await print())[level].strip.surfaces;
  const info = record.levels[level];
  expect(surfaceDigest(body)).toBe(info.surfaceHash);
  return { record, body, info, table: info.table };
}
