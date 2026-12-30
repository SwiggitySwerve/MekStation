/**
 * A solo campaign battle from before units took turns phase by phase (no
 * `sequencedTurns`), opened and played on the current battle screen.
 *
 * `fixtures/campaign-2026-12-14.saved` was played and saved by the campaign
 * code of 14 December 2026. The log only grows, so each moment is the battle as
 * it was stored then.
 */
import '@testing-library/jest-dom';
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React, { useState } from 'react';

import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';

import { SoloBattleBoard } from '@/components/gameplay/soloBattle/SoloBattleBoard';
import { readCatalogUnit } from '@/engine/__tests__/catalogBattle';
import {
  open as openFixture,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import {
  playCampaignBattle,
  stepCampaignAutomation,
} from '@/lib/campaign/battle/campaignAutomation';
import {
  recoverCampaignBattle,
  resolveCampaignAction,
  type ICampaignBattle,
} from '@/lib/campaign/battle/campaignBattle';
import {
  saveCampaignBattle,
  type ICampaignBattleSave,
} from '@/lib/campaign/battle/campaignBattleRecord';
import { soloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import { GamePhase, GameSide, GameStatus } from '@/types/gameplay';
import { hexDistance, hexesInRange } from '@/utils/gameplay/hexMath';
import { customVictoryToken } from '@/utils/gameplay/objectives/customCondition';

import {
  reduceMotion,
  resize,
  servePublicFolder,
} from './oldHostedMatch.test-helpers';

const saved = JSON.parse(
  readFileSync(join(__dirname, 'fixtures/campaign-2026-12-14.saved'), 'utf8'),
) as Omit<ICampaignBattleSave, 'digest'> & {
  readonly moments: Readonly<
    Record<string, { events: number; commands: number; digest: string }>
  >;
};
const awesome = readCatalogUnit(
  'battlemechs/2-star-league/standard/Awesome AWS-8Q',
) as { id: string };
const AWESOME = 'player-1-awesome-aws-8q';
const LOCUST = 'player-2-locust-lct-1v';
const ENEMY = 'opponent-1-awesome-aws-8q';

/** The stored battle, with its own digest checked. */
const recover = (moment: string): ICampaignBattle => {
  const at = saved.moments[moment];
  return recoverCampaignBattle({
    deployment: saved.deployment,
    events: saved.events.slice(0, at.events),
    commands: saved.commands.slice(0, at.commands),
    digest: at.digest,
  });
};

let battle: ICampaignBattle;
let given: CampaignAction[] = [];
const state = () => battle.session.currentState;

/** The server's part of the campaign page. */
function Campaign() {
  const [, redraw] = useState(0);
  const take = (next: ICampaignBattle) => {
    battle = next;
    redraw((n) => n + 1);
  };
  const view = soloPlayerView(battle);
  return (
    <SoloBattleBoard
      session={view.session}
      playerAdapted={view.playerAdapted}
      activeUnitId={view.activeUnitId}
      busy={false}
      onAction={(action) => {
        given.push(action);
        take(resolveCampaignAction(battle, action, GameSide.Player));
      }}
      onOpponent={() => take(stepCampaignAutomation(battle))}
      onSimulate={() => take(playCampaignBattle(battle))}
    />
  );
}

const settle = (ms = 30) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
const find = (selector: string) =>
  document.querySelector<HTMLButtonElement>(selector);
const byId = (id: string) => find(`[data-testid="${id}"]`);
async function click(selector: string) {
  await waitFor(() => {
    const control = find(selector);
    if (!control) throw new Error(`${selector} is not on the screen`);
    if (control.disabled) throw new Error(`${selector} is disabled`);
  });
  fireEvent.click(find(selector)!);
  await settle();
}
const clickId = (id: string) => click(`[data-testid="${id}"]`);

async function open(moment: string | ICampaignBattle) {
  battle = typeof moment === 'string' ? recover(moment) : moment;
  expect(state().sequencedTurns).toBeFalsy();
  given = [];
  render(<Campaign />);
  await settle(100);
}

const HOLD = '[data-testid="compact-hold"] button';
const PASS = '[data-testid="compact-pass"] button';
const NEXT = 'sp-advance-phase-button';
const TARGET = '[data-testid="compact-targets"] button:not([disabled])';
const MELEE =
  '[data-testid^="physical-attack-preview-toggle-"]:not([disabled])';
const MELEE_TARGET = 'button[data-testid^="physical-attack-target-"]';

async function openDetails() {
  await clickId('compact-menu');
  await click('button[aria-label="Campaign"]');
}
const pressNamed = async (name: string) => {
  const button = [
    ...document.querySelectorAll<HTMLButtonElement>('button'),
  ].find(
    (each) => (each.getAttribute('aria-label') ?? each.textContent) === name,
  );
  if (!button || button.disabled) throw new Error(`No button ${name}`);
  fireEvent.click(button);
  await settle();
};

const layout = [window.innerWidth, window.innerHeight] as const;
beforeAll(servePublicFolder);
beforeEach(() => {
  reduceMotion();
  resize(1280, 900);
  // These tests press each step themselves.
  useTacticalSettingsStore.getState().setAutomaticSteps(false);
});
afterEach(() => {
  cleanup();
  useAnimationQueue.getState().reset();
  useTacticalSettingsStore.getState().resetToDefaults();
  resize(...layout);
});

describe('a campaign battle of 14 December on the current screen', () => {
  it.each(Object.keys(saved.moments))('opens at %s', async (moment) => {
    await open(moment);
    expect(byId('desktop-battle')).toBeInTheDocument();
    // Opening it changes nothing in the record.
    expect(saveCampaignBattle(battle).digest).toBe(
      saved.moments[moment].digest,
    );
  });

  it.each(['walk', 'run'])('orders a %s', async (mode) => {
    await open('3-movement');
    expect(campaignActivation(battle.session)).toBe(AWESOME);
    const { q, r } = state().units[AWESOME].position;
    await click(`[data-testid^="budget-option-${mode}"]`);
    await clickId(`hex-${q}-${r - 1}`);
    await clickId('movement-lock-in-btn');
    expect(given).toEqual([
      expect.objectContaining({ kind: 'Move', movementType: mode }),
    ]);
    expect(state().units[AWESOME].position).toEqual({ q, r: r - 1 });
  });

  it('steps backward and picks the facing', async () => {
    await open('3-movement');
    const { position, facing } = state().units[AWESOME];
    await click('[data-testid^="budget-option-walk"]');
    await clickId('step-backward');
    await click('[aria-label="Turn left"]');
    await clickId('movement-lock-in-btn');
    const after = state().units[AWESOME];
    expect(after.position).not.toEqual(position);
    expect(after.facing).toBe((facing + 5) % 6);
  });

  it('holds position', async () => {
    await open('3-movement');
    await click(HOLD);
    expect(given).toHaveLength(1);
    expect(campaignActivation(battle.session)).not.toBe(AWESOME);
  });

  it('fires chosen weapons at one enemy', async () => {
    await open('3-weapon_attack');
    await clickId('lock-facing');
    if (byId('target-list-toggle')) await clickId('target-list-toggle');
    await click(TARGET);
    await clickId('volley-fire-button');
    expect(given.at(-1)).toMatchObject({ kind: 'Attack', attackerId: AWESOME });
    expect(campaignActivation(battle.session)).not.toBe(AWESOME);
  });

  it('turns the torso and fires', async () => {
    await open('3-weapon_attack');
    await click('[data-testid^="twist-option-"]:not([aria-pressed="true"])');
    await clickId('lock-facing');
    if (byId('target-list-toggle')) await clickId('target-list-toggle');
    await click(TARGET);
    await clickId('volley-fire-button');
    expect(given.at(-1)).toMatchObject({
      kind: 'Attack',
      secondaryFacing: expect.any(Number),
    });
  });

  it('holds fire', async () => {
    await open('3-weapon_attack');
    await clickId('volley-hold-fire-button');
    expect(given).toEqual([{ kind: 'Pass', unitId: AWESOME }]);
  });

  it('attacks hand to hand with each limb, or passes', async () => {
    // The light 'Mech runs up to the enemy, and everybody holds fire.
    let close = recover('3-movement');
    for (const { action } of saved.commands.slice(37, 39))
      close = resolveCampaignAction(close, action);
    const to = close.session.currentState.units[ENEMY].position;
    const beside = [
      [0, 1],
      [1, 0],
      [1, -1],
      [0, -1],
      [-1, 0],
      [-1, 1],
    ].flatMap(([q, r], side) =>
      [0, 1, 2, 3, 4, 5].map((facing) => ({ q, r, side, facing })),
    );
    const moved = beside.flatMap(({ q, r, facing }) => {
      try {
        return [
          resolveCampaignAction(close, {
            kind: 'Move',
            unitId: LOCUST,
            to: { q: to.q + q, r: to.r + r },
            facing,
            movementType: 'run' as never,
          }),
        ];
      } catch {
        return [];
      }
    });
    const reached: ICampaignBattle[] = moved.map((start) => {
      let next = start;
      while (
        next.session.currentState.phase !== GamePhase.PhysicalAttack ||
        campaignActivation(next.session) !== LOCUST
      ) {
        const unitId = campaignActivation(next.session);
        next = resolveCampaignAction(
          next,
          unitId ? { kind: 'Pass', unitId } : { kind: 'AdvancePhase' },
        );
      }
      return next;
    });
    expect(reached.length).toBeGreaterThan(0);
    let offered: string[] = [];
    for (const start of reached) {
      await open(start);
      if (byId('compact-orders')) await clickId('compact-orders');
      if (find(MELEE_TARGET)) await click(MELEE_TARGET);
      offered = [...document.querySelectorAll(MELEE)].map(
        (each) => each.getAttribute('data-testid')!,
      );
      if (offered.length > 0) {
        battle = start;
        cleanup();
        break;
      }
      cleanup();
    }
    expect(offered.length).toBeGreaterThan(1);
    const start = battle;
    for (const order of offered) {
      await open(start);
      await clickId('compact-orders');
      await click(MELEE_TARGET);
      await clickId(order);
      expect(given).toEqual([]);
      await clickId('physical-forecast-confirm-button');
      expect(given).toEqual([
        expect.objectContaining({ kind: 'Physical', attackerId: LOCUST }),
      ]);
      cleanup();
    }
    await open(start);
    await click(PASS);
    expect(given).toEqual([{ kind: 'Pass', unitId: LOCUST }]);
  });

  it('lets the enemy act and advances the phase', async () => {
    await open('2-movement');
    const enemy = campaignActivation(battle.session)!;
    expect(state().units[enemy].side).toBe(GameSide.Opponent);
    await clickId(NEXT);
    expect(given).toEqual([]);
    expect(campaignActivation(battle.session)).not.toBe(enemy);
    cleanup();
    await open('2-heat');
    await clickId(NEXT);
    expect(given).toEqual([{ kind: 'AdvancePhase' }]);
    expect(state().phase).toBe(GamePhase.End);
  });

  it.each([
    ['Concede Battle', 'Confirm Concede'],
    ['Finish with AI', 'Confirm Finish with AI'],
  ])('ends the battle with %s', async (name, confirm) => {
    await open('3-movement');
    await openDetails();
    await pressNamed(name);
    await pressNamed(confirm);
    expect(state().status).toBe(GameStatus.Completed);
  });
});

/** Orders of units the stored battle does not have, under the same old rules. */
describe('other units in a campaign battle without turns', () => {
  const unit = (file: string) => readCatalogUnit(file) as { id: string };
  const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';
  const start = (options: Parameters<typeof openFixture>[0]) =>
    openFixture({
      damaged: false,
      mapRadius: 5,
      sequencedTurns: false,
      ...options,
    });
  /** Everybody holds until this unit acts in this phase. */
  const until = (
    from: ICampaignBattle,
    phase: GamePhase,
    unitId: string,
    moves: (
      battle: ICampaignBattle,
      active: string,
    ) => ICampaignBattle | null = () => null,
  ) => {
    let next = from;
    for (let step = 0; step < 80; step += 1) {
      const active = campaignActivation(next.session);
      if (active === unitId && next.session.currentState.phase === phase)
        return next;
      next =
        (active ? moves(next, active) : null) ??
        resolveCampaignAction(
          next,
          active ? { kind: 'Pass', unitId: active } : { kind: 'AdvancePhase' },
        );
    }
    throw new Error(`${unitId} never acts in ${phase}`);
  };

  it('jumps', async () => {
    await open(
      until(
        start({
          playerDesign: unit(
            'battlemechs/1-age-of-war/standard/Shadow Hawk SHD-2H',
          ),
        }),
        GamePhase.Movement,
        playerId,
      ),
    );
    const { q, r } = state().units[playerId].position;
    await click('[data-testid^="budget-option-jump"]');
    await clickId(`hex-${q}-${r - 2}`);
    await clickId('movement-lock-in-btn');
    expect(given).toEqual([
      expect.objectContaining({ kind: 'Move', movementType: 'jump' }),
    ]);
    expect(state().units[playerId].position).toEqual({ q, r: r - 2 });
  });

  // The old board had no control for these.
  it('aims with a targeting computer and picks a rate of fire', async () => {
    await open(
      until(
        start({
          playerDesign: unit('battlemechs/6-dark-age/standard/Mad Cat W'),
          playerGear: { targetingComputerEquipment: true },
        }),
        GamePhase.WeaponAttack,
        playerId,
      ),
    );
    if (byId('lock-facing')) await clickId('lock-facing');
    if (byId('target-list-toggle')) await clickId('target-list-toggle');
    await click(TARGET);
    const ultra = '[data-testid^="weapon-pick-"][data-weapon-id*="ultra-ac"]';
    await click(ultra);
    const weaponId = find(ultra)!.dataset.weaponId!;
    fireEvent.change(byId('aim-at')!, { target: { value: 'left_leg' } });
    await settle();
    await clickId(`weapon-mode-${weaponId}`);
    await clickId('volley-fire-button');
    expect(given).toEqual([
      expect.objectContaining({
        kind: 'Attack',
        aimedLocation: 'left_leg',
        modesByWeaponId: expect.objectContaining({ [weaponId]: 'Burst2' }),
      }),
    ]);
    expect(campaignActivation(battle.session)).not.toBe(playerId);
  });

  // The old board had no control for this.
  it('stands up and walks', async () => {
    const standing = until(start({}), GamePhase.Movement, playerId);
    const { currentState } = standing.session;
    const session = {
      ...standing.session,
      currentState: {
        ...currentState,
        units: {
          ...currentState.units,
          [playerId]: { ...currentState.units[playerId], prone: true },
        },
      },
    };
    const onAction = jest.fn();
    render(
      <SoloBattleBoard
        {...soloPlayerView(standing)}
        session={session}
        busy={false}
        onAction={onAction}
        onOpponent={jest.fn()}
        onSimulate={jest.fn()}
      />,
    );
    await settle(100);
    await clickId('posture-action-STAND_UP');
    await click('[data-testid^="budget-option-walk"]');
    await clickId('movement-lock-in-btn');
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'Move', unitId: playerId }),
    );
  });

  const fighter = () =>
    until(
      start({ playerDesign: unit('aerospace/Sparrowhawk SPR-H5') }),
      GamePhase.Movement,
      playerId,
    );

  it('flies', async () => {
    await open(fighter());
    await pressNamed('Fly');
    expect(given).toEqual([
      expect.objectContaining({ kind: 'Fly', unitId: playerId }),
    ]);
    expect(campaignActivation(battle.session)).not.toBe(playerId);
  });

  it('takes off', async () => {
    const flying = fighter();
    const { units } = flying.session.currentState;
    const { combatState } = units[playerId];
    if (combatState?.kind !== 'aero') throw new Error('No fighter');
    const onAction = jest.fn();
    render(
      <SoloBattleBoard
        {...soloPlayerView(flying)}
        session={{
          ...flying.session,
          currentState: {
            ...flying.session.currentState,
            units: {
              ...units,
              [playerId]: {
                ...units[playerId],
                combatState: {
                  kind: 'aero',
                  state: {
                    ...combatState.state,
                    altitude: 0,
                    airborneState: 'grounded',
                  },
                },
              },
            },
          },
        }}
        busy={false}
        onAction={onAction}
        onOpponent={jest.fn()}
        onSimulate={jest.fn()}
      />,
    );
    await settle(100);
    await pressNamed('Vertical Take-Off');
    await pressNamed('Vertical Take-Off');
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'Fly', unitId: playerId }),
    );
  });

  /** The squad jumps into the enemy's hex as soon as it can reach it. */
  const meet =
    (squad: string, target: string) =>
    (from: ICampaignBattle, active: string) => {
      const { phase, units } = from.session.currentState;
      if (phase !== GamePhase.Movement) return null;
      const to = units[active === squad ? target : squad].position;
      const mover = units[active];
      const goals = hexesInRange(mover.position, 8)
        .filter((hex) => active === squad || hexDistance(hex, to) > 0)
        .sort((a, b) => hexDistance(a, to) - hexDistance(b, to));
      for (const hex of goals.slice(0, 60))
        for (const movementType of ['jump', 'run', 'walk'])
          try {
            return resolveCampaignAction(from, {
              kind: 'Move',
              unitId: active,
              to: hex,
              facing: mover.facing,
              movementType: movementType as never,
            });
          } catch {
            // Not a legal move; the next one may be.
          }
      return null;
    };
  /** The first weapon turn in which the squad stands in its target's hex. */
  const together = (from: ICampaignBattle, squad: string, target: string) => {
    let next = from;
    for (let turn = 0; turn < 8; turn += 1) {
      next = until(next, GamePhase.WeaponAttack, squad, meet(squad, target));
      const { units } = next.session.currentState;
      if (hexDistance(units[squad].position, units[target].position) === 0)
        return next;
      next = resolveCampaignAction(next, { kind: 'Pass', unitId: squad });
    }
    throw new Error('They never meet');
  };

  it.each([
    ['Swarm Attack', 'swarm'],
    ['Leg Attack', 'leg-attack'],
  ])('orders a squad to make a %s', async (name, attackType) => {
    await open(
      together(
        start({ playerDesign: unit(SQUAD), opponentDesign: awesome }),
        playerId,
        `opponent-1-${awesome.id}`,
      ),
    );
    const button = [...document.querySelectorAll('button')].find((each) =>
      (each.getAttribute('aria-label') ?? each.textContent)?.startsWith(name),
    );
    expect(button).toBeEnabled();
    fireEvent.click(button!);
    await settle();
    expect(given).toEqual([
      expect.objectContaining({ kind: 'Physical', attackType }),
    ]);
  });

  it('shakes off a swarm', async () => {
    const squadDesign = unit(SQUAD);
    const squad = `opponent-1-${squadDesign.id}`;
    for (let seed = 1; seed < 12; seed += 1) {
      const met = together(
        start({
          playerDesign: unit('vehicles/Manticore Heavy Tank'),
          opponentDesign: squadDesign,
          seed,
        }),
        squad,
        playerId,
      );
      const swarmed = until(
        resolveCampaignAction(met, {
          kind: 'Physical',
          attackerId: squad,
          targetId: playerId,
          attackType: 'swarm',
        }),
        GamePhase.Movement,
        playerId,
      );
      battle = swarmed;
      if (state().units[playerId].swarmedByUnitId) break;
    }
    expect(state().units[playerId].swarmedByUnitId).toBeTruthy();
    await open(battle);
    await pressNamed('Shake Off Swarm');
    if (byId('movement-lock-in-btn')) await clickId('movement-lock-in-btn');
    expect(given).toHaveLength(1);
    expect(campaignActivation(battle.session)).not.toBe(playerId);
  });

  it('declares the result of a custom objective', async () => {
    await open(
      until(
        start({ victoryConditions: [customVictoryToken('Hold the bridge')] }),
        GamePhase.Movement,
        playerId,
      ),
    );
    await openDetails();
    await pressNamed('Your Side Won');
    await click('[data-order-confirmation] button:last-of-type');
    expect(given).toEqual([{ kind: 'DeclareResult', winner: GameSide.Player }]);
    expect(state().status).toBe(GameStatus.Completed);
  });
});

it.each([
  [1280, 900],
  [390, 844],
])(
  'plays the campaign battle to the end at %ix%i',
  async (width, height) => {
    resize(width, height);
    await open('2-movement');
    const count: Record<string, number> = {};
    for (let step = 0; state().status === GameStatus.Active; step += 1) {
      if (step > 600) throw new Error('The battle does not end');
      const { phase, turn } = state();
      const before = battle.session.events.length;
      let order = 'next';
      if (byId(NEXT)) await clickId(NEXT);
      else if (phase === GamePhase.Movement) {
        order = 'hold position';
        if (!find(HOLD) && !byId('movement-lock-in-btn'))
          await clickId('compact-orders');
        await click(find(HOLD) ? HOLD : '[data-testid="movement-lock-in-btn"]');
      } else if (phase === GamePhase.WeaponAttack) {
        order = 'hold fire';
        if (byId('lock-facing')) await clickId('lock-facing');
        if (byId('target-list-toggle')) await clickId('target-list-toggle');
        if (find(TARGET)) await click(TARGET);
        if (byId('volley-fire-button')?.disabled === false) {
          order = 'fire';
          await clickId('volley-fire-button');
        } else await clickId('volley-hold-fire-button');
      } else {
        order = 'melee';
        if (byId('compact-orders')?.getAttribute('aria-expanded') === 'false')
          await clickId('compact-orders');
        if (find(MELEE_TARGET)) await click(MELEE_TARGET);
        if (find(MELEE)) {
          await click(MELEE);
          await clickId('physical-forecast-confirm-button');
        } else {
          // A phone keeps Pass with the melee orders.
          if (!find(PASS)) await clickId('compact-orders');
          await click(PASS);
        }
      }
      if (battle.session.events.length === before)
        throw new Error(`"${order}" did nothing in ${phase} of turn ${turn}`);
      count[order] = (count[order] ?? 0) + 1;
    }
    expect(count.fire).toBeGreaterThan(0);
    // The stored part is untouched, and the finished battle can be stored.
    const { events } = saved.moments['2-movement'];
    expect(battle.session.events.slice(0, events)).toEqual(
      recover('2-movement').session.events,
    );
    expect(recoverCampaignBattle(saveCampaignBattle(battle))).toEqual(battle);
  },
  180_000,
);
