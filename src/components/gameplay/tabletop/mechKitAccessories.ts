/**
 * Tabletop mech accessories: the per-family kit that gives each silhouette
 * family its own read (fins, pods, racks, cannons, reactor hump).
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Homemade Silhouette Sprite Catalog
 */

import {
  MiniatureKit,
  MiniatureProfile,
} from '@/components/gameplay/sprites/mechMiniatureProfiles';

import {
  armPose,
  MechPartGroup,
  MechPartMaterial,
  type IHumanoidFrame,
  type PartList,
  type Vec3,
} from './mechKitParts';

/** A barrel clamped along the fist and forearm, muzzle forward. */
function heldBarrel(hand: Vec3, dx: number, length: number): Vec3 {
  return [hand[0] + dx, hand[1] + length / 2 - 2.5, hand[2] + 0.4];
}

const { Armor, Trim, Frame, Helmet, Weapon } = MechPartMaterial;
const { Lower, Upper } = MechPartGroup;

export function addProfileKit(
  list: PartList,
  profile: MiniatureProfile,
  kit: MiniatureKit,
  f: IHumanoidFrame,
): void {
  const top = f.torsoZ + f.torso[2] / 2;
  const back = -f.torso[1] / 2;
  switch (profile) {
    case MiniatureProfile.Scout:
      if (kit === MiniatureKit.Fins) {
        // Swept wings flare out and back from the shoulder blades: a
        // symmetric chevron from above, a long rearward sweep from the side.
        list
          .pair(
            'fin-back',
            Trim,
            Upper,
            [11, back - 4, top - 2.5],
            [1.4, 14, 9],
            0,
            { pitch: -28, roll: 55, yaw: 15 },
          )
          .add(
            'fin-crest',
            Trim,
            Upper,
            [0, -1, f.headZ + f.head[2] / 2 + 1.4],
            [2, 10, 3],
            0,
            -12,
          )
          .pair('fin-calf', Trim, Lower, [f.legX + 3, -3, 8], [1.6, 7, 6], 0, {
            pitch: -16,
            yaw: 20,
          });
      } else if (kit === MiniatureKit.Pods) {
        // One heavy launcher box clamps to the outside of the right
        // shoulder; the left fist carries a long barrel. Lopsided from
        // every side.
        const hand = armPose(f, 'l').hand;
        list
          .add(
            'pod-shoulder',
            Trim,
            Upper,
            [f.armX + 3, 0, top - 3],
            [10, 9, 6],
            1.4,
          )
          .add(
            'pod-tubes',
            Weapon,
            Upper,
            [f.armX + 3, 4.8, top - 3],
            [8, 1, 4],
            0,
          )
          .add(
            'pod-barrel',
            Weapon,
            Upper,
            heldBarrel(hand, 0, 10),
            [2.2, 10, 2.2],
            0,
          );
      } else {
        list
          .pair(
            'jet',
            Frame,
            Upper,
            [3.6, back - 4.4, f.torsoZ - 2],
            [4, 3, 7],
            1,
          )
          .pair(
            'jet-nozzle',
            Weapon,
            Upper,
            [3.6, back - 4.4, f.torsoZ - 6.5],
            [3, 2.4, 2],
            0,
          );
      }
      return;
    case MiniatureProfile.Strider:
      list
        .add('cap', Helmet, Upper, [0, 1, top + 1.5], [12, 11, 3], 1.4)
        .pair('gun', Weapon, Upper, [8, 6, f.torsoZ - 6], [3, 10, 3], 0.5)
        .pair('vane', Trim, Upper, [10.5, -2, f.torsoZ + 1], [1.6, 10, 5], 0.4);
      return;
    case MiniatureProfile.Trooper: {
      const hand = armPose(f, 'r').hand;
      list
        .add('launcher', Trim, Upper, [-f.armX, -0.5, top + 3], [7, 9, 6], 1.2)
        .add(
          'launcher-tubes',
          Weapon,
          Upper,
          [-f.armX, 4.2, top + 3],
          [5, 1, 4],
          0,
        )
        .add('barrel', Weapon, Upper, heldBarrel(hand, 0, 8), [2.4, 8, 2.4], 0);
      return;
    }
    case MiniatureProfile.Brawler:
      list
        .pair(
          'pauldron-plate',
          Trim,
          Upper,
          [f.armX + 1, 0, top + 1.5],
          [7, 10, 2],
          0.8,
          0,
        )
        .add('collar', Armor, Upper, [0, -1.5, top + 1], [12, 6, 3], 1);
      return;
    case MiniatureProfile.Gunship:
      list
        .pair('nacelle-shroud', Armor, Upper, [f.armX, 0, 23.5], [7, 8, 6], 1.4)
        .add('dorsal-cannon', Weapon, Upper, [0, 3, top + 2.5], [3, 18, 3], 0.4)
        .add('dorsal-mount', Trim, Upper, [0, -3, top + 1.5], [7, 7, 3], 1);
      return;
    case MiniatureProfile.MissileCarrier:
      // Racks sit on the shoulders, flanking the sunken cockpit.
      list
        .pair('rack', Armor, Upper, [11.5, -0.5, top + 5.5], [10, 12, 9], 1.8)
        .pair('rack-tubes', Weapon, Upper, [11.5, 5.9, top + 6], [8, 1, 6], 0.3)
        .pair(
          'rack-trim',
          Trim,
          Upper,
          [11.5, -0.5, top + 10.6],
          [10.5, 12.5, 1.2],
          0.4,
        );
      return;
    case MiniatureProfile.Juggernaut: {
      const hand = armPose(f, 'r').hand;
      list
        // A lit reactor grille on the back of the dark backpack.
        .add(
          'reactor-glow',
          Trim,
          Upper,
          [0, back - 3.9, f.torsoZ + 1],
          [6, 0.6, 3],
          0,
        )
        // Twin barrels ride the right fist, side by side.
        .add(
          'barrel-a',
          Weapon,
          Upper,
          heldBarrel(hand, -1.6, 12),
          [2, 12, 2],
          0,
        )
        .add(
          'barrel-b',
          Weapon,
          Upper,
          heldBarrel(hand, 1.6, 12),
          [2, 12, 2],
          0,
        );
      return;
    }
  }
}
