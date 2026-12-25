/**
 * A player opens a catalog platoon or battle armor squad in the editor and
 * saves it to the production library. After a restart the server lists the
 * saved design for combat and adapts it to the battle unit of the catalog
 * original, with the same Battle Value.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IAdaptedUnit } from '@/engine/types';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { resolveQuickGameDefinitionBV } from '@/lib/battle-session/quickGameBV';
import { quickGameTonnage } from '@/lib/battle-session/quickGameTonnage';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { readSavedDesignEligibility } from '@/services/units/savedDesignEligibility';
import { listServerCustomCombatRefs } from '@/services/units/serverCustomCombatDefinition';
import { UNIT_DEFINITION_FAMILIES } from '@/services/units/unitLoaderService/definitionTypes';
import { mapFamilyState } from '@/services/units/unitLoaderService/unitLoader';
import { UnitContract } from '@/types/contracts';
import {
  formatUnitReference,
  parseUnitReference,
} from '@/types/unit/UnitIndex';
import { serializeCustomSmallUnitState } from '@/utils/serialization/CustomUnitSerializer';

import {
  adaptPinned,
  catalog,
  expectReplayRebuildsPlayer,
  openSession,
  playPlayerTurn,
  saveToLibrary,
  useRestartableLibrary,
} from './savedCustomCombat.test-helpers';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

const restart = useRestartableLibrary('saved-small-units-');

type SmallFamily = 'infantry' | 'battlearmor' | 'protomechs';

/** Save the editor's copy of a catalog unit and return its combat ref. */
function saveEditorCopy(family: SmallFamily, id: string): string {
  const source = catalog(formatUnitReference(id, family));
  const loaded = mapFamilyState(
    UNIT_DEFINITION_FAMILIES[family].store,
    UnitContract.parse(source),
    {
      source: 'canonical',
      id,
      family,
    },
  );
  if (
    loaded.store !== 'infantry' &&
    loaded.store !== 'battlearmor' &&
    loaded.store !== 'protomech'
  )
    throw new Error('Wrong fixture family');
  const { chassis, model } = source as unknown as Record<string, string>;
  return saveToLibrary(
    serializeCustomSmallUnitState(loaded.state, {
      id: 'custom-copy',
      chassis,
      variant: model,
      era: (source as unknown as { era: string }).era,
    }),
    family,
  );
}

/** The whole battle unit but its display names and the design it records. */
function battleFacts(adapted: IAdaptedUnit, unitId: string) {
  const { id: _, customUnitDefinition: __, ...facts } = adapted;
  return JSON.parse(
    JSON.stringify(facts, (key, value: unknown) =>
      key === 'name' ? undefined : value,
    )
      .split(unitId)
      .join('#'),
  ) as typeof facts;
}

it.each([
  ['infantry', 'clan-field-artillery-point-tracked-arrow-iv'],
  ['infantry', 'clan-jump-point-er-laser-advanced'],
  ['battlearmor', 'buraq-fast-battle-armor-supportsqd5'],
  ['battlearmor', 'achileus-light-battle-armor-[david]sqd4'],
  ['protomechs', 'procyon-quad'],
  ['protomechs', 'gorgon-6'],
  ['protomechs', 'svartalfa'],
] as const)(
  'fights a saved %s unit as its catalog original (%s)',
  async (family, id) => {
    const ref = saveEditorCopy(family, id);
    const libraryId = parseUnitReference(ref).id;
    restart();

    expect(listServerCustomCombatRefs()).toEqual([ref]);
    expect(readSavedDesignEligibility(libraryId)).toMatchObject({
      combat: { eligible: true },
      solo: { eligible: family !== 'protomechs' },
    });

    const source = catalog(formatUnitReference(id, family));
    const saved = await adaptPinned(ref);
    const original = adaptUnitFromData(source);
    expect(saved.customUnitDefinition).toMatchObject({ family });
    expect(battleFacts(saved, libraryId)).toEqual(battleFacts(original, id));
    expect(resolveQuickGameDefinitionBV(saved.customUnitDefinition)).toBe(
      resolveQuickGameDefinitionBV(source),
    );
    expect(quickGameTonnage(ref, saved.customUnitDefinition?.tonnage)).toBe(
      family === 'protomechs' ? source.tonnage : 0,
    );
  },
);

it.each([
  ['infantry', 'clan-jump-point-er-laser-advanced'],
  ['battlearmor', 'buraq-fast-battle-armor-supportsqd5'],
  ['protomechs', 'procyon-quad'],
] as const)(
  'plays a turn with a saved %s unit and replays it',
  async (family, id) => {
    const ref = saveEditorCopy(family, id);
    const session = openSession(await adaptPinned(ref), ref, 'Copy');
    const turn = playPlayerTurn(session);
    expect(turn.weapons.length).toBeGreaterThan(0);
    expectReplayRebuildsPlayer(session);
  },
  60_000,
);
