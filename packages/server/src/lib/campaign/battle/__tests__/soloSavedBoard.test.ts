/** A solo operation on a generated board, and on one that cannot be read. */
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import { getEncounterRepository } from '@/services/encounter/EncounterRepository';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { savedValley } from '@/utils/gameplay/battlefield/__tests__/savedValley';

import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { withSoloDatabase } from './soloFixture';
import {
  deskRequest,
  freshAccess,
  twoUnitCompany,
} from './soloOperationsFixture';

withSoloDatabase();

const { board, origin } = savedValley();

function reviewed() {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), 'journal');
  const review = prepareSoloOperation(
    access,
    deskRequest(soloOperationDesk(access), 'prepare'),
  );
  return { access, review };
}

function requestNow(access: ReturnType<typeof freshAccess>) {
  const { operation } = soloOperationDesk(access);
  if (operation?.kind !== 'review')
    throw new Error(`No review: ${JSON.stringify(operation)}`);
  return operation;
}

it('keeps board and origin through the review and into the battle', async () => {
  const { access, review } = reviewed();
  const id = review.selection.encounterId;
  getEncounterService().updateEncounter(id, { mapConfig: { board, origin } });
  const now = requestNow(access);
  expect(now.edited).toMatchObject({
    mapName: 'Generated Map 773832',
    mapConfig: { radius: 17, origin },
  });
  const { session } = await launchSoloOperation(access, now.request);
  expect(session.config.mapRadius).toBe(17);
  expect(getEncounterService().getEncounter(id)!.mapConfig).toMatchObject({
    board,
    origin,
  });
});

it.each([
  ['it cannot read', '$.board.later', 11],
  ['that is a long map', '$.board.halfWidth', 11],
  ['that is a wide map', '$.board.halfWidth', 20],
])('refuses to launch on a board %s', async (_name, field, value) => {
  const { access, review } = reviewed();
  const id = review.selection.encounterId;
  getEncounterService().updateEncounter(id, { mapConfig: { board } });
  const { request } = requestNow(access);
  const db = getSQLiteService().getDatabase();
  db.prepare(
    'UPDATE encounters SET map_config_json=json_set(map_config_json,?,?) WHERE id=?',
  ).run(field, value, id);
  expect(
    getEncounterRepository().getEncounterById(id)!.mapConfig.boardError,
  ).toBeDefined();
  const sentence =
    "This version of MekStation cannot read this encounter's map. Choose another terrain or load another board.";
  await expect(launchSoloOperation(access, request)).rejects.toThrow(sentence);
  // The desk says the same, not that a reload or cancel would help.
  expect(soloOperationDesk(access).operation).toMatchObject({
    kind: 'unavailable',
    reason: sentence,
  });
});
