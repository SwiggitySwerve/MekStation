import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { ParsedUrlQuery } from 'node:querystring';
import type { Duplex } from 'node:stream';

/** The path and query of a request, as sent. */
export interface IRequestUrl {
  readonly pathname: string;
  /** Starts with "?", or is empty. */
  readonly search: string;
  readonly query: ParsedUrlQuery;
}

export function parseRequestUrl(target?: string): IRequestUrl;

export interface IListener {
  readonly hostname: string;
  readonly port: number;
}

export interface IMultiplayerHttpServerOptions extends IListener {
  readonly packaged: boolean;
  readonly loadSameHostGuard: () => typeof import('../api/sameHostGuard');
  readonly loadServerRuntime: () => typeof import('./customServerRuntime');
  readonly loadSoloStart?: () => typeof import('./soloStart');
  readonly guardEveryRequest?: boolean;
  readonly handleRequest: (
    req: IncomingMessage,
    res: ServerResponse,
    parsedUrl: IRequestUrl,
  ) => Promise<void>;
  readonly handleUpgrade?: (
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
    parsedUrl: IRequestUrl,
  ) => boolean;
}

export function resolveListener(options: {
  readonly packaged: boolean;
}): IListener;

export function startMultiplayerHttpServer(
  options: IMultiplayerHttpServerOptions,
): Promise<Server>;
