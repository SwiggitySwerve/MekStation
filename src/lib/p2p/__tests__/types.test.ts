/**
 * P2P Types Tests
 */

import { P2P_CONFIG } from '../types';

// =============================================================================
// Configuration Tests
// =============================================================================

describe('P2P_CONFIG', () => {
  it('should have signaling servers', () => {
    expect(P2P_CONFIG.signalingServers).toBeDefined();
    expect(P2P_CONFIG.signalingServers.length).toBeGreaterThan(0);
  });

  it('should use wss:// for signaling servers', () => {
    for (const server of P2P_CONFIG.signalingServers) {
      expect(server.startsWith('wss://')).toBe(true);
    }
  });

  it('should have db name prefix', () => {
    expect(P2P_CONFIG.dbNamePrefix).toBeTruthy();
    expect(P2P_CONFIG.dbNamePrefix).toContain('mekstation');
  });
});
