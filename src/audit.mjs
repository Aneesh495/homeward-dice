import { createHash, createHmac, randomBytes } from 'node:crypto';
import { advance, initial, roll, terminal } from './engine.mjs';
import { config, isRecord, MAX_EVENTS, requireGame, whole } from './rules.mjs';
import { puzzles } from './puzzles.mjs';

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const secret = (bytes = 32) => randomBytes(bytes).toString('hex');
const hex = (value, bytes) => typeof value === 'string' && value.length === bytes * 2 && /^[0-9a-f]+$/.test(value);
export const digest = value => sha256(JSON.stringify(value));

/** v1 receipt counter samples uniform die or starter with rejection over a byte. */
export function draw(seed, index, sides) {
  requireGame(hex(seed, 32) && whole(index, 0, MAX_EVENTS) && whole(sides, 2, 6),
    'invalid_receipt', 'Invalid draw parameters.');
  const limit = 256 - 256 % sides;
  for (let block = 0; block < 64; block++) {
    const bytes = createHmac('sha256', Buffer.from(seed, 'hex'))
      .update('Homeward Dice stream v1/' + index + '/' + block).digest();
    for (let offset = 0; offset < bytes.length; offset++) {
      if (bytes[offset] < limit) return { index, face: bytes[offset] % sides + 1, block, offset };
    }
  }
  throw new Error('Draw budget exhausted');
}

export function commitment(id, cfg, label, seed) {
  return digest(['Homeward Dice commitment v1', id, cfg, label, seed]);
}

export function header(id, cfg, seed, label = 'match', start = 0) {
  const starter = label === 'match' ? draw(seed, 0, cfg.seats) : null;
  return { version: 1, id, config: cfg, label, start: starter ? starter.face - 1 : start,
    starter, commitment: commitment(id, cfg, label, seed) };
}

export function startSession(head, state = initial(head.config, head.start)) {
  return { head, state, cursor: head.starter ? 1 : 0, hash: digest(head), events: [] };
}

function assertKeys(object, keys, code) {
  requireGame(isRecord(object) && Object.keys(object).length === keys.length &&
    keys.every(key => Object.hasOwn(object, key)), code, 'Invalid ' + code + ' shape.');
}

const payloadFields = ['seq', 'prev', 'actor', 'type', 'value', 'request', 'receipt'];

function receiptFor(head, seed, index) {
  const scenario = Object.hasOwn(puzzles, head.label) ? puzzles[head.label] : null;
  if (index === 0 && scenario) {
    return { index, face: scenario.openingFace, block: null, offset: null };
  }
  return draw(seed, index, 6);
}

function decodePayload(session, event, seed) {
  const { head, events, state, cursor, hash } = session;
  assertKeys(event, [...payloadFields, 'hash'], 'invalid_event');
  const payload = Object.fromEntries(payloadFields.map(key => [key, event[key]]));
  requireGame(event.seq === events.length + 1 && event.seq <= MAX_EVENTS && event.prev === hash &&
    event.hash === digest(payload) && hex(event.request, 16), 'invalid_chain', 'Event chain or request ID is invalid.');
  requireGame(event.actor === state.turn, 'unauthorized_turn', 'Event is from the wrong seat.', 403);
  let nextState;
  if (event.type === 'roll') {
    assertKeys(event.receipt, ['index', 'face', 'block', 'offset'], 'invalid_receipt');
    const authored = cursor === 0 && Object.hasOwn(puzzles, head.label);
    const correctLocation = authored ? event.receipt.block === null && event.receipt.offset === null :
      whole(event.receipt.block, 0, 63) && whole(event.receipt.offset, 0, 31);
    requireGame(event.receipt.index === cursor && event.receipt.face === event.value && correctLocation,
      'invalid_receipt', 'Roll receipt does not match this draw.');
    if (seed || authored) requireGame(digest(event.receipt) === digest(receiptFor(head, seed, cursor)),
      'invalid_receipt', 'Roll receipt differs from the recorded study or revealed stream.');
    nextState = roll(head.config, state, event.value);
  } else {
    requireGame(event.type === 'move' && event.receipt === null, 'invalid_event', 'Invalid move event.');
    nextState = advance(head.config, state, event.value);
  }
  return nextState;
}

export function makeEvent(session, seed, actor, type, pawn, request) {
  const receipt = type === 'roll' ? receiptFor(session.head, seed, session.cursor) : null;
  const payload = { seq: session.events.length + 1, prev: session.hash, actor, type,
    value: receipt ? receipt.face : pawn, request, receipt };
  const event = { ...payload, hash: digest(payload) };
  const state = decodePayload(session, event, seed);
  return { event, state };
}

/** Caller persists the verified event before advancing in-memory state. */
export function append(session, { event, state }) {
  session.events.push(event);
  session.state = state;
  session.hash = event.hash;
  session.cursor += Number(event.type === 'roll');
}

export function replay(bundle, { allowPrefix = false, scenario = null, recovering = false } = {}) {
  assertKeys(bundle, ['head', 'events', 'seed', 'result'], 'invalid_bundle');
  const { head, events, seed, result } = bundle;
  assertKeys(head, ['version', 'id', 'config', 'label', 'start', 'starter', 'commitment'], 'invalid_header');
  const cfg = config(head.config);
  requireGame(head.version === 1 && hex(head.id, 12) && hex(head.commitment, 32) &&
    digest(cfg) === digest(head.config) && (head.label === 'match' || head.label === scenario?.id),
  'invalid_header', 'Header is unsupported or scenario is missing.');
  requireGame(whole(head.start, 0, cfg.seats - 1), 'invalid_header', 'Invalid initial seat.');
  if (seed !== null) {
    requireGame(hex(seed, 32) && head.commitment === commitment(head.id, cfg, head.label, seed),
      'invalid_commitment', 'Seed does not open the published commitment.');
    requireGame(digest(head) === digest(header(head.id, cfg, seed, head.label, head.start)),
      'invalid_starter', 'Setup does not match the revealed stream.');
  } else {
    requireGame(allowPrefix, 'pending_reveal', 'The match has not revealed its seed.');
  }
  if (head.label === 'match') {
    assertKeys(head.starter, ['index', 'face', 'block', 'offset'], 'invalid_starter');
    requireGame(head.starter.index === 0 && head.starter.face === head.start + 1 &&
      whole(head.starter.block, 0, 63) && whole(head.starter.offset, 0, 31),
    'invalid_starter', 'Bad setup draw.');
  } else {
    requireGame(head.starter === null && head.start === scenario.state.turn &&
      scenario.allowed.includes(cfg.profile) &&
      digest(cfg) === digest(config({ version: 1, profile: cfg.profile, ...scenario.setup, study: true })),
      'invalid_starter', 'Study setup differs from the pinned puzzle.');
  }
  requireGame(Array.isArray(events) && events.length <= MAX_EVENTS, 'invalid_bundle', 'Invalid event count.');
  const session = startSession(head, head.label === 'match' ? undefined : scenario.state);
  const seen = new Set();
  for (const event of events) {
    const state = decodePayload(session, event, seed);
    requireGame(!seen.has(event.request), 'duplicate_request', 'Request ID was already recorded.');
    seen.add(event.request);
    append(session, { event, state });
  }
  requireGame(result === null ? allowPrefix && (recovering || !seed && !terminal(session.state)) :
    Boolean(seed) && terminal(session.state) && digest(result) === digest(session.state),
  'invalid_result', 'Replay does not produce the claimed result.');
  return session;
}

export function exportSession(session, seed) {
  const done = terminal(session.state);
  // Export a detached evidence snapshot, not aliases into the live room journal.
  return structuredClone({ head: session.head, events: session.events, seed: done ? seed : null, result: done ? session.state : null });
}
