/**
 * A battle under review can be edited on its encounter page, or lose its
 * encounter. The owner then reviews it as it is now, or starts over.
 */
import type { IUpdateEncounterInput } from '@/types/encounter';

import { battleConditions } from '@/constants/scenario/battleConditions';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import { getEncounterRepository } from '@/services/encounter/EncounterRepository';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { TerrainType } from '@/types/gameplay';

import {
  cancelSoloOperation,
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { restart, withSoloDatabase } from './soloFixture';
import {
  freshAccess,
  operationSettings,
  twoUnitCompany,
} from './soloOperationsFixture';

withSoloDatabase();

const board = {
  name: 'Ridge',
  radius: 8,
  width: 17,
  height: 17,
  hexesOutside: 72,
  hexes: [
    {
      coordinate: { q: 0, r: 0 },
      elevation: 2,
      features: [{ type: TerrainType.Water, level: 0 }],
    },
  ],
  leftOut: [],
  simplified: [],
};

function reviewed(commandId = 'prepare', access = freshAccess()) {
  if (commandId === 'prepare')
    enrollSoloWorkspace(access, twoUnitCompany(), 'journal');
  const { head, offers, forces } = soloOperationDesk(access);
  const review = prepareSoloOperation(access, {
    ...operationSettings,
    commandId,
    expected: head,
    offerId: offers[0].id,
    forceId: forces[0].id,
  });
  return { access, review };
}

function edit(encounterId: string, input: IUpdateEncounterInput) {
  expect(getEncounterService().updateEncounter(encounterId, input)).toEqual(
    expect.objectContaining({ success: true }),
  );
}

function reviewOf(access: ReturnType<typeof freshAccess>) {
  const { operation } = soloOperationDesk(access);
  if (operation?.kind !== 'review')
    throw new Error(`No review: ${JSON.stringify(operation)}`);
  return operation;
}

it('reviews a battle on a map loaded after the first review, and launches it', async () => {
  const { access, review } = reviewed();
  expect(reviewOf(access).edited).toBeUndefined();
  const conditions = battleConditions({ light: 'moonless' });
  edit(review.selection.encounterId, { mapConfig: { board, conditions } });
  restart();

  const now = reviewOf(access);
  expect(now.edited).toMatchObject({
    mapName: 'Ridge',
    mapConfig: { radius: 8, conditions },
  });
  expect(now.edited?.mapConfig).not.toHaveProperty('board');
  // The page from before the change does not launch what it never showed.
  await expect(launchSoloOperation(access, review)).rejects.toThrow(
    /has changed since this review/,
  );
  const { session } = await launchSoloOperation(access, now.request);
  expect(session.config).toMatchObject({
    mapRadius: 8,
    environmentalConditions: conditions,
  });
  expect(session.events[0].payload).toMatchObject({ hexTerrain: board.hexes });
});

it('starts over after the encounter is gone', async () => {
  const { access, review } = reviewed();
  getEncounterRepository().deleteEncounter(review.selection.encounterId);
  expect(soloOperationDesk(access).operation).toMatchObject({
    kind: 'unavailable',
    launchId: review.launchId,
  });
  cancelSoloOperation(access, review.launchId);
  const next = reviewed('again', access);
  const { session } = await launchSoloOperation(access, next.review);
  expect(session.config.mapRadius).toBe(operationSettings.radius);
});

it('leaves an edited encounter in place when the deployment is cancelled', () => {
  const { access, review } = reviewed();
  const { encounterId } = review.selection;
  edit(encounterId, { mapConfig: { board } });
  cancelSoloOperation(access, review.launchId);
  expect(soloOperationDesk(access).operation).toBeNull();
  expect(getEncounterService().getEncounter(encounterId)).not.toBeNull();
});
