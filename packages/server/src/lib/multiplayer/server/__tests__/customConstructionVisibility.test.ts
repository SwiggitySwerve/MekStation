/**
 * Owner-only construction secrets on GameCreated under fog.
 *
 * The saved design, per-slot critical layout, mounted weapon locations and
 * ammo bin layout reach only the unit's owner. Everything else on the unit,
 * including its public `unitRef`, reaches every audience unchanged.
 *
 * @spec openspec/specs/fog-of-war/spec.md (Event Redaction Rules)
 * @spec openspec/specs/fog-of-war/spec.md (Replay Reflects Fog History)
 */
import { VALID_COMBAT_LIFECYCLE_EVENT_PAYLOADS } from '@/lib/events/replay/__fixtures__/CombatLifecycleBaselineSchemaPack.fixture';
import {
  filterEventForPlayer,
  filterEventForSpectator,
} from '@/lib/multiplayer/server/fogOfWar';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameCreatedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';

type CreatedUnit = IGameCreatedPayload['units'][number];

const OWNER_ONLY_FIELDS = [
  'customUnitDefinition',
  'criticalSlotManifest',
  'weaponLocationById',
  'ammoConstruction',
  'caseProtection',
  'targetingComputerEquipment',
  'hasStealthArmor',
  'c3Equipment',
  'armorTypeByLocation',
  'unitQuirks',
  'hasTSM',
  'hasIndustrialTSM',
  'leftArmHasClaw',
  'rightArmHasClaw',
  'leftLegHasTalons',
  'rightLegHasTalons',
  'leftArmHasTalons',
  'rightArmHasTalons',
  'caseProtection',
  'edgePointsRemaining',
  'gyroType',
  'heatSinkType',
  'heatSinks',
  'initiativeEquipment',
  'initiativeHQBonus',
  'initiativeCommandBonus',
] as const;

type OwnerOnlyField = (typeof OWNER_ONLY_FIELDS)[number];

/** Hidden per-slot layout seeded into GameCreated (PR #2211 review B1). */
const manifest = (owner: string) => ({
  right_torso: [
    {
      slotIndex: 0,
      componentType: 'weapon',
      componentName: `${owner}-construction-slot`,
      destroyed: false,
    },
  ],
});

/** Atlas AS7-D mounts: AC/20 RT, LRM 20 LT, medium lasers in both arms. */
const OWNER_WEAPON_LOCATIONS = {
  'as7d-ac20-0': 'right_torso',
  'as7d-lrm20-1': 'left_torso',
  'as7d-ml-2': 'left_arm',
  'as7d-ml-3': 'right_arm',
} as const;

/** Atlas AS7-D ammo: one ton of AC/20 and two tons of LRM 20, left torso. */
const OWNER_AMMO = [
  {
    binId: 'as7d-ammo-ac20-lt-0',
    weaponType: 'AC/20',
    location: 'left_torso',
    maxRounds: 5,
    damagePerRound: 20,
    isExplosive: true,
  },
  {
    binId: 'as7d-ammo-lrm20-lt-1',
    weaponType: 'LRM 20',
    location: 'left_torso',
    maxRounds: 6,
    damagePerRound: 20,
    isExplosive: true,
  },
  {
    binId: 'as7d-ammo-lrm20-lt-2',
    weaponType: 'LRM 20',
    location: 'left_torso',
    maxRounds: 6,
    damagePerRound: 20,
    isExplosive: true,
  },
] as const;

/** Hunchback HBK-4G mounts: AC/20 RT, medium lasers in both arms. */
const OPPONENT_WEAPON_LOCATIONS = {
  'hbk4g-ac20-0': 'right_torso',
  'hbk4g-ml-1': 'left_arm',
  'hbk4g-ml-2': 'right_arm',
} as const;

/** Hunchback HBK-4G ammo: two tons of AC/20, right torso. */
const OPPONENT_AMMO = [
  {
    binId: 'hbk4g-ammo-ac20-rt-0',
    weaponType: 'AC/20',
    location: 'right_torso',
    maxRounds: 5,
    damagePerRound: 20,
    isExplosive: true,
  },
  {
    binId: 'hbk4g-ammo-ac20-rt-1',
    weaponType: 'AC/20',
    location: 'right_torso',
    maxRounds: 5,
    damagePerRound: 20,
    isExplosive: true,
  },
] as const;

interface IUnitSecrets {
  readonly customUnitDefinition?: unknown;
  readonly criticalSlotManifest?: unknown;
  readonly weaponLocationById?: Readonly<Record<string, string>>;
  readonly ammoConstruction?: readonly unknown[];
  /** The equipment and quirks a battle's rules read from the unit. */
  readonly [field: string]: unknown;
}

const EQUIPMENT_SECRETS = {
  caseProtection: { right_torso: 'case' },
  targetingComputerEquipment: true,
  hasStealthArmor: true,
  c3Equipment: [{ role: 'c3i', sourceEquipmentId: 'ISC3iUnit' }],
  armorTypeByLocation: { center_torso: 'Stealth' },
  unitQuirks: ['low_profile'],
  hasTSM: true,
  hasIndustrialTSM: true,
  leftArmHasClaw: true,
  rightArmHasClaw: true,
  leftLegHasTalons: true,
  rightLegHasTalons: true,
  leftArmHasTalons: true,
  rightArmHasTalons: true,
};

const FULL_OWNER_SECRETS: IUnitSecrets = {
  customUnitDefinition: {
    id: 'custom-owner',
    privateMarker: 'owner-construction',
  },
  criticalSlotManifest: manifest('owner'),
  weaponLocationById: OWNER_WEAPON_LOCATIONS,
  ammoConstruction: OWNER_AMMO,
  ...EQUIPMENT_SECRETS,
};

const FULL_OPPONENT_SECRETS: IUnitSecrets = {
  customUnitDefinition: {
    id: 'custom-opponent',
    privateMarker: 'opponent-construction',
  },
  criticalSlotManifest: manifest('opponent'),
  weaponLocationById: OPPONENT_WEAPON_LOCATIONS,
  ammoConstruction: OPPONENT_AMMO,
  ...EQUIPMENT_SECRETS,
};

function fixture(
  ownerSecrets: IUnitSecrets = FULL_OWNER_SECRETS,
  opponentSecrets: IUnitSecrets = FULL_OPPONENT_SECRETS,
) {
  const baseline = JSON.parse(
    JSON.stringify(VALID_COMBAT_LIFECYCLE_EVENT_PAYLOADS.game_created),
  ) as IGameCreatedPayload;
  const event = {
    id: 'creation',
    gameId: 'custom-fog',
    sequence: 0,
    timestamp: '2026-09-09T00:00:00.000Z',
    type: GameEventType.GameCreated,
    turn: 0,
    phase: GamePhase.Initiative,
    payload: {
      ...baseline,
      units: [
        {
          ...baseline.units[0],
          id: 'owner-unit',
          side: GameSide.Player,
          unitRef: 'custom-owner',
          ...ownerSecrets,
        },
        {
          ...baseline.units[0],
          id: 'opponent-unit',
          side: GameSide.Opponent,
          unitRef: 'custom-opponent',
          ...opponentSecrets,
        },
      ],
    },
  } as unknown as IGameEvent;
  const state = {
    ...deriveState(event.gameId, [event]),
    sideOwners: { [GameSide.Player]: 'owner', [GameSide.Opponent]: 'opponent' },
  };
  return { event, state };
}

function unitsOf(event: IGameEvent | null): readonly CreatedUnit[] {
  expect(event).not.toBeNull();
  return (event?.payload as IGameCreatedPayload).units;
}

function withoutSecrets(unit: CreatedUnit): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...unit };
  for (const field of OWNER_ONLY_FIELDS) delete copy[field];
  return copy;
}

/** The redacted unit keeps every public field, including `unitRef`, as-is. */
function expectRedacted(projected: CreatedUnit, original: CreatedUnit): void {
  for (const field of OWNER_ONLY_FIELDS) {
    expect(projected).not.toHaveProperty(field);
  }
  expect(projected.unitRef).toBe(original.unitRef);
  expect(projected).toEqual(withoutSecrets(original));
}

describe('custom construction visibility', () => {
  describe.each([
    ['visible', () => true],
    ['fogged', () => false],
  ])('when the opposing unit is %s', (_label, canSeeUnit) => {
    it.each(['owner', 'opponent'])(
      'reveals only the %s construction, weapon locations and ammo bins',
      (viewer) => {
        const { event, state } = fixture();
        const original = JSON.stringify(event);
        const filtered = filterEventForPlayer(event, viewer, state, {
          fogOfWar: true,
          canSeeUnit,
        });
        const other = viewer === 'owner' ? 'opponent' : 'owner';
        const serialized = JSON.stringify(filtered);
        expect(serialized).toContain(`${viewer}-construction`);
        expect(serialized).not.toContain(`${other}-construction`);
        // No hidden weapon id or ammo bin of the other side leaks anywhere.
        const otherPrefix = other === 'owner' ? 'as7d-' : 'hbk4g-';
        expect(serialized).not.toContain(otherPrefix);

        const units = unitsOf(filtered);
        const sourceUnits = (event.payload as IGameCreatedPayload).units;
        expect(units.map((unit) => unit.id)).toEqual([
          'owner-unit',
          'opponent-unit',
        ]);
        const own = viewer === 'owner' ? 0 : 1;
        // The viewer keeps its own unit exactly as the server seeded it.
        expect(units[own]).toEqual(sourceUnits[own]);
        expect(units[own].weaponLocationById).toEqual(
          own === 0 ? OWNER_WEAPON_LOCATIONS : OPPONENT_WEAPON_LOCATIONS,
        );
        expect(units[own].ammoConstruction).toEqual(
          own === 0 ? OWNER_AMMO : OPPONENT_AMMO,
        );
        expect(units[own].criticalSlotManifest).toBeDefined();
        expectRedacted(units[1 - own], sourceUnits[1 - own]);
        expect(JSON.stringify(event)).toBe(original);
      },
    );
  });

  it('redacts both units for spectator and unknown audiences', () => {
    const { event, state } = fixture();
    const original = JSON.stringify(event);
    const sourceUnits = (event.payload as IGameCreatedPayload).units;
    const spectator = filterEventForSpectator(event, state, { fogOfWar: true });
    const unknown = filterEventForPlayer(event, 'unknown', state, {
      fogOfWar: true,
      canSeeUnit: () => true,
    });
    for (const projected of [spectator, unknown]) {
      const serialized = JSON.stringify(projected);
      for (const field of OWNER_ONLY_FIELDS) {
        expect(serialized).not.toContain(field);
      }
      expect(serialized).not.toContain('as7d-');
      expect(serialized).not.toContain('hbk4g-');
      const units = unitsOf(projected);
      expect(units.map((unit) => unit.unitRef)).toEqual([
        'custom-owner',
        'custom-opponent',
      ]);
      units.forEach((unit, index) => expectRedacted(unit, sourceUnits[index]));
    }
    expect(JSON.stringify(event)).toBe(original);
  });

  it('sends each side only its own C3 network', () => {
    const { event, state } = fixture();
    const network = (side: GameSide, entityId: string) => ({
      networkId: `${side}-c3i-1`,
      type: 'improved',
      teamId: side,
      members: [{ entityId, teamId: side }],
    });
    const networked = {
      ...event,
      payload: {
        ...(event.payload as IGameCreatedPayload),
        c3Network: {
          networks: [
            network(GameSide.Player, 'owner-unit'),
            network(GameSide.Opponent, 'opponent-unit'),
          ],
        },
      },
    } as unknown as IGameEvent;
    const networksFor = (viewer: string) =>
      (
        filterEventForPlayer(networked, viewer, state, { fogOfWar: true })
          ?.payload as IGameCreatedPayload
      ).c3Network?.networks.map(({ networkId }) => networkId);

    expect(networksFor('owner')).toEqual(['player-c3i-1']);
    expect(networksFor('opponent')).toEqual(['opponent-c3i-1']);
    expect(networksFor('unknown')).toEqual([]);
  });

  it.each<OwnerOnlyField>(['weaponLocationById', 'ammoConstruction'])(
    'redacts %s for non-owners even when it is the only secret seeded',
    (field) => {
      const only = (secrets: IUnitSecrets): IUnitSecrets =>
        ({ [field]: secrets[field] }) as IUnitSecrets;
      const { event, state } = fixture(
        only(FULL_OWNER_SECRETS),
        only(FULL_OPPONENT_SECRETS),
      );
      const sourceUnits = (event.payload as IGameCreatedPayload).units;

      const ownerView = unitsOf(
        filterEventForPlayer(event, 'owner', state, {
          fogOfWar: true,
          canSeeUnit: () => true,
        }),
      );
      expect(ownerView[0]).toEqual(sourceUnits[0]);
      expect(ownerView[0][field]).toEqual(FULL_OWNER_SECRETS[field]);
      expectRedacted(ownerView[1], sourceUnits[1]);

      const opponentView = unitsOf(
        filterEventForPlayer(event, 'opponent', state, { fogOfWar: true }),
      );
      expectRedacted(opponentView[0], sourceUnits[0]);
      expect(opponentView[1]).toEqual(sourceUnits[1]);
      expect(opponentView[1][field]).toEqual(FULL_OPPONENT_SECRETS[field]);

      const spectatorView = unitsOf(
        filterEventForSpectator(event, state, { fogOfWar: true }),
      );
      spectatorView.forEach((unit, index) =>
        expectRedacted(unit, sourceUnits[index]),
      );
    },
  );

  it('replays a fogged log with no enemy construction without errors', () => {
    const { event, state } = fixture();
    const created = filterEventForPlayer(event, 'owner', state, {
      fogOfWar: true,
    }) as IGameEvent;
    const crit = {
      ...event,
      id: 'crit',
      sequence: 1,
      type: GameEventType.CriticalHitResolved,
      phase: GamePhase.WeaponAttack,
      payload: {
        unitId: 'opponent-unit',
        location: 'right_torso',
        slotIndex: 0,
        componentType: 'weapon',
        componentName: 'Weapon',
        effect: 'Weapon destroyed',
        destroyed: true,
      },
    } as IGameEvent;
    const replayed = deriveState(event.gameId, [created, crit]);
    const enemy = replayed.units['opponent-unit'];
    const own = replayed.units['owner-unit'];

    expect(enemy.criticalSlotManifest).toBeUndefined();
    expect(enemy.weaponLocationById).toBeUndefined();
    expect(Object.keys(enemy.ammoState ?? {})).toEqual([]);

    expect(own.criticalSlotManifest).toBeDefined();
    expect(own.weaponLocationById).toEqual(OWNER_WEAPON_LOCATIONS);
    expect(Object.keys(own.ammoState ?? {}).sort()).toEqual(
      OWNER_AMMO.map((bin) => bin.binId).sort(),
    );
    for (const bin of OWNER_AMMO) {
      expect(own.ammoState?.[bin.binId]).toMatchObject({
        weaponType: bin.weaponType,
        location: bin.location,
        remainingRounds: bin.maxRounds,
        maxRounds: bin.maxRounds,
      });
    }
  });

  it('preserves the existing full-visibility contract when fog is off', () => {
    const { event, state } = fixture();
    expect(
      filterEventForPlayer(event, 'owner', state, { fogOfWar: false }),
    ).toBe(event);
    expect(
      filterEventForPlayer(event, 'unknown', state, { fogOfWar: false }),
    ).toBe(event);
    expect(filterEventForSpectator(event, state, { fogOfWar: false })).toBe(
      event,
    );
  });
});
