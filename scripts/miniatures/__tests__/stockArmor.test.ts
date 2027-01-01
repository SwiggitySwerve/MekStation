/** @spec docs/miniature-weapon-mounts.md */

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  packed,
  print,
} from '@/components/gameplay/miniatureAssets/__tests__/packedBody.test-support';
import {
  mountBodyForBase,
  modelBody,
  stockModel,
} from '@/components/gameplay/miniatureAssets/catalog';
import { decodeBody } from '@/components/gameplay/miniatureAssets/decode';
import { liveStockBody } from '@/components/gameplay/miniatureAssets/liveBody';
import { unarmedBodyCuts } from '@/components/gameplay/miniatureHierarchy/unarmedBodyCuts';

import { armorDamage } from '../bodies/stockArmor';
import { readVerifiedAsset } from '../readAsset';
import { readRecipes } from '../recipes';

jest.mock('@/components/gameplay/miniatureAssets/catalog', () => ({
  ...jest.requireActual('@/components/gameplay/miniatureAssets/catalog'),
  mountBodyForBase: jest.fn(),
}));

it('keeps stock armor automatic even when a sibling print has a prepared body', () => {
  const { body } = packed();
  jest
    .mocked(mountBodyForBase)
    .mockImplementation((base) => (base === print ? body : undefined));
  expect(stockModel('orion-on1-m')?.id).toBe('orion-original');
  expect(liveStockBody('orion-on1-m')).toBeUndefined();
});

it('makes the stock armor the default and preserves each selectable print', () => {
  const bodies = readRecipes().filter((r) =>
    r.models.some((m) => 'stockArmor' in m),
  );
  expect(bodies.map((r) => r.referenceId)).toEqual(
    expect.arrayContaining([
      'marauder-mad-3r',
      'scorpion-scp-1n',
      'atlas-as7-d',
      'mad-cat-prime',
    ]),
  );
  const wrong: string[] = [];
  for (const row of bodies) {
    const body = modelBody(row.referenceId)!;
    if (row.default && body.defaultModel !== row.default)
      wrong.push(row.default);
    for (const entry of row.models) {
      if (!entry.stockArmor) continue;
      const asset = body.models.find((m) => m.id === entry.id);
      if (!asset?.unarmed || !unarmedBodyCuts(entry.id)?.length)
        wrong.push(entry.id);
      expect(asset?.automaticFor).toEqual(entry.automaticFor);
      for (const design of entry.automaticFor ?? [])
        if (
          stockModel(design, undefined, body.tonnage, body.referenceId)?.id !==
          entry.id
        )
          wrong.push(design);
    }
    for (const m of body.models) {
      if (stockModel(body.referenceId, m.id)?.id !== m.id) wrong.push(m.id);
    }
  }
  expect(wrong).toEqual([]);
});

it('keeps other masses separate and honors selected legacy appearances', () => {
  expect(stockModel('catapult-cplt-c1')?.id).toBe('catapult-original');
  expect(stockModel('catapult-cplt-c1', 'catapult-cplt-c1')?.designId).toBe(
    'catapult-cplt-c1',
  );
  expect(stockModel('atlas-as7-d', 'atlas-r3')?.id).toBe('atlas-r3');
  expect(stockModel('blackjack-bj-1')?.id).toBe('blackjack-original');
  expect(stockModel('blackjack-bj2-o')?.id).not.toBe('blackjack-original');
  expect(stockModel('firestarter-fs9-h')?.id).toBe('firestarter-original');
  expect(stockModel('firestarter-fs9-o')?.id).not.toBe('firestarter-original');
  expect(stockModel('gladiator-gld-4r')?.id).not.toBe('gladiator-original');
});

itWithModels(
  'accepts only matching damage-only metadata on stock armor',
  () => {
    const asset = stockModel('atlas-as7-d')!;
    const board = readVerifiedAsset('public/miniatures', asset, 'board');
    const { points } = decodeBody(new Uint8Array(board).buffer, {
      id: asset.id,
      sourceHash: asset.sourceHash,
      level: 'board',
    });
    const table = armorDamage(points, asset.id);
    expect(table.sectionCuts).toEqual(unarmedBodyCuts(asset.id));
    for (const change of [
      { chassisId: 'other-original' },
      { sectionCuts: [] },
      { joints: [{}] },
      { hardpoints: [{}] },
    ]) {
      expect(() => armorDamage({ ...table, ...change }, asset.id)).toThrow(
        /damage table/,
      );
    }
  },
);
