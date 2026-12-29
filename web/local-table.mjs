// Browser-only table. No server, room credentials, persistence, or external requests.
// The same byte-level v1 receipts and event envelopes remain verifiable by the native CLI.
import { initial, roll, advance, legalMoves, terminal } from './core/engine.mjs';
import { config, requireGame, whole, MAX_EVENTS } from './core/rules.mjs';
import { puzzles, puzzleConfig } from './core/puzzles.mjs';
import { chooseBot } from './core/bots.mjs';

const encoder = new TextEncoder();
const hex = bytes => Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
const randomHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const seedBytes = seed => Uint8Array.from(seed.match(/../g), byte => parseInt(byte, 16));
const digest = async value => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(value)))));
const keyFor = seed => crypto.subtle.importKey('raw', seedBytes(seed), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);

async function draw(key, index, sides) {
  requireGame(whole(index, 0, MAX_EVENTS) && whole(sides, 2, 6), 'invalid_receipt', 'Invalid draw parameters.');
  const limit = 256 - 256 % sides;
  for (let block = 0; block < 64; block++) {
    const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key,
      encoder.encode('Homeward Dice stream v1/' + index + '/' + block)));
    for (let offset = 0; offset < bytes.length; offset++) {
      if (bytes[offset] < limit) return { index, face: bytes[offset] % sides + 1, block, offset };
    }
  }
  throw new Error('Draw budget exhausted');
}

const policies = ['human', 'strategic', 'greedy', 'rollout'];
export class LocalTable {
  constructor({ botDelay = 250 } = {}) {
    this.current = null;
    this.botDelay = botDelay;
  }

  async create({ config: raw, mode, agents, puzzle = null }) {
    requireGame(mode === 'local', 'local_only', 'The public demo supports browser-local tables only.');
    const cfg = config(raw);
    const scenario = puzzle === null ? null : Object.hasOwn(puzzles, puzzle) ? puzzles[puzzle] : null;
    requireGame(puzzle === null || scenario, 'invalid_room', 'Unknown study puzzle.');
    requireGame(!scenario || scenario.allowed.includes(cfg.profile) &&
      JSON.stringify(cfg) === JSON.stringify(puzzleConfig(scenario, cfg.profile)),
      'invalid_room', 'The study must use its pinned rules.');
    requireGame(Array.isArray(agents) && agents.length === cfg.seats && agents.every(x => policies.includes(x)),
      'invalid_room', 'Choose a policy for each seat.');
    if (this.current) clearTimeout(this.current.timer);
    this.current = null;
    const id = randomHex(12), seed = randomHex(32), key = await keyFor(seed);
    const label = scenario?.id ?? 'match';
    const starter = scenario ? null : await draw(key, 0, cfg.seats);
    const start = starter ? starter.face - 1 : scenario.state.turn;
    const head = { version: 1, id, config: cfg, label, start, starter,
      commitment: await digest(['Homeward Dice commitment v1', id, cfg, label, seed]) };
    const table = { id, seed, key, head, agents: [...agents],
      scenario, state: structuredClone(scenario?.state ?? initial(cfg, start)),
      events: [], hash: await digest(head), cursor: starter ? 1 : 0, timer: null, busy: false, failed: false };
    this.current = table;
    this.schedule(table);
    return { id, active: { token: null }, invites: [] };
  }

  get(id, after = 0) {
    const t = this.current;
    requireGame(t && t.id === id, 'local_table', 'Start a browser-local table first.');
    requireGame(whole(after, 0, t.events.length), 'invalid_cursor', 'Event cursor is out of range.');
    return structuredClone({ head: t.head, state: t.state, hash: t.hash,
      seats: t.agents.flatMap((agent, seat) => agent === 'human' ? [seat] : []),
      events: t.events.slice(after), count: t.events.length, agents: t.agents,
      mode: 'local', seed: terminal(t.state) ? t.seed : null, unavailable: t.failed,
      initial: t.scenario?.state ?? null });
  }

  async event(t, type, pawn, request) {
    requireGame(!t.busy && !t.failed && !terminal(t.state), 'wrong_phase', 'The table is not ready for this action.');
    requireGame(t.events.length < MAX_EVENTS, 'event_limit', 'Event limit reached.');
    t.busy = true;
    try {
      const actor = t.state.turn;
      const receipt = type === 'roll' ? (t.cursor === 0 && t.scenario ?
        { index: 0, face: t.scenario.openingFace, block: null, offset: null } :
        await draw(t.key, t.cursor, 6)) : null;
      const value = receipt ? receipt.face : pawn;
      const next = receipt ? roll(t.head.config, t.state, value) : advance(t.head.config, t.state, value);
      const payload = { seq: t.events.length + 1, prev: t.hash, actor, type, value, request, receipt };
      const event = { ...payload, hash: await digest(payload) };
      t.state = next;
      t.hash = event.hash;
      t.events.push(event);
      t.cursor += Number(type === 'roll');
      return event;
    } finally {
      t.busy = false;
      this.schedule(t);
    }
  }

  async command(id, body) {
    const t = this.current;
    requireGame(t && t.id === id && t.agents[t.state.turn] === 'human',
      'local_turn', 'This table is not awaiting a human move.');
    requireGame(body.at === t.events.length, 'stale_turn', 'The table advanced. Refresh before acting.');
    requireGame(typeof body.request === 'string' && /^[0-9a-f]{32}$/.test(body.request) &&
      (body.type === 'roll' && body.pawn === undefined || body.type === 'move' && whole(body.pawn, 0, 3)),
      'invalid_command', 'Malformed turn command.');
    return { duplicate: false, event: await this.event(t, body.type, body.pawn, body.request) };
  }

  schedule(t) {
    if (t !== this.current || t.timer || t.busy || t.failed || terminal(t.state) || t.agents[t.state.turn] === 'human') return;
    t.timer = setTimeout(async () => {
      t.timer = null;
      if (t !== this.current) return;
      try {
        const move = t.state.die ? chooseBot(t.head.config, t.state, t.agents[t.state.turn], t.state.rolls) : null;
        await this.event(t, move ? 'move' : 'roll', move?.pawn, randomHex(16));
      } catch (error) {
        t.failed = true;
        clearTimeout(t.timer);
        t.timer = null;
      }
    }, this.botDelay);
  }

  compare(id, alternate) {
    const t = this.current;
    requireGame(t && t.id === id && t.scenario?.allowed.includes(alternate) && t.events[0]?.type === 'roll',
      'study_unavailable', 'Roll the puzzle die before comparing supported profiles.');
    const first = t.events[0];
    return { face: first.value, observedReceipt: first.receipt, observedEvent: first.hash,
      profiles: [...new Set([t.head.config.profile, alternate])].map(profile => ({
        profile, moves: legalMoves(puzzleConfig(t.scenario, profile),
          roll(puzzleConfig(t.scenario, profile), t.scenario.state, first.value))
      })) };
  }

  export(id) {
    const t = this.current;
    requireGame(t && t.id === id, 'local_table', 'Start a browser-local table first.');
    return structuredClone({ head: t.head, events: t.events,
      seed: terminal(t.state) ? t.seed : null, result: terminal(t.state) ? t.state : null });
  }

  // An in-memory adapter for the existing UI contract, never HTTP.
  async request(path, data) {
    const url = new URL(path, 'https://local.invalid');
    if (url.pathname === '/api/rooms') return this.create(data);
    const route = url.pathname.match(/^\/api\/rooms\/([a-f0-9]{24})(?:\/(command|export|compare))?$/);
    requireGame(route, 'local_route', 'Unsupported browser-local action.');
    const [, id, op] = route;
    if (op === 'command') return this.command(id, data);
    if (op === 'export') return this.export(id);
    if (op === 'compare') return this.compare(id, url.searchParams.get('profile'));
    return this.get(id, Number(url.searchParams.get('after') ?? 0));
  }
}
