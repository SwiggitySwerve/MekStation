/**
 * Convert an NDJSON game event log into a readable companion file.
 *
 *   node --import tsx scripts/format-event-log.ts <path-to-game.jsonl>
 *
 * Writes `<input without .jsonl>.readable.txt`; the source is only read, and
 * events keep their file order. Column layout: `openspec/specs/quick-session`.
 */
import fs from 'node:fs';
import path from 'node:path';

import type {
  GameEventType,
  IGameEventBase,
} from '@/types/gameplay/GameSessionCoreTypes';

import { sideFromUnitId } from '@/simulation/core/sideFromActor';
import { coordToBoardLabel } from '@/utils/gameplay/hexMath';

type Fields = Readonly<Record<string, unknown>>;
/** A log line: any envelope field may be missing from an old or partial log. */
type LoggedEvent = Partial<IGameEventBase> & { readonly payload?: Fields };
type Summary = (type: string, p: Fields, event: LoggedEvent) => string;

/** The value as column text; a missing value prints as `-`. */
function text(value: unknown, fallback = '-'): string {
  if (value === undefined || value === null) return fallback;
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** The value as an object, or an empty one. */
function fields(value: unknown): Fields {
  return typeof value === 'object' && value !== null ? (value as Fields) : {};
}

/** The value as a list of objects, or an empty one. */
function list(value: unknown): readonly Fields[] {
  return Array.isArray(value) ? value.map(fields) : [];
}

/** Four-digit board label of an axial coordinate, or `-` without both axes. */
function hex(value: unknown): string {
  const { q, r } = fields(value);
  return typeof q === 'number' && typeof r === 'number'
    ? coordToBoardLabel({ q, r })
    : '-';
}

/** `yes` for true, `no` for false, `-` for anything else. */
function verdict(value: unknown, yes: string, no: string): string {
  return value === true ? yes : value === false ? no : '-';
}

const move: Summary = (type, p) => {
  if (type === 'movement_locked') return `unit=${text(p.unitId)}`;
  const split =
    p.straightHexes != null || p.turningMpCost != null
      ? `(s${text(p.straightHexes)}+t${text(p.turningMpCost)})`
      : '';
  const steps = list(p.steps);
  return [
    `${hex(p.from)}->${hex(p.to)}`,
    `mp=${text(p.mpUsed)}${split}`,
    ...(p.netDisplacement != null ? [`disp=${text(p.netDisplacement)}`] : []),
    steps.length > 0
      ? `[${steps.map((step) => text(step.kind, '?')).join(',')}]`
      : `flags=${text(p.movementType)}`,
  ].join(' ');
};

const weapon: Summary = (type, p) => {
  if (type === 'attack_declared') {
    // The engine logs weapon ids; older logs may hold weapon objects.
    const weapons: readonly unknown[] = Array.isArray(p.weapons)
      ? p.weapons
      : [];
    const names = weapons
      .slice(0, 3)
      .map((entry) =>
        typeof entry === 'string' ? entry : text(fields(entry).weaponId, '?'),
      )
      .join(',');
    return `->${text(p.targetId)} weapons=${names || '-'} TN=${text(p.toHitNumber)} count=${weapons.length}`;
  }
  return `->${text(p.targetId)} roll=${text(p.roll)}/${text(p.toHitNumber)} ${verdict(p.hit, 'HIT', 'MISS')} loc=${text(p.hitLocation)} dmg=${text(p.damage)}`;
};

const melee: Summary = (type, p) =>
  type === 'physical_attack_declared'
    ? `->${text(p.targetId)} type=${text(p.attackType)} TN=${text(p.toHitNumber)}`
    : `->${text(p.targetId)} roll=${text(p.roll)}/${text(p.toHitNumber)} ${verdict(p.hit, 'HIT', 'MISS')} dmg=${text(p.damage)} loc=${text(p.hitLocation)}`;

const damage: Summary = (type, p) =>
  type === 'transfer_damage'
    ? `${text(p.unitId)} ${text(p.fromLocation)}->${text(p.toLocation)} dmg=${text(p.damage)}`
    : `${text(p.location)} dmg=${text(p.damage)} armor=${text(p.armorRemaining)} struct=${text(p.structureRemaining)}`;

const crit: Summary = (type, p) =>
  type === 'critical_hit'
    ? `${text(p.location)} count=${text(p.count)} component=${text(p.component)}`
    : `${text(p.location)} slot=${text(p.slotIndex)} ${text(p.componentType)}(${text(p.componentName)})`;

const heat: Summary = (type, p) => {
  if (type === 'heat_effect_applied')
    return `effect=${text(p.effect)} threshold=${text(p.threshold)}`;
  const amount = p.amount === undefined ? 0 : p.amount;
  const parts = fields(p.breakdown);
  if (type === 'heat_generated') {
    const sign = typeof amount === 'number' && amount >= 0 ? '+' : '';
    return `gen=${sign}${text(amount)} total=${text(p.newTotal)} (w=${text(parts.weapons, '0')} m=${text(parts.movement, '0')} t=${text(parts.terrain, '0')})`;
  }
  const sign = typeof amount === 'number' ? '-' : '';
  return `diss=${sign}${text(amount)} total=${text(p.newTotal)} sinks=${text(parts.baseDissipation)} water=${text(parts.waterBonus, '0')}`;
};

const psr: Summary = (type, p) => {
  switch (type) {
    case 'psr_triggered':
      return `reason=${text(p.reason)} basePSR=${text(p.basePilotingSkill)} mod=${text(p.additionalModifier)}`;
    case 'psr_resolved':
      return `tn=${text(p.targetNumber)} roll=${text(p.roll)} ${verdict(p.passed, 'PASS', 'FAIL')}`;
    case 'unit_fell':
      return `loc=${text(p.location)} reason=${text(p.reason)}`;
    case 'unit_stood':
      return `tn=${text(p.targetNumber)} roll=${text(p.roll)}`;
    default:
      return `automatic=${text(p.automatic)} tn=${text(p.targetNumber)}`;
  }
};

const ammo: Summary = (type, p) =>
  type === 'ammo_consumed'
    ? `bin=${text(p.binId)} rounds=${text(p.roundsConsumed)}`
    : `bin=${text(p.binId)} dmg=${text(p.damage)} loc=${text(p.location)} source=${text(p.source)}`;

const lifecycle: Summary = (type, p) => {
  if (type === 'unit_destroyed')
    return `${text(p.unitId)} cause=${text(p.cause)}`;
  if (type === 'location_destroyed')
    return `${text(p.location)} via=${text(p.viaTransfer)}`;
  return `wounds=${text(p.totalWounds)} source=${text(p.source)} consciousness=${text(p.consciousnessCheckRequired)}`;
};

const flow: Summary = (type, p, event) => {
  switch (type) {
    case 'game_started':
      return `gameId=${text(event.gameId)} firstSide=${text(p.firstSide)}`;
    case 'game_ended':
      return `winner=${text(p.winner)} reason=${text(p.reason)}`;
    case 'turn_started':
    case 'turn_ended':
      return `turn=${text(event.turn)}`;
    case 'phase_changed':
      return `from=${text(p.from)} to=${text(p.to)}`;
    case 'initiative_rolled':
      return `firstSide=${text(p.firstSide)} rolls=${JSON.stringify(p.rolls ?? '-').slice(0, 60)}`;
    default:
      return JSON.stringify(p).slice(0, 80);
  }
};

const SUMMARIES: Partial<Record<`${GameEventType}`, Summary>> = {
  movement_declared: move,
  movement_locked: move,
  attack_declared: weapon,
  attack_resolved: weapon,
  physical_attack_declared: melee,
  physical_attack_resolved: melee,
  damage_applied: damage,
  transfer_damage: damage,
  critical_hit: crit,
  critical_hit_resolved: crit,
  component_destroyed: crit,
  heat_generated: heat,
  heat_dissipated: heat,
  heat_effect_applied: heat,
  psr_triggered: psr,
  psr_resolved: psr,
  unit_fell: psr,
  unit_stood: psr,
  shutdown_check: psr,
  ammo_consumed: ammo,
  ammo_explosion: ammo,
  unit_destroyed: lifecycle,
  location_destroyed: lifecycle,
  pilot_hit: lifecycle,
  game_created: flow,
  game_started: flow,
  game_ended: flow,
  turn_started: flow,
  turn_ended: flow,
  phase_changed: flow,
  initiative_rolled: flow,
  initiative_order_set: flow,
};

/** The fixed-width columns in front of every summary. */
function prefix(event: LoggedEvent): string {
  const { actorId } = event;
  const side =
    event.side || (actorId && sideFromUnitId(actorId)) || ('system' as const);
  return [
    `s${String(event.sequence ?? 0).padStart(5, '0')}`,
    `t${String(event.turn ?? 0).padStart(2, '0')}`,
    text(event.phase).slice(0, 8).padEnd(8),
    side.slice(0, 9).padEnd(9),
    actorId ? actorId.slice(0, 14).padEnd(14) : '-'.padStart(14),
    text(event.type).toLowerCase().slice(0, 24).padEnd(24),
  ].join(' ');
}

/** The whole readable file for a non-empty event list. */
function render(source: string, events: readonly LoggedEvent[]): string {
  const turns = events.map((event) => event.turn ?? 0);
  const lines = [
    `=== ${path.basename(source)} - ${events.length} events, turns ${Math.min(...turns)}-${Math.max(...turns)} ===`,
    `Source: ${source}`,
    'Format: s<seq> t<turn> <phase:8> <side:9> <actor:14> <action:24>  <action-summary>',
    'Hex labels: MegaMek 4-digit (NNNN where 01-02 = column, 03-04 = row, 1-indexed)',
    '='.repeat(100),
    '',
  ];
  let lastTurn = -1;
  for (const event of events) {
    const turn = event.turn ?? 0;
    if (turn !== lastTurn) {
      lines.push('', `----- TURN ${turn} -----`);
      lastTurn = turn;
    }
    const type = text(event.type);
    const payload = fields(event.payload);
    const summarize = SUMMARIES[type as `${GameEventType}`];
    const summary = summarize
      ? summarize(type, payload, event)
      : JSON.stringify(payload).slice(0, 120);
    lines.push(`${prefix(event)}  ${summary}`);
  }
  return `${lines.join('\n')}\n`;
}

/** Read the log named on the command line and write its companion file. */
function main(): void {
  const source = process.argv[2];
  if (!source) {
    process.stderr.write('Usage: format-event-log.ts <path-to-game.jsonl>\n');
    process.exitCode = 1;
    return;
  }
  const events = fs
    .readFileSync(source, 'utf8')
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as LoggedEvent);
  if (events.length === 0) {
    process.stderr.write(`No events found in ${source}\n`);
    process.exitCode = 1;
    return;
  }
  const target = `${source.replace(/\.jsonl$/, '')}.readable.txt`;
  const output = render(source, events);
  fs.writeFileSync(target, output);
  process.stdout.write(
    `Written: ${target}\nLines: ${output.split('\n').length - 1}\nSize: ${Buffer.byteLength(output)} bytes\n`,
  );
}

main();
