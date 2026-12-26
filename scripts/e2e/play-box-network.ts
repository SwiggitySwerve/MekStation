import { chromium, expect, type Page, type Browser } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const box = process.argv[2];
const local = 'http://127.0.0.1:3600';
const ip = (...args: string[]) => execFileSync('ip', args);
const browsers: Browser[] = [];
const pages: Page[] = [];

async function guest(name: string, octet: number) {
  const keeper = spawn(
    'unshare',
    ['-n', 'sh', '-c', 'echo ready; exec sleep infinity'],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  await new Promise<void>((resolve, reject) => {
    const fail = (reason: string) => {
      clearTimeout(timer);
      reject(new Error(`Guest ${name} network failed to start: ${reason}`));
    };
    const timer = setTimeout(() => fail('readiness timeout'), 5000);
    keeper.once('error', (error) => fail(error.message));
    keeper.once('exit', (code, signal) => fail(`exit ${code ?? signal}`));
    keeper.stdout.once('error', (error) => fail(error.message));
    keeper.stdout.once('end', () => fail('EOF before readiness'));
    keeper.stdout.once('data', (message) => {
      if (String(message).trim() !== 'ready')
        return fail('unexpected response');
      clearTimeout(timer);
      resolve();
    });
  });
  const pid = String(keeper.pid);
  const enter = ['-t', pid, '-n', '--'];
  const link = 'wire' + name;
  ip(
    'link',
    'add',
    link,
    'type',
    'veth',
    'peer',
    'name',
    'lan' + name,
    'netns',
    pid,
  );
  ip('link', 'set', link, 'master', 'home0');
  const connect = (up: boolean) => ip('link', 'set', link, up ? 'up' : 'down');
  connect(true);
  for (const args of [
    ['link', 'set', 'lo', 'up'],
    ['addr', 'add', '192.168.77.' + octet + '/24', 'dev', 'lan' + name],
    ['link', 'set', 'lan' + name, 'up'],
  ])
    execFileSync('nsenter', [...enter, 'ip', ...args]);
  const executablePath = resolve(box, name + '-browser');
  writeFileSync(
    executablePath,
    '#!/bin/sh\nexec nsenter -t ' + pid + ' -n -- "$BROWSER_BIN" "$@"\n',
    { mode: 0o700 },
  );
  return { enter, executablePath, connect };
}

function server(name: string, enter: string[] = []) {
  const dir = resolve(box, name);
  mkdirSync(dir, { recursive: true });
  const args = [
    ...enter,
    process.execPath,
    resolve(process.argv[4], '.next/standalone/server.js'),
  ];
  const child = spawn(enter.length ? 'nsenter' : args.shift()!, args, {
    cwd: process.argv[4],
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOSTNAME: '127.0.0.1',
      PORT: '3600',
      DATABASE_PATH: resolve(dir, 'mekstation.db'),
      MULTIPLAYER_STORE: 'durable',
      MULTIPLAYER_DB_PATH: resolve(dir, 'matches.db'),
    },
  });
  return child;
}

async function desk(executablePath?: string, phone = false) {
  const browser = await chromium.launch({
    executablePath,
    env: { ...process.env, BROWSER_BIN: chromium.executablePath() },
  });
  browsers.push(browser);
  const page = await browser.newPage({
    baseURL: local,
    viewport: phone
      ? { width: 390, height: 844 }
      : { width: 1440, height: 900 },
    isMobile: phone,
    hasTouch: phone,
  });
  pages.push(page);
  page.setDefaultTimeout(20000);
  return page;
}

async function ready() {
  await expect
    .poll(
      () =>
        fetch(local + '/api/health').then(
          (r) => r.ok,
          () => false,
        ),
      { timeout: 60000 },
    )
    .toBe(true);
}
export async function startBox() {
  if (
    process.pid !== 1 ||
    ip('-o', 'link').toString().trim().split('\n').length !== 1
  )
    throw Error('Use play-box.sh in a fresh namespace');
  process.env.PLAYWRIGHT_E2E_RUN_ID = randomUUID();
  ip('link', 'set', 'lo', 'up');
  ip('link', 'add', 'home0', 'type', 'bridge');
  ip('addr', 'add', '192.168.77.1/24', 'dev', 'home0');
  ip('link', 'set', 'home0', 'up');
  const a = await guest('a', 2),
    b = await guest('b', 3);
  await guest('c', 4);
  const hostServer = server('host');
  server('a', a.enter);
  const host = await desk(),
    friend = await desk(a.executablePath),
    phone = await desk(b.executablePath, true);

  await ready();
  async function restart(leaveHostPage: boolean) {
    const exited = once(hostServer, 'exit');
    hostServer.kill('SIGKILL');
    expect(await exited).toEqual([null, 'SIGKILL']);
    if (leaveHostPage) await host.goto('about:blank');
    server('host');
    await ready();
  }
  function delayGuestA() {
    execFileSync('tc', [
      'qdisc',
      'add',
      'dev',
      'wirea',
      'root',
      'netem',
      'delay',
      '450ms',
    ]);
    console.log(
      'Guest A delivery delay',
      execFileSync('tc', ['qdisc', 'show', 'dev', 'wirea']).toString(),
    );
  }
  return { host, friend, phone, restart, connect: a.connect, delayGuestA };
}
export { browsers, pages };
