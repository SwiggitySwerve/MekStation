/**
 * A player opens a catalog quad, tripod, QuadVee or LAM in the editor and saves it to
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
import { GameEngine } from '@/engine/GameEngine';
import { resolveQuickGameDefinitionBV } from '@/lib/battle-session/quickGameBV';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { readSavedDesignEligibility } from '@/services/units/savedDesignEligibility';
import { listServerCustomCombatRefs } from '@/services/units/serverCustomCombatDefinition';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { GameEventType, GameSide } from '@/types/gameplay';
import { Era } from '@/types/temporal/Era';
import { parseUnitReference } from '@/types/unit/UnitIndex';
import { deriveState } from '@/utils/gameplay/gameState';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import {
  adaptPinned,
  catalog,
  expectReplayRebuildsPlayer,
  json,
  ofType,
  openSession,
  OPPONENT,
  PLAYER,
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
    unitType: adapted.unitType,
    conversionMode: adapted.conversionMode,
    movementMode: adapted.movementMode,
    crewSlots: adapted.crewSlots,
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
  ['QuadVee on wheels', 'arion-unknown'],
  ['QuadVee on tracks', 'harpagos-unknown'],
  ['QuadVee', 'notos-prime'],
  ['QuadVee', 'boreas-prime'],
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

/**
 * The battle facts with each weapon named by what it is and where, not by its
 * id: a save lists the mounts in another order, and writes the registry's
 * spelling of an id (`uac-10` where the catalog file says `ultra-ac-10`).
 */
function byWeapon(adapted: IAdaptedUnit, unitId: string) {
  const facts = battleFacts(adapted, unitId);
  const named = new Map<string, string>(
    facts.weapons.map(({ id, ...weapon }) => [id, JSON.stringify(weapon)]),
  );
  return {
    ...facts,
    weapons: Array.from(named.values()).sort(),
    weaponCount: facts.weapons.length,
    criticalSlotManifest: JSON.parse(
      JSON.stringify(facts.criticalSlotManifest),
      (key, value: unknown) =>
        key === 'weaponId' ? named.get(String(value)) : value,
    ),
  };
}

it.each([
  ['quad', 'scorpion-scp-1n'],
  ['QuadVee', 'harpagos-unknown'],
])(
  'plays a turn with a saved %s and replays it',
  async (_kind, id) => {
    const ref = saveEditorCopy(id);
    const session = openSession(await adaptPinned(ref), ref, 'Copy');
    const turn = playPlayerTurn(session);
    expect(turn.weapons.length).toBeGreaterThan(0);
    expectReplayRebuildsPlayer(session);
  },
  60_000,
);

it.each([
  ['Tripod', 'ares-ars-v1-zeus'],
  ['Tripod', 'ares-ars-v1a-hera'],
  ['Tripod', 'ares-ars-v1b-hades'],
  ['Tripod', 'ares-ars-v1c-aphrodite'],
  ['Tripod', 'ares-ars-v1d-hephaestus'],
  ['Tripod', 'ares-ars-v1e-apollo'],
  ['Tripod', 'poseidon-psd-v2'],
  ['two-legged', 'omega-shp-4x'],
  ['two-legged', 'omega-shp-5r'],
  ['two-legged', 'orca-oc-1x'],
  ['two-legged', 'malice-mal-y-sh-risc'],
])(
  'fights a saved superheavy %s as its catalog original (%s)',
  async (_kind, catalogRef) => {
    const ref = saveEditorCopy(catalogRef);
    const libraryId = parseUnitReference(ref).id;
    restart();

    expect(listServerCustomCombatRefs()).toEqual([ref]);
    expect(readSavedDesignEligibility(libraryId)?.combat.eligible).toBe(true);

    const saved = await adaptPinned(ref);
    const original = adaptUnitFromData(catalog(catalogRef));
    expect(byWeapon(saved, libraryId)).toEqual(byWeapon(original, catalogRef));
    expect(resolveQuickGameDefinitionBV(saved.customUnitDefinition)).toBe(
      resolveQuickGameDefinitionBV(catalog(catalogRef)),
    );
  },
);

/** An automatic battle against a catalog Atlas, to its end. */
function autoBattle(unit: IAdaptedUnit, unitRef: string) {
  const player = { ...unit, id: PLAYER };
  const opponent = {
    ...adaptUnitFromData(catalog('atlas-as7-d'), { side: GameSide.Opponent }),
    id: OPPONENT,
  };
  const units = [
    { id: PLAYER, side: GameSide.Player, unitRef, name: 'Superheavy' },
    {
      id: OPPONENT,
      side: GameSide.Opponent,
      unitRef: 'atlas-as7-d',
      name: 'Atlas',
    },
  ].map((entry) => ({
    ...entry,
    pilotRef: `${entry.side}-pilot`,
    gunnery: 4,
    piloting: 5,
  }));
  return new GameEngine({
    seed: 29,
    mapRadius: 6,
    turnLimit: 30,
  }).runToCompletion([player], [opponent], units);
}

/** How each unit stood when the battle ended. */
function outcome(session: ReturnType<typeof autoBattle>) {
  return [PLAYER, OPPONENT].map((unitId) => {
    const { armor, structure, position, heat, destroyed } =
      session.currentState.units[unitId];
    return { armor, structure, position, heat, destroyed };
  });
}

it.each(['ares-ars-v1-zeus', 'ares-ars-v1c-aphrodite'])(
  'fights a whole automatic battle with a saved %s',
  async (catalogRef) => {
    const ref = saveEditorCopy(catalogRef);
    restart();
    const session = autoBattle(await adaptPinned(ref), ref);
    const twin = autoBattle(adaptUnitFromData(catalog(catalogRef)), catalogRef);
    expect(outcome(session)).toEqual(outcome(twin));

    expect(session.events.at(-1)?.type).toBe(GameEventType.GameEnded);
    const fired = ofType(session.events, GameEventType.AttackDeclared).filter(
      (event) =>
        (event.payload as { attackerId?: string }).attackerId === PLAYER,
    );
    expect(fired.length).toBeGreaterThan(0);

    const replay = deriveState(session.events[0].gameId, json(session.events));
    for (const unitId of [PLAYER, OPPONENT]) {
      const live = session.currentState.units[unitId];
      expect(replay.units[unitId].armor).toEqual(live.armor);
      expect(replay.units[unitId].structure).toEqual(live.structure);
      expect(replay.units[unitId].position).toEqual(live.position);
    }
  },
  120_000,
);
