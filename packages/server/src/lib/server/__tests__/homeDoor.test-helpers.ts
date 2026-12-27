import type { IncomingMessage } from 'node:http';

import { request } from 'node:http';

export interface IReply {
  status: number;
  headers: IncomingMessage['headers'];
  body: string;
}

/** One request to a loopback port; fetch cannot set Host. */
export function send(
  port: number,
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: string,
): Promise<IReply> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, method, path, headers, agent: false },
      (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: text,
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

/** The cookies a reply sets, as one request header. */
export const cookiesOf = (reply: IReply): string =>
  reply.headers['set-cookie']?.map((c) => c.split(';')[0]).join('; ') ?? '';
