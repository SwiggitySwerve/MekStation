/** The design movement kept with the limits, and older saves taking it. */
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { formatUnitReference } from '@/types/unit/UnitIndex';

import ares from '../../../../../../../public/data/units/aerospace/Ares Assault Craft Mk.III.json';
import gotha from '../../../../../../../public/data/units/aerospace/Gotha GTHA-100.json';
import untonned from '../../../../../../../public/data/units/battlearmor/elemental-standard-sqd5.json';
import elementals from '../../../../../../../public/data/units/battlearmor/Elemental Battle Armor [AP Gauss](Sqd5).json';
import scorpion from '../../../../../../../public/data/units/vehicles/Scorpion Light Tank.json';
import warrior from '../../../../../../../public/data/units/vehicles/Warrior Attack Helicopter H-7.json';
import {
  designFacts,
  reconcileAssignedUnitMaxStates,
  resolveMissingUnitMaxStates,
  unitMaxStateFromAdapted,
} from '../unitMaxStateResolver';

const limitsOf = (data: unknown) =>
  unitMaxStateFromAdapted('unit-1', adaptUnitFromData(data as never));

describe('design movement in the limits', () => {
  it('keeps the cruise MP of a VTOL and the safe thrust of a fighter only', () => {
    expect(limitsOf(warrior)).toMatchObject({ cruiseMP: 9 });
    expect(limitsOf(warrior).safeThrust).toBeUndefined();
    expect(limitsOf(gotha)).toMatchObject({ safeThrust: 4 });
    expect(limitsOf(gotha).cruiseMP).toBeUndefined();
    expect(limitsOf(scorpion).cruiseMP).toBeUndefined();
    expect(limitsOf(scorpion).safeThrust).toBeUndefined();
  });

  it.each([
    ['cruiseMP', warrior, 'vehicles', 9],
    ['safeThrust', gotha, 'aerospace', 4],
    ['crewRole', warrior, 'vehicles', 'VTOL Pilot'],
    ['crewRole', scorpion, 'vehicles', 'Vehicle Driver'],
  ] as const)(
    'fills %s on a load of limits saved without it',
    async (field, data, family, value) => {
      const unit = {
        unitId: 'unit-1',
        unitRef: formatUnitReference(data.id, family),
        unitSource: 'canonical',
      };
      const load = (existing: IUnitMaxState) =>
        reconcileAssignedUnitMaxStates(
          [unit],
          { 'unit-1': existing },
          async () => ({
            kind: 'bound',
            unitSource: 'canonical',
            digest: 'digest-1',
            design: data as never,
          }),
        );
      const first = await load(limitsOf(data));
      // No change is answered when the design has no price to add.
      const bound = first.get('unit-1') ?? limitsOf(data);
      const { [field]: _value, ...older } = bound;
      expect((await load(older)).get('unit-1')?.[field]).toBe(value);
      // Nothing changed means nothing written.
      expect((await load(bound)).size).toBe(0);
    },
  );

  it('fills the facts of upkeep on a load of a price saved without them', async () => {
    const unit = {
      unitId: 'unit-1',
      unitRef: formatUnitReference(scorpion.id, 'vehicles'),
      unitSource: 'canonical',
    };
    const load = async (existing: IUnitMaxState) =>
      (
        await reconcileAssignedUnitMaxStates(
          [unit],
          { 'unit-1': existing },
          async () => ({
            kind: 'bound',
            unitSource: 'canonical',
            digest: 'digest-1',
            design: scorpion as never,
          }),
        )
      ).get('unit-1');
    const saved = (await load(limitsOf(scorpion)))!;
    expect(saved.newPrice?.upkeep?.tons).toBe(25);
    const { upkeep, ...older } = saved.newPrice!;
    expect(
      (await load({ ...saved, newPrice: older }))?.newPrice?.upkeep,
    ).toEqual(upkeep);
    expect(await load(saved)).toBeUndefined();
  });

  it.each([
    ['a VTOL', warrior, 'vehicles'],
    ['a fighter', gotha, 'aerospace'],
    ['a small craft', ares, 'aerospace'],
  ] as const)(
    'fills the movement of %s saved without its own copy of the design',
    async (_kind, data, family) => {
      jest
        .spyOn(getCanonicalUnitService(), 'getById')
        .mockResolvedValue(data as never);
      const unit = {
        unitId: 'unit-1',
        unitRef: formatUnitReference(data.id, family),
        unitSource: 'canonical',
      };
      const whole = limitsOf(data);
      const { cruiseMP, safeThrust, thrustPerEngineHit, ...older } = whole;
      const load = async (existing: IUnitMaxState) =>
        (await resolveMissingUnitMaxStates([unit], { 'unit-1': existing }))[
          'unit-1'
        ];
      const filled = await load(older);
      expect(filled).toMatchObject(
        JSON.parse(
          JSON.stringify({ cruiseMP, safeThrust, thrustPerEngineHit }),
        ),
      );
      // Maxima that are not this design's say nothing about its movement.
      const other = await load({
        ...older,
        maxArmorPerLocation: { ...older.maxArmorPerLocation, extra: 1 },
      });
      expect(other?.cruiseMP).toBeUndefined();
      expect(other?.safeThrust).toBeUndefined();
      jest.restoreAllMocks();
    },
  );

  it('reads the upkeep facts of a squad whose file states no tons', () => {
    expect(designFacts(untonned).newPrice?.upkeep).toMatchObject({
      tons: 5,
      suits: 5,
    });
  });

  it('gives a squad saved before suits were priced its suit', async () => {
    const load = async (existing: IUnitMaxState) =>
      (
        await reconcileAssignedUnitMaxStates(
          [
            {
              unitId: 'unit-1',
              unitRef: formatUnitReference(elementals.id, 'battlearmor'),
              unitSource: 'canonical',
            },
          ],
          { 'unit-1': existing },
          async () => ({
            kind: 'bound',
            unitSource: 'canonical',
            digest: 'digest-1',
            design: elementals as never,
          }),
        )
      ).get('unit-1');
    const saved = (await load(limitsOf(elementals)))!;
    const { suitPart, partPrices, ...older } = saved.newPrice!;
    expect(suitPart).toBe('Battle Suit, Elemental Battle Armor [AP Gauss]');
    expect((await load({ ...saved, newPrice: older }))?.newPrice).toEqual({
      ...older,
      suitPart,
      partPrices,
    });
    expect(await load(saved)).toBeUndefined();
  });
});
