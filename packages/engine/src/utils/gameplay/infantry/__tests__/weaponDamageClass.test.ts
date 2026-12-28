/**
 * Infantry damage class of a weapon (the field MegaMek calls infDamageClass).
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  InfantryDamageClass as Cls,
  infantryDamageClassFor,
  matchInfantryDamageClass,
} from '../weaponDamageClass';

interface ICatalogWeapon {
  readonly id: string;
  readonly name: string;
  readonly allowedUnitTypes?: readonly string[];
}

const CATALOG_DIR = join(
  process.cwd(),
  'public/data/equipment/official/weapons',
);

/** Every ranged weapon in the catalog, tagged with the file that holds it. */
function rangedCatalog(): Array<ICatalogWeapon & { readonly file: string }> {
  return readdirSync(CATALOG_DIR)
    .filter((file) => file.endsWith('.json') && file !== 'physical.json')
    .flatMap((file) =>
      (
        JSON.parse(readFileSync(join(CATALOG_DIR, file), 'utf8')) as {
          items: ICatalogWeapon[];
        }
      ).items.map((item) => ({ ...item, file })),
    );
}

/** A platoon's own small arms: their damage never goes through the table. */
const isSmallArm = (weapon: ICatalogWeapon): boolean =>
  weapon.allowedUnitTypes?.join() === 'Infantry';

/** Sorted ids of the catalog weapons, other than small arms, in one class. */
function idsIn(damageClass: Cls): string[] {
  return rangedCatalog()
    .filter((weapon) => !isSmallArm(weapon))
    .filter(
      (weapon) =>
        matchInfantryDamageClass({
          weaponId: weapon.id,
          weaponName: weapon.name,
        }) === damageClass,
    )
    .map((weapon) => weapon.id)
    .sort();
}

const words = (text: string): string[] => text.trim().split(/\s+/).sort();

describe('matchInfantryDamageClass over the whole catalog', () => {
  it('has a rule for every weapon that is not a platoon small arm', () => {
    const unmatched = rangedCatalog()
      .filter((weapon) => !isSmallArm(weapon))
      .filter(
        (weapon) =>
          matchInfantryDamageClass({
            weaponId: weapon.id,
            weaponName: weapon.name,
          }) === undefined,
      )
      .map((weapon) => `${weapon.id} | ${weapon.name}`);
    expect(unmatched).toEqual([]);
  });

  it.each<[Cls, string]>([
    [Cls.BurstHalfD6, 'balightmg isbamicrogrenadelauncher-registry'],
    [
      Cls.Burst1D6,
      `bamg light-machine-gun clan-light-machine-gun lmga islmga-registry
       balight-recoilless-rifle clan-er-small-pulse-laser
       clbaersmallpulselaser-registry clbaheavygrenadelauncher-registry
       clbaheavymortar-registry clbalightmortar-registry`,
    ],
    [
      Cls.Burst2D6,
      `machine-gun clan-machine-gun mga ismga-registry baheavymg
       isbaheavymachinegun-registry ap-gauss-rifle baapgaussrifle
       baheavy-recoilless-rifle bamedium-recoilless-rifle
       small-pulse-laser clan-small-pulse-laser clan-micro-pulse-laser
       small-x-pulse-laser isbasmallpulselaser-registry
       clbasmallpulselaser-registry clbamicropulselaser-registry
       issmallpulselaserprototype-registry er-flamer clan-er-flamer`,
    ],
    [
      Cls.Burst3D6,
      `heavy-machine-gun hmga ishmga-registry clheavymg-registry
       machine-gun-bearhunter-ac machine-gun-bearhunter-aci
       clbaflamer-registry isbafiredrakeneedler-registry`,
    ],
    [Cls.Burst4D6, 'flamer clan-flamer vehicle-flamer'],
    [
      Cls.Burst6D6,
      'heavy-flamer clheavyflamer-registry clbaheavyflamer-registry',
    ],
    [Cls.ClusterBallistic, 'hag20 hag30 hag40'],
    [
      Cls.Pulse,
      `medium-pulse-laser large-pulse-laser clan-medium-pulse-laser
       clan-large-pulse-laser clan-er-medium-pulse-laser
       clan-er-large-pulse-laser medium-x-pulse-laser large-x-pulse-laser
       small-re-engineered-laser medium-re-engineered-laser
       large-re-engineered-laser baclermediumpulselaser-registry
       clbamediumpulselaser-registry isbamediumpulselaser-registry
       improvedlargepulselaser-registry islargepulselaserprototype-registry
       ismediumpulselaserprototype-registry
       ismediumpulselaserrecovered-registry`,
    ],
    [
      Cls.VariableSpeedPulse,
      `small-vsp-laser medium-vsp-laser large-vsp-laser basmallvsplaser
       isbamediumvsplaser-registry`,
    ],
    [Cls.PlasmaRifle, 'plasma-rifle'],
    [Cls.PlasmaCannon, 'clan-plasma-cannon'],
    [
      Cls.AreaEffect,
      `arrow-iv-launcher clan-arrow-iv-launcher prototypearrowiv-registry
       long-tom sniper-cannon thumper-cannon islongtom-registry
       issniper-registry isthumper-registry
       isprimitivelongtom-registry cruisemissile50 cruisemissile70
       cruisemissile90 cruisemissile120`,
    ],
  ])('class %s holds exactly the expected weapons', (damageClass, ids) => {
    expect(idsIn(damageClass)).toEqual(words(ids));
  });

  it('puts the missile files in the cluster missile class', () => {
    const others = rangedCatalog()
      .filter((weapon) => weapon.file.startsWith('missile-'))
      .filter(
        (weapon) =>
          matchInfantryDamageClass({
            weaponId: weapon.id,
            weaponName: weapon.name,
          }) !== Cls.ClusterMissile,
      )
      .map((weapon) => weapon.id);
    expect(others.sort()).toEqual(
      words('cruisemissile50 cruisemissile70 cruisemissile90 cruisemissile120'),
    );
  });

  it('lists every weapon that takes the direct fire row', () => {
    expect(idsIn(Cls.DirectFire)).toEqual(words(DIRECT_FIRE_IDS));
  });
});

describe('infantryDamageClassFor', () => {
  const classOf = (weaponName: string, mode?: string): Cls =>
    infantryDamageClassFor({ weaponId: 'unit-a-mount-1', weaponName, mode });

  it('fires an LB-X cluster load as cluster ballistic, a slug as direct', () => {
    expect(classOf('LB 10-X AC', 'cluster')).toBe(Cls.ClusterBallistic);
    expect(classOf('LB 10-X AC (Clan)', 'cluster')).toBe(Cls.ClusterBallistic);
    expect(classOf('LB 10-X AC', 'slug')).toBe(Cls.DirectFire);
    expect(
      infantryDamageClassFor({
        weaponId: 'lb-10-x-ac',
        ammoType: 'LB 10-X Cluster',
      }),
    ).toBe(Cls.ClusterBallistic);
  });

  it.each([
    ['Ultra AC/5', 'double'],
    ['Rotary AC/5 (Clan)', 'rof-6'],
    ['AC/5', 'rapid-fire'],
    ['Light AC/2', 'rapid-fire'],
  ])('treats %s in mode %s as cluster ballistic', (name, mode) => {
    expect(classOf(name, mode)).toBe(Cls.ClusterBallistic);
  });

  it.each([
    ['Ultra AC/5', 'single'],
    ['Rotary AC/5', 'rof-1'],
    ['Medium Laser', 'double'],
  ])('leaves %s in mode %s on the direct fire row', (name, mode) => {
    expect(classOf(name, mode)).toBe(Cls.DirectFire);
  });

  it('keeps the missile class in both MML modes', () => {
    expect(classOf('MML 5', 'srm')).toBe(Cls.ClusterMissile);
    expect(classOf('MML 5', 'lrm')).toBe(Cls.ClusterMissile);
  });

  it('reads the id of a mount that has no name', () => {
    expect(infantryDamageClassFor({ weaponId: 'clan-er-flamer-2' })).toBe(
      Cls.Burst2D6,
    );
  });

  it('reads the name, not a unit variant inside the mount id', () => {
    expect(
      infantryDamageClassFor({
        weaponId: 'hunter-lrm10-medium-laser',
        weaponName: 'Medium Laser',
      }),
    ).toBe(Cls.DirectFire);
  });

  it('falls back to direct fire for a weapon no rule knows', () => {
    const unknown = { weaponId: 'x', weaponName: 'Wobble Ray' };
    expect(matchInfantryDamageClass(unknown)).toBeUndefined();
    expect(infantryDamageClassFor(unknown)).toBe(Cls.DirectFire);
  });
});

/** Direct fire is also the default, so the list is spelled out to be read. */
const DIRECT_FIRE_IDS = `
ac-10 ac-10i ac-15 ac-2 ac-20 ac-5 alamomissile-registry ams
autocannon-10-primitive-registry autocannon-20-primitive-registry
autocannon-2p-registry autocannon-5-primitive-registry
badavidlightgaussrifle bagrandmaulergausscannon bakingdavidlightgaussrifle
bamagshotgaussrifle baminelauncher-registry batsunamiheavygaussrifle
battle-armor-lb-x-ac-registry battlemech-taser blazer-cannon bombast-laser
capital-missile-launcher-ar10-launcher-registry
capital-missile-launcher-barracuda-registry
capital-missile-launcher-killer-whale-registry
capital-missile-launcher-kraken-registry
capital-missile-launcher-white-shark-registry
centurion-weapon-system-registry clan-ams clan-er-large-laser
clan-er-medium-laser clan-er-micro-laser clan-er-ppc clan-er-small-laser
clan-gauss-rifle clan-large-chemical-laser clan-laser-ams clan-lb-10-x-ac
clan-lb-2-x-ac clan-lb-20-x-ac clan-lb-5-x-ac clan-medium-chemical-laser
clan-rac-10 clan-rac-2 clan-rac-20 clan-rac-5 clan-small-chemical-laser clan-uac-10 clan-uac-2
clan-uac-20 clan-uac-5 clbaermediumlaser-registry clbaermicrolaser-registry
clbaersmalllaser-registry clbaheavysmalllaser-registry clbalighttag-registry
clbamicrobomb-registry clbasmall-laser-registry
clermediumlaserprototype-registry clersmalllaserprototype-registry
cllbxac20prototype-registry cllbxac2prototype-registry
cllbxac5prototype-registry clultraac10prototype-registry
clultraac20prototype-registry clultraac2prototype-registry clwerppc-registry
enhanced-er-ppc gac-2 gac-4 gac-6 gac-8 er-large-laser er-medium-laser er-ppc er-small-laser
fire-extinguisher-registry fluid-gun gauss-rifle gaussrifleprototype
heavy-gauss-rifle heavy-ppc hyper-velocity-auto-cannon-10
hyper-velocity-auto-cannon-2 hyper-velocity-auto-cannon-5
improved-autocannon-10 improved-autocannon-2 improved-autocannon-20
improved-autocannon-5 improved-gauss-rifle improved-heavy-large-laser
improved-heavy-medium-laser improved-heavy-small-laser improved-large-laser
improved-medium-laser improved-small-laser improvedheavygaussrifle
isbaapds-registry isbaermediumlaser-registry isbaersmalllaser-registry
isbamediumlaser-registry isbaplasmarifle-registry isbasmalllaser-registry
isbasupportppc-registry isbataser-registry isbpod-registry
iserlargelaserprototype-registry
islbxac10prototype-registry isprototypetag-registry
isrischyperlaser-registry isultraac5prototype-registry lac-10 lac-2 lac-20 lac-5
lb-2-x-ac-thb lb-20-x-ac-thb lb-5-x-ac-thb rail-gun
ultra-ac-10-thb ultra-ac-2-thb ultra-ac-20-thb
large-heavy-laser large-laser laser-ams lb-10-x-ac lb-2-x-ac lb-20-x-ac
lb-5-x-ac light-blazer-registry light-gauss-rifle light-ppc magshotgr
mass-driver-heavy-registry mass-driver-light-registry
mass-driver-medium-registry medium-heavy-laser medium-laser nail-rivet-gun
naval-autocannon-nac-10-registry
naval-autocannon-nac-20-registry naval-autocannon-nac-25-registry
naval-autocannon-nac-30-registry naval-autocannon-nac-35-registry
naval-autocannon-nac-40-registry naval-gauss-heavy
naval-gauss-light
naval-gauss-medium naval-laser-35-registry
naval-laser-45-registry naval-laser-55-registry naval-ppc-heavy-registry
naval-ppc-light-registry naval-ppc-medium-registry ppc
primitive-prototype-large-laser-registry
primitive-prototype-medium-laser-registry primitive-prototype-ppc-registry
primitive-prototype-small-laser-registry protomechac2 protomechac4
protomechac8 rac-2 rac-5 rifle-cannon-heavy rifle-cannon-light
rifle-cannon-medium sbgr screen-launcher-registry small-heavy-laser
small-laser snub-nose-ppc sub-capital-cannon-heavy-registry
sub-capital-cannon-light-registry sub-capital-cannon-medium-registry
sub-capital-laser-1-registry sub-capital-laser-2-registry
sub-capital-laser-3-registry sub-capital-missile-launcher-manta-ray-registry
sub-capital-missile-launcher-piranha-registry
sub-capital-missile-launcher-stingray-registry
sub-capital-missile-launcher-swordfish-registry
tele-operated-missile-barracuda-t-registry
tele-operated-missile-killer-whale-t-registry
tele-operated-missile-kraken-t-registry
tele-operated-missile-white-shark-t-registry tsemp-cannon
tsemp-one-shot-registry tsemp-repeating-cannon-registry uac-10 uac-2 uac-20
uac-5 vehicular-grenade-launcher
`;
