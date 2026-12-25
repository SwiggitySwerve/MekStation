// @generated — do not edit; run `npm run schema:gen` to regenerate.
// Source: public/data/equipment/_schema/unit-schema.json
// Regeneration: `node scripts/schema/generate-zod-schemas.mjs` (see `scripts/schema/generate-zod-schemas.mjs`).
//
// The schema-bridge CI job verifies
// these files match the JSON Schema source via `--check` mode.

import { z } from 'zod';

import { safeParseIssues } from '../safeParseIssues';
export const CURRENT_UNIT_SCHEMA_VERSION = '1.0.0';
const unitVersionError = (issue: { input?: unknown }) =>
  'Invalid schemaVersion ' +
  JSON.stringify(issue.input) +
  '; expected MAJOR.MINOR.PATCH with supported major ' +
  CURRENT_UNIT_SCHEMA_VERSION.split('.')[0];
const UnitSchemaVersion = z
  .string({ error: unitVersionError })
  .regex(new RegExp('^1\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(?![\\s\\S])'), {
    error: unitVersionError,
  })
  .optional()
  .describe(
    'Portable unit document version: strict MAJOR.MINOR.PATCH, supported major 1. Missing means 1.0.0; minor additions must be optional.',
  );
export const unitSchemaVersionOf = (unit: {
  readonly schemaVersion?: string;
}) => unit.schemaVersion ?? CURRENT_UNIT_SCHEMA_VERSION;
const SchemaDef_structureType = z
  .enum([
    'STANDARD',
    'ENDO_STEEL',
    'ENDO_STEEL_CLAN',
    'ENDO_COMPOSITE',
    'REINFORCED',
    'COMPOSITE',
    'INDUSTRIAL',
    'ENDO_COMPOSITE_CLAN',
  ])
  .describe('Internal structure type');
const SchemaDef_structureLocation = z.enum([
  'HEAD',
  'CENTER_TORSO',
  'LEFT_TORSO',
  'RIGHT_TORSO',
  'LEFT_ARM',
  'RIGHT_ARM',
  'LEFT_LEG',
  'RIGHT_LEG',
  'FRONT_LEFT_LEG',
  'FRONT_RIGHT_LEG',
  'REAR_LEFT_LEG',
  'REAR_RIGHT_LEG',
  'CENTER_LEG',
]);
const SchemaDef_componentTechBase = z.enum(['INNER_SPHERE', 'CLAN']);
const SchemaDef_standardArmorType = z
  .enum([
    'STANDARD',
    'FERRO_FIBROUS',
    'FERRO_FIBROUS_CLAN',
    'LIGHT_FERRO_FIBROUS',
    'HEAVY_FERRO_FIBROUS',
    'STEALTH',
    'REACTIVE',
    'REFLECTIVE',
    'HARDENED',
    'PRIMITIVE',
    'INDUSTRIAL',
    'HEAVY_INDUSTRIAL',
    'COMMERCIAL',
    'IMPACT_RESISTANT',
    'FERRO_LAMELLOR',
    'FIRE_RESISTANT',
    'MIMETIC',
    'STEALTH_IMPROVED',
    'STEALTH_PROTOTYPE',
    'REACTIVE_CLAN',
    'REFLECTIVE_CLAN',
    'BAR_2',
    'BAR_4',
    'BAR_5',
    'BAR_6',
    'BAR_7',
    'BAR_9',
    'BAR',
    'AEROSPACE',
    'PATCHWORK',
    'FERRO_ALUMINUM',
    'HEAVY_FERRO_ALUMINUM',
    'PRIMITIVE_AERO',
    'ANTI_PENETRATIVE_ABLATION',
    'BALLISTIC_REINFORCED',
    'BA_STANDARD_ADVANCED',
    'BA_STANDARD_PROTOTYPE',
    'BA_STEALTH_BASIC',
    'ELECTRIC_DISCHARGE',
    'FERRO_ALUMINUM_PROTO',
    'FERRO_CARBIDE',
    'FERRO_FIBROUS_PROTO',
    'HEAT_DISSIPATING',
    'IMPROVED_FERRO_ALUMINUM',
    'LAMELLOR_FERRO_CARBIDE',
    'LIGHT_FERRO_ALUMINUM',
    'STANDARD_PROTOMEK',
  ])
  .describe('Armor type');
const SchemaDef_battleArmorUnitType = z.enum([
  'BattleArmor',
  'Battle Armor',
  'BATTLEARMOR',
]);
const SchemaDef_capitalUnitType = z.enum([
  'DropShip',
  'JumpShip',
  'WarShip',
  'Space Station',
]);
const SchemaDef_infantryUnitType = z.literal('Infantry');
const SchemaDef_protoMechUnitType = z.literal('ProtoMech');
const SchemaDef_gunEmplacementUnitType = z.literal('Gun Emplacement');
const SchemaDef_buildingUnitType = z.literal('Building');
const SchemaDef_handheldUnitType = z.literal('Handheld Weapon');
const once = <T>(make: () => T): (() => T) => {
  let value: T | undefined;
  return () => (value ??= make());
};
const parseSchema1 = once(() => z.literal('PATCHWORK'));
const parseSchema2 = once(() => z.literal('BAR'));
const parseSchema3 = once(() =>
  z.object({ HEAD: z.enum(['INNER_SPHERE', 'CLAN']) }),
);
const parseSchema4 = once(() =>
  z.object({ CENTER_TORSO: z.enum(['INNER_SPHERE', 'CLAN']) }),
);
const parseSchema5 = once(() =>
  z.object({ LEFT_TORSO: z.enum(['INNER_SPHERE', 'CLAN']) }),
);
const parseSchema6 = once(() =>
  z.object({ RIGHT_TORSO: z.enum(['INNER_SPHERE', 'CLAN']) }),
);
const parseSchema7 = once(() =>
  z.object({ LEFT_ARM: z.enum(['INNER_SPHERE', 'CLAN']) }),
);
const parseSchema8 = once(() =>
  z.object({ RIGHT_ARM: z.enum(['INNER_SPHERE', 'CLAN']) }),
);
const parseSchema9 = once(() =>
  z.object({ LEFT_LEG: z.enum(['INNER_SPHERE', 'CLAN']) }),
);
const parseSchema10 = once(() =>
  z.object({ RIGHT_LEG: z.enum(['INNER_SPHERE', 'CLAN']) }),
);
const parseSchema11 = once(() =>
  z.object({ FRONT_LEFT_LEG: z.enum(['INNER_SPHERE', 'CLAN']) }),
);
const parseSchema12 = once(() =>
  z.object({ FRONT_RIGHT_LEG: z.enum(['INNER_SPHERE', 'CLAN']) }),
);
const parseSchema13 = once(() =>
  z.object({ REAR_LEFT_LEG: z.enum(['INNER_SPHERE', 'CLAN']) }),
);
const parseSchema14 = once(() =>
  z.object({ REAR_RIGHT_LEG: z.enum(['INNER_SPHERE', 'CLAN']) }),
);
const parseSchema15 = once(() =>
  z.object({ CENTER_LEG: z.enum(['INNER_SPHERE', 'CLAN']) }),
);
const unionBranches1 = once(() => [
  z.number().int().gte(0),
  z
    .object({ front: z.number().int().gte(0), rear: z.number().int().gte(0) })
    .strict(),
]);
const unionBranches2 = once(() => [z.string(), z.null()]);
const schemaClauses1 = once((): [z.ZodType, string][] => [
  [
    z.union([
      z.object({
        type: z
          .any()
          .refine(
            (value) => !safeParseIssues(parseSchema1(), value).success,
            'Invalid input: Should NOT be valid against schema',
          )
          .optional(),
        typeByLocation: z.never().optional(),
        typeByArc: z.never().optional(),
        techBaseByLocation: z.never().optional(),
      }),
      z.object({ paidTonnage: z.never().optional() }),
    ]),
    'armor.paidTonnage is not valid on patchwork armor',
  ],
  [
    z.union([
      z.object({
        type: z
          .any()
          .refine(
            (value) => !safeParseIssues(parseSchema2(), value).success,
            'Invalid input: Should NOT be valid against schema',
          )
          .optional(),
        byLocation: z.never().optional(),
        perTrooper: z.never().optional(),
        barRating: z.never().optional(),
        barMaterialRating: z.never().optional(),
        barRatingByLocation: z.never().optional(),
      }),
      z.object({ paidTonnage: z.never().optional() }),
    ]),
    'armor.paidTonnage is only valid on uniform BattleMech allocation or fighter/Small Craft byArc armor',
  ],
  [
    z.union([
      z.object({ type: z.literal('BAR') }),
      z.object({ barMaterialRating: z.never().optional() }),
    ]),
    'armor.barMaterialRating is only valid when armor.type is BAR',
  ],
  [
    z.union([
      z.object({ type: z.literal('PATCHWORK') }),
      z.object({ techBaseByLocation: z.never().optional() }),
    ]),
    'armor.techBaseByLocation is only valid when armor.type is PATCHWORK',
  ],
  [
    z.union([
      z.object({
        techBaseByLocation: z
          .any()
          .refine(
            (value) => !safeParseIssues(parseSchema3(), value).success,
            'Invalid input: Should NOT be valid against schema',
          )
          .optional(),
      }),
      z.object({ typeByLocation: z.object({ HEAD: z.number().int() }) }),
    ]),
    'armor.techBaseByLocation names HEAD, which armor.typeByLocation does not carry',
  ],
  [
    z.union([
      z.object({
        techBaseByLocation: z
          .any()
          .refine(
            (value) => !safeParseIssues(parseSchema4(), value).success,
            'Invalid input: Should NOT be valid against schema',
          )
          .optional(),
      }),
      z.object({
        typeByLocation: z.object({ CENTER_TORSO: z.number().int() }),
      }),
    ]),
    'armor.techBaseByLocation names CENTER_TORSO, which armor.typeByLocation does not carry',
  ],
  [
    z.union([
      z.object({
        techBaseByLocation: z
          .any()
          .refine(
            (value) => !safeParseIssues(parseSchema5(), value).success,
            'Invalid input: Should NOT be valid against schema',
          )
          .optional(),
      }),
      z.object({ typeByLocation: z.object({ LEFT_TORSO: z.number().int() }) }),
    ]),
    'armor.techBaseByLocation names LEFT_TORSO, which armor.typeByLocation does not carry',
  ],
  [
    z.union([
      z.object({
        techBaseByLocation: z
          .any()
          .refine(
            (value) => !safeParseIssues(parseSchema6(), value).success,
            'Invalid input: Should NOT be valid against schema',
          )
          .optional(),
      }),
      z.object({ typeByLocation: z.object({ RIGHT_TORSO: z.number().int() }) }),
    ]),
    'armor.techBaseByLocation names RIGHT_TORSO, which armor.typeByLocation does not carry',
  ],
  [
    z.union([
      z.object({
        techBaseByLocation: z
          .any()
          .refine(
            (value) => !safeParseIssues(parseSchema7(), value).success,
            'Invalid input: Should NOT be valid against schema',
          )
          .optional(),
      }),
      z.object({ typeByLocation: z.object({ LEFT_ARM: z.number().int() }) }),
    ]),
    'armor.techBaseByLocation names LEFT_ARM, which armor.typeByLocation does not carry',
  ],
  [
    z.union([
      z.object({
        techBaseByLocation: z
          .any()
          .refine(
            (value) => !safeParseIssues(parseSchema8(), value).success,
            'Invalid input: Should NOT be valid against schema',
          )
          .optional(),
      }),
      z.object({ typeByLocation: z.object({ RIGHT_ARM: z.number().int() }) }),
    ]),
    'armor.techBaseByLocation names RIGHT_ARM, which armor.typeByLocation does not carry',
  ],
  [
    z.union([
      z.object({
        techBaseByLocation: z
          .any()
          .refine(
            (value) => !safeParseIssues(parseSchema9(), value).success,
            'Invalid input: Should NOT be valid against schema',
          )
          .optional(),
      }),
      z.object({ typeByLocation: z.object({ LEFT_LEG: z.number().int() }) }),
    ]),
    'armor.techBaseByLocation names LEFT_LEG, which armor.typeByLocation does not carry',
  ],
  [
    z.union([
      z.object({
        techBaseByLocation: z
          .any()
          .refine(
            (value) => !safeParseIssues(parseSchema10(), value).success,
            'Invalid input: Should NOT be valid against schema',
          )
          .optional(),
      }),
      z.object({ typeByLocation: z.object({ RIGHT_LEG: z.number().int() }) }),
    ]),
    'armor.techBaseByLocation names RIGHT_LEG, which armor.typeByLocation does not carry',
  ],
  [
    z.union([
      z.object({
        techBaseByLocation: z
          .any()
          .refine(
            (value) => !safeParseIssues(parseSchema11(), value).success,
            'Invalid input: Should NOT be valid against schema',
          )
          .optional(),
      }),
      z.object({
        typeByLocation: z.object({ FRONT_LEFT_LEG: z.number().int() }),
      }),
    ]),
    'armor.techBaseByLocation names FRONT_LEFT_LEG, which armor.typeByLocation does not carry',
  ],
  [
    z.union([
      z.object({
        techBaseByLocation: z
          .any()
          .refine(
            (value) => !safeParseIssues(parseSchema12(), value).success,
            'Invalid input: Should NOT be valid against schema',
          )
          .optional(),
      }),
      z.object({
        typeByLocation: z.object({ FRONT_RIGHT_LEG: z.number().int() }),
      }),
    ]),
    'armor.techBaseByLocation names FRONT_RIGHT_LEG, which armor.typeByLocation does not carry',
  ],
  [
    z.union([
      z.object({
        techBaseByLocation: z
          .any()
          .refine(
            (value) => !safeParseIssues(parseSchema13(), value).success,
            'Invalid input: Should NOT be valid against schema',
          )
          .optional(),
      }),
      z.object({
        typeByLocation: z.object({ REAR_LEFT_LEG: z.number().int() }),
      }),
    ]),
    'armor.techBaseByLocation names REAR_LEFT_LEG, which armor.typeByLocation does not carry',
  ],
  [
    z.union([
      z.object({
        techBaseByLocation: z
          .any()
          .refine(
            (value) => !safeParseIssues(parseSchema14(), value).success,
            'Invalid input: Should NOT be valid against schema',
          )
          .optional(),
      }),
      z.object({
        typeByLocation: z.object({ REAR_RIGHT_LEG: z.number().int() }),
      }),
    ]),
    'armor.techBaseByLocation names REAR_RIGHT_LEG, which armor.typeByLocation does not carry',
  ],
  [
    z.union([
      z.object({
        techBaseByLocation: z
          .any()
          .refine(
            (value) => !safeParseIssues(parseSchema15(), value).success,
            'Invalid input: Should NOT be valid against schema',
          )
          .optional(),
      }),
      z.object({ typeByLocation: z.object({ CENTER_LEG: z.number().int() }) }),
    ]),
    'armor.techBaseByLocation names CENTER_LEG, which armor.typeByLocation does not carry',
  ],
]);

export const UnitContract = z
  .union([
    z
      .object({
        schemaVersion: UnitSchemaVersion,
        id: z
          .string()
          .regex(new RegExp('^\\S+$'))
          .min(1)
          .describe(
            'Unique identifier for the unit. The converter preserves source punctuation and Unicode, so IDs must be non-empty and whitespace-free.',
          ),
        chassis: z.string().min(1).describe("Chassis name (e.g., 'Atlas')"),
        model: z.string().describe("Model designation (e.g., 'AS7-D')"),
        variant: z.string().describe('Optional variant name').optional(),
        unitType: z
          .enum(['BattleMech', 'OmniMech', 'IndustrialMech'])
          .describe('Type of unit'),
        configuration: z
          .enum(['Biped', 'Quad', 'Tripod', 'LAM', 'QuadVee'])
          .describe('Mech configuration'),
        techBase: z
          .enum(['INNER_SPHERE', 'CLAN', 'MIXED'])
          .describe('Technology base'),
        rulesLevel: z
          .enum([
            'INTRODUCTORY',
            'STANDARD',
            'ADVANCED',
            'EXPERIMENTAL',
            'UNOFFICIAL',
          ])
          .describe('Rules level/complexity'),
        era: z.string().describe('BattleTech era identifier'),
        year: z
          .number()
          .int()
          .gte(1000)
          .lte(9999)
          .describe('Introduction year'),
        tonnage: z
          .number()
          .gte(0)
          .lte(250)
          .describe(
            'Unit tonnage; the anyOf rule retains a 250 t bound, with explicit Support Vehicle (600 t) and capital ship (2,500,000 t) exceptions.',
          ),
        engine: z
          .object({
            type: z
              .enum([
                'FUSION',
                'XL',
                'CLAN_XL',
                'LIGHT',
                'COMPACT',
                'XXL',
                'ICE',
                'FUEL_CELL',
                'FISSION',
                'FLYWHEEL',
                'BATTERY',
                'NONE',
                'STEAM',
              ])
              .describe('Engine type'),
            rating: z
              .number()
              .gte(0)
              .lte(1000)
              .describe(
                'Effective engine rating; support vehicles retain fractional tonnage times cruise MP',
              )
              .optional(),
          })
          .strict(),
        gyro: z
          .object({
            type: z
              .enum([
                'STANDARD',
                'XL',
                'COMPACT',
                'HEAVY_DUTY',
                'SUPERHEAVY',
                'NONE',
              ])
              .describe('Gyro type'),
          })
          .strict(),
        cockpit: z
          .enum([
            'STANDARD',
            'SMALL',
            'COMMAND_CONSOLE',
            'TORSO_MOUNTED',
            'PRIMITIVE',
            'INDUSTRIAL',
            'SUPERHEAVY',
            'SUPERHEAVY_TRIPOD',
            'INTERFACE',
            'VRRP',
            'QUADVEE',
            'PRIMITIVE_INDUSTRIAL',
            'DUAL',
            'TRIPOD',
            'SUPERHEAVY_INDUSTRIAL',
            'SUPERHEAVY_COMMAND_CONSOLE',
            'SMALL_COMMAND_CONSOLE',
            'TRIPOD_INDUSTRIAL',
            'SUPERHEAVY_TRIPOD_INDUSTRIAL',
          ])
          .describe('Cockpit type'),
        structure: z
          .object({
            type: SchemaDef_structureType,
            locationTonnage: z
              .record(z.string(), z.number().int().gte(1))
              .describe(
                'FrankenMek only: structure tonnage per location (MegaMek MtfFile.java:669-691)',
              )
              .optional(),
            typeByLocation: z
              .partialRecord(
                SchemaDef_structureLocation,
                SchemaDef_structureType,
              )
              .describe(
                'Explicit FrankenMek donor types; missing entries use native defaults. An absent map preserves legacy global structure behavior.',
              )
              .optional(),
          })
          .strict(),
        armor: z
          .object({
            type: SchemaDef_standardArmorType,
            sourceTechLevel: z.never().optional(),
            barRating: z
              .number()
              .int()
              .gte(2)
              .lte(10)
              .describe(
                'Explicit uniform support vehicle protection rating, independent of the armor material',
              )
              .optional(),
            barMaterialRating: z
              .number()
              .int()
              .gte(2)
              .lte(10)
              .describe(
                'Installed BAR material when its rating differs from the explicit protection or protection is absent. Legacy BAR armor uses barRating for both.',
              )
              .optional(),
            allocation: z
              .record(
                z.string(),
                z.any().superRefine((x, ctx) => {
                  const schemas = unionBranches1();
                  const { errors, failed } = schemas.reduce<{
                    errors: z.core.$ZodIssue[];
                    failed: number;
                  }>(
                    ({ errors, failed }, schema) =>
                      ((result) =>
                        result.error
                          ? {
                              errors: [...errors, ...result.error.issues],
                              failed: failed + 1,
                            }
                          : { errors, failed })(safeParseIssues(schema, x)),
                    { errors: [], failed: 0 },
                  );
                  const passed = schemas.length - failed;
                  if (passed !== 1) {
                    ctx.addIssue(
                      errors.length
                        ? {
                            path: [],
                            code: 'invalid_union',
                            errors: [errors],
                            message:
                              'Invalid input: Should pass single schema. Passed ' +
                              passed,
                          }
                        : {
                            path: [],
                            code: 'custom',
                            errors: [errors],
                            message:
                              'Invalid input: Should pass single schema. Passed ' +
                              passed,
                          },
                    );
                  }
                }),
              )
              .describe('Armor points per location')
              .optional(),
            byLocation: z
              .record(z.string(), z.number().int().gte(0))
              .describe('Armor points per vehicle location')
              .optional(),
            byArc: z
              .record(z.string(), z.number().int().gte(0))
              .describe('Armor points per aerospace arc')
              .optional(),
            typeByLocation: z
              .record(z.string(), z.number().int().gte(0))
              .describe('Patchwork armor types per installed vehicle location')
              .optional(),
            techBaseByLocation: z
              .partialRecord(
                SchemaDef_structureLocation,
                SchemaDef_componentTechBase,
              )
              .describe(
                "Patchwork mech armor tech base per location, parallel to typeByLocation (MegaMek MtfFile.java:483-525 reads each Patchwork line's armor type and tech level separately). Optional and never defaulted; present only when armor.type is PATCHWORK; its keys must be a subset of typeByLocation's keys. A typeByLocation location without an entry has unknown tech.",
              )
              .optional(),
            barRatingByLocation: z
              .record(z.string(), z.number().int().gte(2).lte(10))
              .describe('Support patchwork BAR per installed vehicle location')
              .optional(),
            typeByArc: z
              .record(z.string(), z.number().int().gte(-1))
              .describe(
                'Explicit BLK armor type codes per normalized source arc; includes sentinel -1. Distinct from armor points in byArc.',
              )
              .optional(),
            perTrooper: z.never().optional(),
            paidTonnage: z
              .number()
              .gte(0)
              .describe(
                'Optional editor paid armor tonnage (finite nonnegative tons, no default) for portable uniform BattleMech, fighter, and Small Craft saves (MegaMek 48fcb2f64 TestEntity.java:584-586,1020; TestAero.java:1108; TestSmallCraft.java:844; BLKFile.java:1371-1373; BLKSmallCraftFile.java:200-204). Distinct from allocated armor points; absent when omitted and invalid on patchwork or out-of-scope families.',
              )
              .optional(),
          })
          .strict()
          .and(
            z.union([
              z.object({
                allocation: z.record(
                  z.string(),
                  z.any().superRefine((x, ctx) => {
                    const schemas = unionBranches1();
                    const { errors, failed } = schemas.reduce<{
                      errors: z.core.$ZodIssue[];
                      failed: number;
                    }>(
                      ({ errors, failed }, schema) =>
                        ((result) =>
                          result.error
                            ? {
                                errors: [...errors, ...result.error.issues],
                                failed: failed + 1,
                              }
                            : { errors, failed })(safeParseIssues(schema, x)),
                      { errors: [], failed: 0 },
                    );
                    const passed = schemas.length - failed;
                    if (passed !== 1) {
                      ctx.addIssue(
                        errors.length
                          ? {
                              path: [],
                              code: 'invalid_union',
                              errors: [errors],
                              message:
                                'Invalid input: Should pass single schema. Passed ' +
                                passed,
                            }
                          : {
                              path: [],
                              code: 'custom',
                              errors: [errors],
                              message:
                                'Invalid input: Should pass single schema. Passed ' +
                                passed,
                            },
                      );
                    }
                  }),
                ),
              }),
              z.object({
                byLocation: z.record(z.string(), z.number().int().gte(0)),
              }),
              z.object({
                byArc: z.record(z.string(), z.number().int().gte(0)),
              }),
              z.object({ perTrooper: z.number().int().gte(0) }),
            ]),
          )
          .superRefine((value, ctx) => {
            for (const [clause, message] of schemaClauses1())
              if (!safeParseIssues(clause, value).success)
                ctx.addIssue({ code: 'custom', message });
          }),
        heatSinks: z
          .object({
            type: z
              .enum(['SINGLE', 'DOUBLE', 'DOUBLE_CLAN', 'COMPACT', 'LASER'])
              .describe('Heat sink type'),
            count: z
              .number()
              .int()
              .gte(0)
              .describe('Total number of heat sinks'),
          })
          .strict(),
        riscHeatSinkOverrideKit: z
          .boolean()
          .describe(
            'BattleMech RISC Heat Sink Override Kit installed (MegaMek 48fcb2f64 MtfFile.java:152,277-282,313,1645-1648; Mek.java:233,5326-5330,6619-6625). Optional top-level flag emitted only when true; absence means no kit and is never defaulted to false.',
          )
          .optional(),
        fullHeadEjection: z
          .boolean()
          .describe(
            'BattleMech Full Head Ejection System installed (MegaMek 48fcb2f64 MtfFile.java:273; Mek.java:231). Optional top-level flag emitted only when true.',
          )
          .optional(),
        movement: z
          .object({
            walk: z.number().int().gte(0).describe('Walking MP'),
            jump: z.number().int().gte(0).describe('Jumping MP'),
            jumpJetType: z
              .enum([
                'STANDARD',
                'IMPROVED',
                'PROTOTYPE_IMPROVED',
                'MECHANICAL',
                'UMU',
              ])
              .describe('Jump jet type')
              .optional(),
            enhancements: z
              .array(z.string())
              .describe('Movement enhancements (MASC, Supercharger, etc.)')
              .optional(),
          })
          .catchall(z.any()),
        equipment: z
          .array(
            z
              .object({
                id: z.string().describe('Equipment ID reference'),
                isAmmo: z
                  .boolean()
                  .describe('Optional mounted ammunition category evidence')
                  .optional(),
                name: z
                  .string()
                  .describe('Source display name for the mounted equipment')
                  .optional(),
                location: z.string().describe('Mounting location'),
                slots: z
                  .array(z.number().int())
                  .describe('Specific slot indices')
                  .optional(),
                unitLocation: z.never().optional(),
                isDWPMounted: z.never().optional(),
                isSquadSupportWeapon: z.never().optional(),
                isAPMMounted: z.never().optional(),
                shots: z.never().optional(),
                size: z.never().optional(),
                isRearMounted: z
                  .boolean()
                  .describe(
                    'Explicit weapon facing. If omitted, use the matching critical slot rear marker.',
                  )
                  .optional(),
                linkedAmmo: z
                  .string()
                  .describe('Linked ammunition ID')
                  .optional(),
                isRemovable: z
                  .boolean()
                  .describe(
                    'Whether the mounted item can be removed in the customizer',
                  )
                  .optional(),
                isOmniPodMounted: z
                  .boolean()
                  .describe(
                    'Whether the mounted item belongs to an OmniMech pod',
                  )
                  .optional(),
              })
              .strict(),
          )
          .describe('Mounted equipment list'),
        criticalSlots: z
          .record(
            z.string(),
            z.array(
              z.any().superRefine((x, ctx) => {
                const schemas = unionBranches2();
                const { errors, failed } = schemas.reduce<{
                  errors: z.core.$ZodIssue[];
                  failed: number;
                }>(
                  ({ errors, failed }, schema) =>
                    ((result) =>
                      result.error
                        ? {
                            errors: [...errors, ...result.error.issues],
                            failed: failed + 1,
                          }
                        : { errors, failed })(safeParseIssues(schema, x)),
                  { errors: [], failed: 0 },
                );
                const passed = schemas.length - failed;
                if (passed !== 1) {
                  ctx.addIssue(
                    errors.length
                      ? {
                          path: [],
                          code: 'invalid_union',
                          errors: [errors],
                          message:
                            'Invalid input: Should pass single schema. Passed ' +
                            passed,
                        }
                      : {
                          path: [],
                          code: 'custom',
                          errors: [errors],
                          message:
                            'Invalid input: Should pass single schema. Passed ' +
                            passed,
                        },
                  );
                }
              }),
            ),
          )
          .describe('Critical slot assignments per location'),
        quirks: z.array(z.string()).describe('Unit quirks').optional(),
        weaponQuirks: z
          .record(z.string(), z.array(z.string()))
          .describe(
            'Weapon quirks keyed by native LOCATION:SLOT:WEAPON_NAME; legacy name keys remain readable',
          )
          .optional(),
        fluff: z
          .object({
            overview: z.string().optional(),
            capabilities: z.string().optional(),
            history: z.string().optional(),
            deployment: z.string().optional(),
            variants: z.string().optional(),
            notableUnits: z.string().optional(),
            manufacturer: z.string().optional(),
            primaryFactory: z.string().optional(),
            systemManufacturer: z.record(z.string(), z.string()).optional(),
          })
          .strict()
          .describe('Fluff/flavor text')
          .optional(),
        isOmni: z.boolean().optional(),
        baseChassisHeatSinks: z
          .number()
          .int()
          .gte(-1)
          .describe(
            "OmniMek base chassis heat sinks exactly as the source states them (the MTF base chassis heat sinks line); -1 means unspecified. The loader's effective value is derived, not stored.",
          )
          .optional(),
        clanName: z
          .string()
          .describe(
            'Clan reporting name of the chassis (the MTF clanname line); present on Inner Sphere and Clan chassis alike',
          )
          .optional(),
        componentTechBases: z
          .object({
            chassis: SchemaDef_componentTechBase.optional(),
            gyro: SchemaDef_componentTechBase.optional(),
            engine: SchemaDef_componentTechBase.optional(),
            heatsink: SchemaDef_componentTechBase.optional(),
            targeting: SchemaDef_componentTechBase.optional(),
            myomer: SchemaDef_componentTechBase.optional(),
            movement: SchemaDef_componentTechBase.optional(),
            armor: SchemaDef_componentTechBase.optional(),
          })
          .strict()
          .describe('BattleMech Mixed Tech per-component tech base selections')
          .optional(),
        crewSeats: z
          .array(
            z
              .object({
                slotIndex: z.number().int().gte(0).lte(2),
                name: z.string().min(1),
                gunnery: z.number().int().gte(0).lte(8),
                piloting: z.number().int().gte(0).lte(8),
              })
              .strict(),
          )
          .max(3)
          .describe(
            'BattleMech Tripod/QuadVee crew seats the user assigned; unassigned seats are absent',
          )
          .optional(),
        omniPodHeatSinks: z.number().int().gte(0).optional(),
        baseChassisTurretWeight: z.number().gte(0).optional(),
        baseChassisTurret2Weight: z.number().gte(0).optional(),
        baseChassisSponsonPintleWeight: z.number().gte(0).optional(),
        baseChassisFireConWeight: z.number().gte(0).optional(),
        transporters: z.array(z.string()).optional(),
        fuel: z
          .number()
          .gte(0)
          .describe(
            'Source fuel quantity; support vehicles use tons, aerospace uses points.',
          )
          .optional(),
        fuelType: z.string().min(1).optional(),
        isTrailer: z.boolean().optional(),
        extraCrewSeats: z
          .number()
          .int()
          .gte(0)
          .describe(
            'Combat vehicle crew seats beyond the required crew (BLK extra_seats).',
          )
          .optional(),
        hasNoControlSystems: z.boolean().optional(),
        clanEngine: z.boolean().optional(),
        structuralTechRating: z.number().int().gte(0).lte(5).optional(),
        engineTechRating: z.number().int().gte(0).lte(5).optional(),
        armorTechRating: z.number().int().gte(0).lte(5).optional(),
        internalType: z.number().int().gte(-1).optional(),
        sourceDefinition: z
          .object({
            source: z.enum(['canonical', 'custom']),
            id: z.string().min(1),
            version: z.number().int().gte(1).optional(),
          })
          .strict()
          .describe(
            'Originating source definition, independent of editor or campaign instance identity',
          )
          .optional(),
        mulId: z
          .union([z.number().int(), z.string().regex(new RegExp('^[0-9-]+$'))])
          .describe(
            'Master Unit List identifier; legacy integer or lossless editor text',
          )
          .optional(),
        role: z.string().describe('Combat role').optional(),
        source: z.string().describe('Source book/publication').optional(),
      })
      .catchall(z.any())
      .describe(
        'Schema for serialized BattleTech unit definitions (BattleMechs, vehicles, etc.)',
      ),
    z
      .object({
        schemaVersion: UnitSchemaVersion,
        id: z
          .string()
          .regex(new RegExp('^\\S+$'))
          .min(1)
          .describe(
            'Unique identifier for the unit. The converter preserves source punctuation and Unicode, so IDs must be non-empty and whitespace-free.',
          ),
        chassis: z
          .string()
          .min(1)
          .describe("Chassis name (e.g., 'Atlas')")
          .optional(),
        model: z
          .string()
          .describe("Model designation (e.g., 'AS7-D')")
          .optional(),
        variant: z.string().describe('Optional variant name').optional(),
        unitType: z
          .enum([
            'ProtoMech',
            'Vehicle',
            'VTOL',
            'Aerospace',
            'Conventional Fighter',
            'Small Craft',
            'DropShip',
            'JumpShip',
            'WarShip',
            'Space Station',
            'Infantry',
            'Battle Armor',
            'BattleArmor',
            'Support Vehicle',
            'SupportVehicle',
            'ConventionalFighter',
            'SmallCraft',
            'BATTLEARMOR',
            'Gun Emplacement',
            'Building',
            'Handheld Weapon',
          ])
          .describe('Type of unit'),
        configuration: z
          .enum(['Biped', 'Quad', 'Tripod', 'LAM', 'QuadVee'])
          .describe('Mech configuration')
          .optional(),
        techBase: z
          .enum(['INNER_SPHERE', 'CLAN', 'MIXED'])
          .describe('Technology base')
          .optional(),
        rulesLevel: z
          .enum([
            'INTRODUCTORY',
            'STANDARD',
            'ADVANCED',
            'EXPERIMENTAL',
            'UNOFFICIAL',
          ])
          .describe('Rules level/complexity')
          .optional(),
        era: z.string().describe('BattleTech era identifier').optional(),
        year: z
          .number()
          .int()
          .gte(1000)
          .lte(9999)
          .describe('Introduction year')
          .optional(),
        tonnage: z
          .number()
          .gte(0)
          .describe(
            'Unit tonnage; the anyOf rule retains a 250 t bound, with explicit Support Vehicle (600 t) and capital ship (2,500,000 t) exceptions.',
          )
          .optional(),
        engine: z
          .object({
            type: z
              .enum([
                'FUSION',
                'XL',
                'CLAN_XL',
                'LIGHT',
                'COMPACT',
                'XXL',
                'ICE',
                'FUEL_CELL',
                'FISSION',
                'FLYWHEEL',
                'BATTERY',
                'NONE',
                'STEAM',
              ])
              .describe('Engine type'),
            rating: z
              .number()
              .gte(0)
              .lte(1000)
              .describe(
                'Effective engine rating; support vehicles retain fractional tonnage times cruise MP',
              )
              .optional(),
          })
          .strict()
          .optional(),
        gyro: z
          .object({
            type: z
              .enum([
                'STANDARD',
                'XL',
                'COMPACT',
                'HEAVY_DUTY',
                'SUPERHEAVY',
                'NONE',
              ])
              .describe('Gyro type'),
          })
          .strict()
          .optional(),
        cockpit: z
          .enum([
            'STANDARD',
            'SMALL',
            'COMMAND_CONSOLE',
            'TORSO_MOUNTED',
            'PRIMITIVE',
            'INDUSTRIAL',
            'SUPERHEAVY',
            'SUPERHEAVY_TRIPOD',
            'INTERFACE',
            'VRRP',
            'QUADVEE',
            'PRIMITIVE_INDUSTRIAL',
            'DUAL',
            'TRIPOD',
            'SUPERHEAVY_INDUSTRIAL',
            'SUPERHEAVY_COMMAND_CONSOLE',
            'SMALL_COMMAND_CONSOLE',
            'TRIPOD_INDUSTRIAL',
            'SUPERHEAVY_TRIPOD_INDUSTRIAL',
          ])
          .describe('Cockpit type')
          .optional(),
        structure: z
          .object({
            type: SchemaDef_structureType,
            locationTonnage: z
              .record(z.string(), z.number().int().gte(1))
              .describe(
                'FrankenMek only: structure tonnage per location (MegaMek MtfFile.java:669-691)',
              )
              .optional(),
            typeByLocation: z
              .partialRecord(
                SchemaDef_structureLocation,
                SchemaDef_structureType,
              )
              .describe(
                'Explicit FrankenMek donor types; missing entries use native defaults. An absent map preserves legacy global structure behavior.',
              )
              .optional(),
          })
          .strict()
          .optional(),
        armor: z
          .object({
            type: z
              .union([
                SchemaDef_standardArmorType,
                z.enum([
                  'FERRO_CARBIDE',
                  'LAMELLOR_FERRO_CARBIDE',
                  'IMPROVED_FERRO_ALUMINUM',
                ]),
              ])
              .describe('Armor type'),
            sourceTechLevel: z.number().int().gte(-1).optional(),
            barRating: z
              .number()
              .int()
              .gte(2)
              .lte(10)
              .describe(
                'Explicit uniform support vehicle protection rating, independent of the armor material',
              )
              .optional(),
            barMaterialRating: z
              .number()
              .int()
              .gte(2)
              .lte(10)
              .describe(
                'Installed BAR material when its rating differs from the explicit protection or protection is absent. Legacy BAR armor uses barRating for both.',
              )
              .optional(),
            allocation: z
              .record(
                z.string(),
                z.any().superRefine((x, ctx) => {
                  const schemas = unionBranches1();
                  const { errors, failed } = schemas.reduce<{
                    errors: z.core.$ZodIssue[];
                    failed: number;
                  }>(
                    ({ errors, failed }, schema) =>
                      ((result) =>
                        result.error
                          ? {
                              errors: [...errors, ...result.error.issues],
                              failed: failed + 1,
                            }
                          : { errors, failed })(safeParseIssues(schema, x)),
                    { errors: [], failed: 0 },
                  );
                  const passed = schemas.length - failed;
                  if (passed !== 1) {
                    ctx.addIssue(
                      errors.length
                        ? {
                            path: [],
                            code: 'invalid_union',
                            errors: [errors],
                            message:
                              'Invalid input: Should pass single schema. Passed ' +
                              passed,
                          }
                        : {
                            path: [],
                            code: 'custom',
                            errors: [errors],
                            message:
                              'Invalid input: Should pass single schema. Passed ' +
                              passed,
                          },
                    );
                  }
                }),
              )
              .describe('Armor points per location')
              .optional(),
            byLocation: z
              .record(z.string(), z.number().int().gte(0))
              .describe('Armor points per vehicle location')
              .optional(),
            byArc: z
              .record(z.string(), z.number().int().gte(0))
              .describe('Armor points per aerospace arc')
              .optional(),
            typeByLocation: z
              .record(z.string(), z.number().int().gte(0))
              .describe('Patchwork armor types per installed vehicle location')
              .optional(),
            techBaseByLocation: z
              .partialRecord(
                SchemaDef_structureLocation,
                SchemaDef_componentTechBase,
              )
              .describe(
                "Patchwork mech armor tech base per location, parallel to typeByLocation (MegaMek MtfFile.java:483-525 reads each Patchwork line's armor type and tech level separately). Optional and never defaulted; present only when armor.type is PATCHWORK; its keys must be a subset of typeByLocation's keys. A typeByLocation location without an entry has unknown tech.",
              )
              .optional(),
            barRatingByLocation: z
              .record(z.string(), z.number().int().gte(2).lte(10))
              .describe('Support patchwork BAR per installed vehicle location')
              .optional(),
            typeByArc: z
              .record(z.string(), z.number().int().gte(-1))
              .describe(
                'Explicit BLK armor type codes per normalized source arc; includes sentinel -1. Distinct from armor points in byArc.',
              )
              .optional(),
            perTrooper: z
              .number()
              .int()
              .gte(0)
              .describe('Battle armor points per trooper')
              .optional(),
            paidTonnage: z
              .number()
              .gte(0)
              .describe(
                'Optional editor paid armor tonnage (finite nonnegative tons, no default) for portable uniform BattleMech, fighter, and Small Craft saves (MegaMek 48fcb2f64 TestEntity.java:584-586,1020; TestAero.java:1108; TestSmallCraft.java:844; BLKFile.java:1371-1373; BLKSmallCraftFile.java:200-204). Distinct from allocated armor points; absent when omitted and invalid on patchwork or out-of-scope families.',
              )
              .optional(),
          })
          .strict()
          .and(
            z.union([
              z.object({
                allocation: z.record(
                  z.string(),
                  z.any().superRefine((x, ctx) => {
                    const schemas = unionBranches1();
                    const { errors, failed } = schemas.reduce<{
                      errors: z.core.$ZodIssue[];
                      failed: number;
                    }>(
                      ({ errors, failed }, schema) =>
                        ((result) =>
                          result.error
                            ? {
                                errors: [...errors, ...result.error.issues],
                                failed: failed + 1,
                              }
                            : { errors, failed })(safeParseIssues(schema, x)),
                      { errors: [], failed: 0 },
                    );
                    const passed = schemas.length - failed;
                    if (passed !== 1) {
                      ctx.addIssue(
                        errors.length
                          ? {
                              path: [],
                              code: 'invalid_union',
                              errors: [errors],
                              message:
                                'Invalid input: Should pass single schema. Passed ' +
                                passed,
                            }
                          : {
                              path: [],
                              code: 'custom',
                              errors: [errors],
                              message:
                                'Invalid input: Should pass single schema. Passed ' +
                                passed,
                            },
                      );
                    }
                  }),
                ),
              }),
              z.object({
                byLocation: z.record(z.string(), z.number().int().gte(0)),
              }),
              z.object({
                byArc: z.record(z.string(), z.number().int().gte(0)),
              }),
              z.object({ perTrooper: z.number().int().gte(0) }),
            ]),
          )
          .superRefine((value, ctx) => {
            for (const [clause, message] of schemaClauses1())
              if (!safeParseIssues(clause, value).success)
                ctx.addIssue({ code: 'custom', message });
          })
          .optional(),
        heatSinks: z
          .object({
            type: z
              .enum(['SINGLE', 'DOUBLE', 'DOUBLE_CLAN', 'COMPACT', 'LASER'])
              .describe('Heat sink type'),
            count: z
              .number()
              .int()
              .gte(0)
              .describe('Total number of heat sinks'),
          })
          .strict()
          .optional(),
        riscHeatSinkOverrideKit: z
          .boolean()
          .describe(
            'BattleMech RISC Heat Sink Override Kit installed (MegaMek 48fcb2f64 MtfFile.java:152,277-282,313,1645-1648; Mek.java:233,5326-5330,6619-6625). Optional top-level flag emitted only when true; absence means no kit and is never defaulted to false.',
          )
          .optional(),
        fullHeadEjection: z
          .boolean()
          .describe(
            'BattleMech Full Head Ejection System installed (MegaMek 48fcb2f64 MtfFile.java:273; Mek.java:231). Optional top-level flag emitted only when true.',
          )
          .optional(),
        movement: z
          .object({
            walk: z.number().int().gte(0).describe('Walking MP').optional(),
            jump: z.number().int().gte(0).describe('Jumping MP').optional(),
            jumpJetType: z
              .enum([
                'STANDARD',
                'IMPROVED',
                'PROTOTYPE_IMPROVED',
                'MECHANICAL',
                'UMU',
              ])
              .describe('Jump jet type')
              .optional(),
            enhancements: z
              .array(z.string())
              .describe('Movement enhancements (MASC, Supercharger, etc.)')
              .optional(),
          })
          .catchall(z.any())
          .optional(),
        equipment: z
          .array(
            z
              .object({
                id: z.string().describe('Equipment ID reference'),
                isAmmo: z
                  .boolean()
                  .describe('Optional mounted ammunition category evidence')
                  .optional(),
                name: z
                  .string()
                  .describe('Source display name for the mounted equipment')
                  .optional(),
                location: z.string().describe('Mounting location'),
                slots: z
                  .array(z.number().int())
                  .describe('Specific slot indices')
                  .optional(),
                unitLocation: z.string().optional(),
                isDWPMounted: z.boolean().optional(),
                isSquadSupportWeapon: z.boolean().optional(),
                isAPMMounted: z.boolean().optional(),
                shots: z.number().int().gte(0).optional(),
                size: z.number().gte(0).optional(),
                isRearMounted: z
                  .boolean()
                  .describe(
                    'Explicit weapon facing. If omitted, use the matching critical slot rear marker.',
                  )
                  .optional(),
                linkedAmmo: z
                  .string()
                  .describe('Linked ammunition ID')
                  .optional(),
                isRemovable: z
                  .boolean()
                  .describe(
                    'Whether the mounted item can be removed in the customizer',
                  )
                  .optional(),
                isOmniPodMounted: z
                  .boolean()
                  .describe(
                    'Whether the mounted item belongs to an OmniMech pod',
                  )
                  .optional(),
              })
              .strict(),
          )
          .describe('Mounted equipment list')
          .optional(),
        criticalSlots: z
          .record(
            z.string(),
            z.array(
              z.any().superRefine((x, ctx) => {
                const schemas = unionBranches2();
                const { errors, failed } = schemas.reduce<{
                  errors: z.core.$ZodIssue[];
                  failed: number;
                }>(
                  ({ errors, failed }, schema) =>
                    ((result) =>
                      result.error
                        ? {
                            errors: [...errors, ...result.error.issues],
                            failed: failed + 1,
                          }
                        : { errors, failed })(safeParseIssues(schema, x)),
                  { errors: [], failed: 0 },
                );
                const passed = schemas.length - failed;
                if (passed !== 1) {
                  ctx.addIssue(
                    errors.length
                      ? {
                          path: [],
                          code: 'invalid_union',
                          errors: [errors],
                          message:
                            'Invalid input: Should pass single schema. Passed ' +
                            passed,
                        }
                      : {
                          path: [],
                          code: 'custom',
                          errors: [errors],
                          message:
                            'Invalid input: Should pass single schema. Passed ' +
                            passed,
                        },
                  );
                }
              }),
            ),
          )
          .describe('Critical slot assignments per location')
          .optional(),
        quirks: z.array(z.string()).describe('Unit quirks').optional(),
        weaponQuirks: z
          .record(z.string(), z.array(z.string()))
          .describe(
            'Weapon quirks keyed by native LOCATION:SLOT:WEAPON_NAME; legacy name keys remain readable',
          )
          .optional(),
        fluff: z
          .object({
            overview: z.string().optional(),
            capabilities: z.string().optional(),
            history: z.string().optional(),
            deployment: z.string().optional(),
            variants: z.string().optional(),
            notableUnits: z.string().optional(),
            manufacturer: z.string().optional(),
            primaryFactory: z.string().optional(),
            systemManufacturer: z.record(z.string(), z.string()).optional(),
          })
          .strict()
          .describe('Fluff/flavor text')
          .optional(),
        isOmni: z.boolean().optional(),
        baseChassisHeatSinks: z
          .number()
          .int()
          .gte(-1)
          .describe(
            "OmniMek base chassis heat sinks exactly as the source states them (the MTF base chassis heat sinks line); -1 means unspecified. The loader's effective value is derived, not stored.",
          )
          .optional(),
        clanName: z
          .string()
          .describe(
            'Clan reporting name of the chassis (the MTF clanname line); present on Inner Sphere and Clan chassis alike',
          )
          .optional(),
        componentTechBases: z
          .object({
            chassis: SchemaDef_componentTechBase.optional(),
            gyro: SchemaDef_componentTechBase.optional(),
            engine: SchemaDef_componentTechBase.optional(),
            heatsink: SchemaDef_componentTechBase.optional(),
            targeting: SchemaDef_componentTechBase.optional(),
            myomer: SchemaDef_componentTechBase.optional(),
            movement: SchemaDef_componentTechBase.optional(),
            armor: SchemaDef_componentTechBase.optional(),
          })
          .strict()
          .describe('BattleMech Mixed Tech per-component tech base selections')
          .optional(),
        crewSeats: z
          .array(
            z
              .object({
                slotIndex: z.number().int().gte(0).lte(2),
                name: z.string().min(1),
                gunnery: z.number().int().gte(0).lte(8),
                piloting: z.number().int().gte(0).lte(8),
              })
              .strict(),
          )
          .max(3)
          .describe(
            'BattleMech Tripod/QuadVee crew seats the user assigned; unassigned seats are absent',
          )
          .optional(),
        omniPodHeatSinks: z.number().int().gte(0).optional(),
        baseChassisTurretWeight: z.number().gte(0).optional(),
        baseChassisTurret2Weight: z.number().gte(0).optional(),
        baseChassisSponsonPintleWeight: z.number().gte(0).optional(),
        baseChassisFireConWeight: z.number().gte(0).optional(),
        transporters: z.array(z.string()).optional(),
        fuel: z
          .number()
          .gte(0)
          .describe(
            'Source fuel quantity; support vehicles use tons, aerospace uses points.',
          )
          .optional(),
        fuelType: z.string().min(1).optional(),
        isTrailer: z.boolean().optional(),
        extraCrewSeats: z
          .number()
          .int()
          .gte(0)
          .describe(
            'Combat vehicle crew seats beyond the required crew (BLK extra_seats).',
          )
          .optional(),
        hasNoControlSystems: z.boolean().optional(),
        clanEngine: z.boolean().optional(),
        structuralTechRating: z.number().int().gte(0).lte(5).optional(),
        engineTechRating: z.number().int().gte(0).lte(5).optional(),
        armorTechRating: z.number().int().gte(0).lte(5).optional(),
        internalType: z.number().int().gte(-1).optional(),
        sourceDefinition: z
          .object({
            source: z.enum(['canonical', 'custom']),
            id: z.string().min(1),
            version: z.number().int().gte(1).optional(),
          })
          .strict()
          .describe(
            'Originating source definition, independent of editor or campaign instance identity',
          )
          .optional(),
        mulId: z
          .union([z.number().int(), z.string().regex(new RegExp('^[0-9-]+$'))])
          .describe(
            'Master Unit List identifier; legacy integer or lossless editor text',
          )
          .optional(),
        role: z.string().describe('Combat role').optional(),
        source: z.string().describe('Source book/publication').optional(),
      })
      .catchall(z.any())
      .and(
        z.union([
          z.object({
            unitType: z
              .intersection(
                z.intersection(
                  z
                    .unknown()
                    .refine(
                      (value) =>
                        !safeParseIssues(SchemaDef_capitalUnitType, value)
                          .success,
                      'Invalid input: Should NOT be valid against schema',
                    ),
                  z.intersection(
                    z
                      .unknown()
                      .refine(
                        (value) =>
                          !safeParseIssues(SchemaDef_battleArmorUnitType, value)
                            .success,
                        'Invalid input: Should NOT be valid against schema',
                      ),
                    z
                      .unknown()
                      .refine(
                        (value) =>
                          !safeParseIssues(SchemaDef_infantryUnitType, value)
                            .success,
                        'Invalid input: Should NOT be valid against schema',
                      ),
                  ),
                ),
                z.intersection(
                  z.intersection(
                    z
                      .unknown()
                      .refine(
                        (value) =>
                          !safeParseIssues(SchemaDef_protoMechUnitType, value)
                            .success,
                        'Invalid input: Should NOT be valid against schema',
                      ),
                    z
                      .unknown()
                      .refine(
                        (value) =>
                          !safeParseIssues(
                            SchemaDef_gunEmplacementUnitType,
                            value,
                          ).success,
                        'Invalid input: Should NOT be valid against schema',
                      ),
                  ),
                  z.intersection(
                    z
                      .unknown()
                      .refine(
                        (value) =>
                          !safeParseIssues(SchemaDef_buildingUnitType, value)
                            .success,
                        'Invalid input: Should NOT be valid against schema',
                      ),
                    z
                      .unknown()
                      .refine(
                        (value) =>
                          !safeParseIssues(SchemaDef_handheldUnitType, value)
                            .success,
                        'Invalid input: Should NOT be valid against schema',
                      ),
                  ),
                ),
              )
              .optional(),
            armor: z
              .object({
                type: SchemaDef_standardArmorType.optional(),
                perTrooper: z.never().optional(),
                sourceTechLevel: z.never().optional(),
              })
              .optional(),
            equipment: z
              .array(
                z.object({
                  unitLocation: z.never().optional(),
                  isDWPMounted: z.never().optional(),
                  isSquadSupportWeapon: z.never().optional(),
                  isAPMMounted: z.never().optional(),
                  shots: z.never().optional(),
                  size: z.never().optional(),
                }),
              )
              .optional(),
            tonnage: z.number().lte(250).optional(),
          }),
          z.object({
            unitType: z.enum(['Support Vehicle', 'SupportVehicle']),
            armor: z
              .object({
                type: SchemaDef_standardArmorType.optional(),
                perTrooper: z.never().optional(),
                sourceTechLevel: z.never().optional(),
                paidTonnage: z.never().optional(),
              })
              .optional(),
            equipment: z
              .array(
                z.object({
                  unitLocation: z.never().optional(),
                  isDWPMounted: z.never().optional(),
                  isSquadSupportWeapon: z.never().optional(),
                  isAPMMounted: z.never().optional(),
                  shots: z.never().optional(),
                  size: z.never().optional(),
                }),
              )
              .optional(),
            tonnage: z.number().lte(600).optional(),
          }),
          z.object({
            unitType: SchemaDef_capitalUnitType,
            armor: z
              .object({
                perTrooper: z.never().optional(),
                sourceTechLevel: z.never().optional(),
                paidTonnage: z.never().optional(),
              })
              .optional(),
            equipment: z
              .array(
                z.object({
                  unitLocation: z.never().optional(),
                  isDWPMounted: z.never().optional(),
                  isSquadSupportWeapon: z.never().optional(),
                  isAPMMounted: z.never().optional(),
                  shots: z.never().optional(),
                  size: z.never().optional(),
                }),
              )
              .optional(),
            tonnage: z.number().lte(2500000).optional(),
            otherCrew: z.number().int().gte(0).optional(),
            driveCoreType: z.number().int().gte(0).lte(4).optional(),
            jumpRange: z.number().int().gte(0).optional(),
            hasSail: z.boolean().optional(),
            hasLFBattery: z.boolean().optional(),
            hasHPG: z.boolean().optional(),
            gravDecks: z.array(z.number().int().gte(0)).optional(),
            dockingCollars: z.number().int().gte(0).optional(),
            isModular: z.boolean().optional(),
          }),
          z.object({
            unitType: SchemaDef_battleArmorUnitType,
            armor: z.object({ paidTonnage: z.never().optional() }).optional(),
            tonnage: z.number().lte(250).optional(),
            weightClass: z.string().optional(),
            chassisType: z.enum(['BIPED', 'QUAD']).optional(),
            motionType: z.string().optional(),
            squadSize: z.number().int().gte(1).optional(),
            armorPerTrooper: z.number().int().gte(0).optional(),
            manipulators: z
              .object({
                rightArm: z.union([z.string(), z.null()]).optional(),
                leftArm: z.union([z.string(), z.null()]).optional(),
              })
              .strict()
              .optional(),
            hasAntiPersonnelMount: z.boolean().optional(),
            hasModularWeaponMount: z.boolean().optional(),
            clanChassis: z.boolean().optional(),
            isExoskeleton: z.boolean().optional(),
            clanExoWithoutHarJel: z.boolean().optional(),
            turretSize: z.number().int().gte(0).optional(),
            hasModularTurret: z.boolean().optional(),
            movement: z
              .object({
                groundMP: z.number().int().gte(0).optional(),
                jumpMP: z.number().int().gte(0).optional(),
                umuMP: z.number().int().gte(0).optional(),
                vtolMP: z.number().int().gte(0).optional(),
              })
              .optional(),
          }),
          z.object({
            unitType: SchemaDef_infantryUnitType,
            tonnage: z.number().lte(250).optional(),
            armor: z
              .object({
                type: SchemaDef_standardArmorType.optional(),
                perTrooper: z.never().optional(),
                sourceTechLevel: z.never().optional(),
                paidTonnage: z.never().optional(),
              })
              .optional(),
            equipment: z
              .array(
                z.object({
                  unitLocation: z.never().optional(),
                  isDWPMounted: z.never().optional(),
                  isSquadSupportWeapon: z.never().optional(),
                  isAPMMounted: z.never().optional(),
                  shots: z.never().optional(),
                  size: z.never().optional(),
                }),
              )
              .optional(),
            motiveType: z.string().min(1).optional(),
            motionType: z.string().min(1).optional(),
            beastMount: z.string().min(1).optional(),
            platoon: z
              .object({
                squadSize: z.number().int().gte(1),
                squadCount: z.number().int().gte(1),
                totalTroopers: z.number().int().gte(1),
              })
              .strict()
              .optional(),
            primaryWeapon: z
              .union([
                z.string().min(1),
                z
                  .object({ id: z.string().min(1), name: z.string().min(1) })
                  .strict(),
              ])
              .optional(),
            secondaryWeapon: z
              .object({
                id: z.string().min(1),
                name: z.string().min(1),
                count: z.number().int().gte(0),
              })
              .strict()
              .optional(),
            customArmorDamageDivisor: z.number().gt(0).optional(),
            damageDivisor: z.number().gt(0).optional(),
            armorKit: z.union([z.string(), z.null()]).optional(),
            armorFlags: z.array(z.string()).optional(),
            effectiveArmorFlags: z.array(z.string()).optional(),
            specializations: z.number().int().gte(0).lte(8191).optional(),
            augmentations: z.array(z.string()).optional(),
            prostheticEnhancements: z.record(z.string(), z.string()).optional(),
            prostheticEnhancementCounts: z
              .record(z.string(), z.number().int().gte(1))
              .optional(),
            srmMunition: z.string().optional(),
            disposableWeapon: z.string().min(1).optional(),
            customArmorName: z.string().min(1).optional(),
          }),
          z.object({
            unitType: SchemaDef_protoMechUnitType,
            armor: z
              .object({
                type: SchemaDef_standardArmorType.optional(),
                perTrooper: z.never().optional(),
                paidTonnage: z.never().optional(),
              })
              .optional(),
            equipment: z
              .array(
                z.object({
                  unitLocation: z.never().optional(),
                  isDWPMounted: z.never().optional(),
                  isSquadSupportWeapon: z.never().optional(),
                  isAPMMounted: z.never().optional(),
                  shots: z.never().optional(),
                  size: z.never().optional(),
                }),
              )
              .optional(),
            tonnage: z.number().lte(250).optional(),
          }),
          z.object({
            unitType: SchemaDef_gunEmplacementUnitType,
            armor: z.never().optional(),
            movement: z.never().optional(),
            equipment: z
              .array(
                z.object({
                  unitLocation: z.never().optional(),
                  isDWPMounted: z.never().optional(),
                  isSquadSupportWeapon: z.never().optional(),
                  isAPMMounted: z.never().optional(),
                  shots: z.never().optional(),
                  size: z.never().optional(),
                }),
              )
              .optional(),
            isTurret: z.boolean().optional(),
            tonnage: z.number().lte(0).optional(),
          }),
          z.object({
            unitType: SchemaDef_buildingUnitType,
            armor: z.never().optional(),
            movement: z.never().optional(),
            equipment: z
              .array(
                z.object({
                  unitLocation: z.never().optional(),
                  isDWPMounted: z.never().optional(),
                  isSquadSupportWeapon: z.never().optional(),
                  isAPMMounted: z.never().optional(),
                }),
              )
              .optional(),
            buildingType: z
              .enum(['Light', 'Medium', 'Heavy', 'Hardened', 'Wall'])
              .optional(),
            buildingClass: z
              .enum(['Building', 'Hangar', 'Fortress', 'Gun Emplacement'])
              .optional(),
            height: z.number().int().gte(0).optional(),
            constructionFactor: z.number().int().gte(0).optional(),
            armorPoints: z.number().int().gte(0).optional(),
            tonnage: z.number().lte(0).optional(),
          }),
          z.object({
            unitType: SchemaDef_handheldUnitType,
            armor: z.never().optional(),
            movement: z.never().optional(),
            equipment: z
              .array(
                z.object({
                  unitLocation: z.never().optional(),
                  isDWPMounted: z.never().optional(),
                  isSquadSupportWeapon: z.never().optional(),
                  isAPMMounted: z.never().optional(),
                }),
              )
              .optional(),
            armorPoints: z.number().int().gte(0).optional(),
            tonnage: z.number().lte(250).optional(),
          }),
        ]),
      )
      .describe(
        'Schema for serialized BattleTech unit definitions (BattleMechs, vehicles, etc.)',
      ),
  ])
  .describe(
    'Schema for serialized BattleTech unit definitions (BattleMechs, vehicles, etc.)',
  );
export type UnitContract = z.infer<typeof UnitContract>;
