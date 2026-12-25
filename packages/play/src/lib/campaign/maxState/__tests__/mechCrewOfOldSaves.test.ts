/**
 * A save from before a 'Mech's or small craft's seats were kept: a load reads them from the
 * design, offers them, and writes nothing into the save.
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import {
  crewSeats,
  withoutSurplusCrew,
} from '@/lib/campaign/personnel/vehicleCrew';

import escort from '../../../../../../../public/data/units/aerospace/Aquarius Escort.json';
import ares from '../../../../../../../public/data/units/battlemechs/6-dark-age/experimental/Ares ARS-V1 Zeus.json';
import {
  designFacts,
  reconcileAssignedUnitMaxStates,
  unitMaxStateFromAdapted,
} from '../unitMaxStateResolver';

const design = ares as unknown as IFullUnit;
const unit = {
  unitId: 'u1',
  unitRef: design.id,
  unitSource: 'canonical' as const,
};
const fresh = unitMaxStateFromAdapted(
  'u1',
  adaptUnitFromData(design),
  designFacts(design),
);
const load = async (saved: IUnitMaxState) =>
  (
    await reconcileAssignedUnitMaxStates([unit], { u1: saved }, async () => ({
      kind: 'bound',
      unitSource: 'canonical',
      digest: 'd'.repeat(64),
      design,
    }))
  ).get('u1');
/** As read from a file: new objects, nothing known of them. */
const old = (change: Partial<IUnitMaxState> = {}): IUnitMaxState => {
  const { mechCrew: _, ...limits } = fresh;
  return JSON.parse(JSON.stringify({ ...limits, ...change })) as IUnitMaxState;
};

it('offers the seats and leaves the save as it is', async () => {
  const saved = old();
  const crewed = {
    units: [{ unitId: 'u1', pilotId: 'pilot', crewIds: ['gunner'] }],
    pilots: [{ pilotId: 'pilot' }, { pilotId: 'gunner' }],
  };
  // Until the design is read nobody loses a seat over it.
  expect(withoutSurplusCrew(crewed, { u1: saved })).toBe(crewed);
  const before = JSON.stringify(saved);
  expect(await load(saved)).toBeUndefined();
  expect(JSON.stringify(saved)).toBe(before);
  expect(crewSeats(saved)).toBe(3);
  // A refresh reads the same limits as new objects.
  expect(crewSeats(old())).toBe(3);
});

it('writes no seats when the load corrects something else', async () => {
  const next = await load(old({ crewRole: undefined }));
  expect(next!.crewRole).toBe(fresh.crewRole);
  expect(next).not.toHaveProperty('mechCrew');
  expect(crewSeats(next!)).toBe(3);
});

it('keeps the seats a new unit was saved with', async () => {
  expect(fresh.mechCrew).toBe('SUPERHEAVY_TRIPOD');
  expect(await load(fresh)).toBeUndefined();
});

it('does the same for a small craft', async () => {
  const craft = escort as unknown as IFullUnit;
  const facts = designFacts(craft);
  expect(facts.vesselCrew).toEqual({ pilots: 3, gunners: 2, crew: 0 });
  const { vesselCrew: _, ...before } = unitMaxStateFromAdapted(
    'u1',
    adaptUnitFromData(craft),
    facts,
  );
  const saved = JSON.parse(JSON.stringify(before)) as IUnitMaxState;
  const found = await reconcileAssignedUnitMaxStates(
    [{ ...unit, unitRef: `aerospace:${craft.id}` }],
    { u1: saved },
    async () => ({
      kind: 'bound',
      unitSource: 'canonical',
      digest: 'd'.repeat(64),
      design: craft,
    }),
  );
  expect(found.get('u1')).toBeUndefined();
  expect(saved).not.toHaveProperty('vesselCrew');
  expect(crewSeats(saved)).toBe(5);
});
