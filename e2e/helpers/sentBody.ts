import type { Request } from '@playwright/test';

import { gunzipSync } from 'node:zlib';

/** The text of a sent body, unpacked: the app gzips its campaign saves. */
export function bodyText(body: Buffer, encoding: string | undefined): string {
  return (encoding === 'gzip' ? gunzipSync(body) : body).toString('utf8');
}

/** The text a request sent. */
export function sentText(request: Request): string | null {
  const encoding = request.headers()['content-encoding'];
  if (!encoding) return request.postData();
  const body = request.postDataBuffer();
  return body && bodyText(body, encoding);
}

/** The JSON a request sent, or null for a request without a body. */
export function sentJson(request: Request): unknown {
  return JSON.parse(sentText(request) ?? 'null');
}
