import type { Request } from '@playwright/test';

import { gunzipSync } from 'node:zlib';

/** The text a request sent, unpacked: the app gzips its campaign saves. */
export function sentText(request: Request): string | null {
  if (request.headers()['content-encoding'] !== 'gzip')
    return request.postData();
  const packed = request.postDataBuffer();
  return packed && gunzipSync(packed).toString('utf8');
}

/** The JSON a request sent, or null for a request without a body. */
export function sentJson(request: Request): unknown {
  return JSON.parse(sentText(request) ?? 'null');
}
