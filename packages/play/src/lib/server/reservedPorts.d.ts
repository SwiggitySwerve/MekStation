export const T3_MCP_PORT: 3773;
export function assertPortNotReserved<T extends number | string>(
  port: T,
  source?: string,
): T;
export function avoidReservedPort<T extends number | string>(
  port: T,
): T | number;
