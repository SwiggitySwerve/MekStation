/** How badly hurt an outcome says a unit is, against how it entered. */
import { UnitFinalStatus } from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { createDamageAppliedEvent } from '@/utils/gameplay/gameEvents';
import { createGameSession, startGame } from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';

import { deriveUnitCombatDeltas } from '../combatOutcome';
import { config, PLAYER, units } from './combatOutcomeExits.test-helpers';

const armorByLocation = { center_torso: 20, left_arm: 10 };
const structureByLocation = { center_torso: 20, left_arm: 10 };

function statusAfter(
  hit: { armorRemaining: number; structureRemaining: number } | null,
  opening = { armorByLocation, structureByLocation },
): UnitFinalStatus | undefined {
  let session = startGame(
    createGameSession(
      config,
      units.map((unit) => ({ ...unit, ...opening })),
    ),
    GameSide.Player,
  );
  if (hit)
    session = appendEvent(
      session,
      createDamageAppliedEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        unitId: PLAYER,
        location: 'center_torso',
        damage: 1,
        locationDestroyed: false,
        ...hit,
      }),
    );
  return deriveUnitCombatDeltas(session).find(({ unitId }) => unitId === PLAYER)
    ?.finalStatus;
}

it.each([
  ['nothing', null, UnitFinalStatus.Intact],
  [
    'a point of armor',
    { armorRemaining: 19, structureRemaining: 20 },
    UnitFinalStatus.Damaged,
  ],
  [
    'half its structure',
    { armorRemaining: 0, structureRemaining: 5 },
    UnitFinalStatus.Damaged,
  ],
  [
    'more than half its structure',
    { armorRemaining: 0, structureRemaining: 4 },
    UnitFinalStatus.Crippled,
  ],
])("a 'Mech that lost %s", (_what, hit, status) => {
  expect(statusAfter(hit)).toBe(status);
});

it("a 'Mech that entered with old damage and took none is intact", () => {
  expect(
    statusAfter(null, {
      armorByLocation: { center_torso: 3, left_arm: 0 },
      structureByLocation: { center_torso: 6, left_arm: 10 },
    }),
  ).toBe(UnitFinalStatus.Intact);
});
