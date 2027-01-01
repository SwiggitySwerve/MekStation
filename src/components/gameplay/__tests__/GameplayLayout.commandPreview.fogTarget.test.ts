/**
 * A locked attack target that has dropped into fog (the plan survives a
 * skipped weapon phase into the next turn) is shown as its last-known ghost.
 * The command preview must bind to the hex the viewer knows it by, the
 * ghost hex, and never to the projection on its live hex, whose key the
 * token's `position` still carries. A visible target binds to its live hex.
 */
import { describe, expect, it } from '@jest/globals';

import type { IGameSession, IUnitToken, IWeaponStatus } from '@/types/gameplay';

import { createRecoveredGridFromSession } from '@/engine/InteractiveSession.recovery';
import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import { GamePhase, GameSide } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { createGameSession } from '@/utils/gameplay/gameSession';
import { baseGameUnit } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';

import { buildLayoutPreviewInputs } from './GameplayLayout.commandPreview.test-helpers';

const ATTACKER_HEX = { q: 0, r: 0 };
// The live hex is projected before the ghost hex (projection order is by q).
const LIVE_HEX = { q: 2, r: 0 };
const GHOST_HEX = { q: 4, r: 0 };

const weapon = {
  id: 'laser',
  name: 'Large Laser',
  location: 'right_arm',
  heat: 8,
  damage: 8,
  destroyed: false,
  firedThisTurn: false,
  ranges: { short: 5, medium: 10, long: 15 },
} satisfies IWeaponStatus;

function encounter(): IGameSession {
  const base = createGameSession(
    { mapRadius: 6, turnLimit: 0, optionalRules: [], victoryConditions: [] },
    [
      baseGameUnit({ id: 'attacker' }),
      baseGameUnit({ id: 'target', side: GameSide.Opponent }),
    ],
  );
  const units = base.currentState.units;
  return {
    ...base,
    currentState: {
      ...base.currentState,
      phase: GamePhase.WeaponAttack,
      units: {
        attacker: { ...units.attacker, position: ATTACKER_HEX },
        target: { ...units.target, position: LIVE_HEX },
      },
    },
  };
}

function tokensFor(
  session: IGameSession,
  targetView: 'visible' | 'lastKnown',
): IUnitToken[] {
  const token = (unitId: string) => {
    const state = session.currentState.units[unitId];
    return unitStateToToken(unitId, state, { name: unitId, side: state.side });
  };
  return [
    { ...token('attacker'), fogStatus: 'visible' },
    targetView === 'visible'
      ? { ...token('target'), fogStatus: 'visible' }
      : {
          ...token('target'),
          fogStatus: 'lastKnown',
          lastKnownPosition: GHOST_HEX,
        },
  ];
}

function previewHex(targetView: 'visible' | 'lastKnown') {
  const session = encounter();
  return buildLayoutPreviewInputs({
    currentState: session.currentState,
    events: session.events,
    selectedUnitId: 'attacker',
    activeTargetId: 'target',
    tokens: tokensFor(session, targetView),
    unitBindings: session.units,
    boardSize: hexagonOf(6),
    grid: createRecoveredGridFromSession(session),
    unitWeapons: { attacker: [weapon] },
    hitChance: null,
  }).combatInfo?.hex;
}

describe('physical command preview visibility', () => {
  it.each(['visible', 'lastKnown', 'missing'] as const)(
    'uses only a currently visible target (%s)',
    (visibility) => {
      const session = encounter();
      const currentState = {
        ...session.currentState,
        phase: GamePhase.PhysicalAttack,
        units: {
          ...session.currentState.units,
          target: {
            ...session.currentState.units.target,
            position: { q: 1, r: 0 },
          },
        },
      };
      const tokens = tokensFor(
        { ...session, currentState },
        visibility === 'visible' ? 'visible' : 'lastKnown',
      );
      const params = {
        currentState,
        unitBindings: session.units,
        selectedUnitId: 'attacker',
        activeTargetId: null,
        tokens: visibility === 'missing' ? tokens.slice(0, 1) : tokens,
        boardSize: hexagonOf(6),
        grid: null,
        unitWeapons: {},
        hitChance: null,
        physicalAttackTargetId: 'target',
        physicalAttackType: 'punch' as const,
        physicalAttackLimb: 'leftArm' as const,
      };
      const result = buildLayoutPreviewInputs(params);
      if (visibility === 'visible') {
        expect(result.physicalAttackOption?.attackType).toBe('punch');
        expect(result.physicalTargetUnitId).toBe('target');
      } else {
        expect(result.physicalAttackOption).toBeUndefined();
        expect(result.physicalTargetUnitId).toBeUndefined();
        expect(result.physicalAttackType).toBeUndefined();
      }
    },
  );
});

describe('command preview for a fogged locked target', () => {
  it('binds a last-known target to its ghost hex, never its live hex', () => {
    expect(previewHex('lastKnown')).toEqual(GHOST_HEX);
  });

  it('binds a visible target to its live hex', () => {
    expect(previewHex('visible')).toEqual(LIVE_HEX);
  });
});
