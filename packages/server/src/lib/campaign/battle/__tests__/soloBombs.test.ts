/**
 * A Solo company's aircraft bombs out of the stores: it opens with what they
 * hold, and the settlement takes out what it did not bring back.
 */
import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { soloEnrollmentSchema } from '@/types/campaign/SoloEnrollment';
import { GameEventType, type IMovementDeclaredPayload } from '@/types/gameplay';

import { campaignOutcome } from '../campaignBattle';
import { simulateSoloBattle } from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import { inSoloDatabase } from './soloFixture';
import {
  enrollSeededCompany,
  freshAccess,
  operationSettings,
  saveProgress,
  twoUnitCompany,
} from './soloOperationsFixture';

const HE = 'ammo-stores-0-bomb-he';

it('loads bombs from the stores and pays for those used', () =>
  inSoloDatabase(async () => {
    const access = freshAccess();
    const company = twoUnitCompany();
    const [alpha, bravo] = company.selectedUnits;
    enrollSeededCompany(
      access,
      'snapshot',
      soloEnrollmentSchema.parse({
        ...company,
        selectedUnits: [
          {
            ...alpha,
            unitRef: 'aerospace:stuka-stu-k5',
            unitSource: 'canonical',
            name: 'Alpha',
            tonnage: 100,
          },
          bravo,
        ],
      }),
      { currentDate: '2026-01-01T00:00:00.000Z', rngSeed: 7 },
    );
    saveProgress(access, (body) => ({
      ...body,
      partsInventory: [
        {
          inventoryId: 'bombs',
          partId: HE,
          partName: 'HE Bomb',
          quantity: 9,
          source: 'manual',
          acquiredAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    }));
    const desk = soloOperationDesk(access);
    const opening = await launchSoloOperation(
      access,
      prepareSoloOperation(access, {
        ...operationSettings,
        radius: 4,
        turnLimit: 3,
        opponentRef: 'marauder-mad-3r',
        commandId: 'bombs',
        rosterUnitIds: ['alpha'],
        expected: desk.head,
        offerId: desk.offers[0]!.id,
        forceId: desk.forces[0]!.id,
      }),
    );
    const { id, events, units } = opening.session;
    const bomber = units.find((unit) => unit.side === 'player')!;
    expect(bomber.campaignCondition?.bombs).toEqual({ he: 9, cluster: 0 });

    const final = simulateSoloBattle(access, id, events.length);
    const loaded = final.session.events.flatMap(({ type, payload }) =>
      type === GameEventType.MovementDeclared &&
      (payload as IMovementDeclaredPayload).unitId === bomber.id
        ? ((payload as IMovementDeclaredPayload).flight?.bombs ?? [])
        : [],
    );
    expect(loaded).toEqual([{ he: 5, cluster: 0 }]);
    const used = campaignOutcome(final).roster[0]?.bombsUsed?.he ?? 0;
    expect(used).toBeGreaterThan(0);

    applySoloBattle(access, id);
    const { partsInventory } = readSoloSource(soloDatabase(), access).record
      .body;
    expect(partsInventory).toMatchObject([{ partId: HE, quantity: 9 - used }]);
  }));
