/**
 * A co-op mission takes a platoon and a squad off the shared roster with the
 * troopers the campaign has left, and refuses one that has none.
 */
import assert from 'node:assert/strict';

import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';

import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { fieldedBattleValue } from '@/services/forces/ForceRepository.helpers.server';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import { GameSide } from '@/types/gameplay';

import {
  CreatedSchema,
  launchedUnits,
  openRevisionFixture,
  post,
  type IRevisionFixture,
} from './coopMissionCreate.revisionFixture';

let fixture: IRevisionFixture | undefined;

beforeEach(async () => {
  fixture = await openRevisionFixture(() => ({
    host: [
      {
        unitId: 'unit-platoon',
        unitRef: 'infantry:aa-jump-infantry-292nd-league-regulars',
      },
    ],
    guest: [
      {
        unitId: 'unit-squad',
        unitRef: 'battlearmor:elemental-battle-armor-[ap-gauss]sqd5',
      },
    ],
  }));
});

afterEach(async () => {
  await fixture?.close();
  fixture = undefined;
});

const condition = (
  unitId: string,
  armorPerLocation: Record<string, number>,
  structurePerLocation: Record<string, number>,
): IUnitCombatState => ({
  ...createInitialCombatState({
    unitId,
    armorPerLocation,
    structurePerLocation,
  }),
  destroyedLocations: Object.keys(structurePerLocation).filter(
    (place) => structurePerLocation[place] === 0,
  ),
  combatReady: Object.values(structurePerLocation).some((left) => left > 0),
});

const squad = condition(
  'unit-squad',
  { trooper_1: 10, trooper_2: 0, trooper_3: 3, trooper_4: 10, trooper_5: 10 },
  { trooper_1: 1, trooper_2: 0, trooper_3: 1, trooper_4: 1, trooper_5: 1 },
);

function saveConditions(...states: readonly IUnitCombatState[]): void {
  const stored = readCampaign(fixture!.campaignId);
  assert.ok(stored.kind === 'ok');
  const { record } = stored;
  const saved = saveCampaign(
    {
      ...record,
      body: {
        ...record.body,
        unitCombatStates: {
          ...record.body.unitCombatStates,
          ...Object.fromEntries(states.map((state) => [state.unitId, state])),
        },
      },
    },
    record.version,
  );
  assert.equal(saved.kind, 'ok', JSON.stringify(saved));
}

it('opens with the troopers and armor each unit has left', async () => {
  saveConditions(
    condition('unit-platoon', { platoon: 0 }, { platoon: 8 }),
    squad,
  );
  const response = await post(fixture!.request, fixture!.host);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const { matchId } = CreatedSchema.parse(response.body);
  const units = await launchedUnits(fixture!.store, matchId);

  expect(units.get('unit-platoon')?.campaignCondition?.structure).toEqual({
    platoon: 8,
  });
  expect(units.get('unit-squad')?.campaignCondition).toMatchObject({
    armor: squad.currentArmorPerLocation,
    structure: squad.currentStructurePerLocation,
    destroyedLocations: ['trooper_2'],
  });
  // Small units meet an enemy worth about as much as they are, not a 'Mech
  // of any weight each.
  const worth = (side: GameSide): number =>
    fieldedBattleValue(
      fixture!.campaignId,
      [...units.values()]
        .filter((unit) => unit.side === side)
        .map(({ unitRef }) => ({ unitRef })),
    );
  const sent = worth(GameSide.Player);
  expect(sent).toBeGreaterThan(0);
  expect(Math.abs(worth(GameSide.Opponent) - sent)).toBeLessThan(sent * 0.15);
});

it('refuses a platoon with no trooper left', async () => {
  saveConditions(condition('unit-platoon', { platoon: 0 }, { platoon: 0 }));
  const response = await post(fixture!.request, fixture!.host);
  expect(response.status).toBeGreaterThanOrEqual(400);
  expect(JSON.stringify(response.body)).toMatch(/destroyed|NOT_READY/);
});
