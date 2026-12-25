import type { IRawSerializedUnit } from '../types';

import { resolveMechFailedEquipment } from '../mtfFailedEquipment';

const unit = (techBase: string, line: string): IRawSerializedUnit =>
  ({
    id: 'imported',
    chassis: 'Imported',
    model: 'IMP-1',
    tonnage: 50,
    techBase,
    mtfSource: { text: `config:Biped\n${line}\nmass:50` },
  }) as IRawSerializedUnit;

// MegaMek reads the technology base from the file's own line and nothing else
// (MtfFile.java:828-908). A single base finds "SRM-1" as "Clan SRM-1"; a mixed
// one looks names up without a base (MtfFile.java:1211).
it.each([
  ['MIXED', 'TechBase:Clan', []],
  ['CLAN', 'TechBase:Mixed (Clan Chassis)', ['SRM-1']],
  ['CLAN', 'TechBase:Mixed (IS Chassis)', ['SRM-1']],
  ['CLAN', 'TechBase:Clan', []],
  ['MIXED', 'mass:50', ['SRM-1']],
])('saved as %s with "%s" in its source', (techBase, line, failed) => {
  expect(resolveMechFailedEquipment(unit(techBase, line), ['SRM-1'])).toEqual(
    failed,
  );
});
