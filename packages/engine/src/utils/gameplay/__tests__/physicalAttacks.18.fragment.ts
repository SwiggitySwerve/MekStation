import { handWeapons } from './handWeapons.test-helpers';
import {
  ActuatorType,
  GameSide,
  DEFAULT_COMPONENT_DAMAGE,
  makeInput,
  makePhysicalProjectionUnit,
  canPunch,
  canKick,
  canPush,
  getEligiblePhysicalAttacks,
} from './physicalAttacks.test-helpers';

describe('physicalAttacks', () => {
  describe('source-backed physical legality gates', () => {
    it('projects per-arm carried-cargo restrictions in eligible physical options', () => {
      const attacker = makePhysicalProjectionUnit(
        'attacker',
        GameSide.Player,
        { q: 0, r: 0 },
        {
          rightArmCarryingCargo: true,
        },
      );
      const target = makePhysicalProjectionUnit(
        'target',
        GameSide.Opponent,
        { q: 1, r: 0 },
        {
          iNarcPods: [
            {
              teamId: 'opponent',
              podType: 'homing',
            },
          ],
        },
      );

      const options = getEligiblePhysicalAttacks(attacker, target, {
        attackerTonnage: 80,
        attackerPilotingSkill: 5,
        targetIsINarcPod: true,
      });

      expect(
        options.find(
          (option) =>
            option.attackType === 'punch' && option.limb === 'rightArm',
        )?.restrictionsFailed,
      ).toContain('AttackerCargoInteraction');
      expect(
        options.find(
          (option) =>
            option.attackType === 'punch' && option.limb === 'leftArm',
        )?.restrictionsFailed,
      ).not.toContain('AttackerCargoInteraction');
      expect(
        options.find((option) => option.attackType === 'brush-off')
          ?.restrictionsFailed,
      ).toContain('AttackerCargoInteraction');
    });

    it('projects arm-mounted melee weapons as selected-arm option rows', () => {
      const attacker = makePhysicalProjectionUnit(
        'attacker',
        GameSide.Player,
        { q: 0, r: 0 },
        {
          criticalSlotManifest: handWeapons('Sword', 'IS Wrecking Ball'),
          componentDamage: {
            ...DEFAULT_COMPONENT_DAMAGE,
            actuatorsByLocation: {
              right_arm: { [ActuatorType.HAND]: true },
            },
          },
        },
      );
      const target = makePhysicalProjectionUnit('target', GameSide.Opponent, {
        q: 1,
        r: 0,
      });

      const options = getEligiblePhysicalAttacks(attacker, target, {
        attackerTonnage: 80,
        attackerPilotingSkill: 5,
      });

      expect(
        options.find(
          (option) =>
            option.attackType === 'sword' && option.limb === 'leftArm',
        )?.restrictionsFailed,
      ).toEqual([]);
      expect(
        options.find(
          (option) =>
            option.attackType === 'sword' && option.limb === 'rightArm',
        )?.restrictionsFailed,
      ).toContain('MissingActuator');
      // A wrecking ball needs no hand.
      expect(
        options.find((option) => option.attackType === 'wrecking-ball'),
      ).toMatchObject({ limb: 'rightArm', restrictionsFailed: [] });
    });

    it('allows same-board physical targets when board identity is explicit', () => {
      expect(
        canKick(
          makeInput({
            attackType: 'kick',
            attackerBoardId: 'board-alpha',
            targetBoardId: 'board-alpha',
            targetDistance: 1,
          }),
        ),
      ).toMatchObject({
        allowed: true,
      });
    });

    it.each([
      ['punch', canPunch],
      ['push', canPush],
    ] as const)(
      'disallows a self-targeted %s before adjacency checks',
      (attackType, check) => {
        expect(
          check(
            makeInput({ attackType, targetIsSelf: true, targetDistance: 0 }),
          ),
        ).toMatchObject({
          allowed: false,
          reasonCode: 'SelfTarget',
        });
      },
    );
  });
});
