/**
 * Match creation normalises entity IDs before persistence. A copied
 * identity must already equal the value the writer would store.
 * @spec openspec/specs/multiplayer-server/spec.md
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { z } from 'zod';

export const MultiplayerEntityIdSchema = z.string().trim().min(1).max(128);
