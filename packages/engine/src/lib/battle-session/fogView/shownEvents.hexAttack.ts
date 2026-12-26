/**
 * Rows for shots at a hex. A shell on its way is a secret of its side; where
 * it comes down is seen by all. So are demolition charges going off.
 */
import type {
  IArtilleryFiredPayload,
  IHexAttackDeclaredPayload,
  IHexAttackResolvedPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { DEMOLITION_CHARGE_ID } from '@/utils/gameplay/demolitionState';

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

const wentOff = ({ payload }: ICut): boolean =>
  payload.weaponId === DEMOLITION_CHARGE_ID;

/** Where a shell fell is for everyone; any other shot goes with the shooter. */
const landing: Field = (value, cut) =>
  hasLanded(cut) || wentOff(cut) || cut.reads('attacker', 'contact')
    ? value
    : undefined;

/** The charge that went off is for everyone; a weapon goes with the shooter. */
const blast: Field = (value, cut) =>
  wentOff(cut) || cut.reads('attacker', 'identified') ? value : undefined;

/** Whom a round went for, unless that is a unit out of sight. */
const roundTarget: Field = (value, cut) =>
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
      cut.reads('attacker', 'contact') || hasLanded(cut) || wentOff(cut),
    fields: {
      attackerId: BY,
      hex: landing,
      landed: landing,
      firedTurn: BY,
      homing: roundTarget,
      // Mines are seen to fall.
      round: landing,
      flak: roundTarget,
      spotter: { attacker: 'owner' },
      targetKind: landing,
      weaponId: blast,
      weaponName: blast,
      roll: BY,
      toHitNumber: WEAPON,
      hit: landing,
      damage: blast,
      heat: SHEET,
      shotsFired: WEAPON,
      ignitionRoll: BY,
      ignitionNumber: WEAPON,
    } satisfies Record<keyof IHexAttackResolvedPayload, Field>,
  },
} satisfies Partial<Record<GameEventType, IRule>>;
