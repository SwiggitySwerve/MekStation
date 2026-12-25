/**
 * Unit Export API - Export Unit as JSON
 *
 * GET /api/units/custom/:id/export - Export a custom unit as JSON file
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import {
  initializeApiDatabase,
  rejectUnexpectedMethod,
  sendCaughtApiError,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { exportSavedDesign } from '@/services/units/savedDesignExport';
import { ISerializedUnitEnvelope } from '@/types/persistence/UnitPersistence';

/**
 * Response types
 */
type ExportResponse = ISerializedUnitEnvelope;

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ExportResponse | ApiErrorResponse>,
): Promise<void> {
  if (!initializeApiDatabase(res)) return;

  if (rejectUnexpectedMethod(req, res, ['GET'])) return;

  const { id, download } = req.query;

  if (!id || typeof id !== 'string') {
    return res.status(400).json({ error: 'Missing unit ID' });
  }

  try {
    const design = exportSavedDesign(id);

    if (!design) {
      return res.status(404).json({ error: `Unit "${id}" not found` });
    }

    // If download query param is set, send as file download
    if (download === 'true') {
      const { chassis, variant } = design.record;
      const filename = `${chassis}-${variant}.json`.replace(
        /[^a-zA-Z0-9\-_.]/g,
        '-',
      );

      res.setHeader('Content-Type', 'application/json');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${filename}"`,
      );
    }

    return res.status(200).json(design.envelope);
  } catch (error) {
    sendCaughtApiError(res, error, 'Failed to export unit');
    return;
  }
}
