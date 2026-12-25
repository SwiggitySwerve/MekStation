import type { NextApiRequest, NextApiResponse } from 'next';

import { isMatchNotFound } from '@/lib/multiplayer/server/IMatchStore';

/** The WebSocket URL of a match, on the host the request came to. */
export function matchSocketUrl(req: NextApiRequest, matchId: string): string {
  const host = req.headers.host ?? 'localhost:3600';
  const proto = req.headers['x-forwarded-proto'] === 'https' ? 'wss' : 'ws';
  return `${proto}://${host}/api/multiplayer/socket?matchId=${encodeURIComponent(matchId)}`;
}

/** Answers a match that could not be read: 404 when it does not exist, else 500. */
export function sendMatchLoadError(res: NextApiResponse, error: unknown): void {
  if (isMatchNotFound(error)) {
    res.status(404).json({ error: error.message });
    return;
  }
  res.status(500).json({
    error: error instanceof Error ? error.message : 'Failed to load match',
  });
}
