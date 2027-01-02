/**
 * Perf P5: how many whole-map combat projections one weapon-attack selection
 * costs on the play page. The selection is the store's token click (its
 * target gate) followed by the GameplayLayout render (token target ids, the
 * shared tactical frame, HexMapDisplay). Choosing a target is a store update
 * and a re-render.
 */
import type { IGameSession } from '@/types/gameplay';

import { InteractivePhase } from '@/stores/useGameplayStore';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { handleInteractiveTokenClickLogic } from '@/stores/useGameplayStore.helpers';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection.rangeHex';
import { coordToKey } from '@/utils/gameplay/hexMath';

import * as H from './addInteractiveCombatCoreUI.smoke.test-helpers';

jest.mock('@/utils/gameplay/combatProjection.rangeHex', () => {
  const actual = jest.requireActual(
    '@/utils/gameplay/combatProjection.rangeHex',
  );
  return {
    ...actual,
    deriveCombatRangeHexes: jest.fn(actual.deriveCombatRangeHexes),
  };
});

const coreProjection = deriveCombatRangeHexes as jest.MockedFunction<
  typeof deriveCombatRangeHexes
>;

/** What was worked out: the whole map, and else hexes with no enemy in them. */
function calls(
  mapHexes: number,
  session: IGameSession,
): { readonly wholeMap: number; readonly emptyHexes: readonly string[] } {
  const contacts = new Set(
    Object.values(session.currentState.units)
      .filter((unit) => unit.side === H.GameSide.Opponent)
      .map((unit) => coordToKey(unit.position)),
  );
  const asked = coreProjection.mock.calls.map(([input]) => input.hexes);
  return {
    wholeMap: asked.filter((hexes) => hexes.length === mapHexes).length,
    emptyHexes: asked
      .filter((hexes) => hexes.length !== mapHexes)
      .flatMap((hexes) => hexes.map(coordToKey))
      .filter((key) => !contacts.has(key)),
  };
}

function storeTokenClick(
  session: IGameSession,
  interactiveSession: ReturnType<typeof H.createInteractiveSessionStub>,
  unitWeapons: ReturnType<typeof H.createDemoWeapons>,
): readonly string[] {
  let storeState = {
    ui: { selectedUnitId: null as string | null },
    session,
    unitWeapons,
    validTargetIds: [] as readonly string[],
  };
  handleInteractiveTokenClickLogic(
    'unit-player-1',
    InteractivePhase.SelectUnit,
    interactiveSession,
    (() => storeState) as never,
    ((update: (state: typeof storeState) => Partial<typeof storeState>) => {
      storeState = { ...storeState, ...update(storeState) };
    }) as never,
    { selectUnitForMovement: jest.fn(), selectAttackTarget: jest.fn() },
  );
  return storeState.validTargetIds;
}

describe('GameplayLayout whole-map combat projection calls per selection (perf P5)', () => {
  afterEach(() => {
    H.act(() => {
      useGameplayStore.setState((state) => ({
        attackPlan: { ...state.attackPlan, targetUnitId: null },
      }));
    });
  });

  it.each(H.BATTLE_KINDS)(
    'projects the whole map once for a selection in %s and not again for a target',
    (_name, kind) => {
      const session = kind(H.createWeaponPhaseSession(2));
      const grid = H.createMinimalGrid(session.config.mapRadius);
      const mapHexes = grid.hexes.size;
      const interactiveSession = {
        ...H.createInteractiveSessionStub(session, grid),
        getState: () => session.currentState,
      } as unknown as ReturnType<typeof H.createInteractiveSessionStub>;
      const unitWeapons = {
        ...H.createDemoWeapons(),
        'unit-player-1': [H.createSmallLaser()],
      };

      const view = H.renderLayout({
        session,
        selectedUnitId: null,
        unitWeapons,
        interactiveSession,
      });
      coreProjection.mockClear();

      // 1. Select the attacker: the store's click gate, then the render.
      const storeTargetIds = storeTokenClick(
        session,
        interactiveSession,
        unitWeapons,
      );
      view.rerender(
        <H.GameplayLayout
          session={session}
          selectedUnitId="unit-player-1"
          onUnitSelect={jest.fn()}
          onAction={jest.fn()}
          isPlayerTurn={true}
          unitWeapons={unitWeapons}
          maxArmor={H.createDemoMaxArmor()}
          maxStructure={H.createDemoMaxStructure()}
          pilotNames={H.createDemoPilotNames()}
          heatSinks={H.createDemoHeatSinks()}
          unitSpas={H.createDemoUnitSpas()}
          interactiveSession={interactiveSession}
          playerSide={H.GameSide.Player}
        />,
      );
      const selection = calls(mapHexes, session);

      // 2. Choose the target.
      coreProjection.mockClear();
      H.act(() => {
        useGameplayStore.setState((state) => ({
          attackPlan: { ...state.attackPlan, targetUnitId: 'unit-opponent-1' },
        }));
      });
      const target = calls(mapHexes, session);

      expect(storeTargetIds).toEqual(['unit-opponent-1']);
      // Who can be shot at and at what odds: the enemies' hexes, not the map.
      expect(selection).toEqual({ wholeMap: 1, emptyHexes: [] });
      expect(target).toEqual({ wholeMap: 0, emptyHexes: [] });
    },
  );
});
