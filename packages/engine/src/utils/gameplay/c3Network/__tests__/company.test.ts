/** C3 company networks of several masters (MegaMek 48fcb2f64, C3Util.java:505-597). */
import { c3NetworkStateSchema } from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import {
  Facing,
  GameSide,
  type IGameState,
  type IHexCoordinate,
  type IUnitGameState,
  LockState,
  MovementType,
  RangeBracket,
} from '@/types/gameplay';

import type { CriticalSlotManifest } from '../../criticalHitResolution/types';
import type { C3UnitRole, IC3NetworkState } from '../types';

import { assignC3Network } from '../assignment';
import { c3CompanyHead, getUnitNetwork } from '../state';
import { hydrateC3NetworkStateFromGameState } from '../stateHydration';
import { getC3TargetingBenefit } from '../targeting';

function unit(
  id: string,
  role: C3UnitRole,
  computers: readonly string[] = ['LEFT_TORSO'],
): IUnitGameState {
  return {
    id,
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    c3Equipment: computers.map((sourceLocation) => ({
      role,
      sourceEquipmentId: `c3-computer-${role}`,
      sourceLocation,
    })),
  };
}

const TWO = ['LEFT_TORSO', 'RIGHT_TORSO'];
const slaves = (ids: readonly string[]) => ids.map((id) => unit(id, 'slave'));

/** A commander, three lances (a, b, c), spares, and a two-computer unit. */
const units: Record<string, IUnitGameState> = Object.fromEntries(
  [
    unit('hq', 'master'),
    unit('twin', 'master', TWO),
    ...['a', 'b', 'c', 'd'].map((id) => unit(id, 'master')),
    ...slaves(['a1', 'a2', 'a3', 'b1', 'b2', 'b3', 'c1', 'c2', 'c3']),
    ...slaves(['t1', 't2', 't3', 't4']),
  ].map((each) => [each.id, each]),
);

type Choice = readonly [string, string | null];

function after(
  choices: readonly Choice[],
  state: IC3NetworkState = { networks: [] },
): IC3NetworkState {
  return choices.reduce((current, [unitId, peerId]) => {
    const result = assignC3Network(units, current, unitId, peerId);
    if ('refusal' in result) throw new Error(`${unitId}: ${result.refusal}`);
    return result.state;
  }, state);
}

const refusal = (state: IC3NetworkState, unitId: string, peerId: string) => {
  const result = assignC3Network(units, state, unitId, peerId);
  return 'refusal' in result ? result.refusal : undefined;
};

const members = (state: IC3NetworkState) =>
  state.networks.map((network) =>
    network.members.map((m) => m.entityId).sort(),
  );

const lance = (master: string): Choice[] =>
  [1, 2, 3].map((n) => [`${master}${n}`, master] as const);

/** hq heading lances a and b of four and lance c of three: 12 units. */
const company = after([
  ...lance('a'),
  ...lance('b'),
  ['c1', 'c'],
  ['c2', 'c'],
  ['a', 'hq'],
  ['b', 'hq'],
  ['c', 'hq'],
]);

/** The battle's units where `at` puts them, with the company in force. */
function battle(
  at: Readonly<Record<string, Partial<IUnitGameState>>> = {},
  c3Network: IC3NetworkState = company,
): IGameState {
  const placed = Object.fromEntries(
    Object.values(units).map((each) => [each.id, { ...each, ...at[each.id] }]),
  );
  return { units: placed, c3Network } as unknown as IGameState;
}

const TARGET: IHexCoordinate = { q: 0, r: 0 };
const LASER = { short: 3, medium: 6, long: 9 };

/** Who `shooter` takes its range from. */
function spotter(
  state: IGameState,
  shooter: string,
  manifests?: ReadonlyMap<string, CriticalSlotManifest>,
): string | null {
  return getC3TargetingBenefit(
    shooter,
    TARGET,
    LASER,
    hydrateC3NetworkStateFromGameState(state, manifests)!,
    undefined,
    { units: state.units },
  ).spotterId;
}

/** Everybody far off, but for the named units. */
function spread(
  near: Readonly<Record<string, Partial<IUnitGameState>>>,
): Record<string, Partial<IUnitGameState>> {
  return Object.fromEntries(
    Object.keys(units).map((id) => [
      id,
      { position: { q: 0, r: 9 }, ...near[id] },
    ]),
  );
}

const at = (r: number, q = 0) => ({ position: { q, r } });

describe('forming a company', () => {
  it('joins a commander and three lances into one network of 12', () => {
    expect(company.networks).toHaveLength(1);
    expect(company.networks[0].members).toHaveLength(12);
    expect(c3CompanyHead(company.networks[0])).toBe('hq');
    const master = (id: string) =>
      company.networks[0].members.find((m) => m.entityId === id)?.masterId;
    expect(['a', 'a1', 'c2', 'hq'].map(master)).toEqual([
      'hq',
      'a',
      'c',
      undefined,
    ]);
  });

  it('is a state the replay schema takes', () => {
    expect(c3NetworkStateSchema.parse(company)).toEqual(company);
  });

  it('lets a slave join a lance that is already in the company', () => {
    const state = after([['a', 'hq'], ...lance('a')]);
    expect(members(state)).toEqual([['a', 'a1', 'a2', 'a3', 'hq']]);
  });

  it('holds 12 units and no more', () => {
    expect(refusal(company, 'c3', 'c')).toMatch(/at most 12/);
  });

  it('refuses a fourth lance', () => {
    const state = after([
      ['a', 'hq'],
      ['b', 'hq'],
      ['c', 'hq'],
    ]);
    expect(refusal(state, 'd', 'hq')).toMatch(/three links/);
  });

  it('refuses a head with one computer slaves of its own', () => {
    expect(refusal(after([['a', 'hq']]), 't1', 'hq')).toMatch(
      /another master computer/,
    );
    expect(refusal(after([['t1', 'hq']]), 'a', 'hq')).toMatch(
      /another master computer/,
    );
  });

  it('lets a head with two computers keep a lance and take two more', () => {
    const state = after([
      ['t1', 'twin'],
      ['t2', 'twin'],
      ['t3', 'twin'],
      ['a', 'twin'],
      ['b', 'twin'],
    ]);
    expect(state.networks[0].members).toHaveLength(6);
    expect(refusal(state, 'c', 'twin')).toMatch(/three links/);
    expect(refusal(state, 't4', 'twin')).toBeDefined();
  });

  it('keeps a lance all slaves or all masters', () => {
    const slaved = after([['a', 'hq'], ...lance('a').slice(0, 1)]);
    expect(refusal(slaved, 'd', 'a')).toMatch(/all slaves or all masters/);
    const mastered = after([
      ['a', 'hq'],
      ['d', 'a'],
    ]);
    expect(refusal(mastered, 'a1', 'a')).toMatch(/all slaves or all masters/);
    // A master acting as a slave runs no lance of its own.
    expect(refusal(mastered, 'b1', 'd')).toMatch(/acts as a slave/);
    expect(refusal(after(lance('b'), mastered), 'b', 'd')).toBeDefined();
  });

  it('refuses to put a head, or a unit under itself, lower down', () => {
    expect(refusal(company, 'hq', 'd')).toMatch(/heads a company/);
    const pair = after([['a', 'hq']]);
    expect(refusal(pair, 'hq', 'a')).toBeDefined();
    expect(refusal(pair, 'a', 'hq')).toMatch(/already/);
  });

  it('moves a slave from one lance to another', () => {
    const state = after([['a1', 'c']], company);
    const moved = state.networks[0].members.find((m) => m.entityId === 'a1');
    expect(moved?.masterId).toBe('c');
    expect(state.networks[0].members).toHaveLength(12);
  });
});

describe('leaving a company', () => {
  it('releases the slaves of a lance master that leaves', () => {
    const state = after([['a', null]], company);
    expect(members(state)).toEqual([
      ['b', 'b1', 'b2', 'b3', 'c', 'c1', 'c2', 'hq'],
    ]);
  });

  it('leaves the lances linked when the head leaves', () => {
    const state = after([['hq', null]], company);
    expect(members(state)).toEqual([
      ['a', 'a1', 'a2', 'a3'],
      ['b', 'b1', 'b2', 'b3'],
      ['c', 'c1', 'c2'],
    ]);
    expect(
      state.networks.flatMap((n) => n.members).some((m) => 'masterId' in m),
    ).toBe(false);
  });

  it('is a plain lance again once no second master is left', () => {
    expect(
      after([
        ['a', 'twin'],
        ['a', null],
      ]),
    ).toEqual({ networks: [] });
    const back = after([
      ['t1', 'twin'],
      ['a', 'twin'],
      ['a', null],
    ]);
    expect(back).toEqual(after([['t1', 'twin']]));
  });
});

describe('a company under fire', () => {
  it('takes the range of a spotter in another lance', () => {
    const state = battle(spread({ a1: at(8), b2: at(2) }));
    expect(spotter(state, 'a1')).toBe('b2');
    const benefit = getC3TargetingBenefit(
      'a1',
      TARGET,
      LASER,
      hydrateC3NetworkStateFromGameState(state)!,
    );
    expect(benefit.bestBracket).toBe(RangeBracket.Short);
  });

  const ECM = {
    side: GameSide.Opponent,
    ecmSuites: [
      { type: 'guardian' as const, sourceEquipmentId: 'guardian-ecm' },
    ],
  };

  /**
   * Lance b by the target and the rest 14 hexes off, with enemy ECM between
   * the two groups when `ecm` is set. It covers neither group.
   */
  function apart(ecm: boolean): IGameState {
    const rest = { position: { q: 14, r: 0 } };
    const state = battle({
      ...Object.fromEntries(Object.keys(units).map((id) => [id, rest])),
      b: at(3),
      b1: at(8),
      b2: at(2),
      b3: at(8),
    });
    const jammer = {
      ...unit('jammer', 'slave'),
      ...ECM,
      ...at(0, 7),
      c3Equipment: undefined,
    };
    return ecm ? { ...state, units: { ...state.units, jammer } } : state;
  }

  it('loses the lance whose master is jammed, and not inside it', () => {
    expect(spotter(apart(false), 'a1')).toBe('b2');
    expect(spotter(apart(true), 'a1')).toBeNull();
    expect(spotter(apart(true), 'b1')).toBe('b2');
    const own = hydrateC3NetworkStateFromGameState(apart(true))!;
    const cut = getUnitNetwork(own, 'b1')!.members.find(
      (m) => m.entityId === 'b1',
    )!.cutFrom;
    expect(cut?.slice().sort()).toEqual(
      ['a', 'a1', 'a2', 'a3', 'c', 'c1', 'c2', 'hq'].sort(),
    );
  });

  it('keeps a C3i network of the peers that are left', () => {
    const peers = ['p1', 'p2', 'p3'].map((id) => unit(id, 'c3i'));
    const all = Object.fromEntries(peers.map((each) => [each.id, each]));
    const first = assignC3Network(all, { networks: [] }, 'p1', 'p2');
    if ('refusal' in first) throw new Error(first.refusal);
    const three = assignC3Network(all, first.state, 'p3', 'p1');
    if ('refusal' in three) throw new Error(three.refusal);
    const left = (...dead: string[]) =>
      members(
        hydrateC3NetworkStateFromGameState({
          units: Object.fromEntries(
            peers.map((each) => [
              each.id,
              { ...each, destroyed: dead.includes(each.id) },
            ]),
          ),
          c3Network: three.state,
        } as unknown as IGameState)!,
      );

    expect(left('p1')).toHaveLength(1);
    expect(left('p1', 'p2')).toEqual([]);
  });

  it('leaves the lances working when the head is destroyed', () => {
    const state = battle(
      spread({ hq: { destroyed: true }, a1: at(8), a2: at(2), b1: at(1) }),
    );
    expect(spotter(state, 'a1')).toBe('a2');
  });

  it('leaves a lance’s slaves alone when their master is destroyed', () => {
    const state = battle(
      spread({ a: { destroyed: true }, a1: at(8), a2: at(2), b1: at(5) }),
    );
    expect(spotter(state, 'a1')).toBeNull();
    expect(spotter(state, 'c1')).toBe('b1');
  });

  it('asks a two-computer head for the computer each link uses', () => {
    const headed = after([
      ['t1', 'twin'],
      ['t2', 'twin'],
      ['a1', 'a'],
      ['a', 'twin'],
    ]);
    const state = battle(spread({ t1: at(8), t2: at(5), a1: at(2) }), headed);
    const lost = (location: string) =>
      new Map([
        [
          'twin',
          {
            [location]: [{ componentName: 'ISC3MasterUnit', destroyed: true }],
          } as unknown as CriticalSlotManifest,
        ],
      ]);
    expect(spotter(state, 't1')).toBe('a1');
    // The second computer links the other lances (Entity.java:7333-7372).
    expect(spotter(state, 't1', lost('right_torso'))).toBe('t2');
    // The first runs the head's own lance.
    expect(spotter(state, 't1', lost('left_torso'))).toBeNull();
    expect(spotter(state, 'twin', lost('left_torso'))).toBe('a1');
  });
});
