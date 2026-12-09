// Data model: formations, roles, player attributes, overall ratings, roster generation.
// Pure JS (no Three.js) so the sim can run headless.

// Formation spots: [role, depth, lateral]
//   depth   0 = own goal line, 1 = opponent goal line (defensive "resting" shape)
//   lateral -1 = team's left touchline, +1 = team's right touchline
export const FORMATIONS = {
  '4-3-3': [
    ['GK', 0.03, 0],
    ['LB', 0.22, -0.78], ['CB', 0.17, -0.28], ['CB', 0.17, 0.28], ['RB', 0.22, 0.78],
    ['CM', 0.38, -0.42], ['DM', 0.31, 0], ['CM', 0.38, 0.42],
    ['LW', 0.58, -0.72], ['ST', 0.63, 0], ['RW', 0.58, 0.72],
  ],
  '4-4-2': [
    ['GK', 0.03, 0],
    ['LB', 0.21, -0.78], ['CB', 0.17, -0.28], ['CB', 0.17, 0.28], ['RB', 0.21, 0.78],
    ['LM', 0.39, -0.75], ['CM', 0.35, -0.24], ['CM', 0.35, 0.24], ['RM', 0.39, 0.75],
    ['ST', 0.60, -0.2], ['ST', 0.60, 0.2],
  ],
  '4-2-3-1': [
    ['GK', 0.03, 0],
    ['LB', 0.22, -0.78], ['CB', 0.17, -0.28], ['CB', 0.17, 0.28], ['RB', 0.22, 0.78],
    ['DM', 0.30, -0.25], ['DM', 0.30, 0.25],
    ['LW', 0.48, -0.7], ['AM', 0.47, 0], ['RW', 0.48, 0.7],
    ['ST', 0.63, 0],
  ],
  '3-5-2': [
    ['GK', 0.03, 0],
    ['CB', 0.17, -0.45], ['CB', 0.15, 0], ['CB', 0.17, 0.45],
    ['LM', 0.40, -0.85], ['CM', 0.36, -0.3], ['DM', 0.30, 0], ['CM', 0.36, 0.3], ['RM', 0.40, 0.85],
    ['ST', 0.60, -0.2], ['ST', 0.60, 0.2],
  ],
  '5-3-2': [
    ['GK', 0.03, 0],
    ['LB', 0.24, -0.85], ['CB', 0.16, -0.42], ['CB', 0.15, 0], ['CB', 0.16, 0.42], ['RB', 0.24, 0.85],
    ['CM', 0.35, -0.4], ['CM', 0.33, 0], ['CM', 0.35, 0.4],
    ['ST', 0.58, -0.2], ['ST', 0.58, 0.2],
  ],
  '3-4-3': [
    ['GK', 0.03, 0],
    ['CB', 0.17, -0.45], ['CB', 0.15, 0], ['CB', 0.17, 0.45],
    ['LM', 0.38, -0.82], ['CM', 0.34, -0.25], ['CM', 0.34, 0.25], ['RM', 0.38, 0.82],
    ['LW', 0.58, -0.65], ['ST', 0.63, 0], ['RW', 0.58, 0.65],
  ],
};

export const ROLE_GROUP = {
  GK: 'GK',
  CB: 'DEF', LB: 'DEF', RB: 'DEF',
  DM: 'MID', CM: 'MID', AM: 'MID', LM: 'MID', RM: 'MID',
  LW: 'FWD', RW: 'FWD', ST: 'FWD',
};

export const ATTRS = ['pace', 'passing', 'shooting', 'dribbling', 'defending', 'physical', 'goalkeeping'];

// How much each attribute counts toward a player's overall in a given role.
const W = {
  GK: { goalkeeping: 0.75, passing: 0.1, physical: 0.1, pace: 0.05 },
  CB: { defending: 0.45, physical: 0.3, pace: 0.1, passing: 0.15 },
  FB: { defending: 0.3, pace: 0.3, passing: 0.2, physical: 0.1, dribbling: 0.1 },
  DM: { defending: 0.35, passing: 0.35, physical: 0.2, pace: 0.1 },
  CM: { passing: 0.4, dribbling: 0.2, defending: 0.15, shooting: 0.1, physical: 0.15 },
  AM: { passing: 0.35, dribbling: 0.3, shooting: 0.25, pace: 0.1 },
  WM: { pace: 0.3, passing: 0.3, dribbling: 0.25, defending: 0.15 },
  W:  { pace: 0.35, dribbling: 0.35, shooting: 0.2, passing: 0.1 },
  ST: { shooting: 0.5, pace: 0.2, dribbling: 0.15, physical: 0.15 },
};
const ROLE_WEIGHTS = {
  GK: W.GK, CB: W.CB, LB: W.FB, RB: W.FB, DM: W.DM, CM: W.CM, AM: W.AM,
  LM: W.WM, RM: W.WM, LW: W.W, RW: W.W, ST: W.ST,
};

// Penalty multiplier for playing out of position.
export function fitFactor(player, role) {
  if (player.pos === role) return 1;
  const a = ROLE_GROUP[player.pos], b = ROLE_GROUP[role];
  if (a === 'GK' || b === 'GK') return a === b ? 1 : 0.55;
  if (a === b) return 0.96;                       // e.g. CM playing DM
  if ((a === 'DEF' && b === 'FWD') || (a === 'FWD' && b === 'DEF')) return 0.8;
  return 0.9;
}

export function baseOverall(player, role = player.pos) {
  const w = ROLE_WEIGHTS[role];
  let s = 0;
  for (const k in w) s += w[k] * player.attrs[k];
  return s;
}

export function overall(player, role = player.pos) {
  return Math.round(baseOverall(player, role) * fitFactor(player, role));
}

// ---------- seeded RNG ----------
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ['Leo', 'Marco', 'Sami', 'Theo', 'Nico', 'Omar', 'Luca', 'Adam', 'Ivan', 'Jonas', 'Rafa', 'Yusuf',
  'Mateo', 'Kian', 'Elias', 'Diego', 'Noah', 'Tariq', 'Bruno', 'Emil', 'Felix', 'Hugo', 'Karim', 'Milan'];
const LAST = ['Moreau', 'Silva', 'Haddad', 'Novak', 'Brandt', 'Okafor', 'Rossi', 'Kovac', 'Lindqvist', 'Mendes',
  'Fischer', 'Duarte', 'Benali', 'Varga', 'Costa', 'Petrov', 'Hansen', 'Navarro', 'Ito', 'Mbeki', 'Dalton', 'Reyes'];

// Which attributes a natural position emphasizes when generating players.
const EMPH = {
  GK: ['goalkeeping'], CB: ['defending', 'physical'], LB: ['defending', 'pace'], RB: ['defending', 'pace'],
  DM: ['defending', 'passing'], CM: ['passing', 'dribbling'], AM: ['passing', 'dribbling', 'shooting'],
  LM: ['pace', 'passing'], RM: ['pace', 'passing'], LW: ['pace', 'dribbling'], RW: ['pace', 'dribbling'],
  ST: ['shooting', 'physical'],
};

function makePlayer(r, id, pos, quality, number, usedNames) {
  const attrs = {};
  const clamp = (v) => Math.max(25, Math.min(99, Math.round(v)));
  for (const k of ATTRS) {
    let v = quality - 8 + (r() - 0.5) * 16;
    if (EMPH[pos].includes(k)) v += 14;
    if (k === 'goalkeeping') v = pos === 'GK' ? v : 10 + r() * 15;
    if (pos === 'GK' && k !== 'goalkeeping' && k !== 'passing' && k !== 'physical') v -= 20;
    attrs[k] = clamp(v);
  }
  let name;
  do { name = `${FIRST[(r() * FIRST.length) | 0]} ${LAST[(r() * LAST.length) | 0]}`; } while (usedNames.has(name));
  usedNames.add(name);
  return { id, name, pos, number, attrs };
}

const STARTER_POS = ['GK', 'LB', 'CB', 'CB', 'RB', 'DM', 'CM', 'CM', 'LW', 'ST', 'RW'];
const BENCH_POS = ['GK', 'CB', 'RB', 'CM', 'AM', 'LM', 'ST'];

export function createTeam({ name, short, color, seed, quality = 72, formation = '4-3-3', staff }) {
  const r = rng(seed);
  const used = new Set();
  const players = [];
  const numbers = [1, 3, 4, 5, 2, 6, 8, 10, 11, 9, 7, 12, 15, 14, 16, 17, 18, 19];
  [...STARTER_POS, ...BENCH_POS].forEach((pos, i) => {
    const q = i < 11 ? quality : quality - 5;
    players.push(makePlayer(r, `${short}-${i}`, pos, q, numbers[i], used));
  });
  const team = {
    name, short, color, formation,
    players,
    lineup: players.slice(0, 11).map((p) => p.id),   // lineup[slotIndex] = playerId
    bench: players.slice(11).map((p) => p.id),
    spots: null,
    staff: staff ?? [
      { role: 'Manager', name: 'TBD' }, { role: 'Head Coach', name: 'TBD' },
    ],
  };
  setFormation(team, formation);
  return team;
}

export const byId = (team, id) => team.players.find((p) => p.id === id);

// Greedy best-fit: assign the given players to formation slots (GK first, then hardest roles).
export function autoAssign(team, playerIds, formationKey) {
  const spots = FORMATIONS[formationKey];
  const pool = playerIds.map((id) => byId(team, id));
  const order = spots.map((s, i) => i).sort((a, b) => (spots[a][0] === 'GK' ? -1 : spots[b][0] === 'GK' ? 1 : 0));
  const out = new Array(spots.length);
  for (const i of order) {
    let best = -1, bestVal = -Infinity;
    pool.forEach((p, j) => {
      if (!p) return;
      const v = overall(p, spots[i][0]);
      if (v > bestVal) { bestVal = v; best = j; }
    });
    out[i] = pool[best].id;
    pool[best] = null;
  }
  return out;
}

export function setFormation(team, key) {
  team.formation = key;
  team.spots = FORMATIONS[key].map((s) => [...s]);
  team.lineup = autoAssign(team, team.lineup, key);
}

export function substitute(team, slot, benchId) {
  const out = team.lineup[slot];
  team.lineup[slot] = benchId;
  team.bench[team.bench.indexOf(benchId)] = out;
}

// Team strength summary: average effective OVR of the XI.
export function teamOverall(team) {
  let s = 0;
  team.lineup.forEach((id, i) => { s += overall(byId(team, id), team.spots[i][0]); });
  return Math.round(s / team.lineup.length);
}
