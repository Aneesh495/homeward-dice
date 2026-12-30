import assert from 'node:assert/strict';
import test from 'node:test';
import { config, MAX_ROLLS } from '../src/rules.mjs';
import { initial, roll, legalMoves, advance } from '../src/engine.mjs';
import { finiteStudy } from '../src/finite-exact.mjs';

const names = ['seat0Win', 'seat1Win', 'matchDraw', 'horizonDraw'];
const profiles = ['travel', 'refuge', 'blockade', 'relay', 'sprint'];

function cfg(profile, pieces = 1) {
  return config({ version: 1, profile, seats: 2, pieces, track: 8, homeLength: 2 });
}

// Independent literal tiny-board reducer. No production board, engine
// transition, state key, fraction type or memo table is used by this oracle.
function tinyMoves(c, s) {
  const { track, homeLength, rules } = c, goal = track + homeLength - 2;
  const ringCell = (seat, pos) => pos >= 0 && pos < track - 1 ? (seat * track / 2 + pos) % track : -1;
  const safe = cell => {
    const quarter = track / 4;
    for (let i = 0; i < 4; i++) {
      if (cell === i * quarter || cell === i * quarter + Math.floor(quarter * 8 / 13)) return true;
    }
    return false;
  };
  const opponent = 1 - s.turn;
  const result = [];
  for (let pawn = 0; pawn < s.pawns[s.turn].length; pawn++) {
    const from = s.pawns[s.turn][pawn];
    if (from === goal || (from < 0 && s.die !== rules.exit)) continue;
    if (from >= 0 && from + s.die > goal && rules.home === 'exact') continue;
    const path = [];
    if (from < 0) path.push(0);
    else for (let step = 1; step <= s.die; step++) {
      let to = from + step;
      if (to > goal) {
        if (rules.home === 'clamp') break;
        to = 2 * goal - to;
      }
      path.push(to);
    }
    const to = path.at(-1);
    if (to === from || to === undefined) continue;
    const cell = ringCell(s.turn, to);
    if (rules.blockade && path.some(pos => {
      const location = ringCell(s.turn, pos);
      return location >= 0 && s.pawns[opponent].filter(p => ringCell(opponent, p) === location).length >= 2;
    })) continue;
    if (!rules.stack && to !== goal && s.pawns[s.turn].some(pos => pos === to)) continue;
    const pawns = s.pawns.map(row => row.slice());
    pawns[s.turn][pawn] = to;
    let captured = 0;
    if (cell >= 0 && rules.returnCapture && !(rules.safe && safe(cell))) {
      for (let token = 0; token < pawns[opponent].length; token++) {
        if (ringCell(opponent, pawns[opponent][token]) === cell) {
          pawns[opponent][token] = -1;
          captured++;
        }
      }
    }
    const won = pawns[s.turn].every(x => x === goal);
    const extra = (s.die === 6 && rules.six) || (captured > 0 && rules.capture) ||
      (to === goal && rules.finish);
    result.push([pawn, {
      turn: extra || won ? s.turn : opponent, die: 0, rolls: s.rolls, pawns,
      winner: won ? s.turn : null, draw: !won && s.rolls >= MAX_ROLLS
    }]);
  }
  return result;
}

function tinyRoll(c, s, face) {
  const t = { ...s, die: face, rolls: s.rolls + 1 };
  if (tinyMoves(c, t).length) return t;
  return { ...t, turn: face === 6 && c.rules.six ? s.turn : 1 - s.turn,
    die: 0, draw: t.rolls >= MAX_ROLLS };
}

function brute(c, s, left) {
  if (s.winner !== null || s.draw || (!s.die && left === 0)) {
    const counts = [0, 0, 0, 0];
    counts[s.winner !== null ? s.winner : s.draw ? 2 : 3] = 6 ** left;
    return counts;
  }
  if (s.die) {
    const branches = tinyMoves(c, s).map(([pawn, state]) => ({ pawn, counts: brute(c, state, left) }));
    const value = a => 2 * a.counts[0] + a.counts[2] + a.counts[3];
    branches.sort((a, b) => (s.turn === 0 ? value(b) - value(a) : value(a) - value(b)) || a.pawn - b.pawn);
    return branches[0].counts;
  }
  const total = [0, 0, 0, 0];
  for (let i = 1; i <= 6; i++) {
    const branch = brute(c, tinyRoll(c, s, i), left - 1);
    branch.forEach((mass, index) => total[index] += mass);
  }
  return total;
}

function verifyDistribution(report, expected, h) {
  const den = 6n ** BigInt(h);
  assert.equal(report.status ?? 'exact', 'exact');
  assert.equal(expected.reduce((a,b) => a+b, 0), Number(den));
  for (let i = 0; i < names.length; i++) {
    const f = report.distribution[names[i]];
    assert.equal(BigInt(f.numerator) * den, BigInt(expected[i]) * BigInt(f.denominator), names[i]);
  }
  const twiceEquity = BigInt(2 * expected[0] + expected[2] + expected[3]);
  const eq = report.equity[0];
  assert.equal(BigInt(eq.numerator) * 2n * den, twiceEquity * BigInt(eq.denominator));
  const other = report.equity[1];
  assert.equal(BigInt(other.numerator) * 2n * den, (2n * den - twiceEquity) * BigInt(other.denominator));
}

test('independent literal transitions and tiny expectiminimax trees all profiles', () => {
  const positions = [-1, 0, 2, 5, 6, 7];
  let cases = 0, transitions = 0;
  for (const profile of profiles) {
    const c = cfg(profile);
    for (const a of positions) for (const b of positions) for (const turn of [0,1]) {
      const s = { ...initial(c, turn), pawns: [[a], [b]] };
      for (let face = 1; face <= 6; face++) {
        const expected = tinyRoll(c, s, face);
        const actual = roll(c, s, face);
        assert.deepEqual(actual, expected);
        if (actual.die) {
          const moves = tinyMoves(c, actual);
          assert.deepEqual(legalMoves(c, actual).map(m => m.pawn), moves.map(([pawn]) => pawn));
          for (const [pawn, state] of moves) assert.deepEqual(advance(c, actual, pawn), state);
        }
        transitions++;
      }
      verifyDistribution(finiteStudy(c, s, { horizon: 3 }), brute(c, s, 3), 3);
      cases++;
    }
  }
  assert.equal(cases, 360);
  assert.equal(transitions, 2160);
});

test('multi-pawn legal branches, all root alternatives and deterministic optimal ties', () => {
  for (const profile of profiles) {
    const c = cfg(profile, 2);
    for (const pawns of [[[1,2],[1,2]], [[0,0],[4,4]], [[5,7],[2,6]], [[7,7],[6,7]]]) {
      for (const turn of [0,1]) for (let face = 1; face <= 6; face++) {
        const s = { ...initial(c, turn), pawns: pawns.map(row => row.slice()) };
        const pending = roll(c, s, face);
        assert.deepEqual(pending, tinyRoll(c, s, face));
        if (!pending.die) continue;
        const report = finiteStudy(c, pending, { horizon: 1 });
        const expected = brute(c, pending, 1);
        verifyDistribution(report, expected, 1);
        const branches = tinyMoves(c, pending);
        assert.deepEqual(report.choices.map(x => x.pawn), branches.map(([pawn]) => pawn));
        const massScore = counts => 2 * counts[0] + counts[2] + counts[3];
        const scores = branches.map(([pawn, state]) => [pawn, massScore(brute(c, state, 1))]);
        const optimal = scores.filter(([,v]) => v === massScore(expected)).map(([pawn]) => pawn);
        assert.deepEqual(report.optimalPawns, optimal);
        assert.equal(report.bestPawn, Math.min(...optimal));
        report.choices.forEach((choice, index) => verifyDistribution(choice, brute(c, branches[index][1], 1), 1));
      }
    }
  }
});

test('distinguish mathematical cutoff, actual draw cap, and last-roll winning move', () => {
  const c = cfg('refuge');
  const s = initial(c);
  verifyDistribution(finiteStudy(c,s,{horizon:0}), [0,0,0,1], 0);
  const cap = { ...s, rolls: MAX_ROLLS - 1 };
  verifyDistribution(finiteStudy(c,cap,{horizon:1}), [0,0,6,0], 1);
  const near = { ...cap, pawns: [[7],[-1]] };
  verifyDistribution(finiteStudy(c,near,{horizon:1}), [1,0,5,0], 1);
  const pending = roll(c,near,1);
  verifyDistribution(finiteStudy(c,pending,{horizon:0}), [1,0,0,0], 0);
  assert.equal(finiteStudy(c,pending,{horizon:0}).bestPawn,0);
});

test('budget exhaustion never exposes partial equity; same position at different rolls matters', () => {
  const c = cfg('refuge'), s = initial(c);
  const short = finiteStudy(c,s,{horizon:4,budget:1});
  assert.equal(short.status,'unresolved');
  assert.equal(short.visited,1);
  assert.equal(short.reason,'state-budget');
  assert.equal('equity' in short,false);
  assert.equal('choices' in short,false);
  const normal = finiteStudy(c,s,{horizon:1});
  const capped = finiteStudy(c,{...s,rolls:MAX_ROLLS-1},{horizon:1});
  assert.notDeepEqual(normal.distribution,capped.distribution);
  assert.throws(() => finiteStudy(c,s,{horizon:17}), { code:'finite_horizon' });
  assert.throws(() => finiteStudy(c,s,{budget:0}), { code:'finite_budget' });
  assert.throws(() => finiteStudy(c,{...s,die:4}), { code:'invalid_state' });
});


test('sparse ring occupancy preserves literal full-track play for every profile', () => {
  let state=0xabc12;
  const next=()=>state=(Math.imul(state,1664525)+1013904223)>>>0;
  let rollsChecked=0, movesChecked=0;
  for(const profile of profiles){
    const c=config({version:1,profile,seats:2,pieces:4,track:52,homeLength:6});
    for(let trial=0;trial<8;trial++){
      let position=initial(c,trial%2);
      for(let i=0;i<160 && position.winner===null&&!position.draw;i++){
        const face=1+next()%6;
        const actual=roll(c,position,face), expected=tinyRoll(c,position,face);
        assert.deepEqual(actual,expected);
        rollsChecked++;
        if(!actual.die){position=actual;continue;}
        const options=tinyMoves(c,actual);
        assert.deepEqual(legalMoves(c,actual).map(x=>x.pawn), options.map(([pawn])=>pawn));
        for(const [pawn,after] of options){
          assert.deepEqual(advance(c,actual,pawn),after);
          movesChecked++;
        }
        position=advance(c,actual,options[next()%options.length][0]);
      }
    }
  }
  assert.ok(rollsChecked>3000 && movesChecked>3000);
  console.log('sparse ring full-track literal controls:',rollsChecked,'rolls',movesChecked,'moves');
});
