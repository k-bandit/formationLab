// Match simulation. Pure JS (no Three.js) so it can run headless for batch formation testing.
// World units are meters. Pitch: x along length (home attacks +x), z across width.
import { byId, fitFactor, rng, ROLE_GROUP } from './data.js';

export const PITCH = { L: 105, W: 68, HL: 52.5, HW: 34, GOAL_HALF: 3.66 };
const { L, HL, HW, GOAL_HALF } = PITCH;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hyp = (x, z) => Math.sqrt(x * x + z * z);

// distance from point (px,pz) to segment (ax,az)-(bx,bz); returns [dist, t]
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
  t = clamp(t, 0, 1);
  return [hyp(px - (ax + t * dx), pz - (az + t * dz)), t];
}

function effAttrs(player, role) {
  const f = fitFactor(player, role);
  const a = {};
  for (const k in player.attrs) a[k] = player.attrs[k] * f;
  return a;
}

function newStats() {
  return { poss: 0, shots: 0, onTarget: 0, passes: 0, passesDone: 0, tackles: 0, interceptions: 0 };
}

export class Match {
  constructor(home, away, { seed = 1, minutes = 90 } = {}) {
    this.r = rng(seed);
    this.teams = [home, away];
    this.duration = minutes * 60;
    this.t = 0;
    this.half = 1;
    this.finished = false;
    this.score = [0, 0];
    this.stats = [newStats(), newStats()];
    this.events = [];
    this.players = [];
    [home, away].forEach((team, ti) => {
      team.lineup.forEach((id, slot) => {
        const [role, d, w] = team.spots[slot];
        const p = {
          team: ti, dir: ti === 0 ? 1 : -1, slot, role, group: ROLE_GROUP[role], d, w,
          x: 0, z: 0, vx: 0, vz: 0, tx: 0, tz: 0, sf: 0.75, decide: 0, protect: 0,
        };
        this.setPlayerData(p, byId(team, id));
        this.players.push(p);
      });
    });
    this.opp = [this.players.filter((q) => q.team === 1), this.players.filter((q) => q.team === 0)];
    this.ball = { x: 0, z: 0, vx: 0, vz: 0, owner: null, last: null, kind: null, target: null, shot: null, lock: null, lockT: 0 };
    this.kickoff(0);
  }

  setPlayerData(p, data) {
    p.ref = data;
    p.id = data.id;
    p.name = data.name;
    p.number = data.number;
    p.a = effAttrs(data, p.role);
    p.maxSpeed = 6 + (p.a.pace / 100) * 3.5;
  }

  // Live substitution: new player takes the same slot/role/position.
  substitute(teamIdx, slot, data) {
    const p = this.players.find((q) => q.team === teamIdx && q.slot === slot);
    if (p) {
      this.setPlayerData(p, data);
      this.events.push({ t: this.t, team: teamIdx, type: 'sub', text: `${data.name} on` });
    }
  }

  // Formation spot in world coordinates
  base(p) {
    const tx = -HL + p.d * L, tz = p.w * HW * 0.85;
    return [p.dir * tx, p.dir * tz];
  }

  kickoff(teamIdx) {
    const b = this.ball;
    Object.assign(b, { x: 0, z: 0, vx: 0, vz: 0, owner: null, kind: null, target: null, shot: null, lock: null, lockT: 0 });
    for (const p of this.players) {
      let [x, z] = this.base(p);
      // stay in own half, outside center circle
      if (p.dir * x > -1) x = -p.dir * 1;
      if (hyp(x, z) < 9.5 && p.team !== teamIdx) x = -p.dir * 9.5;
      Object.assign(p, { x, z, vx: 0, vz: 0, protect: 0 });
    }
    const kickers = this.players.filter((p) => p.team === teamIdx && p.group !== 'GK');
    const taker = kickers.reduce((a, c) => (c.d > a.d ? c : a));
    taker.x = -taker.dir * 0.6; taker.z = 0;
    this.give(taker, false);
    taker.decide = 0.8;
  }

  give(p, countPass = true) {
    const b = this.ball;
    if (countPass && b.kind === 'pass' && b.last) {
      if (b.last.team === p.team) this.stats[p.team].passesDone++;
      else this.stats[p.team].interceptions++;
    }
    b.owner = p; b.last = p; b.kind = null; b.target = null; b.shot = null;
    b.vx = b.vz = 0;
    p.protect = 0.6;
    p.decide = 0.25 + this.r() * 0.35;
  }

  step(dt) {
    if (this.finished) return;
    this.t += dt;
    if (this.half === 1 && this.t >= this.duration / 2) {
      this.half = 2;
      this.kickoff(1);
      this.events.push({ t: this.t, type: 'half', text: 'Half time' });
    }
    if (this.t >= this.duration) {
      this.finished = true;
      this.events.push({ t: this.t, type: 'end', text: 'Full time' });
      return;
    }
    const b = this.ball;
    const poss = b.owner ? b.owner.team : b.last ? b.last.team : -1;
    if (poss >= 0) this.stats[poss].poss += dt;

    this.planOffBall(poss);
    this.planPressing(poss);
    if (b.owner) this.carrier(b.owner, dt);
    this.movePlayers(dt);
    if (b.owner) this.tackles(dt);
    this.moveBall(dt);
  }

  // ---------- positioning ----------
  planOffBall(poss) {
    const b = this.ball;
    // deepest outfield defender of each team in the opponent's attacking frame (offside-ish line)
    const line = [-HL, -HL];
    for (const q of this.players) {
      if (q.group === 'GK') continue;
      const opp = 1 - q.team, oppDir = opp === 0 ? 1 : -1;
      line[opp] = Math.max(line[opp], oppDir * q.x);
    }
    for (const p of this.players) {
      if (p === b.owner) continue;
      const bx = p.dir * b.x, bz = p.dir * b.z;    // ball in team frame
      const att = poss === p.team;
      let tx, tz;
      if (p.group === 'GK') {
        tx = -HL + 1.5 + clamp((bx + HL) * 0.06, 0, 6);
        tz = clamp(bz * 0.12, -3, 3);
      } else {
        const baseX = -HL + p.d * L;
        tx = baseX + bx * 0.5 + (att ? 8 + p.d * 10 : -3);
        if (att && p.group === 'FWD') tx += 3 * Math.sin(this.t * 0.4 + p.slot * 1.7);   // runs in behind
        tx = clamp(tx, -HL + 4, HL - 5);
        tx = Math.min(tx, Math.max(line[p.team], bx) + 0.5);
        tz = p.w * HW * 0.85 * (att ? 1.05 : 0.7) + bz * (att ? 0.15 : 0.3);
        tz = clamp(tz, -HW + 1.5, HW - 1.5);
      }
      p.tx = p.dir * tx; p.tz = p.dir * tz; p.sf = 0.72;
    }
  }

  planPressing(poss) {
    const b = this.ball;
    const px = b.x + b.vx * 0.35, pz = b.z + b.vz * 0.35;
    for (let ti = 0; ti < 2; ti++) {
      if (poss === ti && b.owner) continue;           // team on the ball doesn't press
      let first = null, second = null, d1 = Infinity, d2 = Infinity;
      for (const p of this.players) {
        if (p.team !== ti || p.group === 'GK' || p === b.owner) continue;
        const d = hyp(p.x - px, p.z - pz);
        if (d < d1) { second = first; d2 = d1; first = p; d1 = d; }
        else if (d < d2) { second = p; d2 = d; }
      }
      if (!first) continue;
      first.tx = px; first.tz = pz; first.sf = 1;
      if (b.owner && second) {                        // cover: between ball and own goal
        const gx = -second.dir * HL;
        second.tx = b.x + (gx - b.x) * 0.25; second.tz = b.z * 0.8; second.sf = 0.85;
      }
      // keeper comes for loose balls near his goal
      if (!b.owner) {
        const gk = this.players.find((p) => p.team === ti && p.group === 'GK');
        const gx = -gk.dir * HL;
        if (hyp(px - gx, pz) < 15) { gk.tx = px; gk.tz = pz; gk.sf = 1; }
      }
    }
  }

  // ---------- ball carrier decisions ----------
  carrier(p, dt) {
    p.protect -= dt;
    p.decide -= dt;
    const gx = p.dir * HL;
    const distGoal = hyp(gx - p.x, p.z);
    const opps = this.opp[p.team];
    let near = null, nearD = Infinity;
    for (const q of opps) { const d = hyp(q.x - p.x, q.z - p.z); if (d < nearD) { nearD = d; near = q; } }

    // dribble toward goal, sidestep the nearest opponent
    let dx = gx - p.x, dz = -p.z * 0.4;
    const n = hyp(dx, dz) || 1; dx /= n; dz /= n;
    if (near && nearD < 7) {
      const side = (p.z - near.z) || (this.r() - 0.5);
      dz += Math.sign(side) * (7 - nearD) / 7;
    }
    if (p.group === 'GK') { dx *= 0.2; dz *= 0.2; }
    p.tx = p.x + dx * 6; p.tz = p.z + dz * 6;
    p.sf = 0.7 + p.a.dribbling * 0.0015;

    if (p.decide > 0) return;
    p.decide = 0.3 + this.r() * 0.5;

    // shoot?
    if (p.group !== 'GK' && distGoal < 26) {
      const shootP = (p.a.shooting / 100) * (1 - distGoal / 28) * (1 - (0.6 * Math.abs(p.z)) / HW) * (distGoal < 14 ? 1.6 : 1);
      if (this.r() < shootP * 0.12) return this.shoot(p, distGoal, nearD);
    }

    // best pass
    let best = null, bestScore = -Infinity;
    for (const q of this.players) {
      if (q.team !== p.team || q === p) continue;
      const dist = hyp(q.x - p.x, q.z - p.z);
      if (dist < 5 || dist > 42) continue;
      const progress = p.dir * (q.x - p.x);
      let open = 12, risk = 0;
      for (const o of opps) {
        open = Math.min(open, hyp(o.x - q.x, o.z - q.z));
        const [ds] = segDist(o.x, o.z, p.x, p.z, q.x, q.z);
        if (ds < 3) risk += 3 - ds;
      }
      let score = progress * 0.35 + open * 0.8 - risk * 3 - dist * 0.05;
      if (HL - p.dir * q.x < 25) score += 3;
      if (q.group === 'GK') score -= 6;
      if (score > bestScore) { bestScore = score; best = q; }
    }
    const keep = 2.5 + (nearD - 4) * 0.8 + (p.a.dribbling - 60) * 0.05 - (p.group === 'GK' ? 20 : 0);
    if (best && bestScore > keep) this.pass(p, best, nearD);
  }

  pass(p, q, pressure) {
    const b = this.ball;
    const tx = q.x + q.vx * 0.6, tz = q.z + q.vz * 0.6;
    const dist = hyp(tx - p.x, tz - p.z);
    const speed = clamp(10 + dist * 0.45, 12, 26);
    const err = (1 - p.a.passing / 100) * 0.35 * (this.r() * 2 - 1) * (pressure < 3 ? 1.5 : 1);
    const ang = Math.atan2(tz - p.z, tx - p.x) + err;
    this.release(p, Math.cos(ang) * speed, Math.sin(ang) * speed, 'pass');
    b.target = q;
    this.stats[p.team].passes++;
  }

  shoot(p, distGoal, pressure) {
    const b = this.ball;
    const gx = p.dir * HL;
    const aim = (this.r() * 2 - 1) * GOAL_HALF * 0.85;
    const err = (1 - p.a.shooting / 100) * (this.r() * 2 - 1) * 7 * (1 + distGoal / 30) * (pressure < 2 ? 1.4 : 1);
    const tz = aim + err;
    const ang = Math.atan2(tz - p.z, gx - p.x);
    const speed = 24 + p.a.shooting * 0.06;
    this.release(p, Math.cos(ang) * speed, Math.sin(ang) * speed, 'shot');
    b.shot = { dist: distGoal, team: p.team, shooter: p };
    this.stats[p.team].shots++;
  }

  release(p, vx, vz, kind) {
    const b = this.ball;
    b.owner = null; b.last = p; b.kind = kind;
    b.vx = vx; b.vz = vz;
    b.lock = p; b.lockT = 0.35;
  }

  tackles(dt) {
    const b = this.ball, p = b.owner;
    if (p.protect > 0) return;
    for (const q of this.players) {
      if (q.team === p.team) continue;
      if (hyp(q.x - p.x, q.z - p.z) > 1.8) continue;
      const rate = 1.4 * (q.a.defending / (q.a.defending + p.a.dribbling));
      if (this.r() < rate * dt) {
        this.stats[q.team].tackles++;
        if (this.r() < 0.55) this.give(q, false);
        else {
          const ang = this.r() * Math.PI * 2;
          b.owner = null; b.last = q; b.kind = null;
          b.vx = Math.cos(ang) * 5; b.vz = Math.sin(ang) * 5;
          b.lock = q; b.lockT = 0.2;
        }
        return;
      }
    }
  }

  // ---------- movement ----------
  movePlayers(dt) {
    const k = Math.min(1, dt * 5);
    for (const p of this.players) {
      let dx = p.tx - p.x, dz = p.tz - p.z;
      const d = hyp(dx, dz);
      const sp = Math.min(p.maxSpeed * p.sf, d * 2);
      let dvx = 0, dvz = 0;
      if (d > 0.01) { dvx = (dx / d) * sp; dvz = (dz / d) * sp; }
      // keep teammates from stacking
      for (const q of this.players) {
        if (q === p || q.team !== p.team) continue;
        const sx = p.x - q.x, sz = p.z - q.z, sd = hyp(sx, sz);
        if (sd > 0.01 && sd < 2.5) { dvx += (sx / sd) * (2.5 - sd) * 1.5; dvz += (sz / sd) * (2.5 - sd) * 1.5; }
      }
      p.vx += (dvx - p.vx) * k;
      p.vz += (dvz - p.vz) * k;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      if (p === this.ball.owner) { p.x = clamp(p.x, -HL + 0.3, HL - 0.3); p.z = clamp(p.z, -HW + 0.3, HW - 0.3); }
      else { p.x = clamp(p.x, -HL - 2, HL + 2); p.z = clamp(p.z, -HW - 1, HW + 1); }
    }
  }

  moveBall(dt) {
    const b = this.ball;
    if (b.owner) {
      const o = b.owner;
      const s = hyp(o.vx, o.vz);
      const fx = s > 0.2 ? o.vx / s : o.dir, fz = s > 0.2 ? o.vz / s : 0;
      b.x = o.x + fx * 0.8; b.z = o.z + fz * 0.8;
      b.vx = o.vx; b.vz = o.vz;
      return;
    }
    const px = b.x, pz = b.z;
    b.x += b.vx * dt; b.z += b.vz * dt;
    const f = Math.exp(-0.55 * dt);
    b.vx *= f; b.vz *= f;
    if (hyp(b.vx, b.vz) < 0.4) { b.vx = b.vz = 0; if (b.kind) b.kind = null; }
    b.lockT -= dt;

    if (Math.abs(b.x) > HL || Math.abs(b.z) > HW) return this.outOfPlay();
    this.pickup(px, pz);
  }

  pickup(px, pz) {
    const b = this.ball;
    const speed = hyp(b.vx, b.vz);
    const cands = [];
    for (const q of this.players) {
      if (q === b.lock && b.lockT > 0) continue;
      const reach = q.group === 'GK' ? 1.8 : 1.1;
      const [d, t] = segDist(q.x, q.z, px, pz, b.x, b.z);
      if (d < reach) cands.push([t, q]);
    }
    cands.sort((a, c) => a[0] - c[0]);
    for (const [, q] of cands) {
      const mate = b.last && q.team === b.last.team;
      let prob;
      if (b.kind === 'shot') {
        if (mate) continue;
        const skill = q.group === 'GK' ? q.a.goalkeeping : q.a.defending;
        if (this.r() < 0.12 + 0.2 * (skill / 100)) {          // block
          b.vx = -b.vx * 0.3 + (this.r() - 0.5) * 6; b.vz = b.vz * 0.3 + (this.r() - 0.5) * 6;
          b.kind = null; b.last = q; b.lock = q; b.lockT = 0.2;
          return;
        }
        continue;
      }
      if (b.kind === 'pass') {
        prob = mate ? (q === b.target ? 0.97 : 0.85) : 0.06 + 0.22 * ((q.group === 'GK' ? q.a.goalkeeping : q.a.defending) / 100);
        if (speed > 20) prob *= 0.7;
      } else prob = speed < 8 ? 1 : 0.6;
      if (this.r() < prob) { this.give(q); return; }
    }
  }

  outOfPlay() {
    const b = this.ball;
    const lastTeam = b.last ? b.last.team : 0;
    if (Math.abs(b.x) > HL) {
      const defTeam = b.x > 0 ? 1 : 0;      // away defends +x
      const attTeam = 1 - defTeam;
      const sx = Math.sign(b.x);
      // crossed the goal line between the posts
      if (Math.abs(b.z) < GOAL_HALF) {
        if (b.kind === 'shot' && b.shot) {
          const gk = this.players.find((p) => p.team === defTeam && p.group === 'GK');
          const quality = 0.35 * (Math.abs(b.z) / GOAL_HALF) + 0.35 * Math.max(0, 1 - b.shot.dist / 25);
          const gkDist = hyp(gk.x - sx * HL, gk.z - b.z);
          const save = clamp(0.55 + 0.4 * (gk.a.goalkeeping / 100) - quality * 0.45 - gkDist * 0.02, 0.15, 0.93);
          this.stats[attTeam].onTarget++;
          if (this.r() < save) {
            if (this.r() < 0.55) {
              gk.x = sx * (HL - 2); gk.z = clamp(b.z, -3, 3);
              this.give(gk, false);
            } else {                                // parried: loose ball in front of goal
              b.x = sx * (HL - 3); b.vx = -sx * (6 + this.r() * 6); b.vz = (this.r() - 0.5) * 14;
              b.kind = null; b.last = gk; b.lock = gk; b.lockT = 0.3;
            }
            return;
          }
        }
        if (b.kind === 'shot' || lastTeam === attTeam) return this.goal(attTeam);
      }
      if (lastTeam === defTeam) {                     // corner
        const sz = Math.sign(b.z) || 1;
        const taker = this.nearest(attTeam, sx * HL, sz * HW, true);
        taker.x = sx * (HL - 0.5); taker.z = sz * (HW - 0.5);
        this.give(taker, false);
      } else {                                        // goal kick
        const gk = this.players.find((p) => p.team === defTeam && p.group === 'GK');
        gk.x = sx * (HL - 5); gk.z = 0;
        this.give(gk, false);
        gk.decide = 0.8;
      }
      return;
    }
    // throw-in
    const team = 1 - lastTeam;
    const sz = Math.sign(b.z);
    const x = clamp(b.x, -HL + 1, HL - 1);
    const taker = this.nearest(team, x, sz * HW, true);
    taker.x = x; taker.z = sz * (HW - 0.3);
    this.give(taker, false);
  }

  nearest(team, x, z, outfield = false) {
    let best = null, bd = Infinity;
    for (const p of this.players) {
      if (p.team !== team || (outfield && p.group === 'GK')) continue;
      const d = hyp(p.x - x, p.z - z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  goal(team) {
    this.score[team]++;
    const scorer = this.ball.shot?.shooter ?? this.ball.last;
    this.events.push({ t: this.t, team, type: 'goal', text: `GOAL ${scorer && scorer.team === team ? scorer.name : '(own goal)'}` });
    this.kickoff(1 - team);
  }
}

export function simulate(home, away, { seed = 1, minutes = 90, dt = 0.15 } = {}) {
  const m = new Match(home, away, { seed, minutes });
  while (!m.finished) m.step(dt);
  return m;
}
