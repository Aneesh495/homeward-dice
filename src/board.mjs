/** @typedef {{kind:'track',number:number}|{kind:'lane',seat:number,number:number}|{kind:'home',seat:number}|{kind:'yard',seat:number}} Node */
const boards = new Map();

/** Per-seat directed routes point into a shared ring, then diverge into private lanes. */
export function board(config) {
  const { seats, track, homeLength } = config;
  const key = seats + ':' + track + ':' + homeLength;
  if (boards.has(key)) return boards.get(key);
  const colors = Object.freeze(seats === 2 ? [0, 2] : Array.from({ length: seats }, (_, i) => i));
  const ring = Object.freeze(Array.from({ length: track }, (_, number) => Object.freeze({ kind: 'track', number })));
  const quarter = track / 4;
  const starts = Object.freeze(colors.map(color => color * quarter));
  const routes = Object.freeze(starts.map((start, seat) => Object.freeze([
    ...Array.from({ length: track - 1 }, (_, step) => ring[(start + step) % track]),
    ...Array.from({ length: homeLength - 1 }, (_, number) => Object.freeze({ kind: 'lane', seat, number })),
    Object.freeze({ kind: 'home', seat })
  ])));
  const yards = Object.freeze(starts.map((_, seat) => Object.freeze({ kind: 'yard', seat })));
  const safe = Object.freeze([...new Set(Array.from({ length: 4 }, (_, i) =>
    [i * quarter, i * quarter + Math.floor(quarter * 8 / 13)]).flat())]);
  const graph = Object.freeze({ colors, ring, starts, routes, yards, safe, goal: routes[0].length - 1 });
  boards.set(key, graph);
  return graph;
}

export function nodeAt(graph, seat, position) {
  return position < 0 ? graph.yards[seat] : graph.routes[seat][position];
}
