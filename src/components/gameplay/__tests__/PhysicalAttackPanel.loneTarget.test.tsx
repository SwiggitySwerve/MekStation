/**
 * A lone melee target needs no tap: its attacks are listed at once. Listing
 * them stages and sends nothing, and only an attack the player picks and
 * confirms goes out. The local panel and a server battle behave the same.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { InteractiveSession } from '@/engine/GameEngine';
import type { IGameSession, IHexGrid, IUnitGameState } from '@/types/gameplay';

import { buildPhysicalAttackOptionsByTargetId } from '@/lib/battle-session/planning/physicalAttackOptions';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { usePhysicalAttackPlanStore } from '@/stores/useGameplayStore.physicalAttackPlan';
import { GamePhase, GameSide, LockState } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createHexGrid, setTerrain } from '@/utils/gameplay/hexGrid';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { PhysicalAttackPanel } from '../PhysicalAttackPanel';
import { useServerMelee } from '../serverBattle/useServerMelee';
import { rosterUnit, unitState } from './PhysicalAttackPanel.test-helpers';

const ATTACKER = 'attacker';
const AHEAD = 'ahead';
const BESIDE = 'beside';
const PUNCH = 'physical-attack-preview-toggle-punch-rightArm';
const CONFIRM = 'physical-forecast-confirm-button';

function buildSession(
  enemies: readonly string[],
  attacker: Partial<IUnitGameState> = {},
): IGameSession {
  // Directly ahead of the north-facing attacker, then off to its right.
  const hexes: Record<string, { q: number; r: number }> = {
    [AHEAD]: { q: 0, r: -1 },
    [BESIDE]: { q: 1, r: -1 },
  };
  return {
    id: 'lone-target-session',
    config: { optionalRules: [], fogOfWar: false, mapRadius: 5 },
    units: [
      rosterUnit(ATTACKER, 'Attacker', GameSide.Player),
      ...enemies.map((id) => rosterUnit(id, id, GameSide.Opponent)),
    ],
    events: [],
    currentState: {
      phase: GamePhase.PhysicalAttack,
      turn: 1,
      turnEvents: [],
      units: {
        [ATTACKER]: unitState(
          ATTACKER,
          GameSide.Player,
          { q: 0, r: 0 },
          attacker,
        ),
        ...Object.fromEntries(
          enemies.map((id) => [
            id,
            unitState(id, GameSide.Opponent, hexes[id]),
          ]),
        ),
      },
    },
  } as unknown as IGameSession;
}

const plan = () => usePhysicalAttackPlanStore.getState().physicalAttackPlan;
const optionList = () => screen.queryByTestId('physical-attack-option-list');

describe('a lone melee target in the local panel', () => {
  const commit = jest.fn().mockReturnValue(null);
  const originalCommit =
    usePhysicalAttackPlanStore.getState().commitPhysicalAttack;

  function show(session: IGameSession, grid: IHexGrid | null = null): void {
    useGameplayStore.setState({
      session,
      interactiveSession: {
        getSession: () => session,
        getGrid: () => grid,
        getUnitWeapons: () => [],
        getUnitTonnage: () => 50,
      } as unknown as InteractiveSession,
      ui: { ...useGameplayStore.getState().ui, selectedUnitId: ATTACKER },
    });
    usePhysicalAttackPlanStore.setState({ commitPhysicalAttack: commit });
    render(<PhysicalAttackPanel />);
  }

  beforeEach(() => {
    commit.mockClear();
    useGameplayStore.getState().reset();
    usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
  });

  afterAll(() => {
    usePhysicalAttackPlanStore.setState({
      commitPhysicalAttack: originalCommit,
    });
  });

  it('lists its attacks at once, with no prompt, and stages nothing', () => {
    show(buildSession([AHEAD]));

    expect(
      screen.getByTestId(`physical-attack-target-${AHEAD}`),
    ).toHaveAttribute('aria-checked', 'true');
    expect(optionList()).toBeVisible();
    expect(screen.queryByText(/Tap a target/)).toBeNull();
    expect(screen.queryByTestId('physical-attack-preview')).toBeNull();
    expect(plan()).toMatchObject({ targetUnitId: null, attackType: null });
    expect(commit).not.toHaveBeenCalled();
  });

  it('takes the target into the draft with the attack and sends on confirm', () => {
    show(buildSession([AHEAD]));

    fireEvent.click(screen.getByTestId(PUNCH));
    expect(plan()).toMatchObject({
      targetUnitId: AHEAD,
      attackType: 'punch',
      limb: 'rightArm',
    });
    expect(commit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId(CONFIRM));
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(
      expect.objectContaining({ attackerId: ATTACKER }),
    );
  });

  it('says why none reaches a target inside a building', () => {
    const grid = setTerrain(
      createHexGrid({ radius: 5 }),
      { q: 0, r: -1 },
      terrainStringFromFeatures([
        { type: TerrainType.Building, level: 2, constructionFactor: 40 },
      ]),
    );
    show(buildSession([AHEAD]), grid);

    expect(screen.getAllByText('Target is inside a building')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /not possible/ }));
    expect(
      screen.getAllByText('Target is inside a building').length,
    ).toBeGreaterThan(1);
    fireEvent.click(screen.getByTestId(PUNCH));
    expect(screen.queryByTestId(CONFIRM)).toBeNull();
  });

  it('leaves the choice to the player between two targets', () => {
    show(buildSession([AHEAD, BESIDE]));

    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.queryByRole('radio', { checked: true })).toBeNull();
    expect(optionList()).toBeNull();
    expect(screen.queryByText(/Tap a target/)).toBeNull();
  });

  it.each([LockState.Planning, LockState.Locked])(
    'picks nothing for a unit whose melee is %s',
    (lockState) => {
      show(buildSession([AHEAD], { lockState }));

      expect(screen.queryByRole('radio', { checked: true })).toBeNull();
      expect(optionList()).toBeNull();
    },
  );
});

describe('a lone melee target in a server battle', () => {
  const send = jest.fn();

  function Melee({
    session,
    hidden,
  }: {
    readonly session: IGameSession;
    readonly hidden?: string;
  }): React.ReactElement {
    const isHidden = (id: string) => id === hidden;
    const tonnage = new Map([
      [ATTACKER, 50],
      [AHEAD, 50],
      [BESIDE, 50],
    ]);
    const melee = useServerMelee({
      key: 'activation',
      session,
      actor: ATTACKER,
      available: true,
      isHidden,
      tonnageByUnit: tonnage,
      weapons: undefined,
      send,
    })!;
    return (
      <>
        <output data-testid="map-target">{melee.targetId ?? 'none'}</output>
        {melee.render(
          buildPhysicalAttackOptionsByTargetId({
            currentState: session.currentState,
            unitBindings: session.units,
            selectedUnitId: ATTACKER,
            combatGrid: null,
            tonnageByUnitId: tonnage,
            isTargetHidden: isHidden,
          }),
        )}
      </>
    );
  }

  beforeEach(() => send.mockClear());

  it('lists its attacks at once and orders it only on confirm', () => {
    render(<Melee session={buildSession([AHEAD])} />);

    expect(optionList()).toBeVisible();
    expect(screen.queryByText(/Tap a target/)).toBeNull();
    // The board marks a target the player picked, as before.
    expect(screen.getByTestId('map-target')).toHaveTextContent('none');

    fireEvent.click(screen.getByTestId(PUNCH));
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId(CONFIRM));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'Physical',
        attackerId: ATTACKER,
        targetId: AHEAD,
        attackType: 'punch',
        limb: 'rightArm',
      }),
    );
  });

  it('never counts an enemy the seat cannot see', () => {
    render(<Melee session={buildSession([AHEAD, BESIDE])} hidden={BESIDE} />);

    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(screen.getByRole('radio', { checked: true })).toHaveAccessibleName(
      AHEAD,
    );
    expect(screen.queryByText(BESIDE)).toBeNull();
  });

  it('leaves the choice to the player between two targets', () => {
    render(<Melee session={buildSession([AHEAD, BESIDE])} />);

    expect(screen.queryByRole('radio', { checked: true })).toBeNull();
    expect(optionList()).toBeNull();
  });

  it('picks nothing for a unit that already declared', () => {
    render(
      <Melee
        session={buildSession([AHEAD], { lockState: LockState.Planning })}
      />,
    );

    expect(screen.queryByRole('radio', { checked: true })).toBeNull();
    expect(optionList()).toBeNull();
  });
});
