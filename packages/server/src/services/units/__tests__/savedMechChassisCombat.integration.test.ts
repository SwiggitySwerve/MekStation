/**
 * A player opens a catalog quad, tripod or LAM in the editor and saves it to
 * the production library. After a restart the server lists the saved design
 * for combat and adapts it to the battle unit of the catalog original: armor,
 * structure, weapons, critical slot manifest, movement and Battle Value.
 *
 * A mixed tech design saves a Clan weapon as `clan-er-ppc` where the catalog
 * file says `er-ppc`, so weapon ids are compared without that prefix. A slot
 * keeps the text of its file (`CLPlasmaCannon` or `Plasma Cannon (Clan)`), so
 * slots are compared by everything but that text.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IAdaptedUnit } from '@/engine/types';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { resolveQuickGameDefinitionBV } from '@/lib/battle-session/quickGameBV';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { readSavedDesignEligibility } from '@/services/units/savedDesignEligibility';
import { listServerCustomCombatRefs } from '@/services/units/serverCustomCombatDefinition';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { Era } from '@/types/temporal/Era';
import { SavedDesignEligibilityReason } from '@/types/unit/SavedDesignEligibility';
import { parseUnitReference } from '@/types/unit/UnitIndex';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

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

const restart = useRestartableLibrary('saved-chassis-');

/** Save the editor's copy of a catalog 'Mech and return its combat ref. */
function saveEditorCopy(catalogRef: string): string {
  const source = catalog(catalogRef);
  const state = new UnitLoaderService().mapToUnitState(parseUnit(source), true);
  return saveToLibrary(
    serializeCustomUnitState(state, {
      id: 'custom-copy',
      chassis: state.chassis,
      variant: `${state.model} copy`,
      era: Era.DARK_AGE,
    }),
    'battlemechs',
  );
}

function battleFacts(adapted: IAdaptedUnit, unitId: string) {
  const facts = {
    armor: adapted.armor,
    structure: adapted.structure,
    startingInternalStructure: adapted.startingInternalStructure,
    weapons: adapted.weapons,
    criticalSlotManifest: adapted.criticalSlotManifest,
    movement: [adapted.walkMP, adapted.runMP, adapted.jumpMP],
    isQuad: adapted.isQuad,
    isTripod: adapted.isTripod,
  };
  return JSON.parse(
    JSON.stringify(facts, (key, value: unknown) =>
      key === 'componentName' ? undefined : value,
    )
      .split(`${unitId}-`)
      .join('#-')
      .split('#-clan-')
      .join('#-'),
  ) as typeof facts;
}

it.each([
  ['quad', 'scorpion-scp-1n'],
  ['quad', 'goliath-gol-1m'],
  ['tripod', 'scout-tripod-r-h3l-1x'],
  ['tripod', 'harvester-tripod-r-h3l-3x'],
  ['standard LAM', 'stinger-lam-stg-a5'],
  ['standard LAM', 'phoenix-hawk-lam-phx-hk2'],
  ['bimodal LAM', 'shadow-hawk-lam-shd-x1'],
])(
  'fights a saved %s as its catalog original (%s)',
  async (_kind, catalogRef) => {
    const ref = saveEditorCopy(catalogRef);
    const libraryId = parseUnitReference(ref).id;
    restart();

    expect(listServerCustomCombatRefs()).toEqual([ref]);
    expect(readSavedDesignEligibility(libraryId)?.combat.eligible).toBe(true);

    const saved = await adaptPinned(ref);
    const original = adaptUnitFromData(catalog(catalogRef));
    expect(battleFacts(saved, libraryId)).toEqual(
      battleFacts(original, catalogRef),
    );
    expect(resolveQuickGameDefinitionBV(saved.customUnitDefinition)).toBe(
      resolveQuickGameDefinitionBV(catalog(catalogRef)),
    );
  },
);

it('plays a turn with a saved quad and replays it', async () => {
  const ref = saveEditorCopy('scorpion-scp-1n');
  const session = openSession(await adaptPinned(ref), ref, 'Scorpion copy');
  const turn = playPlayerTurn(session);
  expect(turn.weapons.length).toBeGreaterThan(0);
  expectReplayRebuildsPlayer(session);
}, 60_000);

it('keeps a saved superheavy tripod out of combat and says why', () => {
  const ref = saveEditorCopy('ares-ars-v1-zeus');
  expect(listServerCustomCombatRefs()).toEqual([]);
  expect(
    readSavedDesignEligibility(parseUnitReference(ref).id)?.combat,
  ).toMatchObject({
    eligible: false,
    reason: SavedDesignEligibilityReason.UNSUPPORTED_CONFIGURATION,
    message: expect.stringContaining('superheavy Tripod'),
  });
});
