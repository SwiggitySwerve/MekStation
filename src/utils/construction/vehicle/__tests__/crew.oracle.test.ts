/**
 * Derived crew parity (3.2-vd 4a-1): every catalog vehicle, opened by the real
 * mapper, derives the crew pinned MegaMek computes (Compute.getFullCrewSize at
 * 48fcb2f64 over mm-data 50f7efef). Oracle and provenance, beside the Java
 * reference: config/reference/vehicle-crew-oracle.jsonl.{gz,provenance.json}.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';

import { computeVehicleCrewFigures } from '../crew';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

interface CrewOracleRow {
  readonly unitId: string;
  readonly sourcePath: string;
  readonly requiredCrew: number;
}

const VEHICLES = path.join(process.cwd(), 'public/data/units/vehicles');
const REFERENCE = path.join(process.cwd(), 'config/reference');
const sha256 = (bytes: Buffer) =>
  crypto.createHash('sha256').update(bytes).digest('hex');
const PROVENANCE = JSON.parse(
  fs.readFileSync(
    path.join(REFERENCE, 'vehicle-crew-oracle.jsonl.provenance.json'),
    'utf8',
  ),
) as { rows: number; sha256: string; gzipSha256: string };
const GZIP = fs.readFileSync(
  path.join(REFERENCE, 'vehicle-crew-oracle.jsonl.gz'),
);
const RAW = gunzipSync(GZIP);
const ORACLE: readonly CrewOracleRow[] = RAW.toString('utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as CrewOracleRow);
const CATALOG = new Map(
  (
    JSON.parse(fs.readFileSync(path.join(VEHICLES, 'index.json'), 'utf8')) as {
      units: { id: string; path: string }[];
    }
  ).units.map((unit) => [unit.id, unit.path]),
);

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
});

it('reads the committed oracle its provenance names', () => {
  expect(sha256(GZIP)).toBe(PROVENANCE.gzipSha256);
  expect(sha256(RAW)).toBe(PROVENANCE.sha256);
  expect(ORACLE).toHaveLength(PROVENANCE.rows);
});

it('holds one oracle row per catalog vehicle', () => {
  expect(ORACLE).toHaveLength(1444);
  expect(new Set(ORACLE.map((row) => row.unitId)).size).toBe(ORACLE.length);
  expect(ORACLE.filter((row) => !CATALOG.has(row.unitId))).toEqual([]);
  expect(CATALOG.size).toBe(ORACLE.length);
});

it('derives the pinned required crew for every catalog vehicle', () => {
  const lookup = getEquipmentLookupService();
  const resolve = (id: string, isAmmo?: boolean) =>
    lookup.getMountedById(id, isAmmo === true);
  const disagreements = ORACLE.flatMap((row) => {
    const file = path.join(VEHICLES, CATALOG.get(row.unitId) ?? '');
    const state = mapToVehicleState(JSON.parse(fs.readFileSync(file, 'utf8')));
    const crew = computeVehicleCrewFigures(state, resolve).requiredCrew;
    return crew === row.requiredCrew
      ? []
      : [{ unitId: row.unitId, crew, java: row.requiredCrew }];
  });
  expect(disagreements).toEqual([]);
}, 300_000);
