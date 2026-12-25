/**
 * Rows for shots at a hex. A shell on its way is a secret of its side; where
 * it comes down is seen by all.
 */
import type {
  IArtilleryFiredPayload,
  IHexAttackDeclaredPayload,
  IHexAttackResolvedPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import { isSecretFireMission } from '../sealedChoices';
import { BY, SHEET, SHOOTER, WEAPON, weaponRows } from './shownEvents.attack';
import {
  isRecord,
  subjectRule,
  type Field,
  type ICut,
  type IRule,
} from './shownEvents.rule';

/** A shell that came down was seen by all, whoever fired it. */
const hasLanded = ({ payload }: ICut): boolean =>
  payload.targetKind === 'artillery' && isRecord(payload.landed);

/** Where a shell fell is for everyone; any other shot goes with the shooter. */
const landing: Field = (value, cut) =>
  hasLanded(cut) || cut.reads('attacker', 'contact') ? value : undefined;

/** What a homing round followed, unless that is a unit out of sight. */
const homingTarget: Field = (value, cut) =>
  isRecord(value) &&
  cut.reads('attacker', 'identified') &&
  (value.targetId === undefined || cut.knows(value.targetId))
    ? value
    : undefined;

export const HEX_ATTACK_RULES = {
  [GameEventType.HexAttackDeclared]: {
    roles: SHOOTER,
    when: (cut: ICut): boolean =>
      cut.reads(
        'attacker',
        isSecretFireMission({
          type: GameEventType.HexAttackDeclared,
          payload: cut.payload,
        })
          ? 'owner'
          : 'contact',
      ),
    fields: {
      attackerId: BY,
      hex: BY,
      targetKind: BY,
      range: BY,
      weaponAttacks: weaponRows(WEAPON, SHEET),
      spotterIds: { attacker: 'owner' },
    } satisfies Record<keyof IHexAttackDeclaredPayload, Field>,
  },
  [GameEventType.ArtilleryFired]: subjectRule(SHOOTER, 'contact', {
    attackerId: BY,
    weaponId: WEAPON,
    weaponName: WEAPON,
    heat: SHEET,
    // The turn it lands gives away how far off the aimed hex is.
    landsTurn: { attacker: 'owner' },
  } satisfies Record<keyof IArtilleryFiredPayload, Field>),
  [GameEventType.HexAttackResolved]: {
    roles: SHOOTER,
    when: (cut: ICut): boolean =>
      cut.reads('attacker', 'contact') || hasLanded(cut),
    fields: {
      attackerId: BY,
      hex: landing,
      landed: landing,
      firedTurn: BY,
      homing: homingTarget,
      spotter: { attacker: 'owner' },
      targetKind: landing,
      weaponId: WEAPON,
      weaponName: WEAPON,
      roll: BY,
      toHitNumber: WEAPON,
      hit: landing,
      damage: WEAPON,
      heat: SHEET,
      shotsFired: WEAPON,
      ignitionRoll: BY,
      ignitionNumber: WEAPON,
    } satisfies Record<keyof IHexAttackResolvedPayload, Field>,
  },
} satisfies Partial<Record<GameEventType, IRule>>;
