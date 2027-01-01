import { modelBody } from '@/components/gameplay/miniatureAssets/gallery';
import undrawnWeapons from '@/components/gameplay/miniatureAssets/undrawnWeapons.json';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { workshopEntries } from '@/pages-modules/gameplay/miniatureWorkshopCatalog';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';

import { workshopItems } from '../../catalog';
import {
  bounds,
  joinedGeometry,
} from '../../voxelStudies/geometry.test-helpers';
import { studyBuilders } from '../../voxelStudies/registry';
import { buildEquippedModel, type IEquippedPart } from '../equippedModel';
import { describeMountStyle } from '../mountStyle';
import { stockStateMounts } from '../stock/sourceCellMounts';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual(
    '../../../../../../scripts/miniatures/__tests__/localEquipment.test-support',
  ),
);

const items = workshopItems(workshopEntries());

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

// The production loader recovers additional mounts and rear facings from
// critical cells. Raw equipment arrays alone miss both.
it('places the editor mounts of every stock design on its workshop body', () => {
  const source = getNodeCanonicalUnitService();
  const loader = new UnitLoaderService();
  const errors: string[] = [];
  const designs = new Set<string>();
  const noGuns: string[] = [];
  const emptyRosters: string[] = [];
  const summary = {
    mounts: 0,
    placed: 0,
    rear: 0,
    unplaced: 0,
    sourceJets: 0,
    sourceAddOns: 0,
    byStyle: { id: 0, name: 0, category: 0, fallback: 0 },
  };
  for (const item of items) {
    for (const id of item.variantIds ?? []) {
      if (designs.has(id)) errors.push('duplicate ' + id);
      designs.add(id);
      const unit = source.getByIdSync(id, {
        family: 'battlemechs',
        strict: true,
      });
      const state = loader.mapToUnitState(parseUnit(unit, id), true);
      const equipment = stockStateMounts(state);
      const body = modelBody(id);
      if (body) {
        if (!equipment.some(weaponModuleStyle)) noGuns.push(id);
        if (body.emptyRosterIds?.includes(id)) emptyRosters.push(id);
      }
      // Detail and paint do not change the list of mounted instances.
      const parts = buildEquippedModel(item.model, {
        equipment,
        detail: 1,
        showInternals: true,
      });
      const byId = new Map(
        parts.flatMap((part) =>
          part.mount ? [[part.mount.instanceId, part] as const] : [],
        ),
      );
      if (new Set(parts.map((part) => part.id)).size !== parts.length)
        errors.push(id + ' duplicate part');
      if (new Set(equipment.map((m) => m.instanceId)).size !== equipment.length)
        errors.push(id + ' duplicate mount');
      for (const mount of equipment) {
        summary.mounts++;
        const { style, basis } = describeMountStyle(mount);
        summary.byStyle[basis]++;
        if (mount.instanceId.startsWith('source:')) {
          if (style.family === 'jump' && !style.internal) summary.sourceJets++;
          else if (style.internal) summary.sourceAddOns++;
          else errors.push(id + ' unexpected source fitting ' + mount.name);
        }
        if (mount.isRearMounted) summary.rear++;
        const part = byId.get(mount.instanceId);
        if (mount.location) summary.placed++;
        else {
          summary.unplaced++;
          process.stdout.write(
            'Unallocated catalog item ' + id + ' ' + mount.equipmentId + '\n',
          );
        }
        if (mount.location ? part?.mount !== mount : part !== undefined)
          errors.push(
            id + ' ' + mount.instanceId + ' ' + String(mount.location),
          );
      }
    }
  }
  process.stdout.write(
    'Workshop stock ' +
      JSON.stringify({ designs: designs.size, ...summary }) +
      '\n',
  );
  expect([...designs].sort()).toEqual(
    source
      .getIndexSync({ family: 'battlemechs', strict: true })
      .map((entry) => entry.id)
      .sort(),
  );
  // @spec docs/miniature-weapon-mounts.md
  // Rebuild picker exceptions with scripts/miniatures/undrawnWeapons.ts.
  expect(noGuns.sort()).toEqual([...emptyRosters, ...undrawnWeapons].sort());
  expect(summary.sourceJets).toBeGreaterThan(0);
  expect(summary.sourceAddOns).toBeGreaterThan(0);
  expect(summary.rear).toBeGreaterThan(0);
  expect(summary.placed).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

// A volume test alone will pass if the fitting is pushed in front of the
// glass. Preserve the view through the cockpit from straight ahead.
function coversGlass(model: readonly IEquippedPart[]): string[] {
  const windows = model
    .filter((p) => p.id === 'eye' || p.id === 'eye-r')
    .map(bounds);
  const obscured = new Set<string>();
  for (const p of model) {
    if (!p.mount) continue;
    const { high, low } = bounds(p);
    if (
      windows.some(
        (w) =>
          high[1] > w.high[1] + 1e-7 &&
          [0, 2].every(
            (i) =>
              Math.min(high[i], w.high[i]) - Math.max(low[i], w.low[i]) > 1e-7,
          ),
      )
    ) {
      obscured.add(p.mount.location + ' ' + p.mount.equipmentId);
    }
  }
  return [...obscured];
}

// Across all stock configurations, check the actual exterior, including
// the optional support geometry, at every detail setting.
it.each([...studyBuilders.keys()])(
  'fits all stock variants of %s at 1×, 2× and 4×',
  (reference) => {
    const source = getNodeCanonicalUnitService();
    const loader = new UnitLoaderService();
    const item = items.find(
      (candidate) => candidate.model.referenceId === reference,
    )!;
    const variants = item.variantIds ?? [];
    expect(variants).toContain(reference);
    const issues: string[] = [];
    for (const id of variants) {
      const raw = source.getByIdSync(id, {
        family: 'battlemechs',
        strict: true,
      });
      const unit = loader.mapToUnitState(parseUnit(raw, id), true);
      const equipment = stockStateMounts(unit);
      let baseline: readonly IEquippedPart[] | undefined;
      for (const detail of [1, 2, 4] as const) {
        const model = buildEquippedModel(item.model, { equipment, detail });
        const { detached, overlaps } = joinedGeometry(model, 1e-7);
        const obscured = coversGlass(model);
        const joins = model.filter(
          (part) => part.mount && part.id.endsWith('/join'),
        );
        const original = (baseline ??= joins);
        const shifted = joins
          .filter((part, i) => {
            const start = original[i];
            return (
              !start ||
              part.id !== start.id ||
              part.center.some(
                (c, axis) => Math.abs(c - start.center[axis]) > 1e-7,
              )
            );
          })
          .map((part) => part.id);
        if (
          !joins.length ||
          joins.length !== baseline.length ||
          shifted.length ||
          obscured.length ||
          detached.length ||
          overlaps.length
        ) {
          issues.push(
            id +
              ' ' +
              detail +
              '× ' +
              JSON.stringify({
                joins: joins.length,
                shifted,
                obscured,
                detached,
                overlaps,
              }),
          );
        }
      }
    }
    process.stdout.write(
      'Workshop fit ' +
        reference +
        ' ' +
        variants.length +
        ' designs at 3 levels, issues ' +
        issues.length +
        '\n',
    );
    expect(issues).toEqual([]);
  },
);
