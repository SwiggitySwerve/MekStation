import type { z } from 'zod';

import type { IReplayEventSchemaRegistration } from './ReplaySchemaRegistry';

/** The schema id of a combat event with no revision after its baseline. */
export function combatBaselineSchemaId(eventType: string): string {
  return `combat.${eventType}.v1`;
}

/**
 * Registers each schema at version 1 under `schemaId(eventType)`, with no
 * transitions, in the order of `schemas`.
 */
export function baselinePack<TEventType extends string>(
  schemas: Readonly<Partial<Record<TEventType, z.ZodType>>>,
  schemaId: (eventType: TEventType) => string,
): readonly IReplayEventSchemaRegistration[] {
  return Object.freeze(
    (Object.entries(schemas) as [TEventType, z.ZodType][]).map(
      ([eventType, schema]) =>
        Object.freeze({
          eventType,
          targetSchemaVersion: 1,
          schemas: [
            {
              schemaVersion: 1,
              schemaId: schemaId(eventType),
              parse: (payload: unknown) => schema.parse(payload),
            },
          ],
          transitions: [],
        }),
    ),
  );
}
