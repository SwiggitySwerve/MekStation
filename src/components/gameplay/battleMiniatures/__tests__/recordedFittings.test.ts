import type { ICriticalSlotEntry } from '@/utils/gameplay/criticalHitResolution';

/** @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import {
  Facing,
  FiringArc,
  GameSide,
  TokenUnitType,
  type IMechToken,
} from '@/types/gameplay';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { describeMountStyle } from '../../miniatureWorkshop/loadout/mountStyle';
import { rosterMounts } from '../loadBattleParts';
import { recordedMounts } from '../recordedFittings';
import { displayModels, type IBattleRoster } from '../requests';

const token: IMechToken = {
  unitId: 'one',
  side: GameSide.Player,
  name: 'Pilot',
  designation: 'A',
  position: { q: 0, r: 1 },
  facing: Facing.North,
  isSelected: false,
  isDestroyed: false,
  isValidTarget: false,
  unitType: TokenUnitType.Mech,
  fogStatus: 'visible',
};
const reference = 'hatchetman-hct-3f';
const weapon = { id: reference + '-ac-10-1', name: 'AC/10', location: 'LT' };
const cannon: ICriticalSlotEntry = {
  slotIndex: 2,
  componentType: 'weapon',
  componentName: 'Autocannon/10',
  weaponId: weapon.id,
  destroyed: false,
};
function cell(
  slotIndex: number,
  componentName: string,
  extra: Partial<ICriticalSlotEntry> = {},
): ICriticalSlotEntry {
  return {
    slotIndex,
    componentName,
    componentType: 'equipment',
    destroyed: false,
    ...extra,
  };
}
const hatchet = [4, 5, 6].map((i) => cell(i, 'Hatchet'));
const manifest = {
  left_torso: [cannon, { ...cannon, slotIndex: 3 }],
  right_arm: [
    ...hatchet,
    cell(7, 'AC/20'),
    cell(8, 'PPC Capacitor'),
    cell(9, 'CASE'),
    cell(10, 'Unknown'),
    cell(11, 'Endo Steel'),
  ],
  head: [
    cell(0, 'ISTAG (OMNIPOD)'),
    cell(1, 'Sensors', { componentType: 'sensor' }),
    cell(2, 'Ammo', { componentType: 'ammo', ammoBinId: 'secret' }),
  ],
};
const unit = {
  id: 'one',
  side: token.side,
  unitRef: reference,
  criticalSlotManifest: manifest,
};
const roster: IBattleRoster = {
  units: [unit],
  playerSide: token.side,
  fogOfWar: true,
  weapons: { one: [weapon] },
};
function project(change: Partial<IBattleRoster> = {}, t: IMechToken = token) {
  return displayModels([t], { ...roster, ...change })[0];
}
it('shows a TAG that the battle fires as a weapon', () => {
  const tag = { id: 'one-tag-1', name: 'TAG', location: 'head' };
  const { request } = project({
    units: [
      {
        ...unit,
        criticalSlotManifest: {
          ...manifest,
          head: [
            cell(0, 'ISTAG', { componentType: 'weapon', weaponId: tag.id }),
          ],
        },
      },
    ],
    weapons: { one: [weapon, { ...weapon, ...tag }] },
  });
  expect(request.fittings).toContainEqual({
    location: MechLocation.HEAD,
    slotIndex: 0,
    name: 'ISTAG',
  });
});
it('keeps only the exterior equipment cells after matching every weapon id and location', () => {
  const { request, key } = project();
  expect(request.fittings).toEqual([
    ...[4, 5, 6].map((slotIndex) => ({
      location: MechLocation.RIGHT_ARM,
      slotIndex,
      name: 'Hatchet',
    })),
    { location: MechLocation.HEAD, slotIndex: 0, name: 'ISTAG' },
  ]);
  expect(key).not.toMatch(
    /secret|ammo|Unknown|AC\/20|destroyed|weaponId|Capacitor|CASE|Endo|Sensors/,
  );
  const changed = project({
    units: [
      {
        ...unit,
        criticalSlotManifest: {
          ...manifest,
          right_arm: hatchet.map((c) => ({
            ...c,
            destroyed: true,
            breached: true,
          })),
        },
      },
    ],
  });
  expect(changed.key).toBe(key);
});
it.each<Partial<IBattleRoster>>([
  { weapons: {} },
  { weapons: { one: [] } },
  { weapons: { one: [weapon, weapon] } },
  { weapons: { one: [weapon, { ...weapon, id: 'extra' }] } },
  { weapons: { one: [{ ...weapon, id: 'other' }] } },
  { weapons: { one: [{ ...weapon, location: 'CT' }] } },
  { weapons: { one: [{ ...weapon, location: '' }] } },
  { units: [{ ...unit, criticalSlotManifest: undefined }] },
  { units: [{ ...unit, criticalSlotManifest: { ...manifest, x: [] } }] },
  {
    units: [
      {
        ...unit,
        criticalSlotManifest: {
          ...manifest,
          left_torso: [{ ...cannon, weaponId: undefined }],
        },
      },
    ],
  },
  {
    units: [
      {
        ...unit,
        criticalSlotManifest: {
          ...manifest,
          left_torso: [
            cannon,
            { ...cannon, slotIndex: 4, weaponId: 'another' },
          ],
        },
      },
    ],
  },
  {
    units: [
      {
        ...unit,
        criticalSlotManifest: { ...manifest, left_torso: [cannon, cannon] },
      },
    ],
  },
  {
    units: [
      {
        ...unit,
        criticalSlotManifest: { ...manifest, right_arm: [cell(-1, 'Hatchet')] },
      },
    ],
  },
])(
  'withholds extra fittings on unavailable or conflicting evidence %#',
  (change) => {
    const model = project(change);
    expect(model).toBeDefined();
    expect(model.request.fittings).toBeUndefined();
    expect(model.key).not.toMatch(/Hatchet|ISTAG/);
  },
);
it('does not use hidden or last-known units, other players under fog, or solo opponents as a source', () => {
  for (const fogStatus of ['hidden', 'lastKnown', undefined] as const)
    expect(project({}, { ...token, fogStatus })).toBeUndefined();
  expect(project({ playerSide: GameSide.Opponent })).toBeUndefined();
  const solo = {
    playerIds: new Set<string>(),
    tonnageByUnit: new Map<string, number>(),
  };
  expect(project({ solo })).toBeUndefined();
  expect(project({ solo, fogOfWar: false }).request.fittings).toBeUndefined();
  expect(
    project({ solo: { ...solo, playerIds: new Set(['one']) } }).request
      .fittings,
  ).toHaveLength(4);
  expect(
    project({ playerSide: GameSide.Opponent, fogOfWar: false }).request
      .fittings,
  ).toHaveLength(4);
});
it('does not let a split weapon, explosive, linked or ammo cell masquerade as exterior hardware', () => {
  const right_arm = [
    cell(1, 'Autocannon/20'),
    cell(2, 'Hatchet', { ammoBinId: 'bin' }),
    cell(3, 'TAG', { linkedCriticalWeaponId: 'other' }),
    cell(4, 'Hatchet', { explosionDamage: 2 }),
    cell(5, 'Hatchet', { hotLoaded: true }),
    cell(6, 'Shield', { linkedCriticalWeaponName: 'Gun' }),
    cell(7, 'Laser Insulator'),
    cell(8, 'Rocket Launcher 10'),
    cell(9, 'TAG', { explosionRequiresSecondaryEffects: false }),
  ];
  const { request } = project({
    units: [{ ...unit, criticalSlotManifest: { ...manifest, right_arm } }],
  });
  expect(request.fittings).toEqual([
    { location: MechLocation.HEAD, slotIndex: 0, name: 'ISTAG' },
  ]);
});
it('maps combat limbs back onto the quad frame and keeps the same slots', async () => {
  const legs = [
    MechLocation.LEFT_ARM,
    MechLocation.RIGHT_ARM,
    MechLocation.LEFT_LEG,
    MechLocation.RIGHT_LEG,
  ];
  const cells = legs.map((location) => ({
    location,
    slotIndex: 4,
    name: 'Jump Jet',
  }));
  for (const configuration of [
    MechConfiguration.QUAD,
    MechConfiguration.QUADVEE,
  ]) {
    const mounts = await recordedMounts(cells, 65, configuration);
    expect(mounts.map((m) => m.location).sort()).toEqual(
      [
        MechLocation.FRONT_LEFT_LEG,
        MechLocation.FRONT_RIGHT_LEG,
        MechLocation.REAR_LEFT_LEG,
        MechLocation.REAR_RIGHT_LEG,
      ].sort(),
    );
    expect(mounts.every((m) => m.slots?.[0] === 4)).toBe(true);
  }
  expect(
    (await recordedMounts(cells, 65, MechConfiguration.BIPED))
      .map((m) => m.location)
      .sort(),
  ).toEqual([...legs].sort());
});
it('uses placement metadata only for the recorded item at the same site', async () => {
  const cells = [
    { location: MechLocation.LEFT_LEG, slotIndex: 4, name: 'Searchlight' },
  ];
  const searchlight = {
    instanceId: 's',
    equipmentId: 'searchlight',
    name: 'Searchlight (Mounted)',
    location: MechLocation.REAR_LEFT_LEG,
    slots: [4],
    isRearMounted: true,
  };
  const stock = [
    { ...searchlight, slots: [3], isRearMounted: false },
    {
      ...searchlight,
      equipmentId: 'hatchet',
      name: 'Hatchet',
      isRearMounted: false,
    },
    searchlight,
  ];
  const [light] = await recordedMounts(
    cells,
    50,
    MechConfiguration.QUAD,
    stock,
  );
  expect(light).toMatchObject({
    name: 'Searchlight',
    isRearMounted: true,
    location: MechLocation.REAR_LEFT_LEG,
    slots: [4],
  });
  const [unproven] = await recordedMounts(
    cells,
    50,
    MechConfiguration.QUAD,
    stock.slice(0, 2),
  );
  expect(unproven.isRearMounted).toBeUndefined();
  expect(await recordedMounts([], 50, MechConfiguration.QUAD, stock)).toEqual(
    [],
  );
});
it('does not put distributed stealth electronics in the exterior request', () => {
  const right_arm = [cell(9, 'Chameleon Light Polarization Shield')];
  const { request } = project({
    units: [
      { ...unit, criticalSlotManifest: { left_torso: [cannon], right_arm } },
    ],
  });
  expect(request.fittings).toBeUndefined();
});
it('only admits jet cells recorded as jets, without interpreting propulsion from a name alone', () => {
  const right_arm = [
    cell(0, 'Jump Jet', { componentType: 'jump_jet' }),
    cell(1, 'Improved Jump Jet (OMNIPOD)', { componentType: 'jump_jet' }),
    cell(2, 'Jump Jet'),
    cell(3, 'UMU'),
    cell(4, 'M-Pod'),
    cell(5, 'AC/20', { componentType: 'jump_jet' }),
  ];
  const model = project({
    units: [
      { ...unit, criticalSlotManifest: { left_torso: [cannon], right_arm } },
    ],
  });
  expect(model.request.fittings?.map((f) => f.name)).toEqual([
    'Jump Jet',
    'Improved Jump Jet',
  ]);
});
it('uses the disclosed mount id for torpedoes without using an unrelated catalog row or changing combat data', () => {
  const id = 'avatar-av1-ou';
  const torp = { id: id + '-lrt-15-1', name: 'LRM 15', location: 'RA' };
  const item = {
    name: 'LRT 15',
    equipmentId: 'lrtorpedo15',
    instanceId: 'tube',
    location: MechLocation.RIGHT_ARM,
    slots: [1, 2, 3],
    isRearMounted: false,
  };
  const wrong = {
    ...item,
    name: 'LRM 15',
    equipmentId: 'lrm-15',
    instanceId: 'rocket',
  };
  const draw = (ref: string, stock = [wrong, item]) =>
    rosterMounts([torp], stock, ref)[0];
  expect(draw(id)).toEqual(item);
  expect(describeMountStyle(draw(id, [])).style).toMatchObject({
    family: 'missile',
    variant: 'torpedo',
    rating: 15,
  });
  expect(draw('other-unit')).toEqual(wrong);
  expect(
    rosterMounts([{ ...torp, id: id + '-lrt-5-1' }], [item, wrong], id)[0],
  ).toEqual(wrong);
  expect(torp.name).toBe('LRM 15');
});
it('recovers a prototype rear laser from the exact disclosed id and respects explicit facing', () => {
  const id = 'excalibur-exc-b2b-ec';
  const row = {
    id: id + '-prototype-er-small-laser-1',
    name: 'ER Small Laser',
    location: 'CT',
  };
  const stock = {
    name: 'Prototype ER Small Laser (CP)',
    equipmentId: 'clersmalllaserprototype-registry',
    instanceId: 'proto',
    location: MechLocation.CENTER_TORSO,
    slots: [11],
    isRearMounted: true,
  };
  expect(rosterMounts([row], [stock], id)).toEqual([stock]);
  expect(
    rosterMounts([{ ...row, mountingArc: FiringArc.Front }], [stock], id)[0]
      .isRearMounted,
  ).toBe(false);
  expect(
    rosterMounts([{ ...row, id: 'another-id' }], [stock], id)[0].slots,
  ).toBeUndefined();
});
