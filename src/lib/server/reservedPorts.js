/* eslint-disable typescript-eslint/no-require-imports */

// The one owner of the ports no repo server may bind. T3 Code's MCP server
// listens on 3773; an app served on 127.0.0.1:3773 took every agent's T3
// tools down (2026-12-09 14:20Z). Plain CommonJS so server.js can require it
// from the standalone bundle, which copies src/ verbatim.

const net = require('node:net');

const T3_MCP_PORT = 3773;

/** Returns the port, or throws before anything binds it. */
function assertPortNotReserved(port, source = 'port') {
  if (Number(port) === T3_MCP_PORT)
    throw new Error(
      `${source}: port ${T3_MCP_PORT} is reserved for T3 Code's MCP server; pick another`,
    );
  return port;
}

/** For derived defaults (base + offset): steps past the reserved port. */
function avoidReservedPort(port) {
  return Number(port) === T3_MCP_PORT ? T3_MCP_PORT + 1 : port;
}

function listenOnAnyPort(host) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, host, () => resolve(server));
  });
}

/** An OS-assigned free port that is never the reserved one. */
async function pickFreePort(host = '127.0.0.1', listen = listenOnAnyPort) {
  for (;;) {
    const server = await listen(host);
    const { port } = server.address();
    await new Promise((resolve) => server.close(resolve));
    if (port !== T3_MCP_PORT) return port;
  }
}

module.exports = {
  T3_MCP_PORT,
  assertPortNotReserved,
  avoidReservedPort,
  pickFreePort,
};
