/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import handler from '@/pages/api/equipment';

import { parseSuccessResponse } from './apiTestHelpers';

// This file never opens the equipment list, so the endpoint meets an empty catalog
// as it does right after the server starts.
it('finds a record by id before anyone has opened the equipment list', async () => {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'GET',
    query: { id: 'ac-15' },
  });

  await handler(req, res);

  expect(res._getStatusCode()).toBe(200);
  expect(parseSuccessResponse(res).data).toMatchObject({
    id: 'ac-15',
    name: 'AC/15',
  });
});
