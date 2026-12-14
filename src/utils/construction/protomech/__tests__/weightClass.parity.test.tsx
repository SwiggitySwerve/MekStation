/**
 * ProtoMech Weight Class — Single Owner, Cross-Language & 86-Unit Catalog Parity
 *
 * Pinned truth (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek@48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `megamek/src/megamek/common/units/EntityWeightClass.java:49-54`
 *     (`WEIGHT_LIGHT = 1` .. `WEIGHT_SUPER_HEAVY = 5`)
 *   - `megamek/src/megamek/common/units/EntityWeightClass.java:106`
 *     (`protoWeightLimits = { 0, 3, 5, 7, 9, 10 }`)
 *   - `megamek/src/megamek/common/units/EntityWeightClass.java:178-184,397-402`
 *     (`<=3 Light`, `<=5 Medium`, `<=7 Heavy`, `<=9 Assault`, `>9 WEIGHT_SUPER_HEAVY`)
 *   - `megamek/src/megamek/common/units/ProtoMek.java:416`
 *     (`getWeightClass() == EntityWeightClass.WEIGHT_SUPER_HEAVY` -> `TA_ULTRA`)
 * - `megameklab@62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `megameklab/src/megameklab/ui/protoMek/PMChassisView.java:205-207`
 *     (`isUltraHeavy(): getTonnage() > TestProtoMek.MAX_STD_TONNAGE`)
 *
 * Cross-checks TypeScript owner against Python converter mirror
 * (`scripts/megameklab-conversion/blk_protomech_converter.py:get_proto_weight_class`),
 * all 86 committed ProtoMech catalog JSONs (load, save, reopen), handler boundary
 * (`ProtoMechUnitHandler`), draft hydration, and UI readout (`ProtoMechStructureTab`).
 */

import { render, screen } from '@testing-library/react';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { ProtoMechStructureTab } from '@/components/customizer/protomech/ProtoMechStructureTab';
import { createProtoMechHandler } from '@/services/units/handlers/ProtoMechUnitHandler';
import { mapProtoMechDefinitionToState } from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { createDefaultProtoMechState } from '@/stores/protoMechState';
import {
  clearAllProtoMechStores,
  hydrateOrCreateProtoMech,
} from '@/stores/protoMechStoreRegistry';
import {
  createProtoMechStore,
  ProtoMechStoreContext,
} from '@/stores/useProtoMechStore';
import { UnitContract } from '@/types/contracts';
import { WeightClass } from '@/types/enums/WeightClass';
import { Era } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ProtoWeightClass } from '@/types/unit/ProtoMechInterfaces';
import { protoMechEditorSchema } from '@/types/unit/SmallUnitSerialization';
import {
  getProtoUnitWeightClass,
  getProtoWeightClass,
  toProtoCatalogWeightClassToken,
  toProtoUnitWeightClass,
} from '@/utils/construction/protomech/weightClass';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

interface CatalogProtoMechRecord {
  readonly id: string;
  readonly chassis: string;
  readonly model?: string;
  readonly tonnage: number;
  readonly weightClass: string;
}

const CATALOG_DIR = path.join(process.cwd(), 'public/data/units/protomechs');
const CATALOG_FILES = fs
  .readdirSync(CATALOG_DIR)
  .filter(
    (file) =>
      file.endsWith('.json') &&
      file !== 'index.json' &&
      file !== 'units-manifest.json',
  )
  .sort();

const CATALOG_RECORDS: readonly CatalogProtoMechRecord[] = CATALOG_FILES.map(
  (file) =>
    JSON.parse(
      fs
        .readFileSync(path.join(CATALOG_DIR, file), 'utf8')
        .replace(/^\uFEFF/, ''),
    ) as CatalogProtoMechRecord,
);

function resolvePythonExecutable(): string {
  for (const candidate of [process.env.PYTHON, 'python3', 'python']) {
    if (!candidate) continue;
    try {
      execFileSync(candidate, ['-B', '--version'], { stdio: 'ignore' });
      return candidate;
    } catch {
      // Try next executable name.
    }
  }
  throw new Error('Python executable not found for cross-language parity test');
}

function evaluatePythonProtoWeightClasses(
  tonnages: readonly number[],
): string[] {
  const converterDir = path.resolve(
    process.cwd(),
    'scripts/megameklab-conversion',
  );
  const script = [
    'import json, sys',
    `sys.path.insert(0, ${JSON.stringify(converterDir)})`,
    'from blk_protomech_converter import get_proto_weight_class',
    'rows = json.loads(sys.stdin.read())',
    'print(json.dumps([get_proto_weight_class(float(t)) for t in rows]))',
  ].join('\n');
  const stdout = execFileSync(resolvePythonExecutable(), ['-B', '-c', script], {
    input: JSON.stringify(tonnages),
    encoding: 'utf8',
  });
  return JSON.parse(stdout) as string[];
}

function makeBlkDoc(tonnage: number): IBlkDocument {
  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType: 'ProtoMech',
    mappedUnitType: UnitType.PROTOMECH,
    name: `BandProbe-${tonnage}t`,
    model: 'Standard',
    year: 3075,
    type: 'Clan Level 3',
    tonnage,
    trooperCount: 5,
    cruiseMP: 4,
    jumpingMP: 0,
    armor: [1, 4, 1, 1, 2],
    equipmentByLocation: {},
    rawTags: {},
  };
}

const BAND_EDGES: readonly (readonly [
  number,
  ProtoWeightClass,
  WeightClass,
  string,
])[] = [
  [2, ProtoWeightClass.LIGHT, WeightClass.LIGHT, 'LIGHT'],
  [3, ProtoWeightClass.LIGHT, WeightClass.LIGHT, 'LIGHT'],
  [3.5, ProtoWeightClass.MEDIUM, WeightClass.MEDIUM, 'MEDIUM'],
  [4, ProtoWeightClass.MEDIUM, WeightClass.MEDIUM, 'MEDIUM'],
  [5, ProtoWeightClass.MEDIUM, WeightClass.MEDIUM, 'MEDIUM'],
  [5.5, ProtoWeightClass.HEAVY, WeightClass.HEAVY, 'HEAVY'],
  [6, ProtoWeightClass.HEAVY, WeightClass.HEAVY, 'HEAVY'],
  [7, ProtoWeightClass.HEAVY, WeightClass.HEAVY, 'HEAVY'],
  [7.5, ProtoWeightClass.ASSAULT, WeightClass.ASSAULT, 'ASSAULT'],
  [8, ProtoWeightClass.ASSAULT, WeightClass.ASSAULT, 'ASSAULT'],
  [9, ProtoWeightClass.ASSAULT, WeightClass.ASSAULT, 'ASSAULT'],
  [9.5, ProtoWeightClass.ULTRAHEAVY, WeightClass.SUPERHEAVY, 'ULTRAHEAVY'],
  [10, ProtoWeightClass.ULTRAHEAVY, WeightClass.SUPERHEAVY, 'ULTRAHEAVY'],
  [13, ProtoWeightClass.ULTRAHEAVY, WeightClass.SUPERHEAVY, 'ULTRAHEAVY'],
  [15, ProtoWeightClass.ULTRAHEAVY, WeightClass.SUPERHEAVY, 'ULTRAHEAVY'],
];

afterEach(() => clearAllProtoMechStores(true));

describe('ProtoMech weight class single owner (pinned MegaMek 48fcb2f64)', () => {
  it.each(BAND_EDGES)(
    '%s t -> proto %s, public WeightClass %s, catalog token %s',
    (tonnage, expectedProto, expectedPublic, expectedToken) => {
      const protoClass = getProtoWeightClass(tonnage);
      expect(protoClass).toBe(expectedProto);
      expect(toProtoCatalogWeightClassToken(protoClass)).toBe(expectedToken);
      expect(getProtoUnitWeightClass(tonnage)).toBe(expectedPublic);
      expect(toProtoUnitWeightClass(protoClass)).toBe(expectedPublic);
    },
  );

  it('matches scripts/megameklab-conversion/blk_protomech_converter.py on every band edge', () => {
    const tonnages = BAND_EDGES.map(([tonnage]) => tonnage);
    const pythonTokens = evaluatePythonProtoWeightClasses(tonnages);
    const tsTokens = tonnages.map((tonnage) =>
      toProtoCatalogWeightClassToken(getProtoWeightClass(tonnage)),
    );
    expect(tsTokens).toEqual(pythonTokens);
  });

  it('ProtoMechUnitHandler projects every tonnage band to public WeightClass via the single owner', () => {
    const handler = createProtoMechHandler();
    const integerBands = BAND_EDGES.filter(([tonnage]) =>
      Number.isInteger(tonnage),
    );
    for (const [tonnage, , expectedPublic] of integerBands) {
      const parsed = handler.parse(makeBlkDoc(tonnage));
      expect(parsed.success).toBe(true);
      expect(parsed.data?.unit.weightClass).toBe(expectedPublic);
    }
  });
});

describe('All 86 canonical ProtoMech catalog records (labels + save/reopen)', () => {
  it('loads all 86 catalog ProtoMechs and matches catalog weightClass, Python converter, save, and reopen', () => {
    expect(CATALOG_RECORDS).toHaveLength(86);

    const pythonTokens = evaluatePythonProtoWeightClasses(
      CATALOG_RECORDS.map((record) => record.tonnage),
    );
    const mismatches: unknown[] = [];

    CATALOG_RECORDS.forEach((record, index) => {
      const expectedProto = getProtoWeightClass(record.tonnage);
      const expectedToken = toProtoCatalogWeightClassToken(expectedProto);

      if (
        record.weightClass !== expectedToken ||
        pythonTokens[index] !== expectedToken
      ) {
        mismatches.push({
          id: record.id,
          tonnage: record.tonnage,
          catalog: record.weightClass,
          python: pythonTokens[index],
          ts: expectedToken,
        });
        return;
      }

      const loadedState = mapProtoMechDefinitionToState(
        UnitContract.parse(record),
      );
      const saved = serializeCustomSmallUnitState(loadedState, {
        id: `custom-${record.id}`,
        chassis: loadedState.chassis,
        variant: loadedState.model,
        era: Era.JIHAD,
      });
      const savedEditor = protoMechEditorSchema.parse(saved.smallUnitEditor);
      const reopenedState = mapProtoMechDefinitionToState(saved);

      if (
        loadedState.weightClass !== expectedProto ||
        saved.weightClass !== expectedToken ||
        savedEditor.weightClass !== expectedProto ||
        reopenedState.weightClass !== expectedProto
      ) {
        mismatches.push({
          id: record.id,
          tonnage: record.tonnage,
          expectedProto,
          expectedToken,
          loaded: loadedState.weightClass,
          savedTop: saved.weightClass,
          savedEditor: savedEditor.weightClass,
          reopened: reopenedState.weightClass,
        });
      }
    });

    expect(mismatches).toEqual([]);
  });
});

describe('Legacy stale weightClass compatibility & UI readout', () => {
  it.each([
    [4, ProtoWeightClass.LIGHT, 'Medium', 'MEDIUM'],
    [7, ProtoWeightClass.MEDIUM, 'Heavy', 'HEAVY'],
    [9, ProtoWeightClass.HEAVY, 'Assault', 'ASSAULT'],
  ] as const)(
    'reopening a stale %s t saved record written with %s heals to %s / %s',
    (tonnage, staleClass, expectedProto, expectedToken) => {
      const base = createDefaultProtoMechState({
        chassis: 'Legacy',
        model: `stale-${tonnage}t`,
        tonnage,
      });
      const saved = serializeCustomSmallUnitState(base, {
        id: `stale-${tonnage}t`,
        chassis: base.chassis,
        variant: base.model,
        era: Era.JIHAD,
      });
      const staleRecord = {
        ...saved,
        weightClass: staleClass.toUpperCase(),
        smallUnitEditor: {
          ...saved.smallUnitEditor,
          weightClass: staleClass,
        },
      };

      const reopened = mapProtoMechDefinitionToState(
        UnitContract.parse(staleRecord),
      );
      expect(reopened.weightClass).toBe(expectedProto);

      const resaved = serializeCustomSmallUnitState(reopened, {
        id: `stale-${tonnage}t`,
        chassis: reopened.chassis,
        variant: reopened.model,
        era: Era.JIHAD,
      });
      expect(resaved.weightClass).toBe(expectedToken);
      expect(
        protoMechEditorSchema.parse(resaved.smallUnitEditor).weightClass,
      ).toBe(expectedProto);
    },
  );

  it('hydrating a stale persisted localStorage draft heals weightClass from tonnage', () => {
    const id = '70000000-0000-4000-8000-000000000099';
    const base = createDefaultProtoMechState({ id, tonnage: 9 });
    const staleDraft = {
      state: { ...base, weightClass: ProtoWeightClass.HEAVY },
      version: 0,
    };
    localStorage.setItem(`megamek-protomech-${id}`, JSON.stringify(staleDraft));
    const hydrated = hydrateOrCreateProtoMech(id, { tonnage: 5 }).getState();
    expect(hydrated.weightClass).toBe('Assault');
  });

  it.each([
    [3, 'Light'],
    [4, 'Medium'],
    [7, 'Heavy'],
    [9, 'Assault'],
    [13, 'Ultraheavy'],
  ] as const)(
    'ProtoMechStructureTab displays %s t as %s',
    (tonnage, expectedLabel) => {
      const store = createProtoMechStore(
        createDefaultProtoMechState({ tonnage }),
      );
      render(
        <ProtoMechStoreContext.Provider value={store}>
          <ProtoMechStructureTab />
        </ProtoMechStoreContext.Provider>,
      );
      expect(
        screen.getByText('Weight Class').nextElementSibling,
      ).toHaveTextContent(expectedLabel);
    },
  );
});
