/** A solo campaign battle whose rules play without Edge gives no pilot any. */
import { getEncounterService } from '@/services/encounter/EncounterService';
import { getPilotRepository } from '@/services/pilots';

import { launchSoloEncounter, previewSoloEncounter } from '../soloEncounter';
import { setupSolo, withSoloDatabase } from './soloFixture';

withSoloDatabase();

it.each([
  [[], [1, 1]],
  [['edge_off'], [undefined, undefined]],
])(
  'starts the pilots of a battle with rules %j holding Edge %j',
  async (optionalRules, points) => {
    const setup = setupSolo('snapshot');
    const { access, selection, pilotId, opponentId } = setup;
    for (const id of [pilotId, opponentId])
      expect(getPilotRepository().addAbility(id, 'edge_when_tac').success).toBe(
        true,
      );
    expect(
      getEncounterService().updateEncounter(selection.encounterId, {
        optionalRules,
      }).success,
    ).toBe(true);

    const preview = previewSoloEncounter(access, selection);
    const opened = await launchSoloEncounter(access, {
      ...preview.request,
      launchId: 'edge-attempt',
    });

    expect(
      Object.values(opened.session.currentState.units).map(
        (unit) => unit.edgePointsRemaining,
      ),
    ).toEqual(points);
  },
);
