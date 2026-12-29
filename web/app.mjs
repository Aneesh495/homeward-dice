import { advance, initial, legalMoves, roll, terminal } from './core/engine.mjs';
import { profiles, SEAT_COLORS } from './core/rules.mjs';
import { puzzles, puzzleConfig } from './core/puzzles.mjs';
import { byId, drawBoard, drawDie, element, highlight, moveText, seatName } from './view.mjs';

const form = byId('setup-form');
const browserLocal = document.documentElement.dataset.mode === 'browser-local';
const localTable = browserLocal ? new (await import('./local-table.mjs')).LocalTable() : null;
if (browserLocal) {
  form.elements.mode.querySelector('option[value=private]')?.remove();
  byId('hosted-note').hidden = false;
}
const notes = {
  travel: 'One die, launch on six, capture to the yard, and bounce back on a home overshoot.',
  refuge: 'Marked squares protect pawns. A finish needs the exact number.',
  blockade: 'Refuge rules, plus two pawns of one color form a barrier to opponents.',
  relay: 'Capturing or finishing earns a bonus roll. Exact entry.',
  sprint: 'Launch on one, share track squares, and stop at home on an overshoot.',
  custom: 'Choose the exit, entry, capture and turn rules below.'
};
const flags = {
  six: 'Bonus on six', capture: 'Capture bonus', finish: 'Finish bonus',
  safe: 'Protected squares', blockade: 'Blockades', returnCapture: 'Capture to yard', stack: 'Allow stacks'
};
const agentChoices = { human: 'Human', strategic: 'Strategic bot', greedy: 'Greedy bot', rollout: 'Rollout bot' };
let room = null;
let timer;
let pending = false;
let worker;

const status = message => { byId('status').textContent = message; };
const profileName = key => profiles[key]?.name ?? 'Custom rules';
const option = (value, label) => new Option(label, value);

async function request(path, { data, credential } = {}) {
  if (localTable) return localTable.request(path, data);
  const headers = {};
  if (credential) headers.authorization = 'Bearer ' + credential;
  if (data !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(path, { headers, method: data === undefined ? 'GET' : 'POST',
    body: data === undefined ? undefined : JSON.stringify(data), signal: AbortSignal.timeout(7000) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message);
  return result;
}

function roomPath(id, ext = '') {
  return '/api/rooms/' + id + ext;
}

function seatFields() {
  const count = Number(form.elements.seats.value);
  const names = count === 2 ? [0, 2] : [0, 1, 2, 3];
  const old = [...byId('seat-controls').querySelectorAll('select')].map(select => select.value);
  const controls = Array.from({ length: count }, (_, seat) => {
    const label = element('label', '', SEAT_COLORS[names[seat]]);
    const input = element('select');
    input.name = 'seat' + seat;
    input.append(...Object.entries(agentChoices).map(([key, value]) => option(key, value)));
    input.value = old[seat] ?? (form.elements.mode.value === 'private' || seat === 0 ? 'human' : 'strategic');
    label.append(input);
    return label;
  });
  byId('seat-controls').replaceChildren(...controls);
}

function updateProfile() {
  const key = form.elements.profile.value;
  byId('profile-note').textContent = notes[key];
  byId('custom').hidden = key !== 'custom';
}

function newRequest() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

function updateURL(id, credential) {
  history.replaceState(null, '', '/#room=' + id + '.' + credential);
}

function showSetup() {
  byId('setup').hidden = false;
  byId('match').hidden = true;
  byId('live-badge').hidden = true;
  byId('invite-toggle').hidden = true;
  byId('page-title').textContent = 'The race home.';
  byId('setup-toggle').textContent = room?.view ? 'Back to table' : 'New table';
}

function openMatch() {
  byId('setup').hidden = true;
  byId('match').hidden = false;
  byId('live-badge').hidden = false;
  byId('invite-toggle').hidden = !room.invites?.length;
  byId('setup-toggle').textContent = 'New table';
  byId('page-title').textContent = puzzles[room.view.head.label]?.title ?? 'The race home.';
  render();
}

async function create(config, mode, agents, puzzle) {
  if (pending) return;
  pending = true;
  status('Opening table…');
  try {
    const created = await request('/api/rooms', { data: { config, mode, agents, puzzle } });
    if (mode === 'private') {
      try { sessionStorage.setItem('homeward-invites-' + created.id, JSON.stringify(created.invites)); }
      catch { /* The open tab keeps the invites. */ }
    }
    if (!browserLocal) updateURL(created.id, created.active.token);
    await connect(created.id, created.active.token, mode === 'private' ? created.invites : []);
    if (mode === 'private' && room?.view) showInvites();
  } catch (error) { status(error.message); }
  finally { pending = false; }
}

async function connect(id, credential, invites = null) {
  clearTimeout(timer);
  if (!invites) {
    try { invites = JSON.parse(sessionStorage.getItem('homeward-invites-' + id) ?? '[]'); }
    catch { invites = []; }
  }
  room = { id, credential, invites, after: 0, frames: [], events: [], cursor: null, view: null, comparison: null };
  tab('timeline');
  clearStudy();
  byId('comparison').replaceChildren();
  const current = room;
  await refresh(current);
  if (current === room && room.view) openMatch();
  poll(current);
}

function poll(current) {
  if (room !== current) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    await refresh(current, true);
    poll(current);
  }, document.hidden ? 2600 : 380);
}

function frames(current, value) {
  const cfg = value.head.config;
  if (!current.frames.length) current.frames.push({
    state: value.initial ?? initial(cfg, value.head.start), lastDie: 0, trace: null, label: 'Table opened'
  });
  for (const event of value.events) {
    if (event.seq <= current.after) continue;
    const prior = current.frames.at(-1);
    let frame;
    if (event.type === 'roll') {
      const state = roll(cfg, prior.state, event.value);
      frame = { state, lastDie: event.value, trace: null,
        label: seatName(cfg, event.actor) + ' rolled ' + event.value + (state.die ? '' : ' · passed') };
    } else {
      const move = legalMoves(cfg, prior.state).find(candidate => candidate.pawn === event.value);
      frame = { state: advance(cfg, prior.state, event.value), lastDie: prior.lastDie,
        trace: { seat: event.actor, move }, label: seatName(cfg, event.actor) + ' · ' + moveText(move) };
    }
    current.frames.push(frame);
    current.events.push(event);
    current.after = event.seq;
  }
}

async function refresh(current, silent = false) {
  try {
    const value = await request(roomPath(current.id, '?after=' + current.after), { credential: current.credential });
    if (current !== room || value.count < current.after) return;
    const changed = !current.view || current.view.count !== value.count || current.view.unavailable !== value.unavailable;
    frames(current, value);
    current.view = value;
    if (changed && !byId('match').hidden) {
      if (current.cursor === null) clearStudy();
      render();
    }
    if (!silent || current.offline) status(value.unavailable ? (browserLocal ? 'The local table stopped. Start a new table.' : 'The room journal needs an operator restart.') : '');
    current.offline = false;
  } catch (error) {
    if (room !== current) return;
    if (!silent || !current.offline) status(error.message);
    current.offline = true;
  }
}

async function action(type, pawn) {
  if (pending || !room?.view || room.cursor !== null) return;
  const current = room;
  pending = true;
  const command = { type, pawn, request: newRequest(), at: current.after };
  try {
    await request(roomPath(current.id, '/command'), { credential: current.credential, data: command });
    await refresh(current);
  } catch (error) {
    if (room === current) status(error.message);
    await refresh(current, true);
  } finally {
    pending = false;
    if (room === current && byId('roll').hidden && type === 'roll') {
      byId('moves').querySelector('button')?.focus();
    } else if (room === current && type === 'move' && !byId('roll').hidden) {
      byId('roll').focus();
    }
  }
}

function travel(index) {
  if (!room?.view) return;
  room.cursor = index === room.after ? null : index;
  clearStudy();
  render();
}

function render() {
  if (!room?.view) return;
  const focused = document.activeElement?.dataset.focus;
  const { view, frames, after, cursor } = room;
  const at = cursor ?? after;
  const frame = frames[at];
  const state = frame.state;
  const cfg = view.head.config;
  const isLive = cursor === null;
  const done = terminal(state);
  const actor = view.agents[state.turn];
  const canPlay = !done && !view.unavailable && isLive && view.seats.includes(state.turn) && actor === 'human';
  const moves = legalMoves(cfg, state);
  const lesson = puzzles[view.head.label]?.lesson;
  byId('profile-name').textContent = profileName(cfg.profile);
  byId('live-badge').textContent = (browserLocal ? 'Browser-local table' : view.mode === 'private' ? 'Private room' : 'Local table') + ' · ' + cfg.seats + ' seats';
  byId('event-count').textContent = 'Event ' + at + ' / ' + after;
  byId('turn-caption').textContent = !isLive ? 'REPLAY POSITION' : done ? 'RESULT' : 'CURRENT TURN';
  byId('turn').textContent = state.draw ? 'Draw' :
    state.winner !== null ? seatName(cfg, state.winner) + ' wins' : seatName(cfg, state.turn) + ' to play';
  byId('phase').textContent = !isLive ? 'Reviewing a recorded position' : state.draw ? 'The roll limit was reached.' :
    done ? 'All pawns are home.' : actor !== 'human' ? agentChoices[actor] + ' is playing.' :
      canPlay ? state.die ? 'Choose a pawn.' : 'Roll to see your options.' : 'Waiting for the current seat.';
  byId('roll').hidden = !canPlay || state.die !== 0;
  drawDie(frame.lastDie);
  drawBoard(cfg, state, moves, frame.trace, canPlay, action);
  byId('moves').replaceChildren(...(canPlay ? moves.map(move => {
    const button = element('button', '', moveText(move));
    button.type = 'button';
    button.dataset.focus = 'move-pawn-' + move.pawn;
    button.addEventListener('click', () => action('move', move.pawn));
    button.addEventListener('focus', () => highlight(cfg, state.turn, move));
    button.addEventListener('pointerenter', () => highlight(cfg, state.turn, move));
    return button;
  }) : []));
  byId('scrub').max = after;
  byId('scrub').value = at;
  byId('prev').disabled = at === 0;
  byId('next').disabled = at === after;
  byId('live').disabled = isLive;
  const lower = Math.max(0, at - 7);
  byId('timeline').start = lower;
  byId('timeline').replaceChildren(...frames.slice(lower, Math.min(after + 1, at + 4)).map(({ label }, offset) => {
    const index = lower + offset;
    const row = element('li');
    const button = element('button', '', label);
    button.type = 'button';
    button.dataset.focus = 'timeline-' + index;
    if (index === at) button.setAttribute('aria-current', 'true');
    button.addEventListener('click', () => travel(index));
    row.append(button);
    return row;
  }).reverse());
  byId('timeline').reversed = true;
  byId('timeline').start = Math.min(after, at + 3);
  byId('study-tab').hidden = !cfg.study;
  if (!cfg.study && byId('study-tab').getAttribute('aria-pressed') === 'true') tab('timeline');
  byId('lesson').textContent = lesson ?? 'Choose an opponent policy and compare the equity of your available moves.';
  byId('compare').hidden = view.head.label !== 'crossroads' || after === 0;
  const previousRoll = room.events.slice(0, at).findLast(event => event.type === 'roll');
  const facts = [
    ['Seed commitment', view.head.commitment],
    ['Starting seat', seatName(cfg, view.head.start) + (view.head.starter ? ' · draw #0' : ' · authored study')],
    ['Last roll receipt', previousRoll ? 'Draw #' + previousRoll.receipt.index + ' · face ' + previousRoll.value +
      (previousRoll.receipt.block === null ? ' · authored opening' :
        ' · block ' + previousRoll.receipt.block + ' · byte ' + previousRoll.receipt.offset) : 'No recorded roll'],
    ['Event chain tip', at ? room.events[at - 1].hash : 'Header only'],
    ['Seed', view.seed ?? 'Revealed at the end of play']
  ];
  byId('fairness').replaceChildren(...facts.flatMap(([key, value]) => [element('dt', '', key), element('dd', '', value)]));
  if (focused) document.querySelector('[data-focus="' + focused + '"]')?.focus({ preventScroll: true });
}

function tab(name) {
  for (const panel of ['timeline', 'study', 'fair']) {
    byId(panel + '-tab').setAttribute('aria-pressed', String(panel === name));
    byId(panel + '-panel').hidden = panel !== name;
  }
}

function clearStudy() {
  worker?.terminate();
  worker = null;
  byId('analyze').disabled = false;
  byId('analysis').replaceChildren();
}

function showInvites() {
  if (!room?.invites?.length) return;
  byId('invite-list').replaceChildren(...room.invites.map(({ label, token }) => {
    const row = element('div', 'invite-row');
    const field = element('label', '', label);
    const input = element('input');
    input.readOnly = true;
    input.value = location.origin + '/#room=' + room.id + '.' + token;
    const button = element('button', '', 'Copy');
    button.type = 'button';
    button.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(input.value); button.textContent = 'Copied'; }
      catch { input.select(); }
    });
    field.append(input);
    row.append(field, button);
    return row;
  }));
  byId('invites').showModal();
}

function equityLabel(cfg, values) {
  return values.map((value, seat) => seatName(cfg, seat) + ' ' + ((value.probability ?? value) * 100).toFixed(1) + '%').join(' · ');
}

function analyze() {
  if (!room?.view?.head.config.study) return;
  clearStudy();
  const output = byId('analysis');
  const state = room.frames[room.cursor ?? room.after].state;
  const cfg = room.view.head.config;
  const policy = byId('policy').value;
  output.textContent = 'Evaluating position…';
  byId('analyze').disabled = true;
  const current = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
  worker = current;
  const reportError = message => {
    if (worker !== current) return;
    clearStudy();
    output.textContent = message;
  };
  current.addEventListener('error', () => reportError('Analysis worker failed.'));
  current.addEventListener('message', ({ data }) => {
    if (worker !== current) return;
    clearStudy();
    if (data.error) { output.textContent = data.error; return; }
    const exact = data.method === 'exact';
    output.append(element('h3', '', exact ? 'Exact eventual equity' : 'Sampled equity'));
    output.append(element('p', 'muted', exact ? data.policy + ' · ' + data.visited + ' positions · ' + data.horizon :
      data.trials + ' trials per choice · ' + data.horizon + ' transitions · ' + data.policy));
    if (!exact) output.append(element('p', 'muted', data.limit + ' Unfinished trials score by distance; win share counts completed wins only.'));
    if (exact) output.append(element('p', '', equityLabel(cfg, data.equity) + ' · ' +
      data.equity[0].numerator + '/' + data.equity[0].denominator + ' for ' + seatName(cfg, 0)));
    for (const choice of data.choices) {
      const row = element('div', 'result-row');
      row.append(element('strong', '', choice.move ? moveText(choice.move) : 'All legal continuations'));
      row.append(element('p', '', equityLabel(cfg, choice.equity)));
      if (choice.stops) row.append(element('p', 'muted', 'Win share ' + equityLabel(cfg, choice.winShare) +
        ' · ' + (choice.stops.horizon + choice.stops.cycle) + ' cut off · ' + choice.stops.draw + ' draws'));
      output.append(row);
    }
  });
  current.postMessage({ cfg, state, policy });
}

async function compare() {
  const current = room;
  try {
    const remote = room.view.head.config.profile === 'travel' ? 'refuge' : 'travel';
    const result = await request(roomPath(current.id, '/compare?profile=' + remote), { credential: current.credential });
    if (current !== room) return;
    const output = byId('comparison');
    output.replaceChildren(element('h3', '', 'Same roll · ' + result.face),
      element('p', 'muted', 'Observed draw #' + result.observedReceipt.index + ' · same board and receipt'));
    for (const profile of result.profiles) {
      const node = element('div', 'result-row');
      node.append(element('strong', '', profileName(profile.profile)));
      for (const move of profile.moves) node.append(element('p', '', moveText(move)));
      output.append(node);
    }
  } catch (error) { status(error.message); }
}

async function exportReplay() {
  const current = room;
  try {
    const data = await request(roomPath(current.id, '/export'), { credential: current.credential });
    const link = element('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    link.download = 'homeward-' + current.id + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  } catch (error) { status(error.message); }
}

for (const key of [...Object.keys(profiles), 'custom']) form.elements.profile.add(option(key, profileName(key)));
for (const [key, label] of Object.entries(flags)) {
  const row = element('label', 'check');
  const input = element('input');
  input.type = 'checkbox';
  input.name = key;
  input.checked = profiles.refuge.rules[key];
  row.append(input, document.createTextNode(label));
  byId('rule-flags').append(row);
}
for (const puzzle of Object.values(puzzles)) {
  const row = element('div', 'puzzle');
  row.append(element('h3', '', puzzle.title), element('p', 'muted small', puzzle.lesson));
  const button = element('button', '', 'Open position');
  button.type = 'button';
  button.addEventListener('click', () => create(puzzleConfig(puzzle), 'local', ['human', 'human'], puzzle.id));
  row.append(button);
  byId('puzzles').append(row);
}
form.elements.seats.addEventListener('change', seatFields);
form.elements.mode.addEventListener('change', () => { byId('seat-controls').replaceChildren(); seatFields(); });
form.elements.profile.addEventListener('change', updateProfile);
form.addEventListener('submit', event => {
  event.preventDefault();
  const fields = form.elements;
  const cfg = { version: 1, profile: fields.profile.value, seats: Number(fields.seats.value),
    pieces: Number(fields.pieces.value), study: fields.study.checked };
  if (cfg.profile === 'custom') cfg.rules = { exit: Number(fields.exit.value), home: fields.home.value,
    ...Object.fromEntries(Object.keys(flags).map(key => [key, fields[key].checked])) };
  const agents = Array.from({ length: cfg.seats }, (_, i) => fields['seat' + i].value);
  create(cfg, fields.mode.value, agents, null);
});
byId('setup-toggle').addEventListener('click', () => {
  if (byId('setup').hidden || !room?.view) { showSetup(); form.elements.mode.focus(); }
  else openMatch();
});
byId('invite-toggle').addEventListener('click', showInvites);
byId('roll').addEventListener('click', () => action('roll'));
byId('prev').addEventListener('click', () => travel((room.cursor ?? room.after) - 1));
byId('next').addEventListener('click', () => travel((room.cursor ?? room.after) + 1));
byId('live').addEventListener('click', () => travel(room.after));
byId('scrub').addEventListener('input', event => travel(Number(event.target.value)));
byId('analyze').addEventListener('click', analyze);
byId('compare').addEventListener('click', compare);
byId('export').addEventListener('click', exportReplay);
for (const key of ['timeline', 'study', 'fair']) byId(key + '-tab').addEventListener('click', () => tab(key));
seatFields();
updateProfile();

function inviteFromURL() {
  const match = location.hash.match(/^#room=([0-9a-f]{24})\.([0-9a-f]{48})$/);
  if (match) connect(match[1], match[2]);
}
if (!browserLocal) {
  window.addEventListener('hashchange', inviteFromURL);
  inviteFromURL();
}
