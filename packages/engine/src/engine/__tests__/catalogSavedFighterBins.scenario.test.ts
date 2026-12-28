import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
/**
 * A fighter design saved without `isAmmo`: its bins are known by their catalog
 * records, also where a round has its launcher's id.
 */
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

import { catalogBattle, readCatalogUnit } from './catalogBattle';

const STUKA = 'aerospace/Stuka STU-K5';

const PAIRS = [
  ['mrm-20', 'MRM 20', 'mrm-20', 'MRM 20 Ammo'],
  ['rac-5', 'Rotary AC/5', 'rotaryac5', 'Rotary AC/5 Ammo'],
  ['gauss-rifle', 'Gauss Rifle', 'gauss', 'Gauss Rifle Ammo'],
  [
    'clan-lb-10-x-ac',
    'LB 10-X AC (Clan)',
    'clan-lb-10-x-ac',
    'LB 10-X AC Ammo',
  ],
  [
    'clan-rac-10',
    'Rotary AC/10 (Clan)',
    'clan-rotaryac10',
    'Rotary AC/10 Ammo (Clan)',
  ],
] as const;

it.each(PAIRS)(
  'a saved %s fighter has one launcher and its bin in battle',
  (gun, gunName, bin, binName) => {
    const fighter = {
      ...readCatalogUnit(STUKA),
      equipment: [
        { id: gun, name: gunName, location: 'NOSE' },
        { id: bin, name: binName, location: 'FUSELAGE' },
      ],
    } as unknown as ReturnType<typeof readCatalogUnit>;
    const battle = catalogBattle(fighter, 3, STUKA);
    expect(battle.attacker.weapons.map(({ name }) => name)).toEqual([gunName]);
    expect(
      Object.values(
        battle.session.getSession().currentState.units.attacker.ammoState ?? {},
      ),
    ).toHaveLength(1);
  },
);

it.each(PAIRS)(
  'saving a fighter marks the %s bin and not its launcher',
  (gun, gunName, bin, binName) => {
    const mount = (equipmentId: string, name: string) => ({
      id: name,
      equipmentId,
      name,
      location: AerospaceLocation.NOSE,
    });
    const saved = serializeCustomAerospaceState(
      {
        ...createDefaultAerospaceState({
          name: 'Probe',
          tonnage: 80,
          techBase: TechBase.INNER_SPHERE,
        }),
        equipment: [mount(gun, gunName), mount(bin, binName)],
      },
      { id: 'p', chassis: 'P', variant: 'T', era: Era.DARK_AGE },
    ) as unknown as { equipment: { isAmmo?: boolean }[] };
    expect(saved.equipment.map(({ isAmmo }) => isAmmo)).toEqual([
      undefined,
      true,
    ]);
  },
);
