/**
 * The infantry platoons and battle armor squads the unit market sells: well
 * known designs, rows of `UNIT_MARKET_DESIGNS`. A company is sold the troops of
 * its own technology. A price is the whole platoon's or squad's; a Clan squad
 * is a Point of five suits, an Inner Sphere one has four.
 */
import { formatUnitReference } from '@/types/unit/UnitIndex';

import type { IUnitMarketDesign } from './unitMarketDesigns';

/** A row for a platoon or a squad. */
const troop = (
  kind: 'infantry' | 'battleArmor',
  id: string,
  chassis: string,
  model: string,
  year: number,
  baseCost: number,
  clan: boolean,
): IUnitMarketDesign => ({
  id: formatUnitReference(id, kind === 'infantry' ? 'infantry' : 'battlearmor'),
  kind,
  unitType: kind === 'infantry' ? 'Infantry' : 'BattleArmor',
  techBase: clan ? 'CLAN' : 'INNER_SPHERE',
  name: `${chassis} ${model}`,
  variant: model,
  year,
  baseCost,
  clan,
});

const platoon = (
  id: string,
  chassis: string,
  model: string,
  year: number,
  baseCost: number,
  clan = false,
): IUnitMarketDesign =>
  troop('infantry', id, chassis, model, year, baseCost, clan);

const squad = (
  id: string,
  chassis: string,
  model: string,
  year: number,
  baseCost: number,
  clan = false,
): IUnitMarketDesign =>
  troop('battleArmor', id, chassis, model, year, baseCost, clan);

export const INFANTRY_MARKET_DESIGNS: readonly IUnitMarketDesign[] = [
  platoon('foot-platoon-rifle', 'Foot Platoon', '(Rifle)', 1900, 510119.23),
  platoon('foot-platoon-mg', 'Foot Platoon', '(MG)', 1940, 872975.31),
  platoon('foot-platoon-flamer', 'Foot Platoon', '(Flamer)', 2025, 527010.88),
  platoon('foot-platoon-laser', 'Foot Platoon', '(Laser)', 2405, 1989138.99),
  platoon('foot-platoon-srm', 'Foot Platoon', '(SRM)', 2370, 1170492.8),
  platoon('jump-platoon-rifle', 'Jump Platoon', '(Rifle)', 2100, 4973662.47),
  platoon('jump-platoon-laser', 'Jump Platoon', '(Laser)', 2405, 19394105.13),
  platoon('jump-platoon-srm', 'Jump Platoon', '(SRM)', 2370, 11412304.74),
  platoon(
    'motorized-platoon-rifle',
    'Motorized Platoon',
    '(Rifle)',
    1950,
    4080953.82,
  ),
  platoon(
    'motorized-platoon-mg',
    'Motorized Platoon',
    '(MG)',
    1950,
    6983802.42,
  ),
  platoon(
    'motorized-platoon-srm',
    'Motorized Platoon',
    '(SRM)',
    2370,
    9363942.35,
  ),
  platoon(
    'clan-foot-point-rifle',
    'Clan Foot Point',
    '(Rifle)',
    2815,
    586213.6,
    true,
  ),
  platoon(
    'clan-foot-point-mg',
    'Clan Foot Point',
    '(MG)',
    2815,
    1039783.69,
    true,
  ),
  platoon(
    'clan-foot-point-flamer',
    'Clan Foot Point',
    '(Flamer)',
    2815,
    607328.16,
    true,
  ),
  platoon(
    'clan-foot-point-laser',
    'Clan Foot Point',
    '(Laser)',
    2815,
    1906766.96,
    true,
  ),
  platoon(
    'clan-foot-point-srm',
    'Clan Foot Point',
    '(SRM)',
    2815,
    1502773.28,
    true,
  ),
  platoon(
    'clan-jump-point-rifle',
    'Clan Jump Point',
    '(Rifle)',
    2815,
    6096621.4,
    true,
  ),
  platoon(
    'clan-motorized-point-rifle',
    'Clan Motorized Point',
    '(Rifle)',
    2815,
    4689708.77,
    true,
  ),
];

export const BATTLE_ARMOR_MARKET_DESIGNS: readonly IUnitMarketDesign[] = [
  squad(
    'is-standard-battle-armor-[flamer]sqd4',
    'IS Standard Battle Armor',
    '[Flamer](Sqd4)',
    3052,
    2330000,
  ),
  squad(
    'is-standard-battle-armor-[laser]sqd4',
    'IS Standard Battle Armor',
    '[Laser](Sqd4)',
    3052,
    2345000,
  ),
  squad(
    'is-standard-battle-armor-[mg]sqd4',
    'IS Standard Battle Armor',
    '[MG](Sqd4)',
    3052,
    2320000,
  ),
  squad(
    'is-standard-battle-armor-[srm]sqd4',
    'IS Standard Battle Armor',
    '[SRM](Sqd4)',
    3052,
    2320000,
  ),
  squad(
    'elemental-battle-armor-[flamer]sqd5',
    'Elemental Battle Armor',
    '[Flamer](Sqd5)',
    2868,
    3482900,
    true,
  ),
  squad(
    'elemental-battle-armor-[laser]sqd5',
    'Elemental Battle Armor',
    '[Laser](Sqd5)',
    2868,
    3501650,
    true,
  ),
  squad(
    'elemental-battle-armor-[mg]sqd5',
    'Elemental Battle Armor',
    '[MG](Sqd5)',
    2868,
    3470400,
    true,
  ),
  squad(
    'elemental-battle-armor-[er-laser]sqd5',
    'Elemental Battle Armor',
    '[ER Laser](Sqd5)',
    3060,
    3495400,
    true,
  ),
  squad(
    'elemental-battle-armor-[micropl]sqd5',
    'Elemental Battle Armor',
    '[MicroPL](Sqd5)',
    3060,
    3507900,
    true,
  ),
  squad(
    'elemental-battle-armor-[hmg]sqd5',
    'Elemental Battle Armor',
    '[HMG](Sqd5)',
    3059,
    3482900,
    true,
  ),
];
