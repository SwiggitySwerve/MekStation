import { SYNTHETIC_EVENT } from '../__fixtures__/ReplaySchemaRegistry.fixture';
import {
  ReplaySchemaRegistry,
  type IReplayEventSchemaRegistration,
} from '../ReplaySchemaRegistry';

/** The synthetic event's registration, with fresh lists and any patch. */
export function event(
  patch: Partial<IReplayEventSchemaRegistration> = {},
): IReplayEventSchemaRegistration {
  return {
    ...SYNTHETIC_EVENT,
    schemas: [...SYNTHETIC_EVENT.schemas],
    transitions: [...SYNTHETIC_EVENT.transitions],
    ...patch,
  };
}

export function registry(...events: IReplayEventSchemaRegistration[]) {
  return new ReplaySchemaRegistry({ events });
}
