import { board, nodeAt } from './core/board.mjs';
import { SEAT_COLORS } from './core/rules.mjs';

export const byId = id => document.getElementById(id);
export const cssColors = ['var(--coral)', 'var(--gold)', 'var(--mint)', 'var(--lilac)'];

export function element(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function seatName(cfg, seat) {
  return SEAT_COLORS[board(cfg).colors[seat]];
}

export function moveText(move) {
  let text = 'Pawn ' + (move.pawn + 1);
  if (move.from < 0) text += ' · enter';
  else if (move.finish) text += ' · finish';
  else if (move.node.kind === 'lane') text += ' · home lane ' + (move.node.number + 1);
  else text += ' · track ' + (move.node.number + 1);
  if (move.captured.length) text += ' · capture ' + move.captured.length;
  if (move.safe) text += ' · safe';
  if (move.extra) text += ' · roll again';
  return text;
}

function rotate([x, y], times) {
  for (let i = 0; i < times; i++) [x, y] = [14 - y, x];
  return [x, y];
}

const quarter = [
  [1, 6], [2, 6], [3, 6], [4, 6], [5, 6], [6, 5], [6, 4],
  [6, 3], [6, 2], [6, 1], [6, 0], [7, 0], [8, 0]
];
const cells = [0, 1, 2, 3].flatMap(color => quarter.map(point => rotate(point, color)));
const yardLocations = [[1, 1], [10, 1], [10, 10], [1, 10]];
const yardOffsets = [[0, 0], [2, 0], [0, 3], [2, 3]];

function coordinate(node, cfg) {
  const graph = board(cfg);
  if (node.kind === 'track') {
    const arm = cfg.track / 4;
    const section = Math.floor(node.number / arm);
    const slot = Math.round((node.number % arm) * 12 / (arm - 1));
    return cells[section * 13 + slot];
  }
  if (node.kind === 'lane') return rotate([1 + Math.floor(node.number * 5 / (cfg.homeLength - 1)), 7], graph.colors[node.seat]);
  if (node.kind === 'home') return rotate([6, 7], graph.colors[node.seat]);
  return yardLocations[graph.colors[node.seat]];
}

function place(node, [x, y], span = 1) {
  node.style.gridColumn = (x + 1) + ' / span ' + span;
  node.style.gridRow = (y + 1) + ' / span ' + span;
  return node;
}

function paint(node, color) {
  node.style.setProperty('--seat', cssColors[color]);
  return node;
}

export function drawBoard(cfg, state, moves, trace, canPlay, act) {
  const container = byId('board');
  const graph = board(cfg);
  const highlighted = new Set(trace ? trace.move.path.map(position => coordinate(nodeAt(graph, trace.seat, position), cfg).join(',')) : []);
  const nodes = [];
  for (let color = 0; color < 4; color++) {
    const inactive = !graph.colors.includes(color);
    const yard = paint(element('div', 'yard' + (inactive ? ' inactive' : '')), color);
    yard.append(element('span', '', SEAT_COLORS[color]));
    nodes.push(place(yard, yardLocations[color].map(n => n - 1), 6));
  }
  nodes.push(place(element('div', 'hub', '✦'), [6, 6], 3));
  for (const node of [...graph.ring, ...graph.routes.flatMap(route => route.filter(n => n.kind !== 'track'))]) {
    const pos = coordinate(node, cfg);
    const start = node.kind === 'track' ? graph.starts.indexOf(node.number) : -1;
    const safe = cfg.rules.safe && node.kind === 'track' && graph.safe.includes(node.number);
    const track = node.kind === 'track';
    const cell = element('div', 'cell' + (safe ? ' safe' : ''), node.kind === 'home' ? '◆' :
      start >= 0 ? '→' : safe ? '★' : '');
    cell.setAttribute('aria-hidden', 'true');
    if (start >= 0 || !track) {
      cell.classList.add('tinted');
      paint(cell, graph.colors[track ? start : node.seat]);
    }
    if (highlighted.has(pos.join(','))) cell.classList.add('route');
    nodes.push(place(cell, pos));
  }
  const stacks = new Map();
  for (const [seat, row] of state.pawns.entries()) {
    for (const [pawn, position] of row.entries()) {
      const graphNode = nodeAt(graph, seat, position);
      if (graphNode.kind === 'home') continue;
      const point = coordinate(graphNode, cfg);
      const xy = graphNode.kind === 'yard' ? point.map((axis, index) => axis + yardOffsets[pawn][index]) : point;
      const key = xy.join(',');
      let stack = stacks.get(key);
      if (!stack) {
        stack = place(element('div', 'pawn-stack'), xy);
        stacks.set(key, stack);
      }
      const move = canPlay && seat === state.turn ? moves.find(item => item.pawn === pawn) : null;
      const chip = paint(element(move ? 'button' : 'span', 'pawn' + (move ? ' playable' : ''), String(pawn + 1)), graph.colors[seat]);
      chip.setAttribute('aria-label', seatName(cfg, seat) + ' pawn ' + (pawn + 1) + ', ' +
        (graphNode.kind === 'yard' ? 'yard' : graphNode.kind === 'lane' ? 'home lane' : 'track ' + (graphNode.number + 1)));
      if (move) {
        chip.type = 'button';
        chip.dataset.focus = 'board-pawn-' + pawn;
        chip.addEventListener('focus', () => highlight(cfg, seat, move));
        chip.addEventListener('pointerenter', () => highlight(cfg, seat, move));
        chip.addEventListener('click', () => act('move', pawn));
      }
      stack.append(chip);
    }
  }
  nodes.push(...stacks.values());
  container.replaceChildren(...nodes);
  const pills = state.pawns.map((row, seat) => paint(element('span', 'seat-pill' + (seat === state.turn ? ' active' : ''),
    seatName(cfg, seat) + ' · ' + row.filter(p => p === graph.goal).length + '/' + cfg.pieces + ' home'), graph.colors[seat]));
  byId('seat-status').replaceChildren(...pills);
}

export function highlight(cfg, seat, move) {
  const graph = board(cfg);
  const targets = new Set(move.path.map(position => coordinate(nodeAt(graph, seat, position), cfg)
    .map(n => n + 1).join(',')));
  for (const cell of byId('board').querySelectorAll('.cell')) {
    const point = [cell.style.gridColumnStart, cell.style.gridRowStart].join(',');
    cell.classList.toggle('route', targets.has(point));
  }
}

const pips = [[], [5], [1, 9], [1, 5, 9], [1, 3, 7, 9], [1, 3, 5, 7, 9], [1, 3, 4, 6, 7, 9]];

export function drawDie(face) {
  const node = byId('die');
  node.setAttribute('aria-label', face ? 'Rolled ' + face : 'No current roll');
  node.classList.toggle('blank', !face);
  node.replaceChildren(...pips[face].map(place => {
    const dot = element('span', 'pip');
    dot.style.gridArea = (Math.floor((place - 1) / 3) + 1) + ' / ' + ((place - 1) % 3 + 1);
    return dot;
  }));
}
