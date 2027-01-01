/* eslint-disable typescript-eslint/no-require-imports */
/* eslint-disable no-console */
/**
 * The HTTP listener and multiplayer socket both MekStation servers run on:
 * `server.js` (the app, in front of Next) and `startApiServer.ts` (the API
 * alone, without Next). It owns the listen address, the start-up refusals,
 * the same-host check in front of every API request and upgrade, the socket
 * credential check and the WebSocket itself. A caller supplies only how to
 * load the server runtime and what answers the remaining HTTP requests.
 *
 * Plain CommonJS so server.js can require it from the standalone image,
 * which ships this file as it is.
 *
 *   - Upgrade routing: we parse the request URL once, dispatch
 *     /api/multiplayer/socket through the WS server, and call
 *     `socket.destroy()` for any other upgrade path the caller does not
 *     take, so we don't keep dangling sockets.
 *   - Auth: an Ed25519-signed wire token carried in the
 *     `Sec-WebSocket-Protocol` header, plus a known `matchId`. A token
 *     in the query string is refused rather than accepted.
 *   - The `?seed=N` debug dice seed is refused in production: it is
 *     client-supplied and would let the caller pick the server's dice.
 *   - Stopping: SIGTERM and SIGINT finish what was begun, then exit 0. A
 *     container's first process gets no default for either signal. The desktop
 *     app sends the message 'stop' instead, for on Windows a signal only kills.
 *     It then has no time limit: the app asks the player how long to wait.
 *   - The home door (homeDoor.ts) is a second listener the host may open for
 *     one battle. It has its own, narrower rules; this listener's do not change.
 */

const { createServer, get: httpGet } = require('node:http');
const { parse: parseQuery } = require('node:querystring');

const { assertPortNotReserved } = require('./reservedPorts.js');
const {
  WS_PROTOCOL_VERSION,
  WS_SIGN_IN_REFUSED,
  readCredentialProtocol,
  traceSocket,
  verifyWireToken,
} = require('./socketCredential.js');

// Container deployments (only the Dockerfile sets this) may bind every
// interface through an exact opt-in; desktop and packaged runs keep the
// loopback-only rule. Electron always passes HOSTNAME=127.0.0.1, so an
// inherited flag cannot widen its listener. Any other value, or the flag
// without HOSTNAME=0.0.0.0, is ignored and the loopback rule applies. The
// same-host guard (packages/server/src/lib/api/sameHostGuard.ts) is unchanged in both modes.
const CONTAINER_LISTEN_FLAG = 'MEKSTATION_CONTAINER_LISTEN';
const CONTAINER_LISTEN_VALUE = 'all-interfaces';

function containerListenOptIn(raw, packaged) {
  const flag = process.env[CONTAINER_LISTEN_FLAG];
  if (flag === undefined) return false;
  if (packaged && flag === CONTAINER_LISTEN_VALUE && raw === '0.0.0.0') {
    console.log(
      `[mp-boot] CONTAINER_LISTEN_ALL_INTERFACES HOSTNAME="0.0.0.0" ${CONTAINER_LISTEN_FLAG}=${CONTAINER_LISTEN_VALUE}`,
    );
    return true;
  }
  console.log(
    `[mp-boot] ${CONTAINER_LISTEN_FLAG} ignored (value ${JSON.stringify(flag)}, HOSTNAME ${JSON.stringify(raw)}); loopback rule applies`,
  );
  return false;
}

function resolveListenerHostname(packaged) {
  const raw = process.env.HOSTNAME;
  if (containerListenOptIn(raw, packaged)) return '0.0.0.0';
  // prettier-ignore
  if (packaged ? raw !== undefined && raw !== '127.0.0.1' : raw !== undefined && raw !== 'localhost' && raw !== '127.0.0.1') {
    console.error(`[mp-boot] invalid HOSTNAME ${JSON.stringify(raw)}`);
    process.exit(1);
  }
  return packaged ? '127.0.0.1' : (raw ?? 'localhost');
}

/**
 * Refuse to start with fault controls outside a test, rather than ignore them:
 * a process that never starts cannot later come to honour them.
 * faultControlsStartup.test.ts proves it.
 */
function assertNoFaultControlsConfigured() {
  const configured = process.env.MEKSTATION_FAULT_CONTROLS;
  if (configured === undefined || configured.trim() === '') return;
  if (process.env.NODE_ENV === 'test') return;
  console.error(
    `[mp-boot] FAULT_CONTROLS_IN_PRODUCTION MEKSTATION_FAULT_CONTROLS=${configured}`,
  );
  process.exit(1);
}

/**
 * Where to listen, after the refusals that must come before anything is
 * loaded: fault configuration, an address wider than the loopback rule allows
 * and a reserved port each end the process. `packaged` applies the stricter
 * rule of a built server: 127.0.0.1 only, or the container opt-in.
 */
function resolveListener({ packaged }) {
  assertNoFaultControlsConfigured();
  const hostname = resolveListenerHostname(packaged);
  const port = parseInt(process.env.PORT ?? '3600', 10);
  try {
    assertPortNotReserved(port, 'PORT');
  } catch (error) {
    console.error(`[mp-boot] ${error.message}`);
    process.exit(1);
  }
  return { hostname, port };
}

/**
 * Read the `?seed=N` debug dice seed, and refuse it in production.
 *
 * The seed comes from a client, on the upgrade URL, and selects the dice for
 * the whole match: whoever chose it could compute every later server d6. It is
 * ignored, not fatal, because any client can send it and exiting would let one
 * request stop the server.
 */
function readDebugDiceSeed(parsedUrl, matchId) {
  const seedString = firstQueryValue(parsedUrl.query.seed);
  if (typeof seedString !== 'string' || seedString.length === 0) {
    return undefined;
  }
  if (process.env.NODE_ENV === 'production') {
    console.warn(
      `[mp-socket] DICE_SEED_REFUSED_IN_PRODUCTION matchId=${matchId ?? ''}`,
    );
    return undefined;
  }
  // Parse a finite integer; ignore anything else so a malformed query
  // cannot destabilize the handler.
  const seedValue = Number.parseInt(seedString, 10);
  return Number.isFinite(seedValue) ? seedValue : undefined;
}

const WS_UPGRADE_PATH = '/api/multiplayer/socket';
// Inbound frame cap for the match and campaign channels (one WebSocketServer).
// The ws default is 100 MiB, and a 95 MiB frame held the event loop for 5.2 s.
const WS_MAX_PAYLOAD_BYTES = 1024 * 1024;
const E2E_READY_PATH = '/__playwright_e2e_ready__';
const HOME_DOOR_PORT = 3816;
// Shorter than the ten seconds a container has before it is killed.
const STOP_LIMIT_MS = 5000;
const CLOSE_SERVICE_RESTART = 1012;
/** How long a stop waits for one client to take what was sent to it. */
const CLOSE_LIMIT_MS = 30_000;
// How long nobody must have asked for anything before the server does by itself
// what holds up every answer, and when it does so even if requests never pause.
const QUIET_MS = 500;
const QUIET_LATEST_MS = 10_000;
// The least time between two battles recovered at the start, for what came
// meanwhile. A page needs several turns of the event loop, so a single one
// would leave it waiting for all of them.
const LET_IN_MS = 25;

/**
 * The path and query of a request target, as sent and not normalized. A proxy
 * may send a whole address instead of a path.
 */
function parseRequestUrl(target = '/') {
  let path = target;
  if (/^https?:\/\//i.test(target)) {
    const { pathname, search } = new URL(target);
    path = pathname + search;
  }
  const [withoutHash] = path.split('#', 1);
  const queryStart = withoutHash.indexOf('?');
  const pathEnd = queryStart < 0 ? withoutHash.length : queryStart;
  const search = withoutHash.slice(pathEnd);
  return {
    pathname: withoutHash.slice(0, pathEnd) || '/',
    search,
    query: parseQuery(search.slice(1)),
  };
}

function isE2EReadyRequest(parsedUrl) {
  if (parsedUrl.pathname !== E2E_READY_PATH) return false;
  const requestRunId = firstQueryValue(parsedUrl.query.runId);
  return (
    process.env.NEXT_PUBLIC_E2E_MODE === 'true' &&
    typeof process.env.PLAYWRIGHT_E2E_RUN_ID === 'string' &&
    process.env.PLAYWRIGHT_E2E_RUN_ID.length > 0 &&
    requestRunId === process.env.PLAYWRIGHT_E2E_RUN_ID
  );
}

function sendWebSocketUpgradeRequired(res) {
  res.statusCode = 426;
  res.setHeader('Connection', 'Upgrade');
  res.setHeader('Upgrade', 'websocket');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(
    JSON.stringify({
      error: 'Upgrade Required',
      hint: `Open a WebSocket connection to ${WS_UPGRADE_PATH}?matchId=... with the credential in the Sec-WebSocket-Protocol header`,
    }),
  );
}

/**
 * Turn the runtime module (customServerRuntime.ts) into what a connection
 * needs. The first call opens the database.
 */
function prepareMultiplayerRuntime(runtimeModule) {
  // Under Next the socket graph holds its own copy of the SQLite service, which
  // only the API side initializes. initialize() is idempotent, and WAL lets
  // both connections share the one DATABASE_PATH file.
  runtimeModule.getSQLiteService().initialize();
  return {
    ...runtimeModule,
    // Made here, not defaulted in the bind function: a default would reach for
    // SQLite from every test that binds a socket without a database.
    campaignSessionMembership:
      runtimeModule.createCampaignSessionMembershipPort(),
  };
}

function firstQueryValue(value) {
  return Array.isArray(value) ? value[0] : value;
}

function sendTerminalSocketFrame(ws, matchId, code, reason, closeCode = 1011) {
  try {
    ws.send(
      JSON.stringify({
        kind: 'Error',
        matchId: matchId ?? '',
        ts: new Date().toISOString(),
        code,
        reason,
      }),
      { compress: false },
    );
    ws.send(
      JSON.stringify({
        kind: 'Close',
        matchId: matchId ?? '',
        ts: new Date().toISOString(),
        code,
        reason,
      }),
      { compress: false },
    );
  } catch {
    // Socket may already be half-closed.
  } finally {
    try {
      ws.close(closeCode, reason);
    } catch {
      // already closed
    }
  }
}

/**
 * Recover the multiplayer runtime if there is anything to recover, then listen.
 * Resolves with the server once listening has been requested.
 *
 *   - `loadSameHostGuard` returns sameHostGuard.ts. A server that cannot load
 *     the rule cannot enforce its boundary, so a failure stops the boot.
 *   - `loadServerRuntime` returns customServerRuntime.ts. A failure is logged
 *     and leaves HTTP up; the socket then answers `runtime-unavailable`.
 *   - `loadSoloStart` returns soloStart.ts. With it the server runtime is loaded
 *     at start only when something must be settled first. Otherwise it is loaded
 *     once the server is quiet if a battle is running, by the first request that
 *     needs one, by the first player whose credential is good, or when the host
 *     opens the home door.
 *   - `guardEveryRequest` applies the same-host rule to every HTTP request,
 *     for a server with no pages. Otherwise only API requests are judged.
 *   - `handleRequest(req, res, parsedUrl)` answers every other HTTP request.
 *   - `handleUpgrade(req, socket, head, parsedUrl)` may take an upgrade that
 *     is not the multiplayer socket by returning true.
 */
async function startMultiplayerHttpServer({
  hostname,
  port,
  packaged,
  loadSameHostGuard,
  loadServerRuntime,
  loadSoloStart,
  guardEveryRequest = false,
  handleRequest,
  handleUpgrade = () => false,
}) {
  let sameHostGuard;
  try {
    sameHostGuard = loadSameHostGuard();
  } catch (err) {
    console.error('[mp-boot] same-host guard unavailable', err);
    process.exit(1);
  }

  // Until there is a server, leaving is all there is to do.
  let stop = () => process.exit(0);
  const onSignal = () => stop();
  process.on('SIGTERM', onSignal);
  process.on('SIGINT', onSignal);
  const onMessage = (message) => {
    if (message === 'stop' && !stopping) stop({ limited: false });
  };
  process.on('message', onMessage);
  // From the first signal on: nothing new is taken in.
  let stopping = false;
  const unanswered = new Set();
  // Of those, the ones that only wait for news, each with how to end its wait.
  const waiting = new Map();
  let lastAnswered = 0;
  /** Answer a request, unless the server is stopping. */
  async function answer(req, res, parsedUrl) {
    if (stopping) {
      res.writeHead(503, { Connection: 'close' });
      res.end();
      return;
    }
    unanswered.add(res);
    // A route calls this once its request has nothing to do but wait. It then
    // no longer keeps the server from being quiet, and a stop calls `leave`: at
    // once if it has begun. The stop still waits for the answer.
    req._mpWait = (leave) => {
      if (stopping) leave();
      else waiting.set(res, leave);
    };
    res.once('close', () => {
      unanswered.delete(res);
      waiting.delete(res);
      lastAnswered = performance.now();
    });
    // Recovery and Next's request parsing can let Turn Off overtake an opening.
    if (req.method === 'POST')
      (soloStart ?? multiplayerRuntime)?.watchTurnedOff?.(req);
    if (soloStart && sameHostGuard.isApiRequestTarget(req.url))
      await recoverBattles(
        soloStart.battlesBeforeApiRequest(req.method, parsedUrl.pathname),
      );
    await handleRequest(req, res, parsedUrl);
  }

  let multiplayerRuntime = null;
  function loadMultiplayerRuntime() {
    if (!multiplayerRuntime) {
      multiplayerRuntime = prepareMultiplayerRuntime(loadServerRuntime());
      // Closed until the host opens it. Its guests reach the same handler and
      // the same socket checks as this listener, after the door's own.
      multiplayerRuntime.attachHomeDoor?.({
        port: HOME_DOOR_PORT,
        handleRequest: (req, res) => answer(req, res, parseRequestUrl(req.url)),
        acceptSocket: (req, socket, head, matchId, token, sessionCurrent) => {
          req._mpSessionCurrent = sessionCurrent;
          configureMpUpgradeSocket(socket);
          const url = parseRequestUrl(req.url);
          attachVerifiedMpUpgrade(req, socket, head, url, matchId, token);
        },
      });
    }
    return multiplayerRuntime;
  }

  // Set once recovery has run, which is before any socket is served.
  let readyRuntime = null;
  let announceRuntime;
  /** Settles when the runtime is ready, however many loads failed before. */
  const runtimeReady = new Promise((resolve) => (announceRuntime = resolve));
  let runtimeLoad = null;
  /**
   * Load the runtime and recover its matches, once: callers at the same time
   * share one load. A failure is logged, and the next caller tries again.
   */
  function loadRecoveredRuntime() {
    runtimeLoad ??= recoverRuntime().catch((err) => {
      runtimeLoad = null;
      console.error('[mp-boot] runtime load failed', err);
      throw err;
    });
    return runtimeLoad;
  }

  // Set when the start could look for battles to put off.
  let soloStart = null;
  /**
   * Recover running battles the start put off. Whoever needs one asks here, and
   * all who need the same one share its recovery (`recoverPutOff`). When the
   * runtime does not load they go on without, as after a start that could not
   * load it, and the next one tries again. Other requests are answered in between.
   */
  async function recoverBattles(matchIds) {
    for (const [index, matchId] of matchIds.entries()) {
      if (index > 0)
        await new Promise((resolve) => setTimeout(resolve, LET_IN_MS));
      try {
        await loadRecoveredRuntime();
      } catch {
        return;
      }
      await readyRuntime.recoverPutOffBattle(matchId);
    }
  }

  /** Judge one request at the entry. Returns the refusal reason, or null. */
  function sameHostRefusal(req, isUpgrade) {
    const verdict = guardEveryRequest
      ? sameHostGuard.evaluateSameHost(req.headers)
      : sameHostGuard.evaluateEntryRequest({
          target: req.url,
          headers: req.headers,
          isUpgrade,
        });
    if (verdict.ok) return null;
    console.warn(
      `[same-host] refused ${isUpgrade ? 'upgrade' : req.method} reason=${verdict.reason}`,
    );
    return verdict.reason;
  }

  // The boot sweep's queued checkpoint writes, run once we listen. A sweep
  // after that has no one waiting for the listener and writes as it goes.
  let listening = false;
  let writeDeferredCheckpoints = null;
  async function recoverRuntime() {
    const runtime = loadMultiplayerRuntime();
    // Clear the fault sentinels an aborted earlier run left behind. Only other
    // Playwright run ids are removed, and nothing outside e2e mode.
    const staleSentinels = runtime.clearStaleE2EFaultSentinels();
    if (staleSentinels > 0) {
      console.log(
        `[e2e-fault] cleared ${staleSentinels} stale fault sentinel dir(s) from earlier runs`,
      );
    }
    // Checkpoint writes wait for the listener (see listen below): they
    // are a cache, and recovery is what reconnecting players wait on.
    const boot = await runtime.bootstrapMultiplayerServer({
      deferCheckpointWrites: !listening,
    });
    writeDeferredCheckpoints = boot?.writeDeferredCheckpoints ?? null;
    readyRuntime = runtime;
    announceRuntime();
  }

  /** Start without the runtime when it has nothing to do yet. */
  async function startWithoutRuntime() {
    if (!loadSoloStart) return false;
    try {
      soloStart = loadSoloStart();
      if (!(await soloStart.startWithoutMatchServer())) return false;
      soloStart.attachLateHomeDoor(loadRecoveredRuntime);
      const running = soloStart.battlesPutOff().length;
      console.log(
        running > 0
          ? `[mp-boot] ${running} running battle(s) to recover after the start`
          : '[mp-boot] no shared game waits; match server on demand',
      );
      return true;
    } catch (err) {
      console.error('[mp-boot] solo start failed', err);
      return false;
    }
  }
  // A failure is logged and leaves HTTP up.
  if (!(await startWithoutRuntime()))
    await loadRecoveredRuntime().catch(() => {});

  const server = createServer(async (req, res) => {
    try {
      const parsedUrl = parseRequestUrl(req.url);
      if (sameHostRefusal(req, false)) {
        res.statusCode = 403;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(
          JSON.stringify({ error: sameHostGuard.SAME_HOST_REFUSAL_ERROR }),
        );
        return;
      }
      if (parsedUrl.pathname === E2E_READY_PATH) {
        if (isE2EReadyRequest(parsedUrl)) {
          res.statusCode = 204;
        } else {
          res.statusCode = 404;
        }
        res.end();
        return;
      }
      if (parsedUrl.pathname === WS_UPGRADE_PATH) {
        sendWebSocketUpgradeRequired(res);
        return;
      }
      await answer(req, res, parsedUrl);
    } catch (err) {
      console.error('Error handling request', req.url, err);
      res.statusCode = 500;
      res.end('Internal Server Error');
    }
  });
  server.timeout = 0;
  server.keepAliveTimeout = 0;
  server.requestTimeout = 0;
  server.headersTimeout = 0;
  server.on('connection', (socket) => {
    socket.setTimeout(0);
  });

  // Required here, not at the top: the listener refusals must not need it.
  const { WebSocketServer } = require('ws');
  const wss = new WebSocketServer({
    noServer: true,
    // For the replay of a long battle over a slow network. Without context
    // takeover no message tells anything of another by its length. Senders keep
    // the rest plain: see `IMatchSocket.send`.
    perMessageDeflate: {
      serverNoContextTakeover: true,
      clientNoContextTakeover: true,
      concurrencyLimit: 2,
      zlibDeflateOptions: { level: 3 },
    },
    maxPayload: WS_MAX_PAYLOAD_BYTES,
    // Echo ONLY the version marker. Selecting the credential
    // subprotocol would put the token straight back into a response
    // header, undoing the reason it left the URL. `ws` only calls
    // this when the client offered protocols at all.
    handleProtocols: (protocols) =>
      protocols.has(WS_PROTOCOL_VERSION) ? WS_PROTOCOL_VERSION : false,
  });

  wss.on('connection', (ws, req) => {
    const verifiedPlayerId = req._mpVerifiedPlayerId;
    const diceSeed = req._mpDiceSeed;
    const url = parseRequestUrl(req.url);
    const matchId = firstQueryValue(url.query.matchId);
    const channel = firstQueryValue(url.query.channel);
    const isCampaignSync = channel === 'campaign';
    if (typeof matchId !== 'string' || matchId.length === 0) {
      sendTerminalSocketFrame(ws, '', 'UNKNOWN_MATCH', 'missing-match', 1008);
      return;
    }
    if (typeof verifiedPlayerId !== 'string' || verifiedPlayerId.length === 0) {
      sendTerminalSocketFrame(
        ws,
        matchId,
        'AUTH_REJECTED',
        'missing-verified-player',
        1008,
      );
      return;
    }
    console.log(
      `[mp-socket] connection accepted matchId=${matchId} channel=${
        isCampaignSync ? 'campaign' : 'combat'
      } playerId=${verifiedPlayerId}${
        diceSeed != null ? ` diceSeed=${diceSeed}` : ''
      }`,
    );
    ws.on('close', (code, reason) => {
      console.log(
        `[mp-socket] socket closed matchId=${matchId} code=${code} reason=${reason.toString()}`,
      );
      traceSocket(
        `close details matchId=${matchId} closeFrameReceived=${ws._closeFrameReceived} closeFrameSent=${ws._closeFrameSent} socketDestroyed=${ws._socket?.destroyed}`,
      );
    });
    ws.on('error', (err) => {
      console.error(`[mp-socket] socket error matchId=${matchId}`, err);
    });
    if (ws._socket) {
      ws._socket.on('end', () => {
        traceSocket(`raw socket end matchId=${matchId}`);
      });
      ws._socket.on('close', (hadError) => {
        traceSocket(
          `raw socket close matchId=${matchId} hadError=${hadError} destroyed=${ws._socket?.destroyed}`,
        );
      });
      ws._socket.on('error', (err) => {
        traceSocket(`raw socket error matchId=${matchId} ${err.message}`);
      });
    }
    try {
      const runtime = readyRuntime;
      if (!runtime) throw new Error('the multiplayer runtime did not load');
      const bindPromise = isCampaignSync
        ? runtime.bindCampaignSyncConnection({
            socket: ws,
            matchId,
            verifiedPlayerId,
            logger: console,
            membership: runtime.campaignSessionMembership,
          })
        : runtime.bindMultiplayerSocketConnection({
            socket: ws,
            matchId,
            verifiedPlayerId,
            sessionCurrent: req._mpSessionCurrent,
            ...(diceSeed != null ? { diceSeed } : {}),
            logger: console,
          });
      void bindPromise
        .then((bound) => {
          if (bound) {
            console.log(
              `[mp-socket] bound matchId=${matchId} channel=${
                isCampaignSync ? 'campaign' : 'combat'
              }${
                'connectionKey' in bound
                  ? ` connection=${bound.connectionKey}`
                  : ''
              }`,
            );
          }
        })
        .catch((err) => {
          console.error('[mp-socket] bind failed', err);
          sendTerminalSocketFrame(ws, matchId, 'INTERNAL_ERROR', 'bind-failed');
        });
    } catch (err) {
      console.error('[mp-socket] runtime load failed', err);
      sendTerminalSocketFrame(
        ws,
        matchId,
        'INTERNAL_ERROR',
        'runtime-unavailable',
      );
    }
  });

  /**
   * Finish what was begun and exit: give up the port, take no more orders,
   * wait for the requests and orders under way, and tell the players' clients
   * that the service restarts, on which they connect again. Each owner of a
   * database closes it on the process's exit event. After STOP_LIMIT_MS, or on
   * a second signal, it leaves at once; that is no worse than a crash, which
   * the next start repairs.
   */
  stop = async ({ limited = true } = {}) => {
    if (stopping) process.exit(1);
    stopping = true;
    console.log('[mp-boot] stopping');
    const limit =
      limited &&
      setTimeout(() => {
        console.warn('[mp-boot] stopped before everything had finished');
        process.exit(0);
      }, STOP_LIMIT_MS);
    server.close();
    for (const ws of wss.clients) ws.pause();
    for (const leave of waiting.values()) leave();
    await Promise.all(
      [...unanswered].map(
        (res) => new Promise((done) => res.once('close', done)),
      ),
    );
    await recovering;
    await readyRuntime?.finishHostedWork().catch((err) => {
      console.error('[mp-boot] a hosted game did not finish its work', err);
    });
    await Promise.all(
      [...wss.clients].map((ws) => {
        // A player who leaves pauses the battle; this is the server leaving.
        ws.removeAllListeners('close');
        // Orders sent since are dropped, but read: data left unread can cost
        // the player the close code.
        ws.removeAllListeners('message');
        ws.resume();
        // The ping and the close code are sent after what still waits to be
        // compressed. Ending the connection before that would drop it all. A
        // connection that is closing or broken refuses the ping. It can be
        // ended at once if its close code is sent. `ws` has no time limit for a
        // client that ended its half and stopped reading.
        return new Promise((done) => {
          ws.once('close', () => done());
          setTimeout(() => ws.terminate(), CLOSE_LIMIT_MS).unref();
          ws.ping('', (error) => {
            if (!error || ws._closeFrameSent) ws._socket.end(() => done());
          });
          ws.close(CLOSE_SERVICE_RESTART, 'server-restart');
        });
      }),
    );
    clearTimeout(limit);
    process.exit(0);
  };
  server.once('close', () => {
    process.off('SIGTERM', onSignal);
    process.off('SIGINT', onSignal);
    process.off('message', onMessage);
  });

  /**
   * Apply the raw-socket settings required before a multiplayer upgrade.
   */
  function configureMpUpgradeSocket(socket) {
    socket.setTimeout(0);
    socket.setNoDelay(true);
    socket.setKeepAlive(true, 30_000);
  }

  /**
   * Send a raw HTTP rejection and close the upgrade socket.
   */
  function rejectUpgrade(socket, statusLine) {
    socket.write(`HTTP/1.1 ${statusLine}\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  }

  /**
   * Open the socket only to close it with WS_SIGN_IN_REFUSED: a browser hides
   * the status of a refused upgrade from the page, which could then not tell a
   * refused sign-in from a server it cannot reach. No handler is bound, so
   * nothing the client sends is read.
   */
  function refuseSignIn(req, socket, head) {
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on('error', () => ws.terminate());
      ws.close(WS_SIGN_IN_REFUSED, 'sign-in-refused');
    });
  }

  /**
   * Verify a multiplayer token, attach request metadata, and complete WS setup.
   */
  function attachVerifiedMpUpgrade(
    req,
    socket,
    head,
    parsedUrl,
    matchId,
    token,
  ) {
    if (stopping) {
      rejectUpgrade(socket, '503 Service Unavailable');
      return;
    }
    if (!matchId || !token) {
      // Missing either parameter — 400 over the raw socket so a
      // browser sees a meaningful error instead of a hung handshake.
      rejectUpgrade(socket, '400 Bad Request');
      return;
    }
    // Verify the bearer token before anything else is done for it.
    const channel = firstQueryValue(parsedUrl.query.channel);
    const expectedScope =
      channel === 'campaign'
        ? { kind: 'campaign-session', id: matchId }
        : { kind: 'match', id: matchId };
    const verification = verifyWireToken(
      token,
      Date.now(),
      expectedScope,
      req._mpSessionCurrent,
    );
    console.log(
      `[mp-socket] upgrade verification result matchId=${matchId} ok=${verification.ok}${
        verification.ok ? '' : ` reason=${verification.reason}`
      }`,
    );
    if (!verification.ok) {
      console.warn(
        `[mp-socket] upgrade rejected matchId=${matchId} reason=${verification.reason}`,
      );
      // A campaign's page sends its waiting orders as soon as the socket
      // opens, so its refusal stays outside.
      if (channel === 'campaign') rejectUpgrade(socket, '401 Unauthorized');
      else refuseSignIn(req, socket, head);
      return;
    }
    console.log(
      `[mp-socket] upgrade verified matchId=${matchId} playerId=${verification.playerId}`,
    );
    // Stash the verified id on the request so the connection
    // handler can attach it to the per-socket bookkeeping. Using a
    // private-prefixed property avoids collisions with existing
    // request fields.
    req._mpVerifiedPlayerId = verification.playerId;
    const debugSeed = readDebugDiceSeed(parsedUrl, matchId);
    if (debugSeed !== undefined) {
      req._mpDiceSeed = debugSeed;
    }
    // Only now, behind a good credential, may a request load the runtime. The
    // handshake waits for it, so no frame arrives before a handler is bound.
    const dropSocket = () => socket.destroy();
    socket.on('error', dropSocket);
    recoverBattles(soloStart ? soloStart.battlesNamed(matchId) : [])
      .then(loadRecoveredRuntime)
      // The connection handler tells the player.
      .catch(() => {})
      .then(() => {
        socket.off('error', dropSocket);
        if (req._mpSessionCurrent && !req._mpSessionCurrent()) {
          rejectUpgrade(socket, '403 Forbidden');
          return;
        }
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      })
      .catch((err) => {
        console.error('Upgrade error', err);
        socket.destroy();
      });
  }

  server.on('upgrade', async (req, socket, head) => {
    try {
      // Every upgrade, multiplayer or HMR, before the path or bearer is read.
      if (sameHostRefusal(req, true)) {
        rejectUpgrade(socket, '403 Forbidden');
        return;
      }
      const parsedUrl = parseRequestUrl(req.url);
      if (parsedUrl.pathname !== WS_UPGRADE_PATH) {
        if (!handleUpgrade(req, socket, head, parsedUrl)) socket.destroy();
        return;
      }
      const matchId = firstQueryValue(parsedUrl.query.matchId);
      const token = readCredentialProtocol(
        req.headers['sec-websocket-protocol'],
      );
      configureMpUpgradeSocket(socket);
      // A credential in the query string is REFUSED, not accepted as
      // a fallback. Accepting both would leave every caller free to
      // keep logging the token, so the header would be an option
      // rather than a guarantee.
      if (firstQueryValue(parsedUrl.query.token)) {
        console.warn(
          `[mp-socket] upgrade rejected matchId=${matchId ?? ''} reason=token-in-url`,
        );
        rejectUpgrade(socket, '400 Bad Request');
        return;
      }
      console.log(
        `[mp-socket] upgrade requested matchId=${matchId ?? ''} hasToken=${typeof token === 'string' && token.length > 0}`,
      );
      attachVerifiedMpUpgrade(req, socket, head, parsedUrl, matchId, token);
    } catch (err) {
      console.error('Upgrade error', err);
      socket.destroy();
    }
  });

  /**
   * Wait until nobody has asked for anything for a while. The first page goes
   * first, with all its parts: between two of them the server is idle too, only
   * not for long. Requests that came while the server was busy are let in
   * before it judges: until then it does not know of them.
   */
  async function quiet(latest) {
    await new Promise((resolve) => setTimeout(resolve, LET_IN_MS).unref());
    for (;;) {
      const now = performance.now();
      const busy = unanswered.size > waiting.size;
      const pause = busy ? 0 : now - lastAnswered;
      if (pause >= QUIET_MS || now >= latest) return;
      const wait = Math.min(QUIET_MS - pause, latest - now);
      await new Promise((resolve) => setTimeout(resolve, wait).unref());
    }
  }

  /**
   * Ask for the unit list, so that the first player who opens a list does not
   * wait for its code and data. A failure costs only the head start.
   */
  async function loadUnitListWhenQuiet(latest) {
    await quiet(latest);
    httpGet(
      { host: '127.0.0.1', port, path: '/api/catalog', agent: false },
      (res) => res.resume(),
    ).on('error', () => {});
  }

  // The battle being recovered with nobody waiting for it; a stop lets it end.
  let recovering;
  /**
   * Recover the battles the start put off that nobody has asked for yet, each
   * when the server is quiet. One that a player opens does not wait for this.
   */
  async function recoverBattlesWhenQuiet(latest) {
    if (!soloStart || soloStart.battlesPutOff().length === 0) return;
    await quiet(latest);
    if (!server.listening) return;
    // By itself, because loading holds up other answers as long as a battle.
    try {
      await loadRecoveredRuntime();
    } catch {
      console.warn('[mp-boot] battles wait until somebody opens one');
      await runtimeReady;
    }
    for (;;) {
      // Requests that never pause still get this long between two battles.
      await quiet(Math.max(latest, performance.now() + QUIET_MS));
      const [next] = soloStart.battlesPutOff();
      if (!server.listening) return;
      if (next === undefined) break;
      recovering = recoverBattles([next]);
      await recovering;
    }
    await readyRuntime.finishPutOffBattles();
  }

  server.listen({ port, host: hostname }, () => {
    listening = true;
    if (packaged) {
      const addr = server.address();
      // prettier-ignore
      if (!addr || typeof addr === 'string' || addr.address !== hostname || addr.port !== port) process.exit(1);
      const family =
        addr.family === 6 || addr.family === 'IPv6' ? 'IPv6' : 'IPv4';
      // prettier-ignore
      const line = `MEKSTATION_LISTENER_READY ${JSON.stringify({ schema: 'mekstation-packaged-listener-ready/v1', configuredHostname: hostname, boundAddress: addr.address, family, port: addr.port })}\n`;
      if (family !== 'IPv4' || Buffer.byteLength(line) > 1024) process.exit(1);
      process.stdout.write(line);
    }
    console.log(
      `> Ready on http://${hostname}:${port} (multiplayer socket: ${WS_UPGRADE_PATH})`,
    );
    // Recovery, then listen, then the checkpoint writes recovery queued.
    // A process that dies first loses only acceleration: the next boot
    // recovers through an earlier checkpoint or a full replay.
    if (writeDeferredCheckpoints) {
      writeDeferredCheckpoints().catch((err) => {
        console.error('[mp-boot] deferred checkpoint writes failed', err);
      });
    }
    lastAnswered = performance.now();
    const latest = lastAnswered + QUIET_LATEST_MS;
    if (packaged) void loadUnitListWhenQuiet(latest);
    recoverBattlesWhenQuiet(latest).catch((err) => {
      console.error('[mp-boot] recovery after the start failed', err);
    });
  });
  return server;
}

// Not `module.exports`: the prebuilt bundles refuse `module` as a value.
exports.parseRequestUrl = parseRequestUrl;
exports.resolveListener = resolveListener;
exports.startMultiplayerHttpServer = startMultiplayerHttpServer;
