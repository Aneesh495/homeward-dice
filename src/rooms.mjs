import { closeSync, existsSync, fsyncSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, truncateSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { append, digest, exportSession, header, makeEvent, replay, secret, startSession } from './audit.mjs';
import { chooseBot } from './bots.mjs';
import { legalMoves, roll, terminal } from './engine.mjs';
import { exactStudy } from './exact.mjs';
import { puzzles, puzzleConfig } from './puzzles.mjs';
import { config, isRecord, requireGame, whole } from './rules.mjs';

const capacity = 24;
const journalLimit = 6_000_000;
const matchModes = ['local', 'private'];
const policies = ['human', 'strategic', 'greedy', 'rollout'];
const idPattern = /^[0-9a-f]{24}$/;
const requestPattern = /^[0-9a-f]{32}$/;
const tokenPattern = /^[0-9a-f]{48}$/;

function token() {
  return secret(24);
}

function store(File, content, flags) {
  const handle = openSync(File, flags, 0o600);
  try {
    writeFileSync(handle, content);
    fsyncSync(handle);
  } finally {
    closeSync(handle);
  }
}

function syncDirectory(path) {
  const handle = openSync(path, 'r');
  try { fsyncSync(handle); }
  finally { closeSync(handle); }
}

function writeMetadata(path, data) {
  const pending = join(path, 'metadata.tmp');
  store(pending, JSON.stringify(data) + '\n', 'wx');
  renameSync(pending, join(path, 'metadata.json'));
  syncDirectory(path);
}

function readJournal(file) {
  if (!existsSync(file)) return [];
  if (statSync(file).size > journalLimit) throw new Error('Journal exceeds room limit');
  const bytes = readFileSync(file);
  const end = bytes.lastIndexOf(10) + 1;
  if (end < bytes.length) {
    truncateSync(file, end);
    const handle = openSync(file, 'r+');
    try { fsyncSync(handle); }
    finally { closeSync(handle); }
  }
  return bytes.subarray(0, end).toString().split('\n').filter(Boolean).map(line => JSON.parse(line));
}

function viewRoles(mode, agents) {
  const humans = agents.flatMap((agent, seat) => agent === 'human' ? [seat] : []);
  if (mode === 'local') return [{ label: 'This table', seats: humans }];
  return [{ label: 'Spectator', seats: [] }, ...humans.map(seat => ({ label: 'Seat ' + (seat + 1), seats: [seat] }))];
}

function roomState(session, meta, file, scenario) {
  return { session, meta, file, scenario, failed: false, timer: null,
    requests: new Map(session.events.map(event => [event.request, event])) };
}

export class RoomStore {
  constructor(directory, { botDelay = 250, onError = message => console.error(message) } = {}) {
    this.directory = directory;
    this.botDelay = botDelay;
    this.onError = onError;
    this.rooms = new Map();
    this.unavailable = new Set();
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.lock = join(directory, '.writer.lock');
    try {
      store(this.lock, String(process.pid) + '\n', 'wx');
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      requireGame(false, 'writer_lock', 'Room storage already has a writer lock. Check the operator runbook.', 503);
    }
    const entries = readdirSync(directory).filter(id => idPattern.test(id)).sort();
    if (entries.length > capacity) {
      this.close();
      requireGame(false, 'capacity', 'Room directory exceeds its supported capacity.');
    }
    for (const id of entries) {
      try {
        const path = join(directory, id);
        const meta = JSON.parse(readFileSync(join(path, 'metadata.json'), 'utf8'));
        requireGame(meta.head.id === id && matchModes.includes(meta.mode) && Array.isArray(meta.access) &&
          meta.agents.length === meta.head.config.seats && meta.agents.every(agent => policies.includes(agent)),
        'invalid_metadata', 'Room metadata is incompatible.');
        const file = join(path, 'events.jsonl');
        const scenario = puzzles[meta.head.label];
        const events = readJournal(file);
        const session = replay({ head: meta.head, events, seed: meta.seed, result: null },
          { allowPrefix: true, scenario, recovering: true });
        const room = roomState(session, meta, file, scenario);
        this.rooms.set(id, room);
        this.schedule(room);
      } catch (error) {
        this.unavailable.add(id);
        this.onError('Room ' + id + ' could not be restored: ' + error.message);
      }
    }
  }

  create(body) {
    requireGame(isRecord(body) && Object.keys(body).every(key => ['config', 'mode', 'agents', 'puzzle'].includes(key)),
      'invalid_room', 'Unknown room setting.');
    requireGame(this.rooms.size + this.unavailable.size < capacity,
      'capacity', 'This server has reached its room limit.', 503);
    const { mode, agents, puzzle = null } = body;
    const scenario = puzzle && Object.hasOwn(puzzles, puzzle) ? puzzles[puzzle] : null;
    requireGame(puzzle === null || scenario, 'invalid_room', 'Unknown study puzzle.');
    const cfg = config(body.config);
    requireGame((!scenario || (scenario.allowed.includes(cfg.profile) &&
      digest(cfg) === digest(puzzleConfig(scenario, cfg.profile)))) && matchModes.includes(mode) &&
      Array.isArray(agents) && agents.length === cfg.seats && agents.every(policy => policies.includes(policy)),
    'invalid_room', 'Room setup does not match the profile, mode or seats.');
    const id = secret(12);
    const seed = scenario ? scenario.seed : secret();
    const roles = viewRoles(mode, agents);
    const invites = roles.map(role => ({ ...role, token: token() }));
    const access = invites.map(({ seats, token: credential }) => ({ seats, hash: digest(credential) }));
    const head = header(id, cfg, seed, scenario?.id ?? 'match', scenario?.state.turn);
    const meta = { head, seed, mode, agents, access };
    const path = join(this.directory, id);
    const file = join(path, 'events.jsonl');
    const stage = mkdtempSync(join(this.directory, '.creating-'));
    let published = false;
    try {
      store(join(stage, 'events.jsonl'), '', 'wx');
      writeMetadata(stage, meta);
      renameSync(stage, path);
      published = true;
      syncDirectory(this.directory);
    } catch (error) {
      if (published) this.unavailable.add(id);
      else rmSync(stage, { recursive: true, force: true });
      throw error;
    }
    const room = roomState(startSession(head, scenario?.state), meta, file, scenario);
    this.rooms.set(id, room);
    this.schedule(room);
    // The creator keeps the first human seat in a private room.
    return { id, invites, active: invites.find(invite => invite.seats.length) ?? invites[0] };
  }

  authorized(id, credential) {
    requireGame(idPattern.test(id) && tokenPattern.test(credential),
      'room_access', 'A room invite is required.', 403);
    const room = this.rooms.get(id);
    const access = room?.meta.access.find(item => digest(credential) === item.hash);
    requireGame(access, 'room_access', 'This room or invite is unavailable.', 403);
    return { room, seats: access.seats };
  }

  get(id, credential, after = 0) {
    const { room, seats } = this.authorized(id, credential);
    const { head, state, events, hash } = room.session;
    requireGame(whole(after, 0, events.length), 'invalid_cursor', 'Event cursor is out of range.');
    return { head, state, hash, seats, events: events.slice(after), count: events.length,
      agents: room.meta.agents, mode: room.meta.mode, seed: terminal(state) ? room.meta.seed : null,
      unavailable: room.failed, initial: room.scenario?.state ?? null };
  }

  journal(room, actor, type, pawn, request) {
    requireGame(!room.failed, 'journal_unavailable', 'Journal write failed. Restart and check the room log.', 503);
    const change = makeEvent(room.session, room.meta.seed, actor, type, pawn, request);
    try {
      store(room.file, JSON.stringify(change.event) + '\n', 'a');
    } catch (error) {
      room.failed = true;
      this.onError('Room ' + room.meta.head.id + ' stopped accepting commands: ' + error.message);
      requireGame(false, 'journal_unavailable', 'Journal write failed. Restart and check the room log.', 503);
    }
    append(room.session, change);
    room.requests.set(request, change.event);
    this.schedule(room);
    return change.event;
  }

  command(id, credential, body) {
    const { room, seats } = this.authorized(id, credential);
    requireGame(isRecord(body) && Object.keys(body).every(key => ['request', 'at', 'type', 'pawn'].includes(key)) &&
      typeof body.request === 'string' && requestPattern.test(body.request) && whole(body.at, 0, 12000) &&
      (body.type === 'roll' && body.pawn === undefined || body.type === 'move' && whole(body.pawn, 0, 3)),
    'invalid_command', 'Malformed turn command.');
    const previous = room.requests.get(body.request);
    if (previous) {
      requireGame(seats.includes(previous.actor), 'unauthorized_turn', 'This invite cannot act for that seat.', 403);
      requireGame(previous.seq === body.at + 1 && previous.type === body.type &&
        (body.type === 'roll' || previous.value === body.pawn),
      'request_conflict', 'This request ID was used for a different command.', 409);
      return { duplicate: true, event: previous };
    }
    requireGame(room.session.events.length === body.at, 'stale_turn', 'The room advanced. Refresh before acting.', 409);
    const actor = room.session.state.turn;
    requireGame(seats.includes(actor) && room.meta.agents[actor] === 'human',
      'unauthorized_turn', 'This invite cannot act for the current seat.', 403);
    return { duplicate: false, event: this.journal(room, actor, body.type, body.pawn, body.request) };
  }

  schedule(room) {
    const { state, head } = room.session;
    const policy = room.meta.agents[state.turn];
    if (room.timer || room.failed || terminal(state) || policy === 'human') return;
    room.timer = setTimeout(() => {
      room.timer = null;
      try {
        const current = room.session.state;
        const move = current.die ? chooseBot(head.config, current, policy, current.rolls) : null;
        this.journal(room, current.turn, move ? 'move' : 'roll', move?.pawn, secret(16));
      } catch (error) {
        room.failed = true;
        this.onError('Bot halted in room ' + head.id + ': ' + error.message);
      }
    }, this.botDelay);
    room.timer.unref();
  }

  compare(id, credential, alternate) {
    const { room } = this.authorized(id, credential);
    const { session, scenario } = room;
    requireGame(scenario && scenario.allowed.includes(alternate) && session.events[0]?.type === 'roll',
      'study_unavailable', 'Roll the puzzle die before comparing supported profiles.');
    const face = session.events[0].value;
    const first = session.events[0];
    return { face, observedReceipt: first.receipt, observedEvent: first.hash,
      profiles: [...new Set([session.head.config.profile, alternate])].map(profile => {
        const cfg = puzzleConfig(scenario, profile);
        return { profile, moves: legalMoves(cfg, roll(cfg, scenario.state, face)) };
      }) };
  }

  exact(id, credential) {
    const { room } = this.authorized(id, credential);
    const { session } = room;
    requireGame(session.head.config.study, 'study_disabled', 'Study is disabled for this room.', 403);
    return exactStudy(session.head.config, session.state);
  }

  export(id, credential) {
    const { room } = this.authorized(id, credential);
    return exportSession(room.session, room.meta.seed);
  }

  close() {
    for (const room of this.rooms.values()) clearTimeout(room.timer);
    if (this.lock) {
      unlinkSync(this.lock);
      this.lock = null;
    }
  }
}
