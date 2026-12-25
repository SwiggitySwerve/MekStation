// The one owner of the ports no repo server may bind. T3 Code's MCP server
// listens on 3773; an app served on 127.0.0.1:3773 took every agent's T3
// tools down (2026-12-09 14:20Z). Plain CommonJS so server.js can require it
// from the standalone image, which ships this file as it is.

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

// Not `module.exports`: the prebuilt bundles refuse `module` as a value.
exports.T3_MCP_PORT = T3_MCP_PORT;
exports.assertPortNotReserved = assertPortNotReserved;
exports.avoidReservedPort = avoidReservedPort;
