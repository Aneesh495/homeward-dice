export class GameError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function requireGame(condition, code, message, status) {
  if (!condition) throw new GameError(code, message, status);
}

/** @typedef {'exact'|'bounce'|'clamp'} HomeEntry */
/** @typedef {{exit:number, six:boolean, capture:boolean, finish:boolean, safe:boolean, blockade:boolean, returnCapture:boolean, home:HomeEntry, stack:boolean}} Rules */

const travel = Object.freeze({
  exit: 6, six: true, capture: false, finish: false,
  safe: false, blockade: false, returnCapture: true, home: 'bounce', stack: false
});

export const profiles = Object.freeze({
  travel: Object.freeze({ name: 'Magnetic Travel · one die', rules: travel }),
  refuge: Object.freeze({
    name: 'Refuge', rules: Object.freeze({ ...travel, safe: true, home: 'exact', stack: true })
  }),
  blockade: Object.freeze({
    name: 'Blockade', rules: Object.freeze({ ...travel, safe: true, home: 'exact', stack: true, blockade: true })
  }),
  relay: Object.freeze({
    name: 'Relay', rules: Object.freeze({ ...travel, capture: true, finish: true, stack: true, home: 'exact' })
  }),
  sprint: Object.freeze({
    name: 'Sprint', rules: Object.freeze({ ...travel, exit: 1, six: false, returnCapture: false, home: 'clamp', stack: true })
  })
});

export const MAX_EVENTS = 12_000;
export const MAX_ROLLS = 5_000;
export const SEAT_COLORS = Object.freeze(['Coral', 'Gold', 'Mint', 'Lilac']);
export const isRecord = x => x !== null && typeof x === 'object' && !Array.isArray(x);
export const whole = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;

function checkKeys(object, allowed, name) {
  requireGame(isRecord(object) && Object.keys(object).every(key => allowed.includes(key)),
    'invalid_config', 'Unknown or malformed ' + name);
}

/** Validate and emit the only serialized v1 config shape. */
export function config(input) {
  checkKeys(input, ['version', 'profile', 'seats', 'pieces', 'track', 'homeLength', 'study', 'rules'], 'configuration field');
  const { version, profile, seats, pieces = 4, track = 52, homeLength = 6, study = false } = input;
  requireGame(version === 1 && whole(seats, 2, 4) && whole(pieces, 1, 4),
    'invalid_config', 'Use configuration v1 with 2–4 seats and 1–4 pawns.');
  requireGame(whole(track, 8, 52) && track % 4 === 0 && whole(homeLength, 2, 6),
    'invalid_config', 'Use a track divisible by four (8–52) and 2–6 private spaces.');
  requireGame(typeof study === 'boolean' && typeof profile === 'string' &&
    (profile === 'custom' || Object.hasOwn(profiles, profile)),
    'invalid_config', 'Select a supported profile and a boolean study setting.');
  const rules = profile === 'custom' ? input.rules : profiles[profile].rules;
  checkKeys(rules, Object.keys(travel), 'rule');
  for (const field of ['six', 'capture', 'finish', 'safe', 'blockade', 'returnCapture', 'stack']) {
    requireGame(typeof rules[field] === 'boolean', 'invalid_config', field + ' must be true or false.');
  }
  requireGame([1, 6].includes(rules.exit) && ['exact', 'bounce', 'clamp'].includes(rules.home),
    'invalid_config', 'Invalid exit face or home entry.');
  requireGame(!rules.blockade || rules.stack, 'invalid_config', 'Blockades require stacking.');
  requireGame(!rules.capture || rules.returnCapture, 'invalid_config', 'Capture bonuses require capture returns.');
  const normalized = {
    exit: rules.exit, six: rules.six, capture: rules.capture, finish: rules.finish, safe: rules.safe,
    blockade: rules.blockade, returnCapture: rules.returnCapture, home: rules.home, stack: rules.stack
  };
  requireGame(profile === 'custom' || input.rules === undefined ||
    (isRecord(input.rules) && Object.keys(input.rules).length === Object.keys(normalized).length &&
      Object.entries(normalized).every(([key, value]) => input.rules[key] === value)),
    'invalid_config', 'A named profile has pinned rules.');
  return { version, profile, seats, pieces, track, homeLength, study, rules: normalized };
}
