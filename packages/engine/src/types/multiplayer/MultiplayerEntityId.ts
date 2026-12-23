/**
 * Match creation normalises entity IDs before persistence. A copied
 * identity must already equal the value the writer would store.
 */
import { z } from 'zod';

export const MultiplayerEntityIdSchema = z.string().trim().min(1).max(128);
