import type {
  ITacticalCommand,
  ITacticalCommandContext,
} from '@/types/gameplay';

import { buildMovementStateOrderCommands } from './movementStateOrderCommands';
import { buildRuntimeAltitudeCommands } from './runtimeAltitudeCommands';

export function buildRuntimeMovementStateCommands(
  ctx: ITacticalCommandContext | undefined,
): readonly ITacticalCommand[] {
  return [
    ...buildRuntimeAltitudeCommands(ctx),
    ...buildMovementStateOrderCommands(ctx),
  ];
}
