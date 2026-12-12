/**
 * Lock In prices turns with the unit's turn rules for real catalog units,
 * built the way a quick-play / skirmish launch builds them: catalog JSON
 * through `adaptUnitFromData` into `new InteractiveSession(...)`. No hand-set
 * `unitType`; production session state carries none for infantry or BA.
 *
 * Pin: `TurnStep.java:76-79` makes a turn free for BattleArmor and for
 * conventional infantry without active field artillery
 * (`ConvInfantry.hasActiveFieldArtillery`, `ConvInfantry.java:2148`); every
 * other ground unit pays 1 MP per hexside.
 */
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { SeededD6Roller, SeededRandom } from '@/simulation/core';
import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type Facing,
  type IMovementDeclaredPayload,
  type IMovementInvalidPayload,
} from '@/types/gameplay';
import { hexNeighbor } from '@/utils/gameplay/hexMath';
import { groundTurnRulesForUnit } from '@/utils/gameplay/movement/groundTurnRules';

import { adaptUnitFromData } from '../adapters/CompendiumAdapter';
import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';

const ACHILEUS_BA = 'battlearmor/Achileus Light Battle Armor (WoB)(Sqd4).json';
const FOOT_INFANTRY = 'infantry/clan-foot-point-anti-mech-rifle.json';
const ARROW_IV_ARTILLERY = 'infantry/clan-field-artillery-arrow-iv.json';
const THUMPER_ARTILLERY = 'infantry/field-artillery-thumper.json';
const AUTOCANNON_FIELD_GUN =
  'infantry/field-gun-platoon-affs-motorized-ac2-3067+.json';
const MARAUDER = 'battlemechs/3-succession-wars/standard/Marauder MAD-3R.json';
const TRACKED_VEHICLE = 'vehicles/AC-2 Carrier.json';
const PROTOMECH = 'protomechs/Basilisk 2.json';

function catalogUnit(rel: string): IFullUnit {
  return JSON.parse(
    readFileSync(path.resolve('public/data/units', rel), 'utf8'),
  ) as IFullUnit;
}

/** A session in the Movement phase with `rel` as the player's unit `p0`. */
function movementSession(rel: string): InteractiveSession {
  const player = {
    ...adaptUnitFromData(catalogUnit(rel), { side: GameSide.Player }),
    id: 'p0',
  };
  const opponent = {
    ...adaptUnitFromData(catalogUnit(MARAUDER), { side: GameSide.Opponent }),
    id: 'o1',
  };
  const units = [player, opponent].map((unit) => ({
    id: unit.id,
    name: unit.id,
    side: unit.side,
    unitRef: unit.id,
    pilotRef: 'Veteran',
    gunnery: 4,
    piloting: 5,
  }));
  const dice = new SeededD6Roller(8);
  const session = new InteractiveSession(
    7,
    30,
    new SeededRandom(8),
    createMinimalGrid(7),
    [player],
    [opponent],
    units,
    {},
    () => dice.rollD6(),
    [],
    ['elimination'],
    8,
  );
  for (let i = 0; i < 6 && session.getState().phase !== GamePhase.Movement; i++)
    session.advancePhase();
  expect(session.getState().phase).toBe(GamePhase.Movement);
  return session;
}

type CommitResult =
  | { readonly accepted: true; readonly mpUsed: number }
  | { readonly accepted: false; readonly details: string };

function commit(
  session: InteractiveSession,
  hexes: 0 | 1,
  hexsidesTurned: number,
): CommitResult {
  const unit = session.getState().units.p0;
  const to =
    hexes === 0 ? unit.position : hexNeighbor(unit.position, unit.facing);
  const facing = ((unit.facing + hexsidesTurned) % 6) as Facing;
  const before = session.getSession().events.length;
  session.applyMovement(
    'p0',
    to,
    facing,
    MovementType.Walk,
    hexes === 0 ? [unit.position] : [unit.position, to],
  );
  const added = session.getSession().events.slice(before);
  const declared = added.find((e) => e.type === GameEventType.MovementDeclared);
  if (declared) {
    return {
      accepted: true,
      mpUsed: (declared.payload as IMovementDeclaredPayload).mpUsed,
    };
  }
  const invalid = added.find((e) => e.type === GameEventType.MovementInvalid);
  return {
    accepted: false,
    details:
      (invalid?.payload as IMovementInvalidPayload | undefined)?.details ??
      'no event',
  };
}

function turnsAreFree(session: InteractiveSession): boolean {
  return groundTurnRulesForUnit(
    session.getState().units.p0,
    session.getMovementCapability('p0'),
  ).turnsAreFree;
}

describe('Lock In turn rules for production-built catalog units', () => {
  it('a BattleArmor squad walks 1 hex and turns 2 hexsides at Walk 1 for 1 MP', () => {
    const session = movementSession(ACHILEUS_BA);
    expect(session.getMovementCapability('p0')?.walkMP).toBe(1);

    expect(commit(session, 1, 2)).toEqual({ accepted: true, mpUsed: 1 });
  });

  it('a BattleArmor in-place facing action costs 0 MP', () => {
    expect(commit(movementSession(ACHILEUS_BA), 0, 1)).toEqual({
      accepted: true,
      mpUsed: 0,
    });
  });

  it('conventional infantry without field artillery turn free; with it they pay', () => {
    // Catalog conventional infantry adapt with walk 0 in a session (pre-existing,
    // separate), so a free turn can't commit end to end: the walk-0 range check
    // refuses it first. The turn rule is read at its owner with the
    // production-built unit state and capability.
    expect(turnsAreFree(movementSession(FOOT_INFANTRY))).toBe(true);
    expect(turnsAreFree(movementSession(AUTOCANNON_FIELD_GUN))).toBe(true);
    expect(turnsAreFree(movementSession(ARROW_IV_ARTILLERY))).toBe(false);
    expect(turnsAreFree(movementSession(THUMPER_ARTILLERY))).toBe(false);
  });

  it('Lock In charges field-artillery infantry for an in-place turn', () => {
    expect(commit(movementSession(ARROW_IV_ARTILLERY), 0, 1)).toEqual({
      accepted: false,
      details:
        'Committed movement path costs 1 MP including turning +1, but only 0 MP is available',
    });
  });

  it.each([
    ['a Mek', MARAUDER],
    ['a tracked vehicle', TRACKED_VEHICLE],
    ['a ProtoMech', PROTOMECH],
  ])('%s still pays 1 MP per hexside', (_label, rel) => {
    const session = movementSession(rel);
    expect(turnsAreFree(session)).toBe(false);

    expect(commit(session, 1, 2)).toEqual({ accepted: true, mpUsed: 3 });
  });
});
