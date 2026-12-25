/** The unit and pilot of one seat, as whoever sits there asks for them. */
import { z } from 'zod';

import { RangeBracket } from '@/types/gameplay/HexGridInterfaces';
import { SPA_UNIT_TYPES } from '@/types/pilot/SPADesignation';

import { MultiplayerEntityIdSchema } from './MultiplayerEntityId';

const PilotSkillSchema = z.number().finite().int().min(0).max(8).optional();
const PilotChoiceSchema = z.string().trim().min(1).max(64).optional();

/** A unit with its pilot's skills. */
export const PilotedUnitSchema = z.strictObject({
  unitRef: MultiplayerEntityIdSchema,
  pilotRef: MultiplayerEntityIdSchema.optional(),
  gunnery: PilotSkillSchema,
  piloting: PilotSkillSchema,
});

/** The pilot may also bring abilities and the choices they ask for. */
export const UnitPickSchema = PilotedUnitSchema.extend({
  abilities: z
    .array(z.string().trim().min(1).max(64))
    .max(32)
    .readonly()
    .optional(),
  designatedWeaponType: PilotChoiceSchema,
  designatedWeaponCategory: PilotChoiceSchema,
  designatedRangeBracket: z.enum(RangeBracket).optional(),
  designatedEnvironment: PilotChoiceSchema,
  designatedClusterWeaponType: PilotChoiceSchema,
  designatedUnitType: z.enum(SPA_UNIT_TYPES).optional(),
});
export type IUnitPick = z.infer<typeof UnitPickSchema>;
