/**
 * The solo battle board only proposes campaign actions. Sessions come from
 * the real campaign command path so every phase and activation is one the
 * server can produce.
 * @spec openspec/specs/game-engine-orchestration/spec.md
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { IGameSession } from '@/types/gameplay';
import type { IAttackDeclaredPayload } from '@/types/gameplay/GameSessionAttackEvents';

import {
  open,
  opponentId,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import {
  resolveCampaignAction,
  type ICampaignBattle,
} from '@/lib/campaign/battle/campaignBattle';
import {
  FiringArc,
  GameEventType,
  GamePhase,
  GameStatus,
  MovementType,
} from '@/types/gameplay';
import { calculateFiringArc } from '@/utils/gameplay/firingArc';
import { hexDistance } from '@/utils/gameplay/hexMath';

import { SoloBattleBoard } from '../SoloBattleBoard';
import { unitNames } from '../soloBattleBoard.model';

type Stop = (battle: ICampaignBattle) => boolean;

/** Accepted Pass/AdvancePhase commands only, until `stop` holds. */
function drive(battle: ICampaignBattle, stop: Stop): ICampaignBattle {
  for (let step = 0; step < 80; step += 1) {
    if (stop(battle)) return battle;
    const active = campaignActivation(battle.session);
    battle = resolveCampaignAction(
      battle,
      active ? { kind: 'Pass', unitId: active } : { kind: 'AdvancePhase' },
    );
  }
  throw new Error('The battle never reached the requested activation');
}

const activation =
  (phase: GamePhase, unitId: string): Stop =>
  ({ session }) =>
    session.currentState.phase === phase &&
    campaignActivation(session) === unitId;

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
  const position = { q: enemy.position.q, r: enemy.position.r - 1 };
  return {
    ...session,
    currentState: {
      ...session.currentState,
      units: {
        ...units,
        [playerId]: { ...units[playerId], position, facing: 3 },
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
  initial = open({ damaged: false, mapRadius: 9 });
  playerMovement = drive(initial, activation(GamePhase.Movement, playerId));
  opponentMovement = drive(initial, activation(GamePhase.Movement, opponentId));
  playerWeapons = drive(initial, activation(GamePhase.WeaponAttack, playerId));
  playerPhysical = drive(
    initial,
    activation(GamePhase.PhysicalAttack, playerId),
  );
});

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

  it('does not count a mirrored internal location as additional structure in the inspector', () => {
    const { session } = initial;
    const { currentState } = session;
    const player = {
      ...currentState.units[playerId],
      structure: { left_torso: 5, left_torso_rear: 5, head: 3 },
      armor: { left_torso: 7, left_torso_rear: 4, head: 2 },
    };
    renderBoard(initial, {
      session: {
        ...session,
        units: session.units.map((unit) => ({
          ...unit,
          structureByLocation: { left_torso: 10, head: 3 },
        })),
        currentState: {
          ...currentState,
          units: { ...currentState.units, [playerId]: player },
        },
      },
    });
    expect(screen.getByText('Structure').nextElementSibling).toHaveTextContent(
      /^8$/,
    );
    expect(screen.getByText('Armor').nextElementSibling).toHaveTextContent(
      /^13$/,
    );
  });

  it('offers only Advance Phase when no unit is waiting at the opening', () => {
    expect(campaignActivation(initial.session)).toBeNull();
    const { onAction, onOpponent } = renderBoard(initial);
    expect(screen.getByTestId('map-projection-layer')).toHaveAttribute(
      'data-projection-mode',
      'tabletop',
    );
    expect(screen.getByTestId('tabletop-labels')).toBeInTheDocument();
    expect(screen.getByText('No activation pending')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Pass Activation' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Advance Phase' }));
    expect(onAction).toHaveBeenCalledWith({ kind: 'AdvancePhase' });
    expect(onOpponent).not.toHaveBeenCalled();
  });

  it('proposes a keyboard-chosen legal move with the chosen mode and facing', () => {
    const { onAction } = renderBoard(playerMovement);
    expect(screen.getByText(/Your activation/)).toHaveTextContent('Leader');
    expect(screen.getByRole('button', { name: 'Move Unit' })).toBeDisabled();

    fireEvent.click(screen.getByRole('radio', { name: /^Run/ }));
    const destination = screen.getByRole('combobox', { name: 'Destination' });
    const options = within(destination).getAllByRole('option');
    // A placeholder plus at least one reachable hex.
    expect(options.length).toBeGreaterThan(1);
    // The farthest hex the server accepts with a final facing of SE.
    const chosen = (options.slice(1) as HTMLOptionElement[]).findLast(
      (option) => {
        const [q, r] = option.value.split(',').map(Number);
        try {
          resolveCampaignAction(playerMovement, {
            kind: 'Move',
            unitId: playerId,
            to: { q, r },
            facing: 2,
            movementType: MovementType.Run,
          });
          return true;
        } catch {
          return false;
        }
      },
    )!;
    fireEvent.change(destination, { target: { value: chosen.value } });
    fireEvent.click(screen.getByRole('button', { name: 'SE' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move Unit' }));

    const [q, r] = chosen.value.split(',').map(Number);
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith({
      kind: 'Move',
      unitId: playerId,
      to: { q, r },
      facing: 2,
      movementType: MovementType.Run,
    });
  });

  it('prices the chosen final facing as the server charges it before Move Unit', () => {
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

    fireEvent.click(screen.getByRole('radio', { name: /^Walk/ }));
    const destination = screen.getByRole('combobox', { name: 'Destination' });
    fireEvent.change(destination, { target: { value: `${to.q},${to.r}` } });
    // The generic offer still names the path price.
    expect(
      within(destination).getByRole('option', {
        name: `Hex ${to.q}, ${to.r} · 1 MP · +1 heat`,
      }),
    ).toBeInTheDocument();
    const move = screen.getByRole('button', { name: 'Move Unit' });

    fireEvent.click(screen.getByRole('button', { name: 'SE' }));
    expect(screen.getByText(/along path/)).toHaveTextContent(
      '1 hex along path · 3 of 3 MP with final facing SE',
    );
    expect(move).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'S' }));
    expect(screen.getByText(/along path/)).toHaveTextContent(
      '1 hex along path · 4 of 3 MP with final facing S',
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'With final facing S this order costs 4 MP, more than Walk allows. Choose another facing or a closer hex.',
    );
    expect(move).toBeDisabled();
    fireEvent.click(move);
    expect(onAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'N' }));
    expect(screen.getByText(/along path/)).toHaveTextContent(
      '1 hex along path · 1 of 3 MP with final facing N',
    );
    fireEvent.click(move);
    expect(onAction).toHaveBeenCalledWith(order(0));
  });

  it('proposes Pass for the active unit again after the server keeps the same activation', () => {
    const view = renderBoard(playerMovement);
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
    const destination = screen.getByRole('combobox', { name: 'Destination' });
    const option = within(destination).getAllByRole('option')[1];
    fireEvent.change(destination, {
      target: { value: (option as HTMLOptionElement).value },
    });
    expect(screen.getByRole('button', { name: 'Move Unit' })).toBeEnabled();
    const later = {
      ...playerMovement.session,
      events: [
        ...playerMovement.session.events,
        playerMovement.session.events[0],
      ],
    };
    view.rerender(<SoloBattleBoard {...view.props} session={later} />);
    expect(screen.getByRole('combobox', { name: 'Destination' })).toHaveValue(
      '',
    );
    expect(screen.getByRole('button', { name: 'Move Unit' })).toBeDisabled();
  });

  it('hands an enemy activation to the opponent without exposing player commands', () => {
    const { onAction, onOpponent } = renderBoard(opponentMovement);
    expect(screen.getByText(/Enemy activation/)).toHaveTextContent('Defender');
    expect(
      screen.queryByRole('button', { name: 'Move Unit' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Pass Activation' }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Resolve Enemy Activation' }),
    );
    expect(onOpponent).toHaveBeenCalledTimes(1);
    expect(onAction).not.toHaveBeenCalled();
  });

  it('explains when sealed enemy choices become visible', () => {
    renderBoard(opponentMovement);
    const guidance = screen.getByText(/enemy commander decides/);
    expect(guidance).toHaveTextContent(
      'Moves and physical attacks stay sealed until their phase ends; weapon attacks stay sealed until all attacks are revealed.',
    );
    expect(guidance).not.toHaveTextContent(/once the server accepts/);
  });

  it('fires only the weapons the player aimed at the chosen target', () => {
    const { onAction } = renderBoard(playerWeapons);
    const fire = screen.getByRole('button', { name: 'Fire Weapons' });
    expect(fire).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: /Defender/ }));

    const weapons = screen
      .getAllByRole('checkbox')
      .filter((box) => !(box as HTMLInputElement).disabled);
    const units = playerWeapons.session.currentState.units;
    const distance = hexDistance(
      units[playerId].position,
      units[opponentId].position,
    );
    // The long-range PPCs reach across the deployment gap.
    expect(distance).toBeGreaterThan(3);
    expect(weapons.length).toBeGreaterThan(0);
    // Aiming preselects every weapon that can reach.
    expect(weapons.every((box) => (box as HTMLInputElement).checked)).toBe(
      true,
    );
    expect(fire).toBeEnabled();
    for (const box of weapons) {
      if ((box as HTMLInputElement).checked) fireEvent.click(box);
    }
    expect(fire).toBeDisabled();
    fireEvent.click(weapons[0]);
    fireEvent.click(fire);
    const call = onAction.mock.calls[0][0];
    expect(call).toMatchObject({
      kind: 'Attack',
      attackerId: playerId,
      targetId: opponentId,
    });
    expect(call.weaponIds).toHaveLength(1);
  });

  it('lists weapons out of range as unavailable with the reason', () => {
    renderBoard(playerWeapons);
    fireEvent.click(screen.getByRole('radio', { name: /Defender/ }));
    const adapted = playerWeapons.deployment.playerAdapted[0];
    const units = playerWeapons.session.currentState.units;
    const distance = hexDistance(
      units[playerId].position,
      units[opponentId].position,
    );
    const outOfRange = adapted.weapons.filter(
      (weapon) => distance > (weapon.extremeRange ?? weapon.longRange),
    );
    // The small laser cannot reach across the deployment gap.
    expect(outOfRange.length).toBeGreaterThan(0);
    for (const weapon of outOfRange) {
      const box = screen.getAllByRole('checkbox', {
        name: new RegExp(weapon.name),
      })[0];
      expect(box).toBeDisabled();
    }
    expect(screen.getAllByText('Out of range')).toHaveLength(outOfRange.length);
  });

  it('declares a legal physical attack chosen by the player', () => {
    const session = adjacentPhysicalSession(playerPhysical);
    const { onAction } = renderBoard(playerPhysical, { session });
    const declare = screen.getByRole('button', {
      name: 'Declare Physical Attack',
    });
    expect(declare).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: /Defender/ }));
    const attack = within(
      screen.getByRole('radiogroup', { name: 'Physical Attack' }),
    ).getAllByRole('radio')[0];
    fireEvent.click(attack);
    fireEvent.click(declare);
    const call = onAction.mock.calls[0][0];
    expect(call).toMatchObject({
      kind: 'Physical',
      attackerId: playerId,
      targetId: opponentId,
    });
    expect(typeof call.attackType).toBe('string');
  });

  it('concedes only after confirmation', () => {
    const { onAction } = renderBoard(playerMovement);
    fireEvent.click(screen.getByRole('button', { name: 'Concede Battle' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onAction).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Concede Battle' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Concede' }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith({ kind: 'Concede', side: 'player' });
  });

  it('finishes with AI only after confirmation', () => {
    const { onSimulate, onAction } = renderBoard(playerMovement);
    fireEvent.click(screen.getByRole('button', { name: 'Finish with AI' }));
    expect(onSimulate).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm Finish with AI' }),
    );
    expect(onSimulate).toHaveBeenCalledTimes(1);
    expect(onAction).not.toHaveBeenCalled();
  });

  it('disables every proposal while the parent is busy', () => {
    const { onAction, onSimulate } = renderBoard(playerMovement, {
      busy: true,
    });
    for (const name of [
      'Pass Activation',
      'Move Unit',
      'Concede Battle',
      'Finish with AI',
    ]) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    expect(screen.getByRole('region', { name: /Solo Battle/ })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    expect(onAction).not.toHaveBeenCalled();
    expect(onSimulate).not.toHaveBeenCalled();
  });

  it('shows recent combat but withholds unrevealed enemy declarations', () => {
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
    const session = { ...base, events: [...base.events, sealed] };
    renderBoard(playerWeapons, { session });
    const feed = screen.getByRole('region', { name: 'Recent Combat' });
    expect(within(feed).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(feed).not.toHaveTextContent('TN 7');
  });

  it('reads recent combat as plain sentences with public names and locations', () => {
    const base = playerWeapons.session;
    const last = base.events[base.events.length - 1];
    const turn = base.currentState.turn;
    const names = unitNames(base);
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
    const session = {
      ...base,
      events: [...base.events, declared, revealed, resolved, damaged],
    };
    renderBoard(playerWeapons, { session });
    const items = within(
      screen.getByRole('region', { name: 'Recent Combat' }),
    ).getAllByRole('listitem');
    const text = items.map((item) => item.textContent);
    expect(text).toContain(
      `T${turn} ${names[playerId]} took 5 damage to Right Torso (3 armor / 8 structure remaining)`,
    );
    expect(text).toContain(
      `T${turn} ${names[opponentId]}: Medium Laser hit ${names[playerId]} (7 vs 6): 5 damage to Right Torso, front arc`,
    );
  });

  it('forecasts the to-hit number the server records for each weapon', () => {
    renderBoard(playerWeapons);
    fireEvent.click(screen.getByRole('radio', { name: /Defender/ }));
    const ready = screen
      .getAllByRole('checkbox')
      .filter((box) => !(box as HTMLInputElement).disabled);
    expect(ready.length).toBeGreaterThan(0);
    const adapted = playerWeapons.deployment.playerAdapted[0];
    for (const box of ready) {
      const weapon = adapted.weapons.find((candidate) =>
        (
          box.getAttribute('aria-label') ?? box.closest('label')!.textContent!
        ).startsWith(candidate.name),
      )!;
      const accepted = resolveCampaignAction(playerWeapons, {
        kind: 'Attack',
        attackerId: playerId,
        targetId: opponentId,
        weaponIds: [weapon.id],
      });
      const declared = accepted.session.events
        .slice(playerWeapons.session.events.length)
        .find((event) => event.type === GameEventType.AttackDeclared)!
        .payload as IAttackDeclaredPayload;
      const recorded =
        declared.weaponAttacks?.find((attack) => attack.weaponId === weapon.id)
          ?.toHitNumber ?? declared.toHitNumber;
      expect(box.closest('label')).toHaveTextContent(`TN ${recorded}`);
    }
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
    fireEvent.click(screen.getByRole('radio', { name: /Defender/ }));
    for (const box of screen.getAllByRole('checkbox')) {
      expect(box).toBeDisabled();
      expect(box).not.toBeChecked();
    }
    expect(screen.getAllByText(/arc/i).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Fire Weapons' })).toBeDisabled();
  });

  it('previews physical damage from the attacker’s real tonnage', () => {
    const adapted = playerPhysical.deployment.playerAdapted[0];
    // Awesome AWS-8Q: 80 tons, so a kick is 80 / 5 = 16 and a punch
    // ceil(80 / 10) = 8 (TW p.145-146). The old 65-ton stand-in gave 13 / 7.
    expect(adapted.tonnage).toBe(80);
    const session = adjacentPhysicalSession(playerPhysical);
    renderBoard(playerPhysical, { session });
    fireEvent.click(screen.getByRole('radio', { name: /Defender/ }));
    const group = screen.getByRole('radiogroup', { name: 'Physical Attack' });
    const kicks = within(group).getAllByRole('radio', { name: /^Kick/ });
    const punches = within(group).getAllByRole('radio', { name: /^Punch/ });
    expect(kicks.length).toBeGreaterThan(0);
    expect(punches.length).toBeGreaterThan(0);
    for (const kick of kicks)
      expect(kick.closest('label')).toHaveTextContent('16 dmg');
    for (const punch of punches)
      expect(punch.closest('label')).toHaveTextContent('8 dmg');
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
    const pass = screen.getByRole('button', { name: 'Pass Activation' });
    pass.focus();
    fireEvent.click(pass);
    view.rerender(<SoloBattleBoard {...props} busy />);
    const later = {
      ...props.session,
      events: [...props.session.events, props.session.events[0]],
    };
    view.rerender(<SoloBattleBoard {...props} session={later} />);
    expect(main.scrollTop).toBe(400);
    expect(
      screen.getByRole('button', { name: 'Pass Activation' }),
    ).toHaveFocus();
    view.unmount();
    main.remove();
    departure.remove();
  });

  it('lets the player inspect any unit from the keyboard', () => {
    renderBoard(playerMovement);
    // The stock opponent is named by its design, its pilot telling copies apart.
    fireEvent.click(
      screen.getByRole('button', { name: 'Inspect Locust LCT-1V (Defender)' }),
    );
    expect(
      screen.getByRole('heading', { name: 'Locust LCT-1V (Defender)' }),
    ).toBeInTheDocument();
  });
});
