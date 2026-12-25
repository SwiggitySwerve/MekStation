/**
 * Group Export API
 *
 * POST /api/units/custom/export - Read several custom units for one export file
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import {
  initializeApiDatabase,
  rejectUnexpectedMethod,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { parseBody } from '@/lib/api/security';
import { exportSavedDesign } from '@/services/units/savedDesignExport';
import {
  MAX_EXPORT_GROUP,
  type IUnitExportGroup,
} from '@/types/persistence/UnitPersistence';

const bodySchema = z.object({
  ids: z.array(z.string().min(1).max(200)).min(1).max(MAX_EXPORT_GROUP),
});

/** No design is added once an answer holds this many characters of them. */
const ANSWER_LIMIT = 4_000_000;

function readDesign(id: string) {
  try {
    return exportSavedDesign(id);
  } catch {
    // One damaged design must not cost the group its other designs.
    return null;
  }
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<IUnitExportGroup | ApiErrorResponse>,
): Promise<void> {
  if (rejectUnexpectedMethod(req, res, ['POST'])) return;
  const body = parseBody(
    bodySchema,
    req,
    res,
    `Send 1 to ${MAX_EXPORT_GROUP} design ids`,
    { includeDetails: false },
  );
  if (!body) return;
  if (!initializeApiDatabase(res)) return;

  const designs: IUnitExportGroup['designs'][number][] = [];
  let size = 0;
  for (const id of body.ids) {
    if (size >= ANSWER_LIMIT) break;
    const design = readDesign(id);
    designs.push(design && design.envelope);
    size += design?.record.data.length ?? 0;
  }
  res.status(200).json({ designs });
}

export const config = { api: { bodyParser: { sizeLimit: '64kb' } } };
