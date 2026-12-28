import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { NodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { UnitContractParseError } from '@/services/units/unitLoaderService/unitContractAdapter';

// Malformed: `unitType` is not a member of the contract enum.
const MALFORMED_UNIT = {
  id: 'test-malformed-mech',
  chassis: 'Atlas',
  unitType: 'NotARealUnitType',
};

function makeTempCatalog(): string {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-boundary-'));
  const catalogDir = path.join(
    baseDir,
    'public',
    'data',
    'units',
    'battlemechs',
  );
  fs.mkdirSync(catalogDir, { recursive: true });

  fs.writeFileSync(
    path.join(catalogDir, 'malformed.json'),
    JSON.stringify(MALFORMED_UNIT),
  );

  const index = {
    version: 'test',
    generatedAt: new Date().toISOString(),
    totalUnits: 1,
    units: [
      {
        id: MALFORMED_UNIT.id,
        chassis: MALFORMED_UNIT.chassis,
        model: 'X',
        tonnage: 100,
        techBase: 'INNER_SPHERE',
        year: 3025,
        path: 'malformed.json',
      },
    ],
  };
  fs.writeFileSync(path.join(catalogDir, 'index.json'), JSON.stringify(index));

  return baseDir;
}

describe('NodeCanonicalUnitService unit-JSON boundary', () => {
  let baseDir: string;
  let service: NodeCanonicalUnitService;

  beforeEach(() => {
    baseDir = makeTempCatalog();
    service = new NodeCanonicalUnitService(baseDir);
  });

  afterEach(() => {
    fs.rmSync(baseDir, { recursive: true, force: true });
  });

  it('names the offending field path in the thrown error', async () => {
    const err = await service
      .getById('test-malformed-mech')
      .catch((thrown: unknown) => thrown);

    expect(err).toBeInstanceOf(UnitContractParseError);
    const parseErr = err as UnitContractParseError;
    // The error message references the source file path...
    expect(parseErr.message).toContain('malformed.json');
    // ...and the issue list pinpoints the offending field.
    expect(parseErr.issues.some((i) => i.path.includes('unitType'))).toBe(true);
  });
});
