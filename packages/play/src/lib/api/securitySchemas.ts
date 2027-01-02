import { z } from 'zod';

import {
  COOP_FORCE_UNIT_LIMIT,
  COOP_MISSION_UNIT_LIMIT,
  MISSION_DEPLOY_LIMIT,
} from '@/lib/campaign/coop/missionPlaces';
import { environmentalConditionsSchema } from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  EXISTING_IDENTITY_PASSWORD_MAX_LENGTH,
  DISPLAY_NAME_MAX_LENGTH,
} from '@/services/vault/identityLimits';
import { CUSTOM_OBJECTIVE_MAX_LENGTH, TerrainPreset } from '@/types/encounter';
import {
  battleRadiusSchema,
  battleTurnLimitSchema,
  mapNumberSchema,
} from '@/types/gameplay/BattleLimits';
import { FOG_DETAILS } from '@/types/gameplay/FogView';
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import {
  defaultSeats,
  hasTwoSides,
  MAX_SIDE_SEATS,
  seatLayoutSpec,
  TeamLayoutSchema,
} from '@/types/multiplayer/Lobby';
import { MultiplayerEntityIdSchema } from '@/types/multiplayer/MultiplayerEntityId';
import {
  PilotedUnitSchema,
  UnitPickSchema,
} from '@/types/multiplayer/UnitPick';
import { ALL_GAME_SIDES } from '@/utils/gameplay/battleSides';
import { oneSideEachRefusal } from '@/utils/gameplay/hiddenInformation';
import { importedBoardSchema } from '@/utils/gameplay/importedBoard';
import { minefieldSettingSchema } from '@/utils/gameplay/minefields/minefieldSetting';
import { encounterMissionSchema } from '@/utils/gameplay/objectives/missionCondition';
import { SANDBOX_ONLY } from '@/utils/gameplay/rectangleDoors';

const ExistingIdentityPassword = z
  .string()
  .min(1)
  .max(EXISTING_IDENTITY_PASSWORD_MAX_LENGTH);
const NewPassword = z
  .string()
  .min(PASSWORD_MIN_LENGTH)
  .max(PASSWORD_MAX_LENGTH);

const LocalSeatIdSchema = z.enum(['local-seat-1', 'local-seat-2']);
const LocalSeatOperatorFields = {
  seatId: LocalSeatIdSchema,
  /** Absent when this device's identity has no password. */
  operatorPassword: ExistingIdentityPassword.optional(),
  expectedGeneration: z
    .number()
    .int()
    .nonnegative()
    .max(Number.MAX_SAFE_INTEGER),
  operationId: MultiplayerEntityIdSchema,
};

export const LocalSeatBodySchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('mint'),
      seatId: LocalSeatIdSchema,
      password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
      ttlMs: z.number().int().positive().max(3_600_000).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('provision'),
      ...LocalSeatOperatorFields,
      password: NewPassword,
      label: z.string().trim().min(1).max(DISPLAY_NAME_MAX_LENGTH),
    })
    .strict(),
  z
    .object({ action: z.literal('revoke'), ...LocalSeatOperatorFields })
    .strict(),
]);

const OptionalDisplayName = z
  .string()
  .trim()
  .min(1)
  .max(DISPLAY_NAME_MAX_LENGTH)
  .optional();

const OptionalEntityIdSchema = MultiplayerEntityIdSchema.nullable().optional();

export const TokenIssueBodySchema = z
  .object({
    /** Absent when this device's identity has no password. */
    password: ExistingIdentityPassword.optional(),
    displayName: OptionalDisplayName,
    ttlMs: z
      .number()
      .finite()
      .int()
      .positive()
      .max(6 * 60 * 60 * 1000)
      .optional(),
  })
  .strict();

export const UnlockIdentityBodySchema = z
  .object({
    password: ExistingIdentityPassword,
  })
  .strict();

export const IdentityPasswordBodySchema = z
  .object({
    currentPassword: ExistingIdentityPassword.optional(),
    newPassword: NewPassword.optional(),
  })
  .strict();

const SideAssignmentSchema = z
  .object({
    playerId: MultiplayerEntityIdSchema,
    side: z.enum(GameSide),
  })
  .strict();

const HexCoordinateSchema = z
  .object({
    q: z.number().finite().int().min(-50).max(50),
    r: z.number().finite().int().min(-50).max(50),
  })
  .strict();

const PlacedUnitFields = {
  unitId: MultiplayerEntityIdSchema,
  name: z.string().trim().min(1).max(128).optional(),
  startHex: HexCoordinateSchema.optional(),
};

/** A co-op unit: its pilot's abilities come from the server's records only. */
const CoopUnitBootstrapEntrySchema = PilotedUnitSchema.extend({
  ...PlacedUnitFields,
  side: z.enum(['player', 'opponent']),
});

/** A hosted unit may also name its pilot's abilities and their choices. */
const MatchUnitBootstrapEntrySchema = UnitPickSchema.extend({
  ...PlacedUnitFields,
  side: z.enum(GameSide),
  designatedTargetId: MultiplayerEntityIdSchema.optional(),
});

const MatchConfigSchema = z
  .object({
    mapRadius: battleRadiusSchema,
    mapHalfWidth: z.never(SANDBOX_ONLY).optional(),
    terrain: z.enum(TerrainPreset).optional(),
    mapNumber: mapNumberSchema.optional(),
    board: importedBoardSchema.optional(),
    onGeneratedMap: z.literal(true).optional(),
    turnLimit: battleTurnLimitSchema(1),
    crippleThreshold: z.number().int().min(1).max(100).optional(),
    forceRetreat: z.literal(true).optional(),
    customObjective: z.string().max(CUSTOM_OBJECTIVE_MAX_LENGTH).optional(),
    mission: encounterMissionSchema.optional(),
    fogOfWar: z.boolean().optional(),
    fogDetail: z.enum(FOG_DETAILS).optional(),
    optionalRules: z.array(z.string().trim().min(1).max(80)).max(32).optional(),
    environmentalConditions: environmentalConditionsSchema.optional(),
    minefields: minefieldSettingSchema.optional(),
    unitsPerPlayer: z.number().int().min(1).max(MAX_SIDE_SEATS).optional(),
    contractId: OptionalEntityIdSchema,
    scenarioId: OptionalEntityIdSchema,
    encounterId: OptionalEntityIdSchema,
  })
  .strict()
  .refine(({ board, mapRadius }) => !board || board.radius === mapRadius, {
    message: 'The board does not have the size of the map',
    path: ['board'],
  })
  .refine(({ board, onGeneratedMap }) => !onGeneratedMap || board, {
    message: 'A generated map comes with its board',
    path: ['onGeneratedMap'],
  });

const CampaignRosterUnitSchema = z
  .object({
    unitId: MultiplayerEntityIdSchema,
    designation: z.string().trim().min(1).max(128),
    status: z.enum(['operational', 'damaged', 'destroyed']),
    unitRef: MultiplayerEntityIdSchema.optional(),
    unitSource: z.enum(['canonical', 'custom']).optional(),
    // The library version pinned at enroll, which the co-op builder copies
    // onto each unit that has one: optional, and a positive integer when
    // present, the same type the campaign baseline schema pack gives it.
    // Any other unknown key still fails the strict object.
    sourceVersion: z.number().int().positive().optional(),
  })
  .strict();

const CampaignRosterPilotSchema = z
  .object({
    pilotId: MultiplayerEntityIdSchema,
    name: z.string().trim().min(1).max(128),
  })
  .strict();

const CampaignAcceptedContractSchema = z
  .object({
    contractId: MultiplayerEntityIdSchema,
    name: z.string().trim().min(1).max(128),
    employerFactionId: MultiplayerEntityIdSchema,
  })
  .strict();

const CampaignAuthoritativeStateSchema = z
  .object({
    campaignId: MultiplayerEntityIdSchema,
    day: z.number().finite().int().nonnegative(),
    balance: z.number().finite(),
    rosterUnits: z.record(z.string(), CampaignRosterUnitSchema),
    forceUnits: z
      .record(z.string(), z.array(MultiplayerEntityIdSchema))
      .optional(),
    forceCommand: z
      .record(
        z.string(),
        z
          .object({
            commanderId: MultiplayerEntityIdSchema.optional(),
            parentForceId: MultiplayerEntityIdSchema.optional(),
          })
          .strict(),
      )
      .optional(),
    pilots: z.record(z.string(), CampaignRosterPilotSchema),
    contracts: z.record(z.string(), CampaignAcceptedContractSchema),
    factionStanding: z.record(z.string(), z.number().finite()),
    salvagePool: z.number().finite().nonnegative(),
  })
  .strict();

const CoopCampaignRegistrationSchema = z
  .object({
    campaignId: MultiplayerEntityIdSchema,
    state: CampaignAuthoritativeStateSchema,
    arbitrationMode: z.enum(['auto-approve', 'host-review']).optional(),
  })
  .strict();

const CreateMultiplayerMatchObjectSchema = z
  .object({
    config: MatchConfigSchema,
    displayName: OptionalDisplayName,
    playerIds: z.array(MultiplayerEntityIdSchema).min(1).max(8).optional(),
    sideAssignments: z.array(SideAssignmentSchema).min(1).max(8).optional(),
    unitBootstrap: z
      .array(MatchUnitBootstrapEntrySchema)
      .min(1)
      .max(8)
      .optional(),
    layout: TeamLayoutSchema.optional(),
    aiSlots: z.array(z.string().trim().min(1).max(64)).max(8).optional(),
    /** The seats played at the host's computer. Absent: the first free one. */
    hostSlots: z.array(z.string().trim().min(1).max(64)).max(8).optional(),
    hostSeatKind: z.enum(['human', 'spectator']).optional(),
    coopCampaign: CoopCampaignRegistrationSchema.optional(),
  })
  .strict();

export const CreateMultiplayerMatchBodySchema =
  CreateMultiplayerMatchObjectSchema.refine(
    (body) => body.layout !== undefined || body.playerIds !== undefined,
    {
      message: 'Either layout or playerIds is required',
      path: ['layout'],
    },
  )
    .refine((body) => body.layout !== undefined || body.aiSlots === undefined, {
      message: 'aiSlots require a layout',
      path: ['aiSlots'],
    })
    .refine(
      ({ layout, hostSlots, aiSlots = [], hostSeatKind, coopCampaign }) =>
        hostSlots === undefined ||
        (layout !== undefined &&
          coopCampaign === undefined &&
          hostSeatKind !== 'spectator' &&
          new Set([...hostSlots, ...aiSlots]).size ===
            hostSlots.length + aiSlots.length &&
          hostSlots.every((slotId) =>
            defaultSeats(layout).some((seat) => seat.slotId === slotId),
          )),
      {
        message: 'hostSlots name seats of the layout, each once',
        path: ['hostSlots'],
      },
    )
    .superRefine((body, ctx) => {
      const { layout, hostSlots = [], sideAssignments = [], config } = body;
      const held = (playerId: string) => ({ playerId, displayName: playerId });
      // Without a layout the sides are named player by player.
      const message = oneSideEachRefusal(
        layout === undefined
          ? sideAssignments.map(({ playerId, side }) => ({
              side,
              occupant: held(playerId),
            }))
          : defaultSeats(layout).map((seat) =>
              hostSlots.includes(seat.slotId)
                ? { ...seat, occupant: held('host') }
                : seat,
            ),
        config,
      );
      if (message)
        ctx.addIssue({
          code: 'custom',
          message,
          path: [layout === undefined ? 'sideAssignments' : 'hostSlots'],
        });
    })
    .refine(
      ({ layout, unitBootstrap = [] }) => {
        const count = layout ? seatLayoutSpec(layout).sides.length : 2;
        const sides = ALL_GAME_SIDES.slice(0, count);
        return unitBootstrap.every(({ side }) => sides.includes(side));
      },
      { message: 'A unit names a side with no seat', path: ['unitBootstrap'] },
    )
    .refine(
      ({ layout, config, unitBootstrap, coopCampaign }) =>
        !config.fogOfWar ||
        !layout ||
        unitBootstrap === undefined ||
        coopCampaign !== undefined,
      {
        message:
          'With hidden information each player chooses their own unit in the lobby',
        path: ['unitBootstrap'],
      },
    )
    .refine(
      ({ layout, config }) =>
        (!config.mission && config.customObjective === undefined) ||
        !layout ||
        hasTwoSides(layout),
      {
        message: 'An objective needs exactly two sides',
        path: ['config'],
      },
    )
    .refine(
      ({ layout, config, coopCampaign }) =>
        (config.unitsPerPlayer ?? 1) === 1 ||
        (layout !== undefined &&
          hasTwoSides(layout) &&
          coopCampaign === undefined),
      {
        message: 'Several units for each player need two sides',
        path: ['config', 'unitsPerPlayer'],
      },
    );

export const CreateCoopMissionMatchBodySchema =
  CreateMultiplayerMatchObjectSchema.extend({
    unitBootstrap: z
      .array(CoopUnitBootstrapEntrySchema)
      .min(1)
      .max(COOP_MISSION_UNIT_LIMIT),
    coopCampaign: z
      .object({
        campaignId: MultiplayerEntityIdSchema,
        sessionId: MultiplayerEntityIdSchema,
        missionId: MultiplayerEntityIdSchema,
        expectedHead: z
          .object({
            branchId: MultiplayerEntityIdSchema,
            revision: z
              .number()
              .int()
              .nonnegative()
              .max(Number.MAX_SAFE_INTEGER),
            effectiveGeneration: z
              .number()
              .int()
              .positive()
              .max(Number.MAX_SAFE_INTEGER),
          })
          .strict(),
        /** The host lets the other forces of this battle arrive later. */
        forcesArriveLater: z.literal(true).optional(),
        /**
         * The map was generated, so units start on open ground within reach
         * (`preferOpenStarts`). Only for making the opening: neither the match nor its events keep it.
         */
        onGeneratedMap: z.literal(true).optional(),
        contributions: z
          .array(
            z
              .object({
                forceId: MultiplayerEntityIdSchema,
                choice: z.enum(['deploy', 'command-hq']),
                unitIds: z
                  .array(MultiplayerEntityIdSchema)
                  .max(COOP_FORCE_UNIT_LIMIT),
              })
              .strict(),
          )
          .min(1)
          .max(MISSION_DEPLOY_LIMIT),
      })
      .strict(),
  }).refine(({ config }) => !config.onGeneratedMap, {
    message: 'A mission says this in coopCampaign',
    path: ['config', 'onGeneratedMap'],
  });

export type CreateCoopMissionMatchBody = z.infer<
  typeof CreateCoopMissionMatchBodySchema
>;

export type CreateMultiplayerMatchBody = z.infer<
  typeof CreateMultiplayerMatchBodySchema
>;
