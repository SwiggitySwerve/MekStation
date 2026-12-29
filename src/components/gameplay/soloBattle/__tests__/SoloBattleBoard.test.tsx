/**
 * The solo battle board only proposes campaign actions. Sessions come from
 * the real campaign command path so every phase and activation is one the
 * server can produce.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { IGameSession } from '@/types/gameplay';
import type { IAttackDeclaredPayload } from '@/types/gameplay/GameSessionAttackEvents';

import { physicalOptionsByTarget } from '@/lib/battle-session/planning/physicalAttackOptions';
import {
  open,
  opponentId,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import {
  activation,
  drive,
} from '@/lib/campaign/battle/__tests__/driveCampaignBattle.test-helpers';
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import {
  resolveCampaignAction,
  type ICampaignBattle,
} from '@/lib/campaign/battle/campaignBattle';
import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import {
  Facing,
  FiringArc,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { calculateFiringArc } from '@/utils/gameplay/firingArc';
import { createPhaseChangedEvent } from '@/utils/gameplay/gameEvents';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { SoloBattleBoard } from '../SoloBattleBoard';

function renderBoard(
  battle: ICampaignBattle,
  overrides: Partial<{
    session: IGameSession;
    playerAdapted: ICampaignBattle['deployment']['playerAdapted'];
    activeUnitId: string | null;
    busy: boolean;
  }> = {},
) {
  const session = overrides.session ?? battle.session;
  const props = {
    session,
    playerAdapted: overrides.playerAdapted ?? battle.deployment.playerAdapted,
    activeUnitId:
      overrides.activeUnitId === undefined
        ? campaignActivation(session)
        : overrides.activeUnitId,
    busy: overrides.busy ?? false,
    onAction: jest.fn(),
    onOpponent: jest.fn(),
    onSimulate: jest.fn(),
    onReturn: jest.fn(),
  };
  const view = render(<SoloBattleBoard {...props} />);
  return {
    ...props,
    props,
    rerender: view.rerender,
    container: view.container,
  };
}

/** Put the player beside the enemy, facing it, so melee is legal. */
function adjacentPhysicalSession(battle: ICampaignBattle): IGameSession {
  const { session } = battle;
  const units = session.currentState.units;
  const enemy = units[opponentId];
  const position = { q: enemy.position.q + 1, r: enemy.position.r - 1 };
  return {
    ...session,
    currentState: {
      ...session.currentState,
      units: {
        ...units,
        // The torso follows the feet, as a move records it: punches use its arc.
        [playerId]: {
          ...units[playerId],
          position,
          facing: Facing.Southwest,
          secondaryFacing: Facing.Southwest,
        },
      },
    },
  };
}

let initial: ICampaignBattle;
let playerMovement: ICampaignBattle;
let playerWeapons: ICampaignBattle;
let playerPhysical: ICampaignBattle;
let opponentMovement: ICampaignBattle;

beforeAll(() => {
  initial = open({ damaged: false, mapRadius: 5 });
  playerMovement = drive(initial, activation(GamePhase.Movement, playerId));
  opponentMovement = drive(initial, activation(GamePhase.Movement, opponentId));
  playerWeapons = drive(initial, activation(GamePhase.WeaponAttack, playerId));
  playerPhysical = drive(
    initial,
    activation(GamePhase.PhysicalAttack, playerId),
  );
});

// These tests press each step themselves.
beforeEach(() => useTacticalSettingsStore.getState().setAutomaticSteps(false));
afterEach(() => useTacticalSettingsStore.getState().resetToDefaults());

describe('alternating solo battles', () => {
  it.each([GameSide.Player, GameSide.Opponent])(
    'sends only the winning %s side’s order command',
    (winner) => {
      const rolled = resolveCampaignAction(
        open({ sequencedTurns: true, mapRadius: 5 }),
        {
          kind: 'AdvancePhase',
        },
      );
      const session = {
        ...rolled.session,
        currentState: {
          ...rolled.session.currentState,
          initiativeWinner: winner,
        },
      };
      const { onAction, onOpponent } = renderBoard(rolled, { session });
      expect(
        screen.queryByRole('button', { name: 'Advance Phase' }),
      ).toBeNull();
      if (winner === GameSide.Player) {
        fireEvent.click(
          screen.getByRole('button', { name: 'Let the enemy go first' }),
        );
        expect(onAction).toHaveBeenCalledWith({
          kind: 'AdvancePhase',
          firstMover: GameSide.Opponent,
        });
        expect(onOpponent).not.toHaveBeenCalled();
      } else {
        expect(screen.queryByRole('button', { name: 'Go first' })).toBeNull();
        fireEvent.click(
          screen.getByRole('button', { name: 'Resolve enemy choice' }),
        );
        expect(onOpponent).toHaveBeenCalledTimes(1);
        expect(onAction).not.toHaveBeenCalled();
      }
    },
  );
  it('projects only movement attacks for a runner before shooting and never offers them in regular melee', () => {
    const source = adjacentPhysicalSession(playerPhysical);
    const earlyEntry = createPhaseChangedEvent(
      source.id,
      40,
      1,
      GamePhase.Movement,
      GamePhase.PhysicalAttack,
    );
    const lateEntry = createPhaseChangedEvent(
      source.id,
      70,
      1,
      GamePhase.WeaponAttack,
      GamePhase.PhysicalAttack,
    );
    const base = source.currentState;
    const units = {
      ...base.units,
      [playerId]: {
        ...base.units[playerId],
        movementThisTurn: MovementType.Run,
        hexesMovedThisTurn: 3,
      },
    };
    const types = (early: boolean) => {
      const currentState = {
        ...base,
        sequencedTurns: true as const,
        units,
        turnEvents: early ? [earlyEntry] : [earlyEntry, lateEntry],
      };
      const options = physicalOptionsByTarget(
        { ...source, currentState },
        new Map([
          [playerId, 80],
          [opponentId, 20],
        ]),
        playerId,
        createRecoveredGridFromSession(source),
      );
      return options[opponentId].map((o) => o.attackType);
    };
    expect(types(true)).toEqual(['charge']);
    expect(types(false)).toContain('punch');
    expect(types(false)).not.toContain('charge');
    expect(types(false)).not.toContain('dfa');
  });
});

function openCampaign(): void {
  fireEvent.click(screen.getByTestId('compact-menu'));
  fireEvent.click(screen.getByRole('button', { name: 'Campaign' }));
}

/** The planned weapons of the active unit, aimed at the only enemy. */
function aim(): void {
  fireEvent.click(screen.getByTestId('lock-facing'));
  fireEvent.click(screen.getByTestId('target-list-toggle'));
  fireEvent.click(
    within(screen.getByTestId('compact-targets')).getAllByRole('button')[0],
  );
}

describe('SoloBattleBoard', () => {
  it('renders nothing once the battle is no longer active', () => {
    const session = {
      ...initial.session,
      currentState: {
        ...initial.session.currentState,
        status: GameStatus.Completed,
      },
    };
    const { container } = renderBoard(initial, {
      session,
      activeUnitId: null,
    });
    expect(container).toBeEmptyDOMElement();
  });

  it('offers only Advance Phase when no unit is waiting at the opening', () => {
    expect(campaignActivation(initial.session)).toBeNull();
    const { onAction, onOpponent } = renderBoard(initial);
    expect(screen.queryByTestId('compact-hold')).toBeNull();
    expect(screen.queryByTestId('compact-pass')).toBeNull();
    fireEvent.click(screen.getByTestId('sp-advance-phase-button'));
    expect(onAction).toHaveBeenCalledWith({ kind: 'AdvancePhase' });
    expect(onOpponent).not.toHaveBeenCalled();
  });

  it('plans the move when the unit standing in a reachable hex is clicked', () => {
    const { session } = playerMovement;
    const { units } = session.currentState;
    const from = units[playerId].position;
    const hex = { q: from.q, r: from.r - 1 };
    renderBoard(playerMovement, {
      session: {
        ...session,
        currentState: {
          ...session.currentState,
          units: {
            ...units,
            [playerId]: { ...units[playerId], facing: 0 },
            [opponentId]: {
              ...units[opponentId],
              unitType: UnitType.VEHICLE,
              position: hex,
            },
          },
        },
      },
    });
    fireEvent.click(screen.getByTestId('budget-option-walk'));
    fireEvent.click(screen.getByTestId(`unit-token-${opponentId}`));
    expect(screen.getByTestId('budget-option-walk')).toHaveTextContent(
      '1 of 3 MP',
    );
  });

  it('prices the chosen final facing as the server charges it before the move is locked in', () => {
    const { onAction } = renderBoard(playerMovement);
    const unit = playerMovement.session.currentState.units[playerId];
    const to = { q: unit.position.q, r: unit.position.r - 1 };
    const order = (facing: number) => ({
      kind: 'Move' as const,
      unitId: playerId,
      to,
      facing,
      movementType: MovementType.Walk,
    });
    // The server's own answer: one hex costs 1 MP, turning to SE adds 2
    // and turning to S adds 3, more than the 3 walking MP.
    const accepted = resolveCampaignAction(playerMovement, order(2));
    const declared = accepted.session.events.find(
      (event) =>
        event.type === GameEventType.MovementDeclared &&
        !playerMovement.session.events.includes(event),
    );
    expect(declared?.payload).toMatchObject({ mpUsed: 3 });
    expect(() => resolveCampaignAction(playerMovement, order(3))).toThrow(
      /4 MP/,
    );

    const lock = () => screen.getByTestId('movement-lock-in-btn');
    const turn = (times: number) => {
      for (let step = 0; step < times; step += 1)
        fireEvent.click(screen.getByRole('button', { name: 'Turn right' }));
    };
    fireEvent.click(screen.getByTestId('budget-option-walk'));
    fireEvent.click(screen.getByTestId(`hex-${to.q}-${to.r}`));
    turn(2);
    expect(screen.getByTestId('budget-option-walk')).toHaveTextContent(
      '3 of 3 MP',
    );
    expect(lock()).toBeEnabled();
    turn(1);
    expect(screen.queryByTestId('budget-option-walk')).toBeNull();
    expect(lock()).toBeDisabled();
    fireEvent.click(lock());
    expect(onAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Turn left' }));
    fireEvent.click(screen.getByTestId('budget-option-walk'));
    fireEvent.click(lock());
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining(order(2)));
  });

  it('proposes Pass for the active unit again after the server keeps the same activation', () => {
    const view = renderBoard(playerPhysical);
    fireEvent.click(screen.getByRole('button', { name: 'Pass Activation' }));
    // A refused proposal leaves the same session and activation in place.
    view.rerender(<SoloBattleBoard {...view.props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Pass Activation' }));
    expect(view.onAction).toHaveBeenCalledTimes(2);
    expect(view.onAction).toHaveBeenLastCalledWith({
      kind: 'Pass',
      unitId: playerId,
    });
  });

  it('clears a planned move when the server advances the same unit to its next action', () => {
    const view = renderBoard(playerMovement);
    const { q, r } =
      playerMovement.session.currentState.units[playerId].position;
    fireEvent.click(screen.getByTestId('budget-option-walk'));
    fireEvent.click(screen.getByTestId(`hex-${q}-${r - 1}`));
    expect(screen.getByTestId('budget-option-walk')).toHaveTextContent(
      '1 of 3 MP',
    );
    // The server takes the move and asks for the unit's next one a turn later.
    const later = activation(GamePhase.Movement, playerId);
    const moved = resolveCampaignAction(playerMovement, {
      kind: 'Pass',
      unitId: playerId,
    });
    const next = drive(moved, later);
    view.rerender(<SoloBattleBoard {...view.props} session={next.session} />);
    expect(screen.getByTestId('budget-option-walk')).toHaveTextContent(
      '0 of 3 MP',
    );
  });

  it('hands an enemy activation to the opponent without exposing player commands', () => {
    const { onAction, onOpponent } = renderBoard(opponentMovement);
    for (const id of ['movement-lock-in-btn', 'compact-hold', 'compact-pass'])
      expect(screen.queryByTestId(id)).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Resolve Enemy Activation' }),
    );
    expect(onOpponent).toHaveBeenCalledTimes(1);
    expect(onAction).not.toHaveBeenCalled();
  });

  it('explains Evade and passes the activation with no declaration', () => {
    const session = adjacentPhysicalSession(playerPhysical);
    const state = session.currentState;
    const { onAction } = renderBoard(playerPhysical, {
      activeUnitId: playerId,
      session: {
        ...session,
        currentState: {
          ...state,
          sequencedTurns: true,
          units: {
            ...state.units,
            [playerId]: { ...state.units[playerId], isEvading: true },
          },
        },
      },
    });
    const status = screen.getByTestId('compact-status');
    expect(screen.getByTestId('compact-pass')).toHaveTextContent('Evading');
    fireEvent.click(status);
    const panel = screen.getByTestId('compact-panel');
    expect(panel).toHaveAttribute('data-battle-panel', 'roster');
    expect(
      within(panel).getByText(/Evading units cannot attack.*Pass/),
    ).toBeVisible();
    fireEvent.click(status);
    expect(panel).not.toHaveAttribute('data-battle-panel');
    expect(screen.queryByText(/No enemy is within reach/)).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Declare Physical Attack' }),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pass Activation' }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith({ kind: 'Pass', unitId: playerId });
  });

  it('concedes only after confirmation', () => {
    const { onAction } = renderBoard(playerMovement);
    openCampaign();
    fireEvent.click(screen.getByRole('button', { name: 'Concede Battle' }));
    const review = screen.getByRole('group', { name: 'Concede Battle?' });
    fireEvent.click(within(review).getByRole('button', { name: 'Cancel' }));
    expect(onAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Concede Battle' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Concede' }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith({ kind: 'Concede', side: 'player' });
  });

  it('finishes with AI only after confirmation', () => {
    const { onSimulate, onAction } = renderBoard(playerMovement);
    openCampaign();
    fireEvent.click(screen.getByRole('button', { name: 'Finish with AI' }));
    expect(onSimulate).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm Finish with AI' }),
    );
    expect(onSimulate).toHaveBeenCalledTimes(1);
    expect(onAction).not.toHaveBeenCalled();
  });

  it('disarms the pending campaign decision while a command is outstanding', () => {
    const { props, rerender, onSimulate } = renderBoard(playerMovement);
    openCampaign();
    fireEvent.click(screen.getByRole('button', { name: 'Finish with AI' }));
    expect(
      screen.getByRole('button', { name: 'Confirm Finish with AI' }),
    ).toBeEnabled();
    rerender(<SoloBattleBoard {...props} busy />);
    expect(
      screen.queryByRole('button', { name: 'Confirm Finish with AI' }),
    ).toBeNull();
    rerender(<SoloBattleBoard {...props} />);
    expect(
      screen.getByRole('button', { name: 'Finish with AI' }),
    ).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: 'Confirm Finish with AI' }),
    ).toBeNull();
    expect(onSimulate).not.toHaveBeenCalled();
  });

  it('disables every proposal while the parent is busy', () => {
    const { onAction, onSimulate } = renderBoard(playerMovement, {
      busy: true,
    });
    expect(screen.getByTestId('movement-lock-in-btn')).toBeDisabled();
    openCampaign();
    for (const name of [
      'Concede Battle',
      'Finish with AI',
      'Return to Campaign',
    ])
      expect(screen.getByRole('button', { name })).toBeDisabled();
    expect(screen.getByRole('region', { name: /Solo Battle/ })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    expect(onAction).not.toHaveBeenCalled();
    expect(onSimulate).not.toHaveBeenCalled();
  });

  it('shows no board when the log holds an order that is still sealed', () => {
    const base = playerWeapons.session;
    const last = base.events[base.events.length - 1];
    const sealed = {
      ...last,
      id: 'sealed-enemy-declaration',
      sequence: last.sequence + 1,
      type: GameEventType.AttackDeclared,
      turn: base.currentState.turn,
      phase: GamePhase.WeaponAttack,
      actorId: opponentId,
      payload: {
        attackerId: opponentId,
        targetId: playerId,
        weapons: ['secret-weapon'],
        toHitNumber: 7,
        modifiers: [],
      },
    };
    renderBoard(playerWeapons, {
      session: { ...base, events: [...base.events, sealed] },
    });
    expect(screen.getByText(/out of sync/)).toBeVisible();
    expect(screen.queryByTestId('desktop-battle')).toBeNull();
    expect(document.body).not.toHaveTextContent('TN 7');
  });

  it('finds a shot older than the eight most recent hits and names both units', () => {
    const base = playerWeapons.session;
    const last = base.events[base.events.length - 1];
    const turn = base.currentState.turn;
    const event = (offset: number, fields: object) => ({
      ...last,
      id: `feed-${offset}`,
      sequence: last.sequence + offset,
      turn,
      phase: GamePhase.WeaponAttack,
      ...fields,
    });
    const declared = event(1, {
      type: GameEventType.AttackDeclared,
      actorId: opponentId,
      payload: {
        attackerId: opponentId,
        targetId: playerId,
        weapons: ['enemy-medium-laser-1'],
        toHitNumber: 6,
        modifiers: [],
        weaponAttacks: [
          { weaponId: 'enemy-medium-laser-1', weaponName: 'Medium Laser' },
        ],
      } as unknown as IAttackDeclaredPayload,
    });
    const revealed = event(2, {
      type: GameEventType.AttacksRevealed,
      payload: { unitIds: [opponentId] },
    });
    const resolved = event(3, {
      type: GameEventType.AttackResolved,
      actorId: opponentId,
      payload: {
        attackerId: opponentId,
        targetId: playerId,
        weaponId: 'enemy-medium-laser-1',
        roll: 7,
        toHitNumber: 6,
        hit: true,
        damage: 5,
        location: 'right_torso',
        attackerArc: 'front',
      },
    });
    const damaged = event(4, {
      type: GameEventType.DamageApplied,
      payload: {
        unitId: playerId,
        location: 'right_torso',
        damage: 5,
        armorRemaining: 3,
        structureRemaining: 8,
        locationDestroyed: false,
      },
    });
    const later = Array.from({ length: 12 }, (_, i) =>
      event(5 + i, {
        type: GameEventType.DamageApplied,
        payload: damaged.payload,
      }),
    );
    const session = {
      ...base,
      events: [...base.events, declared, revealed, resolved, damaged, ...later],
    };
    renderBoard(playerWeapons, { session });
    fireEvent.click(screen.getByTestId('event-log-toggle'));
    const drawer = screen.getByRole('dialog', { name: 'Event Log' });
    const latest = within(drawer).getAllByTestId('event-row')[0];
    expect(latest).toHaveAttribute('data-unit-id', playerId);
    expect(latest.title).toContain(
      'took 5 damage to Right Torso (3 armor / 8 structure left)',
    );
    const search = within(drawer).getByLabelText('Search Event Log');
    fireEvent.change(search, { target: { value: 'Medium Laser hit' } });
    expect(
      within(drawer).getByTestId('event-log-search-count'),
    ).toHaveTextContent('1 of 1');
    const shot = drawer.querySelector<HTMLElement>('[data-event-id="feed-3"]')!;
    expect(shot).toHaveAttribute('data-unit-id', opponentId);
    expect(shot.title).toMatch(
      /Medium Laser hit .* \(rolled 7, needed 6\+\): 5 damage to Right Torso, front arc/,
    );
  });

  it('forecasts the to-hit number the server records', () => {
    renderBoard(playerWeapons);
    aim();
    fireEvent.click(screen.getByTestId('shot-details'));
    const [ppc] = playerWeapons.deployment.playerAdapted[0].weapons.filter(
      ({ name }) => name === 'PPC',
    );
    const declared = resolveCampaignAction(playerWeapons, {
      kind: 'Attack',
      attackerId: playerId,
      targetId: opponentId,
      weaponIds: [ppc.id],
    })
      .session.events.slice(playerWeapons.session.events.length)
      .find((event) => event.type === GameEventType.AttackDeclared)!
      .payload as IAttackDeclaredPayload;
    const recorded =
      declared.weaponAttacks?.find((attack) => attack.weaponId === ppc.id)
        ?.toHitNumber ?? declared.toHitNumber;
    expect(
      screen.getByRole('img', { name: `Roll needed ${recorded}+` }),
    ).toBeInTheDocument();
  });

  it('fires only the weapons left at the target, none out of range', () => {
    const { onAction } = renderBoard(playerWeapons);
    aim();
    // The small laser cannot reach across the deployment gap.
    expect(screen.getByTestId('weapon-pick-small-laser')).toHaveAccessibleName(
      /0 of 0 .*out of range/,
    );
    fireEvent.click(screen.getByTestId('weapon-less-ppc'));
    fireEvent.click(screen.getByTestId('weapon-less-ppc'));
    fireEvent.click(screen.getByTestId('volley-fire-button'));
    const [call] = onAction.mock.calls[0];
    expect(call).toMatchObject({ kind: 'Attack', attackerId: playerId });
    expect(call.weaponIds).toHaveLength(1);
  });

  it('withholds weapons that cannot bear on a target behind the attacker', () => {
    const { session } = playerWeapons;
    const units = session.currentState.units;
    const attacker = units[playerId];
    const away = ((attacker.facing + 3) % 6) as typeof attacker.facing;
    // Legs and torso both turned away: the torso's recorded facing decides
    // which arc torso and arm mounts cover.
    const turned = {
      ...session,
      currentState: {
        ...session.currentState,
        units: {
          ...units,
          [playerId]: { ...attacker, facing: away, secondaryFacing: away },
        },
      },
    };
    expect(
      calculateFiringArc(units[opponentId].position, attacker.position, away),
    ).toBe(FiringArc.Rear);
    // Catalog BattleMech weapons carry no represented mount arc, so the
    // engine lets them bear in every arc. A represented front mount must not.
    const [adapted] = playerWeapons.deployment.playerAdapted;
    const frontMounted = [
      {
        ...adapted,
        weapons: adapted.weapons.map((weapon) => ({
          ...weapon,
          mountingArc: FiringArc.Front,
          mountingArcs: [FiringArc.Front],
        })),
      },
    ];
    renderBoard(playerWeapons, {
      session: turned,
      playerAdapted: frontMounted,
    });
    fireEvent.click(screen.getByTestId('lock-facing'));
    expect(screen.getByTestId('volley-fire-button')).toBeDisabled();
    expect(document.querySelector('[data-testid^="weapon-pick-"]')).toBeNull();
  });

  it('previews physical damage from the attacker’s real tonnage', () => {
    const adapted = playerPhysical.deployment.playerAdapted[0];
    // Awesome AWS-8Q: 80 tons, so a kick is 80 / 5 = 16 and a punch
    // ceil(80 / 10) = 8 (TW p.145-146). The old 65-ton stand-in gave 13 / 7.
    expect(adapted.tonnage).toBe(80);
    const session = adjacentPhysicalSession(playerPhysical);
    renderBoard(playerPhysical, { session });
    fireEvent.click(screen.getByTestId(`physical-attack-target-${opponentId}`));
    const panel = screen.getByTestId('physical-attack-panel');
    for (const [name, damage] of [
      [/^Kick/, '16 dmg'],
      [/^Punch \((L|R)/, '8 dmg'],
    ] as const) {
      const rows = within(panel).getAllByRole('group', {
        name,
        hidden: true,
      });
      for (const row of rows) expect(row).toHaveTextContent(damage);
    }
  });

  it('opens a live battle at the top of its scrolling page without taking focus, then never moves on actions, re-renders or focused orders', () => {
    // Layout scrolls <main>, so a launch inherits the desk's scroll offset.
    const main = document.createElement('main');
    main.style.overflowY = 'auto';
    main.scrollTop = 900;
    const host = document.createElement('div');
    main.append(host);
    document.body.append(main);
    const departure = document.createElement('button');
    document.body.append(departure);
    departure.focus();
    const props = {
      session: playerMovement.session,
      playerAdapted: playerMovement.deployment.playerAdapted,
      activeUnitId: campaignActivation(playerMovement.session),
      busy: false,
      onAction: jest.fn(),
      onOpponent: jest.fn(),
      onSimulate: jest.fn(),
    };
    const view = render(<SoloBattleBoard {...props} />, { container: host });
    expect(main.scrollTop).toBe(0);
    expect(departure).toHaveFocus();

    // The player scrolls to the orders and works them; the server answers.
    main.scrollTop = 400;
    const pass = screen.getByTestId('movement-lock-in-btn');
    pass.focus();
    fireEvent.click(pass);
    view.rerender(<SoloBattleBoard {...props} busy />);
    const later = {
      ...props.session,
      events: [...props.session.events, props.session.events[0]],
    };
    view.rerender(<SoloBattleBoard {...props} session={later} />);
    expect(main.scrollTop).toBe(400);
    expect(screen.getByTestId('movement-lock-in-btn')).toHaveFocus();
    view.unmount();
    main.remove();
    departure.remove();
  });
});
