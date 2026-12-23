/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { IDENTITY_FRAME } from '../../miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  type IChassisHardpointTable,
  type ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import {
  SECTION_TREE,
  SectionId as S,
  sectionSubtree,
} from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '../../tabletop/mechKitParts';
import { assembleCustomMount } from '../assembleCustomMount';
import { seatHardware } from '../seatHardware';
import { merge, surfaceDigest } from '../surfaces';
import { LEVELS } from '../weaponGeometry';

const SIZING = { tonnage: 65 };
const TONNAGE = 65;

const location = L.LEFT_ARM;
function socket(
  id: string,
  scale: number,
  size: number,
  z: number,
): ISeatHardpoint {
  return {
    id,
    location,
    section: S.LEFT_UPPER_ARM,
    group: G.Upper,
    facing: HardpointFacing.FRONT,
    customOnly: true,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: { ...IDENTITY_FRAME, origin: [-17, 12, z], scale },
    },
    barrelFit: { width: size, height: size, front: 5 },
  };
}

// The larger physical collar has smaller dimensions in its local coordinates.
const large = socket('lower', 1.17, 3.66, 43);
const small = socket('upper', 0.49, 3.91, 46.2);
const lrm = {
  instanceId: 'rack',
  name: 'LRM 15',
  equipmentId: 'lrm-15',
  location,
};
const ac2 = { instanceId: 'gun', name: 'AC/2', equipmentId: 'ac-2', location };
const ac5 = { instanceId: 'main', name: 'AC/5', equipmentId: 'ac-5', location };

function input(hardpoints: ISeatHardpoint[], loadout = [lrm, ac2]) {
  const table: IChassisHardpointTable = {
    version: 1,
    chassisId: 'paired-arm',
    configuration: MechConfiguration.BIPED,
    source: ChassisSource.GALLERY_CANDIDATE,
    sections: SECTION_TREE.map((s) => s.id),
    joints: [],
    hardpoints,
  };
  return {
    assetId: table.chassisId,
    level: LEVELS[0],
    table,
    bodySurfaces: [],
    tonnage: TONNAGE,
    loadout,
  };
}

describe('mixed replacements on two measured bores', () => {
  it.each(LEVELS)(
    'fits the larger launcher and smaller gun on %s regardless of request and table order',
    (level) => {
      for (const seats of [
        [large, small],
        [small, large],
      ]) {
        const expected = merge(
          seats.flatMap((seat) =>
            seatHardware(
              seat,
              [seat === large ? 'missile.lrm.s2.r15' : 'autocannon.s1.r2'],
              level,
              SIZING,
            ).weapons.flat(),
          ),
        );
        for (const mounts of [
          [lrm, ac2],
          [ac2, lrm],
        ]) {
          const data = { ...input(seats, mounts), level };
          const result = assembleCustomMount(data);
          expect(
            result.placements.map((p) => [p.instanceId, p.hardpointId]),
          ).toEqual(
            mounts.map((m) => [m.instanceId, m === lrm ? 'lower' : 'upper']),
          );
          expect(surfaceDigest(result.surfaces)).toBe(surfaceDigest(expected));
          expect(
            assembleCustomMount({
              ...data,
              omittedSections: sectionSubtree(S.RIGHT_TORSO),
            }).placements,
          ).toEqual(result.placements);
          const lost = assembleCustomMount({
            ...data,
            omittedSections: sectionSubtree(S.LEFT_TORSO),
          });
          expect(lost.placements).toEqual([]);
          expect(lost.surfaces).toHaveLength(0);
        }
      }
    },
  );

  it('preserves original gun order, same-size ties, shared sockets and spare bores', () => {
    const seats = [large, small];
    const ids = (request: ReturnType<typeof input>) =>
      assembleCustomMount(request).placements.map((p) => p.hardpointId);
    expect(ids(input(seats, [ac5, ac2]))).toEqual(['lower', 'upper']);
    expect(
      ids(input(seats, [{ ...lrm, name: 'LRM 5', equipmentId: 'lrm-5' }, ac2])),
    ).toEqual(['upper', 'lower']);
    // Two barrels take the two guns; a launcher comes last and none shares.
    const three = assembleCustomMount(input(seats, [lrm, ac2, ac5]));
    expect(three.placements.map((p) => [p.instanceId, p.hardpointId])).toEqual([
      ['gun', 'lower'],
      ['main', 'upper'],
    ]);
    expect(three.leftOff).toEqual(['rack']);
    expect(ids(input([...seats, socket('spare', 0.35, 3, 50)]))).toEqual([
      'upper',
      'lower',
    ]);
  });

  it('respects a dedicated rack even when the spare bore is larger', () => {
    const dedicated = {
      ...small,
      barrelFit: undefined,
      podFace: { width: 4, height: 3, front: 1 },
    };
    const result = assembleCustomMount(input([large, dedicated]));
    expect(result.placements.map((p) => p.hardpointId)).toEqual([
      'upper',
      'lower',
    ]);
  });

  it('leaves estimated, multi-port, authored, differently segmented or physically ambiguous pairs alone', () => {
    const fit = { width: 3.91, height: 3.91, front: 5 };
    for (const change of [
      { barrelFit: { ...fit, estimated: true as const } },
      { barrelFit: { ...fit, sleeveWells: 2 } },
      { allowed: ['gun'] },
      { section: S.LEFT_FOREARM },
      { barrelFit: { ...fit, height: 10 } },
      { barrelFit: { ...fit, width: 10 } },
    ]) {
      const result = assembleCustomMount(
        input([large, { ...small, ...change }]),
      );
      expect(result.placements.map((p) => p.hardpointId)).toEqual([
        'upper',
        'lower',
      ]);
    }
  });
});

describe('weapon tonnage on two tied bores', () => {
  const weapon = (name: string, equipmentId: string, weight?: number) => ({
    instanceId: equipmentId,
    name,
    equipmentId,
    location,
    weight,
  });
  const mediumLaser = weapon('Medium Laser', 'medium-laser', 1);
  const rockets = weapon('Rocket Launcher 10', 'rocket-launcher-10', 0.5);
  const srm6 = weapon('SRM 6', 'srm-6', 3);
  const mrm10 = weapon('MRM 10', 'mrm-10', 3);
  const largeLaser = weapon('Large Laser', 'large-laser', 5);
  const lrm10 = weapon('LRM 10', 'lrm-10', 5);
  const lightAc = weapon('AC/2', 'ac-2', 6);
  const ppc = weapon('PPC', 'ppc', 7);
  const ultraAc2 = weapon('Ultra AC/2', 'ultra-ac-2', 7);
  const lrm15 = weapon('LRM 15', 'lrm-15', 7);
  const mainAc = weapon('AC/5', 'ac-5', 8);
  const lrm20 = weapon('LRM 20', 'lrm-20', 10);
  const ac10 = weapon('AC/10', 'ac-10', 12);
  const gauss = weapon('Gauss Rifle', 'gauss-rifle', 15);
  type Weapon = ReturnType<typeof weapon>;

  // A body may list either bore first.
  const tables = [
    [large, small],
    [small, large],
  ];
  const bothOrders = (a: Weapon, b: Weapon) => [
    [a, b],
    [b, a],
  ];
  /** Who holds the large bore, then who holds the small one. */
  const holders = (seats: ISeatHardpoint[], loadout: Weapon[]) => {
    const { placements } = assembleCustomMount(input(seats, loadout));
    return [large, small].map(
      (seat) => placements.find((p) => p.hardpointId === seat.id)?.instanceId,
    );
  };
  const ids = (...weapons: Weapon[]) => weapons.map((w) => w.instanceId);

  it.each([
    ['AC/5 over a medium laser', mainAc, mediumLaser],
    ['a Gauss rifle over a large laser', gauss, largeLaser],
    ['AC/5 over AC/2', mainAc, lightAc],
    ['LRM 10 over SRM 6', lrm10, srm6],
    ['SRM 6 over a rocket rack of a larger size', srm6, rockets],
    ['a heavier rack over a gun', lrm10, mediumLaser],
    ['a heavier rack over a laser of a larger size', lrm15, largeLaser],
    ['a heavier gun over a rack of the same size', gauss, lrm15],
    ['a heavier gun over a laser of a larger size', ac10, largeLaser],
  ])(
    'gives the large bore to %s in either table and loadout order',
    (_, heavy, light) => {
      for (const seats of tables)
        for (const loadout of bothOrders(heavy, light))
          expect(holders(seats, loadout)).toEqual(ids(heavy, light));
    },
  );

  // A large rack in the small bore shrinks to a box that runs into the gun.
  it.each([
    ['an LRM 20 under a Gauss rifle', lrm20, gauss],
    ['an MRM 10 under an AC/5', mrm10, mainAc],
    ['a rocket rack under an AC/5', rockets, mainAc],
  ])(
    'leaves the large bore to %s in either table and loadout order',
    (_, rack, gun) => {
      for (const seats of tables)
        for (const loadout of bothOrders(rack, gun))
          expect(holders(seats, loadout)).toEqual(ids(rack, gun));
    },
  );

  it('keeps the size-class choice for two guns of equal tonnage', () => {
    for (const seats of tables)
      for (const loadout of bothOrders(ppc, ultraAc2))
        expect(holders(seats, loadout)).toEqual(ids(ppc, ultraAc2));
  });

  it('keeps the seats of a rack and a gun of equal tonnage', () => {
    for (const seats of tables) {
      // The rack of the larger size moves into the larger bore.
      for (const loadout of bothOrders(lrm15, ultraAc2))
        expect(holders(seats, loadout)).toEqual(ids(lrm15, ultraAc2));
      // The large laser is the larger size, so it keeps the first bore.
      const expected =
        seats[0] === large ? ids(largeLaser, lrm10) : ids(lrm10, largeLaser);
      for (const loadout of bothOrders(largeLaser, lrm10))
        expect(holders(seats, loadout)).toEqual(expected);
    }
  });

  it('never displaces a rack for another of equal tonnage', () => {
    for (const seats of tables)
      for (const loadout of bothOrders(mrm10, srm6))
        expect(
          assembleCustomMount(input(seats, loadout)).placements.map(
            (p) => p.hardpointId,
          ),
        ).toEqual(seats.map((s) => s.id));
  });

  it.each([
    ['the smaller weapon has no weight', undefined, 8],
    ['the smaller weapon weighs 0', 0, 8],
    ['the larger weapon has no weight', 1, undefined],
    ['the larger weapon weighs 0', 1, 0],
    ['neither has a weight', undefined, undefined],
    ['both weigh 0', 0, 0],
  ])('keeps the size-class choice when %s', (_, laserWeight, cannonWeight) => {
    const laser = { ...mediumLaser, weight: laserWeight };
    const cannon = { ...mainAc, weight: cannonWeight };
    for (const seats of tables)
      for (const loadout of bothOrders(laser, cannon))
        expect(holders(seats, loadout)).toEqual(ids(laser, cannon));
  });

  it.each([undefined, 0])(
    'never displaces a rack when the other rack weighs %s',
    (weight) => {
      for (const seats of tables)
        for (const loadout of bothOrders(lrm10, { ...srm6, weight }))
          expect(
            assembleCustomMount(input(seats, loadout)).placements.map(
              (p) => p.hardpointId,
            ),
          ).toEqual(seats.map((s) => s.id));
    },
  );

  it('leaves bores under the size threshold in loadout order', () => {
    const wider = socket('wider', 1, 4, 43);
    const narrower = socket('narrower', 1, 3.5, 46.2);
    for (const seats of [
      [wider, narrower],
      [narrower, wider],
    ])
      for (const loadout of [
        ...bothOrders(mainAc, mediumLaser),
        ...bothOrders(lrm10, srm6),
      ])
        expect(
          assembleCustomMount(input(seats, loadout)).placements.map(
            (p) => p.hardpointId,
          ),
        ).toEqual(seats.map((s) => s.id));
  });

  // One case per gate: without it, the AC/5 would take the big bore.
  it.each([
    ['another section', { section: S.LEFT_FOREARM }],
    ['a different custom-only mark', { customOnly: false }],
    [
      'a sleeve with wells',
      { barrelFit: { ...small.barrelFit!, sleeveWells: 2 } },
    ],
  ])('keeps a heavier weapon out of a bore closed by %s', (_, change) => {
    const closed = { ...small, ...change };
    const { placements } = assembleCustomMount(
      input([large, closed], [mediumLaser, mainAc]),
    );
    expect(placements.map((p) => p.hardpointId)).toEqual(['lower', 'upper']);
  });

  it('leaves a third weapon off instead of sharing a bore', () => {
    const { placements, leftOff } = assembleCustomMount(
      input([large, small], [mediumLaser, mainAc, lightAc]),
    );
    // The AC/5 still takes the larger bore from the laser.
    expect(placements.map((p) => [p.instanceId, p.hardpointId])).toEqual([
      ['medium-laser', 'upper'],
      ['ac-5', 'lower'],
    ]);
    expect(leftOff).toEqual([lightAc.instanceId]);
  });

  it('counts half a ton', () => {
    const machineGun = weapon('Machine Gun', 'machine-gun', 0.5);
    const flamer = weapon('Flamer', 'flamer', 1);
    for (const seats of tables)
      for (const loadout of bothOrders(machineGun, flamer))
        expect(holders(seats, loadout)).toEqual(ids(flamer, machineGun));
  });

  it('seats every pair of unequal tonnage the same in either listing order', () => {
    const catalog = (
      [
        ['PPC', 7],
        ['ER PPC', 7],
        ['Light PPC', 3],
        ['AC/2', 6],
        ['AC/5', 8],
        ['AC/10', 12],
        ['Ultra AC/2', 7],
        ['Ultra AC/5', 9],
        ['LB 2-X AC', 6],
        ['LB 5-X AC', 8],
        ['LB 10-X AC', 11],
        ['Rotary AC/2', 8],
        ['Rotary AC/5', 10],
        ['Light AC/2', 4],
        ['Light AC/5', 5],
        ['Gauss Rifle', 15],
        ['Light Gauss Rifle', 12],
        ['Large Laser', 5],
        ['ER Large Laser', 5],
        ['Large Pulse Laser', 7],
        ['Medium Laser', 1],
        ['LRM 5', 2],
        ['LRM 10', 5],
        ['LRM 15', 7],
        ['LRM 20', 10],
        ['SRM 2', 1],
        ['SRM 4', 2],
        ['SRM 6', 3],
        ['MRM 10', 3],
        ['MRM 20', 7],
      ] as const
    ).map(([name, tons]) => weapon(name, name, tons));
    // The accepted cost: racks of a larger size that keep the large bore from
    // these heavier guns.
    const lightGuns = [
      ...['AC/5', 'Ultra AC/5', 'LB 5-X AC', 'Rotary AC/2', 'Rotary AC/5'],
      'Light Gauss Rifle',
    ];
    const heavyGuns = ['AC/10', 'LB 10-X AC', 'Gauss Rifle'];
    const lightest = [...lightGuns, 'AC/2', 'Ultra AC/2', 'LB 2-X AC'];
    const keptFrom = new Map([
      ['MRM 10', [...lightest, 'Light AC/2', 'Light AC/5']],
      ['LRM 10', lightest],
      ['LRM 15', lightGuns],
      ['MRM 20', [...heavyGuns, ...lightGuns]],
      ['LRM 20', [...heavyGuns, 'Light Gauss Rifle']],
    ]);
    const wrong: string[] = [];
    let checked = 0;
    let kept = 0;
    for (const [index, first] of catalog.entries())
      for (const second of catalog.slice(index + 1)) {
        if (first.weight === second.weight) continue;
        checked++;
        const [heavy, light] =
          first.weight! > second.weight! ? [first, second] : [second, first];
        const rackKeeps = !!keptFrom.get(light.name)?.includes(heavy.name);
        if (rackKeeps) kept++;
        const holder = rackKeeps ? light : heavy;
        // A second swap would put a pair back, so the same weapon in the
        // large bore in every order also shows that at most one happens.
        for (const seats of tables)
          for (const loadout of bothOrders(heavy, light)) {
            // Seats only: the weapon meshes would take most of a minute.
            const { placements } = assembleCustomMount(
              input(seats, loadout),
              () => ({ supports: [], weapons: [] }),
            );
            const big = placements.find((p) => p.hardpointId === large.id);
            if (
              big?.instanceId !== holder.instanceId ||
              placements.length !== 2
            )
              wrong.push(
                `${loadout[0].name} then ${loadout[1].name}, ${seats[0].id} listed first`,
              );
          }
      }
    expect(checked).toBe(403);
    expect(kept).toBe(39);
    expect(wrong).toEqual([]);
  });
});
