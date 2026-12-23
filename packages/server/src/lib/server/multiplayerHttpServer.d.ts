import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import type { UrlWithParsedQuery } from 'node:url';

export interface IListener {
  readonly hostname: string;
  readonly port: number;
}

export interface IMultiplayerHttpServerOptions extends IListener {
  readonly packaged: boolean;
  readonly loadSameHostGuard: () => typeof import('../api/sameHostGuard');
  readonly loadServerRuntime: () => typeof import('./customServerRuntime');
  readonly guardEveryRequest?: boolean;
  readonly handleRequest: (
    req: IncomingMessage,
    res: ServerResponse,
    parsedUrl: UrlWithParsedQuery,
  ) => Promise<void>;
  readonly handleUpgrade?: (
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
    parsedUrl: UrlWithParsedQuery,
  ) => boolean;
}

export function resolveListener(options: {
  readonly packaged: boolean;
}): IListener;

export function startMultiplayerHttpServer(
  options: IMultiplayerHttpServerOptions,
): Promise<void>;
