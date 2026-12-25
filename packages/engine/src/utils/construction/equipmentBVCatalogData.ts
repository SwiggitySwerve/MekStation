import nameMappings from '../../../../../public/data/equipment/name-mappings.json';
import ammunitionArtillery from '../../../../../public/data/equipment/official/ammunition/artillery.json';
import ammunitionAtm from '../../../../../public/data/equipment/official/ammunition/atm.json';
import ammunitionAutocannon from '../../../../../public/data/equipment/official/ammunition/autocannon.json';
import ammunitionGauss from '../../../../../public/data/equipment/official/ammunition/gauss.json';
import registryAmmo from '../../../../../public/data/equipment/official/ammunition/java-registry.json';
import ammunitionLrm from '../../../../../public/data/equipment/official/ammunition/lrm.json';
import ammunitionMachinegun from '../../../../../public/data/equipment/official/ammunition/machinegun.json';
import ammunitionMrm from '../../../../../public/data/equipment/official/ammunition/mrm.json';
import ammunitionNarc from '../../../../../public/data/equipment/official/ammunition/narc.json';
import ammunitionOther from '../../../../../public/data/equipment/official/ammunition/other.json';
import ammunitionSrm from '../../../../../public/data/equipment/official/ammunition/srm.json';
import electronicsActiveProbe from '../../../../../public/data/equipment/official/electronics/active-probe.json';
import electronicsC3 from '../../../../../public/data/equipment/official/electronics/c3.json';
import electronicsEcm from '../../../../../public/data/equipment/official/electronics/ecm.json';
import electronicsOther from '../../../../../public/data/equipment/official/electronics/other.json';
import equipmentIndex from '../../../../../public/data/equipment/official/index.json';
import miscellaneousDefensive from '../../../../../public/data/equipment/official/miscellaneous/defensive.json';
import miscellaneousHeatSinks from '../../../../../public/data/equipment/official/miscellaneous/heat-sinks.json';
import registryMisc from '../../../../../public/data/equipment/official/miscellaneous/java-registry.json';
import miscellaneousJumpJets from '../../../../../public/data/equipment/official/miscellaneous/jump-jets.json';
import miscellaneousMovement from '../../../../../public/data/equipment/official/miscellaneous/movement.json';
import miscellaneousMyomer from '../../../../../public/data/equipment/official/miscellaneous/myomer.json';
import miscellaneousOther from '../../../../../public/data/equipment/official/miscellaneous/other.json';
import weaponsBallisticAutocannon from '../../../../../public/data/equipment/official/weapons/ballistic-autocannon.json';
import weaponsBallisticGauss from '../../../../../public/data/equipment/official/weapons/ballistic-gauss.json';
import weaponsBallisticMachinegun from '../../../../../public/data/equipment/official/weapons/ballistic-machinegun.json';
import weaponsBallisticOther from '../../../../../public/data/equipment/official/weapons/ballistic-other.json';
import weaponsEnergyLaser from '../../../../../public/data/equipment/official/weapons/energy-laser.json';
import weaponsEnergyOther from '../../../../../public/data/equipment/official/weapons/energy-other.json';
import weaponsEnergyPpc from '../../../../../public/data/equipment/official/weapons/energy-ppc.json';
import registryWeapons from '../../../../../public/data/equipment/official/weapons/java-registry.json';
import weaponsMissileAtm from '../../../../../public/data/equipment/official/weapons/missile-atm.json';
import weaponsMissileLrm from '../../../../../public/data/equipment/official/weapons/missile-lrm.json';
import weaponsMissileMrm from '../../../../../public/data/equipment/official/weapons/missile-mrm.json';
import weaponsMissileOther from '../../../../../public/data/equipment/official/weapons/missile-other.json';
import weaponsMissileSrm from '../../../../../public/data/equipment/official/weapons/missile-srm.json';
import weaponsPhysical from '../../../../../public/data/equipment/official/weapons/physical.json';
import registryRouting from '../../../../../public/data/equipment/registry-routing.json';
import { parseNameMappings } from './equipmentBV/nameMappingsContractAdapter';
import { nativeIdentityId } from './equipmentBV/sourceLookupAliases';

interface CatalogDataFile {
  items?: Array<Record<string, unknown>>;
}

const WEAPON_LISTS: Readonly<Record<string, CatalogDataFile>> = {
  'weapons/java-registry.json': registryWeapons,
  'weapons/energy-laser.json': weaponsEnergyLaser,
  'weapons/energy-ppc.json': weaponsEnergyPpc,
  'weapons/energy-other.json': weaponsEnergyOther,
  'weapons/ballistic-autocannon.json': weaponsBallisticAutocannon,
  'weapons/ballistic-gauss.json': weaponsBallisticGauss,
  'weapons/ballistic-machinegun.json': weaponsBallisticMachinegun,
  'weapons/ballistic-other.json': weaponsBallisticOther,
  'weapons/missile-atm.json': weaponsMissileAtm,
  'weapons/missile-lrm.json': weaponsMissileLrm,
  'weapons/missile-mrm.json': weaponsMissileMrm,
  'weapons/missile-other.json': weaponsMissileOther,
  'weapons/missile-srm.json': weaponsMissileSrm,
  'weapons/physical.json': weaponsPhysical,
};
export const WEAPON_CATALOG_FILES: readonly CatalogDataFile[] =
  Object.values(WEAPON_LISTS);

const ELECTRONICS_LISTS: Readonly<Record<string, CatalogDataFile>> = {
  'electronics/ecm.json': electronicsEcm,
  'electronics/active-probe.json': electronicsActiveProbe,
  'electronics/c3.json': electronicsC3,
  'electronics/other.json': electronicsOther,
};
export const ELECTRONICS_CATALOG_FILES: readonly CatalogDataFile[] =
  Object.values(ELECTRONICS_LISTS);

const MISCELLANEOUS_LISTS: Readonly<Record<string, CatalogDataFile>> = {
  'miscellaneous/java-registry.json': registryMisc,
  'miscellaneous/heat-sinks.json': miscellaneousHeatSinks,
  'miscellaneous/jump-jets.json': miscellaneousJumpJets,
  'miscellaneous/movement.json': miscellaneousMovement,
  'miscellaneous/myomer.json': miscellaneousMyomer,
  'miscellaneous/defensive.json': miscellaneousDefensive,
  'miscellaneous/other.json': miscellaneousOther,
};
export const MISCELLANEOUS_CATALOG_FILES: readonly CatalogDataFile[] =
  Object.values(MISCELLANEOUS_LISTS);

const AMMUNITION_LISTS: Readonly<Record<string, CatalogDataFile>> = {
  'ammunition/java-registry.json': registryAmmo,
  'ammunition/artillery.json': ammunitionArtillery,
  'ammunition/atm.json': ammunitionAtm,
  'ammunition/autocannon.json': ammunitionAutocannon,
  'ammunition/gauss.json': ammunitionGauss,
  'ammunition/lrm.json': ammunitionLrm,
  'ammunition/machinegun.json': ammunitionMachinegun,
  'ammunition/mrm.json': ammunitionMrm,
  'ammunition/narc.json': ammunitionNarc,
  'ammunition/other.json': ammunitionOther,
  'ammunition/srm.json': ammunitionSrm,
};
export const AMMUNITION_CATALOG_FILES: readonly CatalogDataFile[] =
  Object.values(AMMUNITION_LISTS);

/**
 * Every file of the official equipment catalog under the path that index.json
 * lists it by, and index.json itself. The build compiles them in, so the
 * browser has them without asking the server.
 */
export const OFFICIAL_EQUIPMENT_FILES: Readonly<Record<string, unknown>> = {
  'index.json': equipmentIndex,
  ...WEAPON_LISTS,
  ...AMMUNITION_LISTS,
  ...ELECTRONICS_LISTS,
  ...MISCELLANEOUS_LISTS,
};

// Parsed once at module load through `parseNameMappings`, which is the
// adapter for the `NameMappingsContract` Zod schema generated from
// `public/data/equipment/_schema/name-mappings-schema.json`. This
// closes the previous schema-bridge cast: instead of trusting
// the imported JSON shape statically, we validate it at the boundary
// so any future drift in `name-mappings.json` (e.g. a non-string value
// sneaking in via an audit) fails loudly with a Zod issue path.
export const NAME_MAPPINGS_DATA = parseNameMappings(nameMappings);
// Imported Java identities are exact-only; adding candidates must not change
// established alias synthesis, prefix stripping or fuzzy consumer fallbacks.
const registryIds = new Set(
  [...registryWeapons.items, ...registryAmmo.items, ...registryMisc.items].map(
    (item) => item.id,
  ),
);
// A record whose generated twin was retired answers to the twin's Java names. A
// bin can share its id with a launcher, which keeps the names without "ammo".
const { weapons, ammunition } = registryRouting.retiredIds;
const twinWeapons = new Set<string>(Object.values(weapons));
const twinAmmunition = new Set<string>(Object.values(ammunition));
const answersForTwin = (name: string, id: string): boolean =>
  /ammo/i.test(name) ? twinAmmunition.has(id) : twinWeapons.has(id);
const registryNames = new Map<string, string>();
for (const [name, id] of Object.entries(NAME_MAPPINGS_DATA))
  if (
    typeof id === 'string' &&
    (registryIds.has(id) || answersForTwin(name, id))
  )
    registryNames.set(name.toLowerCase(), id);
// Saved BLK equipment slugs retain their native type. MegaMek 48fcb2f64
// AmmoType.java:15410-15423 registers Coolant Pod as a bin, although the
// generic catalog also has an older miscellaneous entry with that slug.
const coolantPod = registryNames.get('coolant pod');
if (coolantPod) registryNames.set('coolant-pod', coolantPod);

export const isRegistryEquipment = (id: string): boolean => registryIds.has(id);
export const isLegacyEquipmentId = (id: string): boolean =>
  !isRegistryEquipment(id);
const previousRegistryIds = new Map(
  Object.entries(registryRouting.previousIds),
);
// A route is one native name (previous id in previousIds) or, for approved
// alias identity fixes, { native name: previous id } (follow-up 79).
const registryRoutes = registryRouting.nativeNames as Readonly<
  Record<string, string | Readonly<Record<string, string>>>
>;
export const registryPreviousId = (
  id: string,
  name?: string,
): string | undefined => {
  if (name === undefined) return previousRegistryIds.get(id);
  const key = name.trim().toLowerCase();
  const route = registryRoutes[id];
  if (typeof route === 'string')
    return route.toLowerCase() === key
      ? (nativeIdentityId(name) ?? previousRegistryIds.get(id))
      : undefined;
  const native = Object.keys(route ?? {}).find((n) => n.toLowerCase() === key);
  return native && route
    ? (nativeIdentityId(name) ?? route[native])
    : undefined;
};
// Follow-up 93: a name whose pinned Java owner depends on the unit's tech base
// (java-registry.json.lookups.json IS vs CLAN), keyed by the Java lookup name and
// the converter's list id, so both sides of a mount reach one identity. A list id
// whose Java item has one owner (e.g. a prototype) names the same id for both sides.
const techRoutes = new Map(
  Object.entries(
    (
      registryRouting as {
        techRoutes?: Record<string, { INNER_SPHERE: string; CLAN: string }>;
      }
    ).techRoutes ?? {},
  ).map(([name, route]) => [name.toLowerCase(), route]),
);
export const techRoute = (
  name: string,
): Readonly<{ INNER_SPHERE: string; CLAN: string }> | undefined =>
  techRoutes.get(name.trim().toLowerCase());
export const techRouteId = (name: string, clan: boolean): string | undefined =>
  techRoute(name)?.[clan ? 'CLAN' : 'INNER_SPHERE'];

/** A mixed chassis reads an unqualified LRT 15 or SRT 6 as IS. Keep the
 * other variant identifiable in edited and saved critical cells even
 * when its display name is identical (MtfFile.java:1052,1210-1212 at
 * 48fcb2f64, CLLRT15.java:55-56, ISLRT15.java:56-57).
 */
export function mountedCriticalName(
  name: string,
  id: string,
  mixed: boolean,
): string {
  const route = mixed && techRoute(name);
  if (!route || route.CLAN === route.INNER_SPHERE || id !== route.CLAN)
    return name;
  // Never emit a local id as a Java equipment name. Accept only an exact
  // catalog alias, including CLStreakSRM2 (OS) (CLStreakSRM2OS.java:63-65).
  const qualified = 'Clan ' + name;
  if (NAME_MAPPINGS_DATA[qualified] === id) return qualified;
  const native = 'CL' + name.replace(/\s+(?!\()/g, '');
  return NAME_MAPPINGS_DATA[native] === id ? native : name;
}

export function preferRegistryEquipment<
  T extends { id: string } | null | undefined,
>(previous: T, imported: NonNullable<T> | undefined, name: string): T {
  return imported &&
    (!previous || registryPreviousId(imported.id, name) === previous.id)
    ? imported
    : previous;
}
export const resolveRegistryId = (name: string): string | undefined => {
  const key = name.toLowerCase().trim();
  return registryIds.has(key) ? key : registryNames.get(key);
};
