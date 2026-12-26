/**
 * A Solo battle against tanks: the server fields them, the real engine fights
 * them, and the beaten ones are salvaged under their own name and price and
 * leave a prisoner each.
 */
import { unitNewPrice } from '@/lib/campaign/maxState/unitNewPrice';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { soloEnrollmentSchema } from '@/types/campaign/SoloEnrollment';
import { GameSide } from '@/types/gameplay';

import { simulateSoloBattle } from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import { findSoloBattle, inSoloDatabase } from './soloFixture';
import {
  enrollSeededCompany,
  freshAccess,
  operationSettings,
  saveProgress,
  twoUnitCompany,
} from './soloOperationsFixture';

const { opponentRef: _, ...settings } = operationSettings;

async function fight(seed: number) {
  const access = freshAccess();
  enrollSeededCompany(
    access,
    'snapshot',
    soloEnrollmentSchema.parse(twoUnitCompany()),
    { currentDate: '3025-06-01T00:00:00.000Z', rngSeed: seed },
  );
  saveProgress(access, (body) => ({
    ...body,
    options: {
      ...body.options,
      enemyMechLances: 0,
      enemyMixedLances: 0,
      enemyVehicleLances: 1,
    },
  }));
  const desk = soloOperationDesk(access);
  const review = prepareSoloOperation(access, {
    ...settings,
    turnLimit: 20,
    commandId: 'first',
    expected: desk.head,
    offerId: desk.offers[0]!.id,
    forceId: desk.forces[0]!.id,
  });
  const { session } = await launchSoloOperation(access, review);
  const enemies = session.units.filter(
    ({ side }) => side === GameSide.Opponent,
  );
  simulateSoloBattle(access, session.id, session.events.length);
  const receipt = applySoloBattle(access, session.id);
  return { enemies, receipt, desk: soloOperationDesk(access) };
}

it('salvages beaten tanks and takes their crews prisoner', async () => {
  await inSoloDatabase(async () => {
    const { enemies, desk } = await findSoloBattle({
      needs: 'a victory over tanks with a prisoner',
      firstSeed: 1,
      play: fight,
      // Pirates bring a 'Mech now and then even to this campaign.
      fits: (battle) =>
        battle.enemies.every(({ unitRef }) =>
          unitRef.startsWith('vehicles:'),
        ) &&
        battle.receipt.result === 'victory' &&
        (battle.desk.prisoners?.prisoners.length ?? 0) > 0,
    });
    expect(enemies.length).toBeGreaterThan(0);
    const wrecks = Object.values(desk.salvage)[0]!.candidates.filter(
      ({ source }) => source === 'unit',
    );
    expect(wrecks.length).toBeGreaterThan(0);
    for (const wreck of wrecks) {
      const tank = enemies.find(({ id }) => id === wreck.unitId)!;
      const design = getNodeCanonicalUnitService().getByIdSync(tank.unitRef)!;
      expect(wreck.designation).toContain(design.chassis);
      // Salvage counts whole C-Bills.
      expect(wreck.originalValue).toBe(
        Math.round(unitNewPrice(design)!.cBills),
      );
    }
    const { prisoners } = desk.prisoners!;
    expect(prisoners.length).toBeLessThanOrEqual(enemies.length);
    expect(prisoners[0]).toMatchObject({ gunnery: 4, piloting: 5 });
  });
}, 60_000);
