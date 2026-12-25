import {
  appendWaypointReducer,
  intentToMovementDeclaration,
  resetCompositionReducer,
  selectBudgetOptions,
  setFinalFacingReducer,
} from '@/lib/battle-session/planning/movementIntent';
import { finalFacingTurningMpCost } from '@/lib/battle-session/planning/movementIntentRoutes';
import { type ILocomotionLeg } from '@/types/gameplay';
import { hexDistance, hexEquals } from '@/utils/gameplay/hexMath';
import {
  FACINGS,
  lcg,
  randomGrid,
} from '@/utils/gameplay/movement/__tests__/commitValidation.turning.test-helpers';
import {
  Facing,
  MovementType,
  deriveReachableHexes,
  makeUnitAtOrigin,
  validateCommittedMovement,
  type IHexCoordinate,
} from '@/utils/gameplay/movement/__tests__/reachable.test-helpers';
import { facingForPathEnd } from '@/utils/gameplay/movement/eventPath';
import { routeLeg } from '@/utils/gameplay/movement/intentRouting';

describe('Lock In agrees with the projection on its own cheapest path', () => {
  it('composer ledger, budgets and Lock In agree on random final facings (seeded)', () => {
    // The composer flow: route a leg from the unit, pick a random final
    // facing (priced by the ledger), then Lock In each candidate mode. Each
    // budget is checked against its own ledger total: Jump turns free.
    const random = lcg(0x2528);
    const capability = { walkMP: 4, runMP: 6, jumpMP: 4 };
    const mismatches: string[] = [];
    let pricedFacings = 0;
    let jumpSamples = 0;
    let jumpPricedFacings = 0;
    let refusals = 0;
    let samples = 0;

    for (let trial = 0; trial < 12; trial++) {
      const grid = randomGrid(random);
      const unit = {
        ...makeUnitAtOrigin(),
        facing: FACINGS[Math.floor(random() * FACINGS.length)],
      };
      const route = (to: IHexCoordinate, mode: MovementType) =>
        routeLeg({
          unitId: unit.id,
          grid,
          from: { hex: unit.position, facing: unit.facing },
          to,
          mode,
          capability,
          currentHeat: 0,
          consumedMp: 0,
          startsMove: true,
        });
      /** Compose `leg` + `finalFacing`, then Lock In each of `modes`. */
      const lockInEachBudget = (
        leg: ILocomotionLeg,
        finalFacing: Facing,
        modes: readonly MovementType[],
      ): number => {
        const path = [unit.position, ...leg.path];
        const composed = appendWaypointReducer(
          resetCompositionReducer(),
          leg,
          facingForPathEnd(path, unit.facing),
        );
        const facingMp = finalFacingTurningMpCost(
          composed,
          unit,
          capability,
          finalFacing,
        );
        const intent = setFinalFacingReducer(composed, finalFacing, facingMp);
        const budgets = selectBudgetOptions(intent, {
          capability,
          currentHeat: 0,
        }).filter((budget) => modes.includes(budget.mode));
        expect(budgets.map((budget) => budget.mode)).toEqual(modes);

        for (const budget of budgets) {
          const declaration = intentToMovementDeclaration(
            intent,
            budget.mode,
            unit.position,
            unit.facing,
          );
          if (!declaration) throw new Error('no declaration');
          const result = validateCommittedMovement({
            grid,
            unit,
            to: declaration.destination,
            facing: declaration.facing,
            movementType: declaration.movementType,
            capability,
            path: declaration.path,
          });
          if (!result.valid) refusals++;
          const agrees = budget.affordable
            ? result.valid && result.mpCost === budget.ledgerMp
            : !result.valid;
          if (!agrees) {
            mismatches.push(
              `trial ${trial} ${budget.mode} (${leg.to.hex.q},${leg.to.hex.r}) facing ${finalFacing} ledger ${budget.ledgerMp} affordable ${budget.affordable} lockIn ${
                result.valid ? result.mpCost : result.details
              }`,
            );
          }
        }
        return facingMp;
      };

      const envelope = deriveReachableHexes(
        unit,
        MovementType.Run,
        grid,
        capability,
      );
      for (const hex of envelope) {
        if (!hex.reachable || !hex.path || hex.path.length < 2) continue;
        if (random() > 0.35) continue;
        const leg = route(hex.hex, MovementType.Run);
        if (!leg) continue;
        samples++;
        const finalFacing = FACINGS[Math.floor(random() * FACINGS.length)];
        if (
          lockInEachBudget(leg, finalFacing, [
            MovementType.Walk,
            MovementType.Run,
          ]) > 0
        ) {
          pricedFacings++;
        }
      }

      // Jump on a Jump-routed leg. A ground-routed leg, or a jump leg the
      // composer charges ground turns for, is priced unlike a Jump before any
      // facing is picked (pre-existing), so only legs priced as Lock In prices
      // a jump (1 MP per hex of distance) are compared.
      for (const hex of deriveReachableHexes(
        unit,
        MovementType.Jump,
        grid,
        capability,
      )) {
        if (!hex.reachable || hexEquals(hex.hex, unit.position)) continue;
        const jumpLeg = route(hex.hex, MovementType.Jump);
        if (
          !jumpLeg ||
          jumpLeg.mpCost !== hexDistance(unit.position, hex.hex)
        ) {
          continue;
        }
        jumpSamples++;
        const finalFacing = FACINGS[Math.floor(random() * FACINGS.length)];
        if (lockInEachBudget(jumpLeg, finalFacing, [MovementType.Jump]) > 0) {
          jumpPricedFacings++;
        }
      }
    }

    expect(samples).toBeGreaterThan(50);
    expect(pricedFacings).toBeGreaterThan(30);
    expect(jumpSamples).toBeGreaterThan(30);
    expect(jumpPricedFacings).toBeGreaterThan(20);
    expect(refusals).toBeGreaterThan(10);
    expect(mismatches).toEqual([]);
  });
});
