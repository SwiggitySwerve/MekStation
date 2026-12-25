import { type CatalogUnitFile, readCatalogUnit } from './catalogBattle';

export type TubeGun = 'Long Tom' | 'Sniper' | 'Thumper';

/** One tube gun with a ton of standard rounds and a ton of the named special ones. */
export function tubeCarrier(gun: TubeGun, round: string): CatalogUnitFile {
  const file = JSON.stringify(
    readCatalogUnit(
      'battlemechs/3-succession-wars/experimental/Orion ON1-K (Muller)',
    ),
  )
    .replace('"ISSniperAmmo"', `"${round} ${gun} Ammo"`)
    .replaceAll('"ISSniper', `"IS${gun.replace(' ', '')}`)
    .replaceAll(
      '"sniper"',
      `"is${gun.toLowerCase().replace(' ', '')}-registry"`,
    );
  return JSON.parse(file) as CatalogUnitFile;
}
