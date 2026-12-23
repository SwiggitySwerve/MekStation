/**
 * Electronic warfare in a player's battle: catalog units, the compendium
 * adapter, then `InteractiveSession`.
 */
import { catalogBattle } from './catalogBattle';

/** Guardian ECM suite and Beagle active probe. */
const ECM_RAVEN = 'battlemechs/3-succession-wars/advanced/Raven RVN-3L';

describe('ECM in a player battle', () => {
  it('records one mounted suite and probe however many slots they fill', () => {
    const { session, attacker } = catalogBattle(ECM_RAVEN, 10);
    const unit = session.getSession().currentState.units[attacker.id];

    expect(unit.ecmSuites).toEqual([
      {
        type: 'guardian',
        sourceEquipmentId: 'ISGuardianECMSuite',
        sourceLocation: 'LEFT_TORSO',
      },
    ]);
    expect(unit.activeProbes).toEqual([
      {
        type: 'beagle',
        sourceEquipmentId: 'BeagleActiveProbe',
        sourceLocation: 'CENTER_TORSO',
      },
    ]);
  });
});
