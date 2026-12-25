import { spawnSync } from 'node:child_process';
/** Build one example portable unit document per family through the production family serializers. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import {
  mapBattleArmorDefinitionToState,
  mapProtoMechDefinitionToState,
} from '@/services/units/unitLoaderService/smallUnitDefinitionMapper';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { UNIT_FAMILIES, type UnitFamily } from '@/types/unit/UnitIndex';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import {
  getEditorSaveEra,
  serializeCustomUnitState,
  serializeCustomVehicleState,
  serializeCustomAerospaceState,
  serializeCustomSmallUnitState,
} from '@/utils/serialization/CustomUnitSerializer';
import { serializePortableUnitDocument } from '@/utils/serialization/portableUnitDocument';

export const PORTABLE_EXAMPLE_SOURCES = {
  battlemechs: 'battlemechs/2-star-league/standard/Atlas AS7-D.json',
  vehicles: 'vehicles/Scorpion Light Tank.json',
  aerospace: 'aerospace/Chippewa CHP-W5.json',
  capital: 'capital/Invader JumpShip (2631).json',
  battlearmor: 'battlearmor/Achileus Light Battle Armor (WoB)(Sqd4).json',
  infantry: 'infantry/bandit-motorized-point-rifle.json',
  protomechs: 'protomechs/Basilisk.json',
  gunemplacements: 'gunemplacements/Calliope Turret (2800) (IS Level 3).json',
  buildings:
    'buildings/Assault Air Defense Missile Emplacement (3075) (External).json',
  handheld: 'handheld/AP Gauss Weapon (3 Tons).json',
} as const satisfies Record<UnitFamily, string>;

// Preserve separate rows for identical mounts without persisting random editor IDs.
function withStableMountId<T extends { id: string }>(mount: T, index: number) {
  return { ...mount, id: `mount-${index}` };
}

function savedDefinition(source: IUnitContract, family: UnitFamily) {
  if (!source.chassis || !source.year)
    throw new Error('Example requires catalog identity and year');
  const { id, chassis } = source;
  const identityFor = (state: Parameters<typeof getEditorSaveEra>[0]) => ({
    id,
    chassis,
    variant: source.model ?? '',
    era: getEditorSaveEra(state),
  });
  switch (family) {
    case 'battlemechs': {
      const state = new UnitLoaderService().mapToUnitState(
        parseUnit(source),
        false,
      );
      return serializeCustomUnitState(state, identityFor(state));
    }
    case 'vehicles': {
      const state = mapToVehicleState(source);
      return serializeCustomVehicleState(state, identityFor(state));
    }
    case 'aerospace': {
      if (!isDefinitionForFamily('aerospace', source))
        throw new Error('Example family mismatch');
      const state = mapAerospaceDefinitionToState(source);
      return serializeCustomAerospaceState(state, identityFor(state));
    }
    case 'infantry': {
      const mapped = mapInfantryDefinition(source);
      const state = { ...createDefaultInfantryState(mapped), ...mapped };
      return serializeCustomSmallUnitState(state, identityFor(state));
    }
    case 'protomechs': {
      const state = mapProtoMechDefinitionToState(source);
      return serializeCustomSmallUnitState(
        {
          ...state,
          equipment: state.equipment.map(withStableMountId),
        },
        identityFor(state),
      );
    }
    case 'battlearmor': {
      const state = mapBattleArmorDefinitionToState(source);
      return serializeCustomSmallUnitState(
        {
          ...state,
          equipment: state.equipment.map(withStableMountId),
        },
        identityFor(state),
      );
    }
    // These have no editable store; preserve the validated construction directly.
    case 'capital':
    case 'gunemplacements':
    case 'buildings':
    case 'handheld':
      return source;
  }
}

/** The document as the repository's formatter prints it. */
export function formatPortableUnitExample(
  family: UnitFamily,
  document: string,
): string {
  const formatted = spawnSync(
    process.execPath,
    [
      path.join(process.cwd(), 'node_modules/oxfmt/bin/oxfmt'),
      '--stdin-filepath',
      `${family}.json`,
    ],
    { input: document, encoding: 'utf8' },
  );
  if (formatted.status !== 0)
    throw new Error(formatted.stderr || 'Example formatting failed');
  return formatted.stdout;
}

export async function generatePortableUnitExamples(): Promise<
  Record<UnitFamily, string>
> {
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
  return Object.fromEntries(
    UNIT_FAMILIES.map((family) => {
      const sourcePath = PORTABLE_EXAMPLE_SOURCES[family];
      const bytes = fs.readFileSync(
        path.join(process.cwd(), 'public/data/units', sourcePath),
      );
      const source = UnitContract.parse(JSON.parse(bytes.toString('utf8')));
      const definition = {
        ...savedDefinition(source, family),
        'org.mekstation:example': {
          source: sourcePath,
          sha256: createHash('sha256').update(bytes).digest('hex'),
        },
      };
      return [
        family,
        serializePortableUnitDocument(definition, { id: source.id, family }),
      ];
    }),
  ) as Record<UnitFamily, string>;
}

// Prints the example for the family named on the command line; writes no file.
if (require.main === module) {
  generatePortableUnitExamples()
    .then((examples) => {
      const family = UNIT_FAMILIES.find((name) => name === process.argv[2]);
      if (!family)
        throw new Error(`Name one family: ${UNIT_FAMILIES.join(', ')}`);
      process.stdout.write(formatPortableUnitExample(family, examples[family]));
    })
    .catch((error: unknown) => {
      process.stderr.write(String(error) + '\n');
      process.exitCode = 1;
    });
}
