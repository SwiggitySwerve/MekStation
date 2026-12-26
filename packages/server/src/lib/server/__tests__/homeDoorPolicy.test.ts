/**
 * @jest-environment node
 */
import { isHomeAddress, listHomeAddresses } from '../homeAddresses';
import {
  allowedDoorRoute,
  confirmedBattlePage,
  doorHeadersOk,
  sameSubnet,
} from '../homeDoorPolicy';

const battle = { matchId: 'match-1', roomCode: 'ABC234' };
const ME = 'pid_guest';

describe('home door addresses', () => {
  it.each(['10.0.0.5', '172.16.0.1', '172.31.255.254', '192.168.1.20'])(
    'takes the private address %s',
    (address) => expect(isHomeAddress(address)).toBe(true),
  );

  it.each([
    '0.0.0.0',
    '127.0.0.1',
    '169.254.3.4',
    '100.64.0.1',
    '100.94.215.56',
    '172.15.0.1',
    '172.32.0.1',
    '192.169.0.1',
    '8.8.8.8',
    '::',
    '::1',
    'fd00::1',
    '10.0.0',
    '010.0.0.1',
    'localhost',
  ])('refuses %s', (address) => expect(isHomeAddress(address)).toBe(false));

  it('lists only real private IPv4 addresses, with their interface names', () => {
    const entry = (address: string, internal = false, family = 'IPv4') => ({
      address,
      netmask: '255.255.255.0',
      family: family as 'IPv4',
      mac: '00:00:00:00:00:00',
      internal,
      cidr: null,
    });
    expect(
      listHomeAddresses({
        lo: [entry('127.0.0.1', true)],
        eno1: [entry('192.168.1.20'), entry('fd00::1', false, 'IPv6')],
        tailscale0: [entry('100.94.215.56')],
        cni0: [entry('10.42.0.1')],
        wan: [entry('203.0.113.9')],
        dummy: [entry('10.9.9.9', true)],
        vpn0: [{ ...entry('10.44.0.43'), netmask: '255.255.255.255' }],
      }),
    ).toEqual([
      { name: 'eno1', address: '192.168.1.20', netmask: '255.255.255.0' },
    ]);
  });

  it.each([
    ['cni0', false],
    ['docker0', false],
    ['br-3f2a9c1b7d44', false],
    ['virbr0', false],
    ['veth12ab', false],
    ['podman1', false],
    ['flannel.1', false],
    ['bridge100', false],
    ['VirtualBox Host-Only Network', false],
    ['VMware Network Adapter VMnet8', false],
    ['vEthernet (WSL (Hyper-V firewall))', false],
    ['vEthernet (Default Switch)', false],
    // A bridge or a Hyper-V switch can also be the home network itself.
    ['br0', true],
    ['bridge0', true],
    ['vEthernet (Home)', true],
    ['wlp195s0', true],
    ['en0', true],
    ['Wi-Fi', true],
    ['Ethernet 2', true],
    // The host may still choose a VPN; nothing picks it alone.
    ['wg0', true],
  ])('offers the network %s: %s', (name, offered) => {
    const entry = {
      address: '192.168.1.20',
      netmask: '255.255.255.0',
      family: 'IPv4' as const,
      mac: '00:00:00:00:00:00',
      internal: false,
      cidr: null,
    };
    expect(listHomeAddresses({ [name]: [entry] })).toHaveLength(
      offered ? 1 : 0,
    );
  });

  it('admits a peer only from the bound subnet', () => {
    const bound = { address: '192.168.1.20', netmask: '255.255.255.0' };
    expect(sameSubnet('192.168.1.99', bound)).toBe(true);
    expect(sameSubnet('::ffff:192.168.1.99', bound)).toBe(true);
    expect(sameSubnet('192.168.2.99', bound)).toBe(false);
    expect(sameSubnet('203.0.113.9', bound)).toBe(false);
    expect(sameSubnet(undefined, bound)).toBe(false);
  });
});

describe('home door headers', () => {
  const authority = '192.168.1.20:3816';
  const check = (headers: Record<string, string>, raw?: string[]) =>
    doorHeadersOk(
      {
        headers,
        rawHeaders: raw ?? Object.entries(headers).flat(),
      },
      authority,
    );

  it('takes the exact authority, with no or an equal Origin', () => {
    expect(check({ host: authority })).toBe(true);
    expect(check({ host: authority, origin: `http://${authority}` })).toBe(
      true,
    );
    for (const site of ['same-origin', 'none'])
      expect(check({ host: authority, 'sec-fetch-site': site })).toBe(true);
  });

  it.each<Record<string, string>>([
    { host: 'evil.example:3816' },
    { host: '192.168.1.20' },
    { host: '192.168.1.20:3600' },
    { host: 'localhost:3816' },
    { host: authority, origin: 'http://evil.example' },
    { host: authority, origin: 'null' },
    { host: authority, origin: `https://${authority}` },
    { host: authority, 'sec-fetch-site': 'cross-site' },
    { host: authority, 'sec-fetch-site': 'same-site' },
    { host: 'evil.example', 'x-forwarded-host': authority },
  ])('refuses %j', (headers) => expect(check(headers)).toBe(false));

  it('refuses a request with two Host headers', () => {
    expect(
      check({ host: authority }, ['Host', authority, 'Host', 'evil.example']),
    ).toBe(false);
  });
});

describe('home door routes', () => {
  const route = (method: string, target: string) =>
    allowedDoorRoute(method, target, battle, ME);

  it('distinguishes an old lobby bookmark from a request for the current battle', () => {
    const running = { ...battle, roomCode: battle.matchId };
    const read = (path: string) => allowedDoorRoute('GET', path, running, ME);
    expect(read('/multiplayer/lobby/ABC234')).toBe('bookmark');
    expect(read('/multiplayer/lobby/ABC234?game=match-1')).toBe('home');
    expect(read('/multiplayer/lobby/ABC234?game=match-2')).toBeNull();
    expect(read('/multiplayer/lobby/match-1')).toBe('app');
    expect(read('/multiplayer/lobby/match-2')).toBeNull();
    expect(read('/api/multiplayer/invites/ABC234')).toBeNull();
  });

  // @spec docs/OWNER-DECISIONS.md#joining-and-returning
  it('asks before switching games when a confirmed lobby link outlives the host', () => {
    const first = {
      matchId: '57c5a9cf-2775-41d9-b96f-dc60fc4aa527',
      roomCode: 'ABC234',
    };
    const second = {
      matchId: 'd49117e4-8e91-4315-809f-b3c19c1219b0',
      roomCode: 'DEF567',
    };
    const resumed = { ...second, roomCode: second.matchId };
    const saved = confirmedBattlePage(first);
    const current = confirmedBattlePage(second);

    expect(allowedDoorRoute('GET', saved, resumed, ME)).toBe('check-battle');
    expect(allowedDoorRoute('GET', current, resumed, ME)).toBe('home');
    expect(
      allowedDoorRoute('GET', confirmedBattlePage(resumed), resumed, ME),
    ).toBe('app');
    expect(allowedDoorRoute('GET', current, second, ME)).toBe('app');
    expect(allowedDoorRoute('GET', saved, second, ME)).toBeNull();
    expect(
      allowedDoorRoute('GET', saved, { ...resumed, campaignId: 'camp-1' }, ME),
    ).toBeNull();
  });

  it('allows the battle page, its code lookup, its identity and public files', () => {
    expect(route('GET', '/multiplayer/lobby/ABC234')).toBe('bookmark');
    expect(route('GET', '/multiplayer/lobby/ABC234?game=match-1')).toBe('app');
    expect(route('GET', '/multiplayer/lobby/ABC234?game=match-2')).toBeNull();
    expect(route('GET', '/api/multiplayer/invites/ABC234')).toBe('invite');
    expect(route('POST', '/api/door/identity')).toBe('identity');
    expect(route('GET', '/_next/static/chunks/0a~b.c.js')).toBe('app');
    expect(route('GET', '/_next/static/chunks/%5Broot%5D.js')).toBe('app');
    expect(route('GET', '/data/units/battlemechs/Atlas%20AS7-D.json')).toBe(
      'app',
    );
    expect(route('GET', '/icons/icon.svg')).toBe('app');
    expect(route('GET', '/manifest.json')).toBe('app');
    expect(route('GET', '/multiplayer')).toBe('home');
    expect(route('GET', '/')).toBe('home');
  });

  it.each([
    ['POST', '/multiplayer/lobby/ABC234'],
    ['POST', '/api/multiplayer/invites/ABC234'],
    ['GET', '/api/multiplayer/invites/ZZZ999'],
    ['GET', '/api/multiplayer/invites/ABC234?campaignIdentity=1'],
    ['GET', '/multiplayer/lobby/ZZZ999'],
    ['GET', '/multiplayer/lobby/ABC234?x=1'],
    ['GET', '/multiplayer/lobby/abc234'],
    ['GET', '/API/multiplayer/invites/ABC234'],
    ['GET', '/api/multiplayer/invites/ABC234/'],
    ['GET', '/api/multiplayer/invites/%41BC234'],
    ['GET', '/api//multiplayer/invites/ABC234'],
    ['GET', '//api/multiplayer/invites/ABC234'],
    ['GET', '/api/./multiplayer/invites/ABC234'],
    ['GET', '/api/x/../multiplayer/invites/ABC234'],
    ['GET', 'http://192.168.1.20:3816/api/multiplayer/invites/ABC234'],
    ['GET', '/_next/static/../../api/vault/identity'],
    ['GET', '/_next/static/%2e%2e/%2e%2e/api/vault/identity'],
    ['GET', '/_next/static/%2E%2E%2Fapi%2Fvault%2Fidentity'],
    ['GET', '/_next/static/%252e%252e/api/vault/identity'],
    ['GET', '/_next/static/..%5c..%5capi/vault/identity'],
    ['GET', '/_next/static\\..\\api'],
    ['GET', '/data/units/%00.json'],
    ['GET', '/data/custom-units/x.json'],
    ['GET', '/data/units/../../server.js'],
    ['GET', '/_next/image?url=%2Fapi%2Fvault%2Fidentity&w=64&q=1'],
    ['GET', '/_next/data/build/settings.json'],
    ['GET', '/settings'],
    ['GET', '/gameplay/campaigns'],
    // A guest of a battle reads no campaign design, alone or together.
    ['GET', '/api/campaigns/c1/assigned-design?unitId=u1'],
    ['POST', '/api/campaigns/c1/assigned-design'],
    // Neither export of saved designs, single or in a group.
    ['GET', '/api/units/custom/u1/export'],
    ['POST', '/api/units/custom/export'],
    ['GET', '/offline.html'],
    ['GET', '/__playwright_e2e_ready__'],
    ['POST', '/api/multiplayer/auth/token'],
    ['GET', '/api/vault/identity'],
    ['POST', '/api/vault/identity'],
    ['PATCH', '/api/vault/identity'],
    ['POST', '/api/vault/identity/password'],
    ['POST', '/api/multiplayer/auth/local-seats'],
    ['GET', '/api/multiplayer/socket'],
    ['GET', '/api/door/identity'],
  ])('refuses %s %s', (method, target) =>
    expect(route(method, target)).toBeNull(),
  );
});

describe('home door routes of a co-op campaign', () => {
  const route = (method: string, target: string) =>
    allowedDoorRoute(
      method,
      target,
      { matchId: 'session-1', roomCode: 'ABC234', campaignId: 'camp-1' },
      ME,
    );
  const own = '/api/campaigns/camp-1';

  it.each([
    ['GET', '/gameplay/campaigns/camp-1'],
    ['GET', '/gameplay/campaigns/camp-1/repair-bay?unit=a%20b'],
    ['GET', '/gameplay/campaigns/camp-1/missions/contract-1-x/launch'],
    ['GET', '/gameplay/encounters/enc-1/pre-battle?campaignId=camp-1'],
    ['GET', '/api/multiplayer/invites/ABC234?campaignIdentity=1'],
    ['GET', `${own}/activity?sessionId=session-1&participantId=${ME}`],
    ['POST', `${own}/battle-rules?sessionId=session-1`],
    ['GET', '/api/encounters/enc-1/battle-rules?campaignId=camp-1'],
    ['GET', '/api/units?includeBV=true'],
    ['GET', '/api/encounters'],
    ['GET', `${own}/assigned-design?unitId=u1&unitRef=atlas-as7-d`],
    ['GET', '/api/multiplayer/matches/session-1/participants'],
    ['GET', '/api/multiplayer/matches/session-1/battles'],
  ])('allows %s %s', (method, target) =>
    expect(route(method, target)).toBe('app'),
  );

  it('sends a guest who asks for the start page to the campaign', () => {
    for (const page of ['/', '/multiplayer', '/gameplay/campaigns'])
      expect(route('GET', page)).toBe('home');
  });

  it.each([
    ['GET', '/multiplayer/lobby/ABC234'],
    ['GET', '/gameplay/campaigns/camp-2'],
    ['GET', '/gameplay/campaigns/camp-1/gm-ledger'],
    ['GET', '/gameplay/campaigns/camp-1/operations'],
    ['GET', '/gameplay/campaigns/camp-1?__nextDataReq=1'],
    ['POST', '/gameplay/campaigns/camp-1'],
    ['GET', '/gameplay/encounters'],
    ['GET', '/api/campaigns'],
    ['GET', '/api/campaigns/camp-2'],
    ['PUT', own],
    ['DELETE', own],
    ['GET', `${own}?x=1`],
    ['POST', `${own}/commands`],
    ['GET', `${own}/grants`],
    ['GET', `${own}/activity?sessionId=session-1&participantId=pid_host`],
    ['GET', `${own}/activity?sessionId=other&participantId=${ME}`],
    [
      'GET',
      `${own}/activity?sessionId=session-1&participantId=${ME}&participantId=pid_host`,
    ],
    ['POST', `${own}/battle-rules?sessionId=other`],
    // The page asks for one design at a time here (fetchAssignedDesign.ts).
    ['POST', `${own}/assigned-design`],
    ['POST', '/api/encounters'],
    ['PUT', '/api/encounters/enc-1'],
    ['GET', '/api/encounters/enc-1/session'],
    ['GET', '/api/encounters/enc-1/battle-rules?campaignId=camp-2'],
    ['GET', '/api/forces'],
    ['GET', '/api/pilots'],
    ['GET', '/api/units/custom'],
    // Neither export of saved designs, single or in a group.
    ['GET', '/api/units/custom/u1/export'],
    ['POST', '/api/units/custom/export'],
    ['GET', '/api/multiplayer/matches/session-1'],
    ['GET', '/api/multiplayer/matches/session-2/participants'],
    ['POST', '/api/multiplayer/matches/session-1/participants'],
    ['GET', '/api/multiplayer/matches/session-1/participants?x=1'],
    ['GET', '/api/multiplayer/matches/session-2/battles'],
    ['POST', '/api/multiplayer/matches/session-1/battles'],
    ['GET', '/api/multiplayer/matches/session-1/battles?x=1'],
    ['POST', '/api/multiplayer/matches/session-1/settle'],
    ['GET', '/api/multiplayer/matches'],
    ['GET', '/api/multiplayer/invites/ABC234'],
    ['GET', '/api/multiplayer/invites/ZZZ999?campaignIdentity=1'],
    ['POST', '/api/multiplayer/home-door'],
  ])('refuses %s %s', (method, target) =>
    expect(route(method, target)).toBeNull(),
  );
});
