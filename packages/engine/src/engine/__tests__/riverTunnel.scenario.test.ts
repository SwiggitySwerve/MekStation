/** The ready-made battle River Tunnel, as the sandbox builds it. */
import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';

import { GameEventType, GameSide } from '@/types/gameplay';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';
import {
  sandboxDraftSchema,
  sandboxSetupSchema,
} from '@/utils/gameplay/sandboxSetup';
import { tunnelOffer, turnsAboveGround } from '@/utils/gameplay/tunnels';

import type { InteractiveSession } from '../InteractiveSession';

import { RIVER_TUNNEL_UNITS } from '../riverTunnel';
import { sandboxGameUnits, sandboxSession } from '../sandboxBattle';
import { adapted } from './catalogBattle';
import {
  eventsOf,
  stateOf,
  toMoveOf,
  toTurn,
} from './tunnelBattle.test-helpers';

const FILES: Readonly<Record<string, string>> = {
  'infantry:foot-platoon-rifle': 'infantry/foot-platoon-rifle',
  'hunchback-hbk-4g': 'battlemechs/2-star-league/standard/Hunchback HBK-4G',
  'wolverine-wvr-6r': 'battlemechs/2-star-league/standard/Wolverine WVR-6R',
  'commando-com-2d': 'battlemechs/1-age-of-war/standard/Commando COM-2D',
  'centurion-cn9-a': 'battlemechs/3-succession-wars/standard/Centurion CN9-A',
  'jenner-jr7-d': 'battlemechs/3-succession-wars/standard/Jenner JR7-D',
};
const side = (ids: readonly string[]) =>
  ids.map((unitId) => ({
    unitId,
    designation: unitId,
    tonnage: 50,
    bv: 0,
    pilot: null,
  }));
const SETUP: ISandboxSetup = {
  version: 1,
  player: side(RIVER_TUNNEL_UNITS.player),
  opponent: side(RIVER_TUNNEL_UNITS.opponent),
  map: { kind: 'river-tunnel' },
  seed: 5,
};
const platoonOf = (battle: InteractiveSession): string =>
  battle.getSession().units.find(({ side }) => side === GameSide.Player)!.id;

function open() {
  const units = sandboxGameUnits(SETUP.player, SETUP.opponent);
  const battle = sandboxSession(
    SETUP,
    units,
    units.map(({ id, side, unitRef }) => adapted(FILES[unitRef]!, side, id)),
  );
  return { battle, platoon: platoonOf(battle) };
}

it('is a setup that is stored and read again', () => {
  const stored: unknown = JSON.parse(JSON.stringify(SETUP));
  expect(sandboxDraftSchema.parse(stored)).toEqual(SETUP);
  expect(sandboxSetupSchema.safeParse(stored).success).toBe(true);
});

it('opens with the platoon in the hatch behind the river and a base beyond it', () => {
  const { battle, platoon } = open();
  const [tunnel, ...more] = battle.getGrid().tunnels ?? [];
  expect(more).toEqual([]);
  expect(tunnel).toMatchObject({ name: 'River Tunnel', size: 'hatch' });
  expect(tunnel!.entrances).toHaveLength(3);
  const { units, objectives } = stateOf(battle);
  expect(units[platoon]!.position).toEqual(tunnel!.entrances[0]);
  // Nobody else has to stand aside for an entrance.
  for (const { id, position } of Object.values(units))
    if (id !== platoon)
      expect(tunnel!.entrances.map(coordToKey)).not.toContain(
        coordToKey(position),
      );
  const [base] = Object.values(objectives ?? {});
  const [q, r] = base!.hexKey.split(',').map(Number);
  expect(r).toBeLessThan(0);
  expect(hexDistance({ q: q!, r: r! }, tunnel!.entrances[1]!)).toBe(2);
});

it('is far quicker through the tunnel than round by the bridge', () => {
  const { battle, platoon } = open();
  toMoveOf(battle, platoon);
  const offer = tunnelOffer(battle.getSession(), battle.getGrid(), platoon)!;
  expect(offer.refusal).toBeUndefined();
  expect(offer.exits).toHaveLength(2);
  for (const { hex, turns } of offer.exits) {
    expect(turns).toBe(2);
    const above = turnsAboveGround(
      battle.getGrid(),
      stateOf(battle).units[platoon]!.position,
      hex,
      battle.getMovementCapability(platoon)!,
    );
    expect(above).toBeGreaterThanOrEqual(5 * turns);
  }
});

it('plays through the tunnel to the far bank', () => {
  const { battle, platoon } = open();
  toMoveOf(battle, platoon);
  const exit = battle.getGrid().tunnels![0]!.entrances[1]!;
  battle.enterTunnel(platoon, exit);
  toTurn(battle, 3);
  expect(eventsOf(battle, GameEventType.UnitCameUp)).toMatchObject([
    { turn: 2, payload: { unitId: platoon, position: exit } },
  ]);
  expect(stateOf(battle).units[platoon]!.position).toEqual(exit);
});
