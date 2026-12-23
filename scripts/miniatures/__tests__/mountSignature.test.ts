/**
 * The offline tools sign a stock roster exactly as the battle gate does:
 * `mountSignature` over the adapted rows, with the design's own stock mounts
 * from the game's loader. A rear-armed design must not hash as all-Front.
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */
import { readFileSync } from 'node:fs';

import type {
  IMiniatureAsset,
  IMountTrial,
} from '@/components/gameplay/miniatureAssets/pack';

import { mountSignature } from '@/components/gameplay/battleMiniatures/mountTrialRoster';
import { modelBody } from '@/components/gameplay/miniatureAssets/gallery';
import { loadStockMounts } from '@/components/gameplay/miniatureWorkshop/stockLoadout';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { FiringArc } from '@/types/gameplay';

import { readBodyRecipes } from '../mounts/bodies';
import { stockMounts, stockRoster } from '../mounts/checks';

// jsdom has `window`, so the equipment reader would fetch. Read the files.
jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.mock('@/engine/adapters/CompendiumAdapter', () => {
  const real = jest.requireActual<
    typeof import('@/engine/adapters/CompendiumAdapter')
  >('@/engine/adapters/CompendiumAdapter');
  return { ...real, adaptUnitFromData: jest.fn(real.adaptUnitFromData) };
});
// The game's own loader, with only its network read swapped for the disk.
jest.mock('@/services/units/CanonicalUnitService', () => {
  const actual = jest.requireActual<
    typeof import('@/services/units/CanonicalUnitService')
  >('@/services/units/CanonicalUnitService');
  const node = () =>
    jest
      .requireActual<
        typeof import('@/services/units/NodeCanonicalUnitService')
      >('@/services/units/NodeCanonicalUnitService')
      .getNodeCanonicalUnitService();
  return {
    ...actual,
    getCanonicalUnitService: () => ({
      getById: async (id: string, options: { family: 'battlemechs' }) =>
        node().getByIdSync(id, options) ?? null,
      hasFamily: async () => true,
      invalidateUnit: () => undefined,
    }),
  };
});

const installed: { models: (IMiniatureAsset & { mountTrial: IMountTrial })[] } =
  JSON.parse(readFileSync('public/miniature-mounts/manifest.json', 'utf8'));
const options = { family: 'battlemechs' as const, strict: true };
const adapted = (id: string) =>
  adaptUnitFromData(
    getNodeCanonicalUnitService().getByIdSync(id, options)!,
    options,
  ).weapons;
const tonnage = (id: string) => modelBody(id)!.tonnage;

jest.setTimeout(60_000);

it('loads the same stock mounts offline as the game loader', async () => {
  const ids = [
    'atlas-as7-d',
    ...installed.models.map((m) => m.mountTrial.stockId),
  ];
  for (const id of ids)
    expect(await stockMounts(id)).toEqual(await loadStockMounts(id));
});

it('signs the Atlas AS7-D with its rear centre-torso lasers, as the game does', async () => {
  const weapons = adapted('atlas-as7-d');
  const rear = weapons.filter((w) => w.location === 'CENTER_TORSO');
  expect(rear).toHaveLength(2);
  const game = mountSignature(
    weapons,
    await loadStockMounts('atlas-as7-d'),
    'atlas-as7-d',
  );
  const explicit = mountSignature(
    weapons.map((w) => ({
      ...w,
      mountingArc: rear.includes(w) ? FiringArc.Rear : FiringArc.Front,
    })),
    [],
  );
  const { rosterHash } = await stockRoster('atlas-as7-d', 100);
  expect(game).toBeDefined();
  expect(rosterHash).toBe(game);
  expect(rosterHash).toBe(explicit);
  // The old all-Front signature.
  expect(rosterHash).not.toBe(
    mountSignature(
      weapons.map((w) => ({ ...w, mountingArc: FiringArc.Front })),
      [],
    ),
  );
});

it('keeps the recorded signature of every installed mount', async () => {
  // One installed model per approval, and never none, so the loop below is
  // not vacuous. mountRecipes.test.ts matches the ids themselves.
  const approvals = readBodyRecipes().flatMap((r) => r.approvals);
  expect(approvals.length).toBeGreaterThan(0);
  expect(installed.models).toHaveLength(approvals.length);
  for (const { mountTrial } of installed.models) {
    const { stockId, rosterHash } = mountTrial;
    expect((await stockRoster(stockId, tonnage(stockId))).rosterHash).toBe(
      rosterHash,
    );
  }
});

const LASERS = [
  'centurion-cn9-a-medium-laser-1',
  'centurion-cn9-a-medium-laser-2',
];

it('signs the Centurion CN9-A with one laser forward and its twin to the rear', async () => {
  // Its last two centre-torso slots read "Medium Laser", "Medium Laser (R)".
  const weapons = adapted('centurion-cn9-a');
  const twins = weapons.filter((w) => w.location === 'CENTER_TORSO');
  expect(twins.map((w) => [w.id, w.mountingArc])).toEqual([
    [LASERS[0], FiringArc.Front],
    [LASERS[1], FiringArc.Rear],
  ]);
  const facing = (rear?: string) =>
    mountSignature(
      weapons.map((w) => ({
        ...w,
        mountingArc: w.id === rear ? FiringArc.Rear : FiringArc.Front,
      })),
      [],
    );
  const { rosterHash } = await stockRoster('centurion-cn9-a', 50);
  expect(rosterHash).toBe(facing(LASERS[1]));
  expect(rosterHash).not.toBe(facing(LASERS[0]));
  expect(rosterHash).not.toBe(facing());
});

it('refuses rows without an arc that the stock record cannot settle, naming the design and rows', async () => {
  const unit = getNodeCanonicalUnitService().getByIdSync(
    'centurion-cn9-a',
    options,
  )!;
  const real = adaptUnitFromData(unit, options);
  const bare = real.weapons.map((w) => ({ ...w, mountingArc: undefined }));
  // The stock record faces one twin forward and one to the rear.
  jest
    .mocked(adaptUnitFromData)
    .mockReturnValueOnce({ ...real, weapons: bare });
  await expect(stockRoster('centurion-cn9-a', 50)).rejects.toThrow(
    `centurion-cn9-a: unresolved facing or identity in ${LASERS.map((id) => id + '@CENTER_TORSO').join(', ')}`,
  );
  // A weapon that the stock record does not have.
  const [cannon, ...others] = real.weapons;
  const unknown = { ...cannon, name: 'PPC', mountingArc: undefined };
  jest
    .mocked(adaptUnitFromData)
    .mockReturnValueOnce({ ...real, weapons: [unknown, ...others] });
  await expect(stockRoster('centurion-cn9-a', 50)).rejects.toThrow(
    `unresolved facing or identity in ${cannon.id}@${cannon.location}`,
  );
});
