//! 6-key Flow lane assignment (`A S D | J K L`), PLAN.md section 7.3.
//!
//! Melody notes are grouped by onset (<= [`GROUP_WINDOW_MS`]); every group gets a set of lanes,
//! chosen by a deterministic second-order Viterbi search whose costs encode the 7.3 rules
//! (hard constraints > comfort > contour > compactness). Lanes 0..=2 are the left hand,
//! 3..=5 the right hand.

use super::{NoteRole, TimelineNote};

pub(crate) const LANES: u8 = 6;
/// Notes whose onsets are within this window of the group's first note form one group.
pub(crate) const GROUP_WINDOW_MS: f64 = 30.0;

// ---- Timing thresholds (rules, not weights) ----
/// H2/H3: below this inter-onset time, different pitches may not share a key; repeats rotate.
const FAST_MS: f64 = 180.0;
/// P1: left-right-left within this window is a ping-pong.
const PINGPONG_MS: f64 = 500.0;
/// P1/P2: a rest (or stay) of at least this long makes a hand switch comfortable.
const SWITCH_REST_MS: f64 = 350.0;
/// P3: below this inter-onset time, keep the ring fingers (S, L) free.
const RING_MS: f64 = 220.0;
/// W2: at or above this inter-onset time the contour direction is strict.
const STRICT_DIR_MS: f64 = 250.0;
/// P2: a leap of at least this many semitones may switch hands.
const LEAP_SEMITONES: i32 = 5;
/// Above this gap the position re-anchors to the pitch's place in the song's range.
const RESET_MS: f64 = 1100.0;

// ---- Weights (tunable) ----
/// H1/H2 and other hard constraints.
const HARD: f64 = 1_000_000.0;
/// H3: slow repeat of the same pitch moved to another key.
const W_REPEAT_MOVED: f64 = 80.0;
/// H3: fast repeat rotated to a key that is neither adjacent nor lanes 2<->3 (D<->J).
const W_REPEAT_FAR: f64 = 30.0;
/// P1: left-right-left / right-left-right within [`PINGPONG_MS`].
const W_PINGPONG: f64 = 500.0;
/// P1: switching back after one group in the other hand and less than [`SWITCH_REST_MS`] there.
const W_SHORT_STAY: f64 = 120.0;
/// P2: hand switch without a rest, a leap across the midline, or a full hand.
const W_SWITCH: f64 = 25.0;
/// P3: fast note on a ring finger (S or L).
const W_RING: f64 = 25.0;
/// Constant per-note cost of S and L, keeping their share down.
const W_EDGE: f64 = 2.0;
/// W1/W2: key moves against the pitch direction while there is room to follow it.
const W_DIR_STRICT: f64 = 90.0;
/// W1/W2: wrong direction for fast notes or at an edge (comfort first).
const W_DIR_SOFT: f64 = 6.0;
/// W1: pitch changed but the key did not (slow notes; fast ones are hard H2).
const W_DIR_STILL: f64 = 40.0;
/// W1: step size outside the expected range, per key.
const W_STEP: f64 = 6.0;
/// C1: per key of distance between consecutive groups (inside a hand / mirrored across hands).
const W_DIST: f64 = 2.0;
/// Pull towards the pitch's relative place in the song's range, per key.
const W_ANCHOR: f64 = 1.0;
/// Same, after a gap longer than [`RESET_MS`].
const W_ANCHOR_RESET: f64 = 6.0;
/// Chord shapes: 2-note same hand, 3-note in one hand, cross-hand non-mirrored, per key of spread.
const W_CHORD_SAME_HAND: f64 = 8.0;
const W_CHORD_ONE_HAND: f64 = 12.0;
const W_CHORD_SPREAD: f64 = 1.0;
/// K6 balance: per-note penalty added to an over-used key on each re-run.
const W_BALANCE_STEP: f64 = 1.0;
/// K6 balance: target share of one key, and of S + L together.
const BALANCE_SHARE: f64 = 0.35;
/// K6 balance: at most this many Viterbi passes.
const BALANCE_PASSES: usize = 40;
/// K6 balance: total work budget in groups x passes; songs longer than
/// `BALANCE_WORK / BALANCE_PASSES` groups get fewer passes so long imports stay fast.
const BALANCE_WORK: usize = 40_000;
/// K6 balance: passes even the longest song gets.
const BALANCE_MIN_PASSES: usize = 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Hand {
    Left,
    Right,
    Both,
}

pub(crate) fn hand_of(lane: u8) -> Hand {
    if lane < 3 {
        Hand::Left
    } else {
        Hand::Right
    }
}

pub(crate) fn group_hand(lanes: &[u8]) -> Hand {
    let first = hand_of(lanes[0]);
    if lanes.iter().all(|&l| hand_of(l) == first) {
        first
    } else {
        Hand::Both
    }
}

struct Group {
    time: f64,
    /// Latest end of any note in the group.
    end: f64,
    /// Note indices, sorted by pitch ascending (ties by index).
    notes: Vec<usize>,
    pitches: Vec<u8>,
}

struct Candidate {
    /// One lane per note of the group, same order as `Group::notes`.
    lanes: Vec<u8>,
    /// Lane and pitch of the top note (the melodic line).
    top_lane: u8,
    hand: Hand,
}

/// Melody (non-drum) note indices grouped by onset, each group sorted by pitch.
fn build_groups(notes: &[TimelineNote]) -> Vec<Group> {
    let mut indices: Vec<usize> = notes
        .iter()
        .enumerate()
        .filter(|(_, n)| n.role == NoteRole::Melody && !n.is_drum)
        .map(|(i, _)| i)
        .collect();
    indices.sort_by(|&a, &b| notes[a].time_ms.total_cmp(&notes[b].time_ms).then(a.cmp(&b)));
    let mut groups = Vec::new();
    let mut start = 0;
    while start < indices.len() {
        let time = notes[indices[start]].time_ms;
        let mut end = start + 1;
        while end < indices.len() && notes[indices[end]].time_ms - time <= GROUP_WINDOW_MS {
            end += 1;
        }
        let mut members = indices[start..end].to_vec();
        members.sort_by(|&a, &b| notes[a].sound_pitch.cmp(&notes[b].sound_pitch).then(a.cmp(&b)));
        let pitches = members.iter().map(|&i| notes[i].sound_pitch).collect();
        let group_end = members
            .iter()
            .map(|&i| notes[i].time_ms + notes[i].duration_ms)
            .fold(time, f64::max);
        groups.push(Group {
            time,
            end: group_end,
            notes: members,
            pitches,
        });
        start = end;
    }
    groups
}

/// All strictly increasing `k`-lane combinations (low pitch -> low lane, H1 / 4+ note rule).
fn combinations(k: usize, from: u8, current: &mut Vec<u8>, out: &mut Vec<Vec<u8>>) {
    if current.len() == k {
        out.push(current.clone());
        return;
    }
    for lane in from..LANES {
        current.push(lane);
        combinations(k, lane + 1, current, out);
        current.pop();
    }
}

fn candidates(size: usize) -> Vec<Candidate> {
    let mut raw = Vec::new();
    if size <= usize::from(LANES) {
        combinations(size, 0, &mut Vec::new(), &mut raw);
    } else {
        // H1: more than 6 notes -> spread low to high, extras share the nearest key.
        let last = (size - 1) as f64;
        raw.push(
            (0..size)
                .map(|i| ((i as f64) * f64::from(LANES - 1) / last).round() as u8)
                .collect(),
        );
    }
    raw.into_iter()
        .map(|lanes| Candidate {
            top_lane: *lanes.last().unwrap_or(&0),
            hand: group_hand(&lanes),
            lanes,
        })
        .collect()
}

/// Cost of a chord's shape on its own (7.3 chord rules).
fn shape_cost(c: &Candidate) -> f64 {
    let lanes = &c.lanes;
    match lanes.len() {
        0 | 1 => 0.0,
        2 => {
            let (a, b) = (lanes[0], lanes[1]);
            if c.hand == Hand::Both {
                // Mirrored pairs F+J, D+K, S+L cost nothing; others by asymmetry.
                let asym = (2 - i32::from(a)).abs_diff(i32::from(b) - 3);
                W_CHORD_SPREAD * f64::from(asym)
            } else if b - a == 2 {
                W_CHORD_SAME_HAND
            } else {
                W_CHORD_SAME_HAND * 1.5
            }
        }
        3 => {
            if c.hand == Hand::Both {
                W_CHORD_SPREAD * f64::from(lanes[2] - lanes[0])
            } else {
                W_CHORD_ONE_HAND
            }
        }
        _ => W_CHORD_SPREAD * f64::from(lanes[lanes.len() - 1] - lanes[0]),
    }
}

/// Lane of `pitch` relative to the song's melody range.
fn anchor_lane(pitch: u8, min: u8, max: u8) -> f64 {
    let span = f64::from(max.saturating_sub(min).max(1));
    f64::from(pitch.saturating_sub(min)) / span * f64::from(LANES - 1)
}

struct Ctx<'a> {
    groups: &'a [Group],
    cands: Vec<Vec<Candidate>>,
    min_pitch: u8,
    max_pitch: u8,
}

/// Costs that do not change between balance passes, computed once.
struct Tables {
    /// `unary[g][c]` without the balance penalty.
    unary: Vec<Vec<f64>>,
    /// `pair[g][a * width(g) + b]`, empty for `g == 0`.
    pair: Vec<Vec<f64>>,
    /// `hands[g][c]`.
    hands: Vec<Vec<Hand>>,
    /// P1 cost of an x-y-x hand pattern ending at group `g` (0 for `g < 2`).
    pingpong: Vec<f64>,
}

impl Tables {
    fn new(ctx: &Ctx) -> Self {
        let n = ctx.groups.len();
        let unary = (0..n)
            .map(|g| (0..ctx.cands[g].len()).map(|c| ctx.unary(g, c)).collect())
            .collect();
        let pair = (0..n)
            .map(|g| {
                if g == 0 {
                    return Vec::new();
                }
                let (wa, wb) = (ctx.cands[g - 1].len(), ctx.cands[g].len());
                (0..wa * wb).map(|i| ctx.pair(g, i / wb, i % wb)).collect()
            })
            .collect();
        let hands = ctx.cands.iter().map(|cs| cs.iter().map(|c| c.hand).collect()).collect();
        let pingpong = (0..n).map(|g| if g < 2 { 0.0 } else { ctx.pingpong_cost(g) }).collect();
        Tables {
            unary,
            pair,
            hands,
            pingpong,
        }
    }

    /// P1: hands `x -> y -> z` over groups `g - 2, g - 1, g`.
    fn triple(&self, g: usize, x: usize, y: usize, z: usize) -> f64 {
        let (hx, hy, hz) = (self.hands[g - 2][x], self.hands[g - 1][y], self.hands[g][z]);
        if hx == Hand::Both || hy == Hand::Both || hx == hy || hx != hz {
            0.0
        } else {
            self.pingpong[g]
        }
    }
}

impl Ctx<'_> {
    fn top_pitch(&self, g: usize) -> u8 {
        *self.groups[g].pitches.last().unwrap_or(&60)
    }

    /// Cost of candidate `c` for group `g` on its own.
    fn unary(&self, g: usize, c: usize) -> f64 {
        let cand = &self.cands[g][c];
        let group = &self.groups[g];
        let dt = if g == 0 {
            f64::INFINITY
        } else {
            group.time - self.groups[g - 1].time
        };
        let mut cost = shape_cost(cand);
        for &lane in &cand.lanes {
            if lane == 0 || lane == LANES - 1 {
                cost += W_EDGE;
                if dt < RING_MS {
                    cost += W_RING;
                }
            }
        }
        let weight = if dt > RESET_MS { W_ANCHOR_RESET } else { W_ANCHOR };
        let anchor = anchor_lane(self.top_pitch(g), self.min_pitch, self.max_pitch);
        cost + weight * (f64::from(cand.top_lane) - anchor).abs()
    }

    /// Cost of moving from candidate `a` of group `g - 1` to candidate `b` of group `g`.
    fn pair(&self, g: usize, a: usize, b: usize) -> f64 {
        let (prev, next) = (&self.groups[g - 1], &self.groups[g]);
        let (ca, cb) = (&self.cands[g - 1][a], &self.cands[g][b]);
        let dt = next.time - prev.time;
        let mut cost = 0.0;

        // H2 / H3 on every shared key.
        for (ia, &la) in ca.lanes.iter().enumerate() {
            for (ib, &lb) in cb.lanes.iter().enumerate() {
                if la == lb && dt < FAST_MS && prev.pitches[ia] != next.pitches[ib] {
                    cost += HARD;
                }
            }
        }

        let (pa, pb) = (self.top_pitch(g - 1), self.top_pitch(g));
        let dp = i32::from(pb) - i32::from(pa);
        let (la, lb) = (i32::from(ca.top_lane), i32::from(cb.top_lane));
        let dl = lb - la;
        let single = ca.lanes.len() == 1 && cb.lanes.len() == 1;

        if dp == 0 {
            if single {
                if dt >= FAST_MS {
                    if dl != 0 {
                        cost += W_REPEAT_MOVED;
                    }
                } else if dl == 0 {
                    cost += HARD;
                } else if dl.abs() != 1 {
                    cost += W_REPEAT_FAR;
                }
            }
        } else {
            let room = if dp > 0 { la < i32::from(LANES - 1) } else { la > 0 };
            if dl == 0 {
                cost += W_DIR_STILL;
            } else if dl.signum() != dp.signum() {
                cost += if dt >= STRICT_DIR_MS && room {
                    W_DIR_STRICT
                } else {
                    W_DIR_SOFT
                };
            } else {
                let (lo, hi) = match dp.abs() {
                    1..=2 => (1, 1),
                    3..=4 => (1, 2),
                    _ => (2, i32::from(LANES - 1)),
                };
                let switched = ca.hand != cb.hand && ca.hand != Hand::Both && cb.hand != Hand::Both;
                let step = dl.abs();
                if !(dp.abs() >= LEAP_SEMITONES && switched) {
                    cost += W_STEP * f64::from((lo - step).max(0) + (step - hi).max(0));
                }
            }
        }

        // P2: hand switch only on a rest, a leap across the midline, or a full hand.
        if ca.hand != cb.hand && ca.hand != Hand::Both && cb.hand != Hand::Both {
            let rest = next.time - prev.end;
            let crosses_up = cb.hand == Hand::Right && dp > 0;
            let crosses_down = cb.hand == Hand::Left && dp < 0;
            let leap = dp.abs() >= LEAP_SEMITONES && (crosses_up || crosses_down);
            let full = (la == 2 && dp > 0 && crosses_up) || (la == 3 && dp < 0 && crosses_down);
            if !(rest >= SWITCH_REST_MS || leap || full) {
                cost += W_SWITCH;
            }
            // C1 across hands: prefer mirrored lanes 2<->3, 1<->4 (D<->J, S<->K).
            cost += W_DIST * f64::from((2 - la).abs_diff(lb - 3).min((la - 3).abs_diff(2 - lb)));
        } else {
            cost += W_DIST * f64::from(dl.unsigned_abs().saturating_sub(1));
        }
        cost
    }

    /// P1: cost of a left-right-left / right-left-right ending at group `g`.
    fn pingpong_cost(&self, g: usize) -> f64 {
        let mut cost = 0.0;
        if self.groups[g].time - self.groups[g - 2].time <= PINGPONG_MS {
            cost += W_PINGPONG;
        }
        if self.groups[g].time - self.groups[g - 1].time < SWITCH_REST_MS {
            cost += W_SHORT_STAY;
        }
        cost
    }
}

/// Assign `flow_lane` 0..=5 to every melody note (6-key Flow). Pure and deterministic.
pub(crate) fn assign_flow6_lanes(notes: &mut [TimelineNote]) {
    let groups = build_groups(notes);
    if groups.is_empty() {
        return;
    }
    let all = groups.iter().flat_map(|g| g.pitches.iter().copied());
    let min_pitch = all.clone().min().unwrap_or(60);
    let max_pitch = all.max().unwrap_or(72);
    let ctx = Ctx {
        cands: groups.iter().map(|g| candidates(g.pitches.len())).collect(),
        groups: &groups,
        min_pitch,
        max_pitch,
    };
    let tables = Tables::new(&ctx);
    let mut lane_penalty = [0.0; LANES as usize];

    // K6: re-run with a growing penalty on over-used keys until no key (and not S + L together)
    // holds more than BALANCE_SHARE of the notes; keep the most balanced pass.
    let total = groups.iter().map(|g| g.notes.len()).sum::<usize>() as f64;
    let mut best: Option<(f64, Vec<usize>)> = None;
    let passes = (BALANCE_WORK / groups.len()).clamp(BALANCE_MIN_PASSES, BALANCE_PASSES);
    for _ in 0..passes {
        let path = viterbi(&ctx, &tables, &lane_penalty);
        let mut counts = [0usize; LANES as usize];
        for (g, &c) in path.iter().enumerate() {
            for &lane in &ctx.cands[g][c].lanes {
                counts[usize::from(lane)] += 1;
            }
        }
        let share = |n: usize| n as f64 / total;
        let edges = share(counts[0] + counts[usize::from(LANES - 1)]);
        let excess: f64 =
            counts.iter().map(|&n| (share(n) - BALANCE_SHARE).max(0.0)).sum::<f64>() + (edges - BALANCE_SHARE).max(0.0);
        if best.as_ref().is_none_or(|(e, _)| excess < *e) {
            best = Some((excess, path));
        }
        if excess <= 0.0 {
            break;
        }
        for (lane, &n) in counts.iter().enumerate() {
            if share(n) > BALANCE_SHARE {
                lane_penalty[lane] += W_BALANCE_STEP;
            }
        }
        if edges > BALANCE_SHARE {
            lane_penalty[0] += W_BALANCE_STEP;
            lane_penalty[usize::from(LANES - 1)] += W_BALANCE_STEP;
        }
    }
    let path = best.map(|(_, p)| p).unwrap_or_default();
    for (g, &c) in path.iter().enumerate() {
        for (k, &note) in groups[g].notes.iter().enumerate() {
            notes[note].flow_lane = ctx.cands[g][c].lanes[k];
        }
    }
}

/// Second-order Viterbi: state = (candidate of previous group, candidate of current group).
/// Ties keep the lowest index, so the result is deterministic.
fn viterbi(ctx: &Ctx, t: &Tables, lane_penalty: &[f64; LANES as usize]) -> Vec<usize> {
    let n = ctx.groups.len();
    let unary = |g: usize| -> Vec<f64> {
        ctx.cands[g]
            .iter()
            .zip(&t.unary[g])
            .map(|(c, &u)| u + c.lanes.iter().map(|&l| lane_penalty[usize::from(l)]).sum::<f64>())
            .collect()
    };
    let first = unary(0);
    if n == 1 {
        return vec![argmin(&first)];
    }
    // cost[a * width(g) + b] for groups (g - 1, g); back[g][same index] = best candidate of g - 2.
    let width = |g: usize| ctx.cands[g].len();
    let second = unary(1);
    let mut cost: Vec<f64> = (0..width(0) * width(1))
        .map(|i| {
            let (a, b) = (i / width(1), i % width(1));
            first[a] + second[b] + t.pair[1][i]
        })
        .collect();
    let mut back: Vec<Vec<u8>> = vec![Vec::new(), Vec::new()];
    for g in 2..n {
        let unary = unary(g);
        let (wx, wy, wz) = (width(g - 2), width(g - 1), width(g));
        let mut next = vec![f64::INFINITY; wy * wz];
        let mut ptr = vec![0u8; wy * wz];
        for y in 0..wy {
            for (z, &u) in unary.iter().enumerate() {
                let at = y * wz + z;
                let local = u + t.pair[g][at];
                for x in 0..wx {
                    let total = cost[x * wy + y] + t.triple(g, x, y, z) + local;
                    if total < next[at] {
                        next[at] = total;
                        ptr[at] = x as u8;
                    }
                }
            }
        }
        cost = next;
        back.push(ptr);
    }
    let wz = width(n - 1);
    let mut best = 0;
    for (i, &v) in cost.iter().enumerate() {
        if v < cost[best] {
            best = i;
        }
    }
    let mut path = vec![0; n];
    path[n - 1] = best % wz;
    path[n - 2] = best / wz;
    for g in (2..n).rev() {
        path[g - 2] = usize::from(back[g][path[g - 1] * width(g) + path[g]]);
    }
    path
}

fn argmin(values: &[f64]) -> usize {
    let mut best = 0;
    for (i, &v) in values.iter().enumerate() {
        if v < values[best] {
            best = i;
        }
    }
    best
}

#[cfg(test)]
mod tests;
