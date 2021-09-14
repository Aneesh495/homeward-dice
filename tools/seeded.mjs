import { append, exportSession, header, makeEvent, startSession } from '../src/audit.mjs';
import { chooseBot } from '../src/bots.mjs';
import { terminal } from '../src/engine.mjs';

export function fixture(cfg, seed) {
  const head = header(seed.slice(-24), cfg, seed);
  const session = startSession(head);
  while (!terminal(session.state)) {
    const s = session.state;
    const move = s.die ? chooseBot(cfg, s, 'strategic') : null;
    const request = (session.events.length + 1).toString(16).padStart(32, '0');
    append(session, makeEvent(session, seed, s.turn, move ? 'move' : 'roll', move?.pawn, request));
  }
  return exportSession(session, seed);
}
