/**
 * Component tests for TacticalUnitInspector.
 *
 * Verifies §4.1 of the add-tactical-unit-inspector-drawers spec:
 *
 *   1. Friendly exact-state path — all fields rendered with correct
 *      data-testid attributes; name, chassis, pilot skills, heat, armor,
 *      structure, movement, and weapon list are visible.
 *
 *   2. Rough opponent path — band descriptor rendered; heat and exact
 *      armor/structure numbers are NOT present in the DOM.
 *
 *   3. Hidden/unknown opponent path (redacted) — DOM contains ZERO
 *      identifying information: no unit name, no chassis, no numeric
 *      heat/armor value. Only "Unknown Contact" placeholder is present.
 *
 *   4. Null unit path — empty "Select a unit to inspect" placeholder.
 *
 * The redaction tests are DOM-level assertions, not CSS-visibility
 * checks, per the spec requirement "exact hidden fields SHALL not be
 * recoverable from labels, tooltips, DOM text, ARIA text, or test ids".
 */

import { describe, it, expect } from '@jest/globals';
import { render, screen } from '@testing-library/react';

import type {
  IGameSession,
  IGameUnit,
  IGameState,
  IUnitGameState,
  IWeaponStatus,
} from '@/types/gameplay';
import type {
  OpponentIntelTier,
  PlayerId,
} from '@/types/gameplay/TacticalShellInterfaces';

import {
  GameSide,
  LockState,
  MovementType,
  type SideRecord,
} from '@/types/gameplay';

import { FoggedContactPanel } from '../../FoggedContactPanel';
import { TacticalUnitInspector } from '../TacticalUnitInspector';

function makeUnit(
  id: string,
  side: GameSide,
  overrides: Partial<IGameUnit> = {},
): IGameUnit {
  return {
    id,
    name: `Unit-${id}`,
    side,
    unitRef: `atlas-as7-d-${id}`,
    pilotRef: `pilot-${id}`,
    gunnery: 4,
    piloting: 5,
    ...overrides,
  };
}

function makeUnitState(
  id: string,
  side: GameSide,
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id,
    side,
    position: { q: 0, r: 0 },
    facing: 0 as unknown as IUnitGameState['facing'],
    heat: 8,
    movementThisTurn: MovementType.Walk,
    hexesMovedThisTurn: 3,
    armor: { HEAD: 9, CT: 31, LT: 20, RT: 20, LA: 16, RA: 16, LL: 20, RL: 20 },
    structure: {
      HEAD: 3,
      CT: 20,
      LT: 14,
      RT: 14,
      LA: 10,
      RA: 10,
      LL: 14,
      RL: 14,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    ...overrides,
  };
}

function makeWeapon(
  id: string,
  name: string,
  overrides: Partial<IWeaponStatus> = {},
): IWeaponStatus {
  return {
    id,
    name,
    location: 'CT',
    destroyed: false,
    firedThisTurn: false,
    heat: 3,
    damage: 5,
    ranges: { minimum: 0, short: 3, medium: 6, long: 9 },
    ...overrides,
  };
}

function makeSession(
  units: IGameUnit[],
  unitStates: IUnitGameState[],
  sideOwners?: SideRecord<string>,
): IGameSession {
  const stateMap: Record<string, IUnitGameState> = {};
  for (const us of unitStates) {
    stateMap[us.id] = us;
  }

  const currentState = {
    units: stateMap,
    phase: 'movement',
    turn: 1,
    firstMover: GameSide.Player,
    initiativeWinner: GameSide.Player,
  } as unknown as IGameState;

  return {
    id: 'test-session',
    units,
    currentState,
    events: [],
    config: {
      mapRadius: 5,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    sideOwners: sideOwners ?? null,
  } as unknown as IGameSession;
}

const FRIENDLY_ID = 'friendly-1';
const OPPONENT_ID = 'opponent-1';
const VIEWER_PLAYER_ID: PlayerId = 'player-a';
const OPPONENT_PLAYER_ID: PlayerId = 'player-b';

const friendlyUnit = makeUnit(FRIENDLY_ID, GameSide.Player, {
  name: 'Atlas AS7-D',
  unitRef: 'atlas-as7-d',
  gunnery: 3,
  piloting: 4,
});
const opponentUnit = makeUnit(OPPONENT_ID, GameSide.Opponent, {
  name: 'Mad Cat Prime',
  unitRef: 'mad-cat-prime',
});

const friendlyState = makeUnitState(FRIENDLY_ID, GameSide.Player, { heat: 12 });
const opponentState = makeUnitState(OPPONENT_ID, GameSide.Opponent, {
  heat: 7,
});

const session = makeSession(
  [friendlyUnit, opponentUnit],
  [friendlyState, opponentState],
  {
    [GameSide.Player]: VIEWER_PLAYER_ID,
    [GameSide.Opponent]: OPPONENT_PLAYER_ID,
  },
);

const mediumLaser = makeWeapon('ml-1', 'Medium Laser');
const lrm20 = makeWeapon('lrm-1', 'LRM-20', { ammoRemaining: 1 });

describe('TacticalUnitInspector', () => {
  it('renders the empty placeholder when inspectedUnitId is null', () => {
    render(
      <TacticalUnitInspector
        inspectedUnitId={null}
        session={session}
        viewerSide={GameSide.Player}
        fogContact={null}
        opponentVisibilityScopes={{}}
      />,
    );

    expect(screen.getByTestId('inspector-empty')).toBeTruthy();
    expect(screen.queryByTestId('inspector-friendly')).toBeNull();
    expect(screen.queryByTestId('inspector-target')).toBeNull();
    expect(screen.queryByTestId('inspector-redacted')).toBeNull();
  });

  it('renders full friendly view with correct data-testids and values', () => {
    render(
      <TacticalUnitInspector
        inspectedUnitId={FRIENDLY_ID}
        session={session}
        viewerSide={GameSide.Player}
        fogContact={null}
        opponentVisibilityScopes={{}}
        supplemental={{
          pilotNames: { [FRIENDLY_ID]: 'Mechwarrior Smith' },
          unitWeapons: { [FRIENDLY_ID]: [mediumLaser, lrm20] },
          maxArmor: {
            [FRIENDLY_ID]: {
              HEAD: 9,
              CT: 47,
              LT: 32,
              RT: 32,
              LA: 24,
              RA: 24,
              LL: 32,
              RL: 32,
            },
          },
        }}
      />,
    );

    expect(screen.getByTestId('tactical-unit-inspector')).toBeTruthy();
    expect(screen.getByTestId('inspector-friendly')).toBeTruthy();

    expect(screen.getByTestId('inspector-unit-name').textContent).toBe(
      'Atlas AS7-D',
    );
    expect(screen.queryByTestId('inspector-chassis')).toBeNull();
    expect(document.body.textContent).not.toContain('atlas-as7-d');

    expect(screen.getByTestId('inspector-pilot-name').textContent).toBe(
      'Mechwarrior Smith',
    );
    expect(screen.getByTestId('inspector-pilot-skills').textContent).toContain(
      'G3',
    );
    expect(screen.getByTestId('inspector-pilot-skills').textContent).toContain(
      'P4',
    );

    expect(screen.getByTestId('inspector-heat').textContent).toBe('12');

    // Armor / structure
    expect(screen.getByTestId('inspector-armor')).toBeTruthy();
    expect(screen.getByTestId('inspector-structure')).toBeTruthy();

    // Movement
    expect(screen.getByTestId('inspector-movement')).toBeTruthy();

    // Weapons — mediumLaser is ready, lrm20 has ammo warning
    expect(screen.getByTestId(`inspector-weapon-ml-1`)).toBeTruthy();
    expect(screen.getByTestId(`inspector-weapon-lrm-1`)).toBeTruthy();
  });

  it('renders target view at rough tier with damage band, no exact numbers', () => {
    render(
      <TacticalUnitInspector
        inspectedUnitId={OPPONENT_ID}
        session={session}
        viewerSide={GameSide.Player}
        fogContact={null}
        opponentVisibilityScopes={{
          [OPPONENT_PLAYER_ID]: 'rough',
        }}
      />,
    );

    expect(screen.getByTestId('inspector-target')).toBeTruthy();
    expect(screen.getByTestId('inspector-damage-band')).toBeTruthy();

    // At rough tier, exact numbers MUST NOT appear.
    expect(screen.queryByTestId('inspector-heat')).toBeNull();
    expect(screen.queryByTestId('inspector-armor')).toBeNull();
    expect(screen.queryByTestId('inspector-structure')).toBeNull();

    // The opponent's unit name IS visible at rough tier.
    expect(screen.getByTestId('inspector-unit-name').textContent).toBe(
      'Mad Cat Prime',
    );
  });

  it('keeps the withdrawal sign on a friendly unit', () => {
    render(
      <TacticalUnitInspector
        inspectedUnitId={FRIENDLY_ID}
        session={makeSession(
          [friendlyUnit],
          [{ ...friendlyState, isWithdrawing: true }],
        )}
        viewerSide={GameSide.Player}
        fogContact={null}
        opponentVisibilityScopes={{}}
      />,
    );
    const flags = screen.getByTestId('inspector-status-flags');
    expect(flags.textContent).toBe('Withdrawing');
    expect(flags.querySelector('[data-icon-name="sign-out"]')).toBeTruthy();
  });

  it.each([
    ['exact', ['power', 'go-prone']],
    ['rough', ['go-prone']],
    ['hidden', []],
  ] as const)(
    'shows only the condition signs available at %s',
    (tier, icons) => {
      const damaged = makeSession(
        [friendlyUnit, opponentUnit],
        [friendlyState, { ...opponentState, shutdown: true, prone: true }],
        {
          [GameSide.Player]: VIEWER_PLAYER_ID,
          [GameSide.Opponent]: OPPONENT_PLAYER_ID,
        },
      );
      render(
        <TacticalUnitInspector
          inspectedUnitId={OPPONENT_ID}
          session={damaged}
          viewerSide={GameSide.Player}
          fogContact={null}
          opponentVisibilityScopes={{ [OPPONENT_PLAYER_ID]: tier }}
        />,
      );
      const flags = screen.queryByTestId('inspector-status-flags');
      if (tier === 'hidden') {
        expect(flags).toBeNull();
        return;
      }
      expect(
        Array.from(flags!.querySelectorAll('[data-icon-name]'), (sign) =>
          sign.getAttribute('data-icon-name'),
        ),
      ).toEqual(icons);
      expect(flags!.textContent).toBe(
        tier === 'exact' ? 'ShutdownProne' : 'Prone',
      );
    },
  );

  it.each(['rough', 'exact'] as const)(
    'shows only the loss sign on a wreck and keeps authorized damage totals at %s intel',
    (tier) => {
      const wreck = {
        ...opponentState,
        destroyed: true,
        shutdown: true,
        prone: true,
      };
      render(
        <TacticalUnitInspector
          inspectedUnitId={OPPONENT_ID}
          session={makeSession(
            [friendlyUnit, opponentUnit],
            [friendlyState, wreck],
            session.sideOwners ?? undefined,
          )}
          viewerSide={GameSide.Player}
          fogContact={null}
          opponentVisibilityScopes={{ [OPPONENT_PLAYER_ID]: tier }}
        />,
      );
      const flags = screen.getByTestId('inspector-status-flags');
      expect(flags.textContent).toBe('Destroyed');
      expect(flags.querySelector('[data-icon-name="destroyed"]')).toBeTruthy();
      expect(
        flags.firstElementChild!.classList.contains('text-tactical-danger'),
      ).toBe(true);
      expect(screen.queryByTestId('inspector-damage-band')).toBeNull();
      expect(screen.queryByText('Rough intel')).toBeNull();
      expect(screen.queryByTestId('inspector-armor')?.textContent).toBe(
        tier === 'exact' ? '152' : undefined,
      );
      expect(screen.queryByTestId('inspector-structure')?.textContent).toBe(
        tier === 'exact' ? '99' : undefined,
      );
      if (tier === 'rough') {
        expect(
          screen
            .getByTestId('inspector-target')
            .querySelectorAll('[data-battle-section]'),
        ).toHaveLength(1);
      }
    },
  );

  it('renders target view at exact tier with numeric heat and armor', () => {
    render(
      <TacticalUnitInspector
        inspectedUnitId={OPPONENT_ID}
        session={session}
        viewerSide={GameSide.Player}
        fogContact={null}
        opponentVisibilityScopes={{
          [OPPONENT_PLAYER_ID]: 'exact',
        }}
      />,
    );

    expect(screen.getByTestId('inspector-target')).toBeTruthy();
    expect(screen.getByTestId('inspector-unit-name').textContent).toBe(
      'Mad Cat Prime',
    );
    expect(screen.queryByTestId('inspector-chassis')).toBeNull();
    expect(document.body.textContent).not.toContain('mad-cat-prime');
    // At exact tier numeric fields are populated.
    expect(screen.getByTestId('inspector-heat')).toBeTruthy();
    expect(screen.getByTestId('inspector-armor')).toBeTruthy();
    expect(screen.getByTestId('inspector-structure')).toBeTruthy();
  });

  it.each(['exact', 'rough', 'silhouette', 'hidden'] as const)(
    'shows a distinct stock design only when authorized at %s intel',
    (tier) => {
      const opponent = {
        ...opponentUnit,
        name: 'Red Two',
        unitRef: 'locust-lct-1v',
      };
      render(
        <TacticalUnitInspector
          inspectedUnitId={OPPONENT_ID}
          session={{ ...session, units: [friendlyUnit, opponent] }}
          viewerSide={GameSide.Player}
          fogContact={null}
          opponentVisibilityScopes={{ [OPPONENT_PLAYER_ID]: tier }}
        />,
      );
      const panel = screen.getByTestId('tactical-unit-inspector');
      expect(panel.innerHTML).not.toContain(opponent.unitRef);
      expect(panel.innerHTML.includes('Red Two')).toBe(
        tier === 'rough' || tier === 'exact',
      );
      expect(panel.innerHTML.includes('Locust LCT-1V')).toBe(tier === 'exact');
      if (tier === 'exact') {
        expect(screen.getByTestId('inspector-chassis').textContent).toBe(
          'Locust LCT-1V',
        );
      }
    },
  );

  it.each([
    ['locust-lct-1v', 'Locust LCT-1V'],
    ['unlisted-design-42', 'Unknown Contact'],
  ])('never uses %s as an exact opponent heading', (unitRef, title) => {
    render(
      <TacticalUnitInspector
        inspectedUnitId={OPPONENT_ID}
        session={{
          ...session,
          units: [friendlyUnit, { ...opponentUnit, name: unitRef, unitRef }],
        }}
        viewerSide={GameSide.Player}
        fogContact={null}
        opponentVisibilityScopes={{ [OPPONENT_PLAYER_ID]: 'exact' }}
      />,
    );
    expect(screen.getByTestId('inspector-unit-name').textContent).toBe(title);
    expect(screen.queryByTestId('inspector-chassis')).toBeNull();
    expect(document.body.innerHTML).not.toContain(unitRef);
  });

  it('renders redacted view at hidden tier — zero identifying info in DOM', () => {
    render(
      <TacticalUnitInspector
        inspectedUnitId={OPPONENT_ID}
        session={session}
        viewerSide={GameSide.Player}
        fogContact={null}
        opponentVisibilityScopes={{
          [OPPONENT_PLAYER_ID]: 'hidden',
        }}
      />,
    );

    const root = screen.getByTestId('tactical-unit-inspector');

    expect(screen.getByTestId('inspector-redacted')).toBeTruthy();

    // Friendly / target sub-views MUST NOT be present.
    expect(screen.queryByTestId('inspector-friendly')).toBeNull();
    expect(screen.queryByTestId('inspector-target')).toBeNull();

    // The opponent's real unit name ('Mad Cat Prime') MUST NOT appear anywhere
    // in the rendered DOM — not in text, aria-label, or test-id values.
    const domText = root.textContent ?? '';
    expect(domText).not.toContain('Mad Cat Prime');
    expect(domText).not.toContain('mad-cat-prime');

    // The raw numeric heat value (7) MUST NOT appear as text.
    expect(domText).not.toContain('7');

    // Generic placeholder MUST be visible.
    expect(domText).toContain('Unknown Contact');
  });

  it('renders redacted view at unknown tier — zero identifying info in DOM', () => {
    render(
      <TacticalUnitInspector
        inspectedUnitId={OPPONENT_ID}
        session={session}
        viewerSide={GameSide.Player}
        fogContact={null}
        opponentVisibilityScopes={{
          [OPPONENT_PLAYER_ID]: 'unknown',
        }}
      />,
    );

    const root = screen.getByTestId('tactical-unit-inspector');
    const domText = root.textContent ?? '';

    expect(screen.getByTestId('inspector-redacted')).toBeTruthy();
    expect(domText).not.toContain('Mad Cat Prime');
    expect(domText).not.toContain('7'); // raw heat
    expect(domText).toContain('Unknown Contact');
  });

  it('falls back to rough tier when opponent is absent from scope map', () => {
    render(
      <TacticalUnitInspector
        inspectedUnitId={OPPONENT_ID}
        session={session}
        viewerSide={GameSide.Player}
        fogContact={null}
        opponentVisibilityScopes={{}}
      />,
    );

    expect(screen.getByTestId('inspector-target')).toBeTruthy();
    expect(screen.getByTestId('inspector-damage-band')).toBeTruthy();
    expect(screen.queryByTestId('inspector-heat')).toBeNull();
  });

  // ---------------------------------------------------------------------------
  // 6. Fogged opponent: fog hides it from the viewer right now (2.7.12 S3)
  // ---------------------------------------------------------------------------

  const FOG_CONTACT = {
    lastKnown: {
      position: { q: -2, r: -5 },
      facing: 3 as unknown as IUnitGameState['facing'],
    },
  };

  function renderFogged(tier: 'rough' | 'exact' | 'silhouette' | 'hidden') {
    return render(
      <TacticalUnitInspector
        inspectedUnitId={OPPONENT_ID}
        session={session}
        viewerSide={GameSide.Player}
        opponentVisibilityScopes={{ [OPPONENT_PLAYER_ID]: tier }}
        fogContact={FOG_CONTACT}
      />,
    );
  }

  it.each(['rough', 'exact'] as const)(
    'shows only identity and the last-known ghost for a fogged opponent at %s tier',
    (tier) => {
      const { container } = renderFogged(tier);

      expect(screen.getByTestId('fogged-contact-panel')).toBeTruthy();
      expect(screen.getByTestId('fogged-contact-status').textContent).toBe(
        'Last Known: Not in Line of Sight',
      );
      expect(screen.getByTestId('fogged-contact-name').textContent).toBe(
        'Mad Cat Prime',
      );
      expect(screen.getByTestId('fogged-contact-hex').textContent).toBe(
        '-2,-5',
      );
      expect(screen.getByTestId('fogged-contact-facing').textContent).toBe(
        'South',
      );
      expect(screen.queryByTestId('inspector-target')).toBeNull();
      expect(screen.queryByTestId('inspector-damage-band')).toBeNull();
      expect(screen.queryByTestId('inspector-heat')).toBeNull();
      expect(container.innerHTML).not.toContain('>7<'); // live heat
      expect(container.innerHTML).not.toContain('mad-cat-prime');
    },
  );

  it('says how an aircraft in sight flies, and when it is on the ground', () => {
    const card = (altitude: number) => (
      <FoggedContactPanel
        name={null}
        designation={null}
        contact={{
          ...FOG_CONTACT,
          seenOnTurn: 3,
          inSight: {
            identified: false,
            armorPercent: null,
            flight: { altitude, velocity: 3 },
          },
        }}
      />
    );
    const { rerender } = render(card(5));
    expect(screen.getByTestId('fogged-contact-turn').textContent).toBe(
      'Round 3',
    );
    expect(screen.getByTestId('fogged-contact-altitude').textContent).toBe('5');
    expect(screen.getByTestId('fogged-contact-velocity').textContent).toBe('3');
    rerender(card(0));
    expect(screen.getByTestId('fogged-contact-altitude').textContent).toBe(
      'On the Ground',
    );
    expect(screen.queryByTestId('fogged-contact-velocity')).toBeNull();
  });

  it('withholds identity for a fogged opponent at silhouette tier', () => {
    renderFogged('silhouette');

    expect(screen.getByTestId('fogged-contact-name').textContent).toBe(
      'Unknown Contact',
    );
    expect(document.body.textContent).not.toContain('Mad Cat Prime');
    expect(document.body.textContent).not.toContain('mad-cat-prime');
  });

  it('keeps the redacted view for a fogged opponent at hidden tier', () => {
    renderFogged('hidden');

    expect(screen.getByTestId('inspector-redacted')).toBeTruthy();
    expect(screen.queryByTestId('fogged-contact-panel')).toBeNull();
    expect(document.body.textContent).not.toContain('Mad Cat Prime');
  });

  it("shows a taser's effect on an enemy, in a hidden battle only at exact intel", () => {
    const signs = (fogOfWar: boolean, tier: OpponentIntelTier) => {
      const shocked = makeSession(
        [friendlyUnit, opponentUnit],
        [
          friendlyState,
          {
            ...opponentState,
            shock: { interferenceTurns: 3 },
          },
        ],
        session.sideOwners ?? undefined,
      );
      const { unmount } = render(
        <TacticalUnitInspector
          inspectedUnitId={OPPONENT_ID}
          session={{ ...shocked, config: { ...shocked.config, fogOfWar } }}
          viewerSide={GameSide.Player}
          fogContact={null}
          opponentVisibilityScopes={{ [OPPONENT_PLAYER_ID]: tier }}
        />,
      );
      const text = screen.queryByTestId('shock-signs')?.textContent ?? null;
      unmount();
      return text;
    };
    expect(signs(false, 'rough')).toBe('3');
    expect(signs(false, 'silhouette')).toBeNull();
    expect(signs(true, 'rough')).toBeNull();
    expect(signs(true, 'exact')).toBe('3');
  });
});
