//! K1–K8 acceptance tests for 6-key Flow (PLAN.md section 7.4).

use super::{assign_flow6_lanes, group_hand, Hand, GROUP_WINDOW_MS, LANES};
use crate::songs::SONGS;
use crate::{map_timeline, notation, KeyLayout, NoteRole, TimelineMapped, TimelineNote, TimelineOptions};

/// K8 baseline: `flow_lane` of every note of every built-in song under `Flow8`, exported from the
/// code before 6-key Flow was added (commit 53ebf1a, `git show HEAD:crates/mapper/src/lib.rs`).
/// `(title, keep_original_key, lanes)`.
const FLOW8_BASELINE: &[(&str, bool, &str)] = &[
    ("月光奏鸣曲", true, "33333333333333333333333333333333334334343333333334334343333335333333433333335333433333333333334334343333335333353343333332333333331"),
    ("G 大调小步舞曲", true, "33342334536443756743522345432334321303123313233333423345363434375674353233233454332334332132332310313"),
    ("卡农", true, "363534333231323334334130331233534332132336353433323132333334"),
    ("致爱丽丝", true, "6565645433330243533356373347676756534331353633476335"),
    ("小星星", true, "3113333443334433332231355344333323553443333231133334433344333322331"),
    ("月光奏鸣曲", false, "33333333333333333333333333333333334334343333333334334343333335333333433333335333433333333333334334343333335333353343333332333333331"),
    ("G 大调小步舞曲", false, "33342334536443756743522345432334321303123313233333423345363434375674353233233454332334332132332310313"),
    ("卡农", false, "363534333231323334334130331233534332132336353433323132333334"),
    ("致爱丽丝", false, "6565645433330243533356373347676756534331353633476335"),
    ("小星星", false, "3113333443334433332231355344333323553443333231133334433344333322331"),
];

fn map_song(title: &str, layout: KeyLayout, keep_original_key: bool) -> TimelineMapped {
    let song = SONGS.iter().find(|s| s.title == title).expect(title);
    let score = notation::parse_song(song.notes, song.accompaniment, song.bpm, song.beats_per_bar).expect(title);
    map_timeline(
        &score,
        &TimelineOptions {
            layout,
            tracks: None,
            keep_original_key,
        },
    )
}

#[test]
fn k8_flow8_lanes_identical_to_pre_change_baseline() {
    assert_eq!(FLOW8_BASELINE.len(), SONGS.len() * 2);
    for &(title, keep, expected) in FLOW8_BASELINE {
        let mapped = map_song(title, KeyLayout::Flow8, keep);
        let actual: String = mapped.notes.iter().map(|n| char::from(b'0' + n.flow_lane)).collect();
        assert_eq!(
            actual, expected,
            "Flow8 lanes changed for {title} (keep_original_key={keep})"
        );
    }
}

// ---------------------------------------------------------------- metrics

struct G {
    time: f64,
    /// (pitch, lane), sorted by pitch.
    notes: Vec<(u8, u8)>,
}

impl G {
    fn top(&self) -> (u8, u8) {
        *self.notes.last().unwrap()
    }
    fn hand(&self) -> Hand {
        let lanes: Vec<u8> = self.notes.iter().map(|n| n.1).collect();
        group_hand(&lanes)
    }
}

fn groups(notes: &[TimelineNote]) -> Vec<G> {
    let mut mel: Vec<&TimelineNote> = notes
        .iter()
        .filter(|n| n.role == NoteRole::Melody && !n.is_drum)
        .collect();
    mel.sort_by(|a, b| a.time_ms.total_cmp(&b.time_ms));
    let mut out: Vec<G> = Vec::new();
    for n in mel {
        match out.last_mut() {
            Some(g) if n.time_ms - g.time <= GROUP_WINDOW_MS => g.notes.push((n.sound_pitch, n.flow_lane)),
            _ => out.push(G {
                time: n.time_ms,
                notes: vec![(n.sound_pitch, n.flow_lane)],
            }),
        }
    }
    for g in &mut out {
        g.notes.sort();
    }
    out
}

#[derive(Debug)]
struct Metrics {
    groups: usize,
    notes: usize,
    /// K1: lanes outside 0..=5.
    out_of_range: usize,
    /// K2: groups of <= 6 notes with a shared key.
    chord_conflicts: usize,
    /// K3: H2 violations (different pitch, same key, dt < 180 ms).
    h2_violations: usize,
    /// K4: groups ending a left-right-left / right-left-right within 500 ms.
    pingpong: usize,
    /// K5: (consistent, counted) direction moves.
    direction: (usize, usize),
    /// K6: per-lane note counts.
    lane_counts: [usize; 6],
}

impl Metrics {
    fn k4(&self) -> f64 {
        self.pingpong as f64 / self.groups.max(1) as f64
    }
    fn k5(&self) -> Option<f64> {
        (self.direction.1 > 0).then_some(self.direction.0 as f64 / self.direction.1 as f64)
    }
    fn k6_max(&self) -> f64 {
        *self.lane_counts.iter().max().unwrap() as f64 / self.notes.max(1) as f64
    }
    fn k6_edges(&self) -> f64 {
        (self.lane_counts[0] + self.lane_counts[5]) as f64 / self.notes.max(1) as f64
    }
    fn row(&self, name: &str) -> String {
        format!(
            "{name}: groups={} notes={} K1_out={} K2={} K3={} K4={}/{}={:.1}% K5={}/{}={} K6_max={:.1}% K6_S+L={:.1}% lanes={:?}",
            self.groups,
            self.notes,
            self.out_of_range,
            self.chord_conflicts,
            self.h2_violations,
            self.pingpong,
            self.groups,
            self.k4() * 100.0,
            self.direction.0,
            self.direction.1,
            self.k5().map_or("n/a".to_string(), |v| format!("{:.1}%", v * 100.0)),
            self.k6_max() * 100.0,
            self.k6_edges() * 100.0,
            self.lane_counts,
        )
    }
}

fn metrics(notes: &[TimelineNote]) -> Metrics {
    let gs = groups(notes);
    let mut m = Metrics {
        groups: gs.len(),
        notes: gs.iter().map(|g| g.notes.len()).sum(),
        out_of_range: 0,
        chord_conflicts: 0,
        h2_violations: 0,
        pingpong: 0,
        direction: (0, 0),
        lane_counts: [0; 6],
    };
    for (i, g) in gs.iter().enumerate() {
        for &(_, lane) in &g.notes {
            if lane >= LANES {
                m.out_of_range += 1;
            } else {
                m.lane_counts[usize::from(lane)] += 1;
            }
        }
        if g.notes.len() <= usize::from(LANES) {
            let mut lanes: Vec<u8> = g.notes.iter().map(|n| n.1).collect();
            lanes.sort_unstable();
            lanes.dedup();
            if lanes.len() != g.notes.len() {
                m.chord_conflicts += 1;
            }
        }
        if i >= 1 {
            let p = &gs[i - 1];
            let dt = g.time - p.time;
            if dt < 180.0 {
                for &(pa, la) in &p.notes {
                    for &(pb, lb) in &g.notes {
                        if la == lb && pa != pb {
                            m.h2_violations += 1;
                        }
                    }
                }
            }
            let ((pa, la), (pb, lb)) = (p.top(), g.top());
            let edge = |l: u8| l == 0 || l == LANES - 1;
            if dt >= 250.0 && pa != pb && !edge(la) && !edge(lb) {
                m.direction.1 += 1;
                if (i32::from(lb) - i32::from(la)).signum() == (i32::from(pb) - i32::from(pa)).signum() {
                    m.direction.0 += 1;
                }
            }
        }
        if i >= 2 {
            let (hx, hy, hz) = (gs[i - 2].hand(), gs[i - 1].hand(), g.hand());
            let single = hx != Hand::Both && hy != Hand::Both && hz != Hand::Both;
            if single && hx == hz && hx != hy && g.time - gs[i - 2].time <= 500.0 {
                m.pingpong += 1;
            }
        }
    }
    m
}

/// K1–K4 (and K5/K6 when `balanced`) with the PLAN.md 7.4 thresholds.
fn assert_acceptance(name: &str, notes: &[TimelineNote], balanced: bool) {
    let m = metrics(notes);
    let row = m.row(name);
    assert!(m.groups > 0, "{row}");
    assert_eq!(m.out_of_range, 0, "K1 lane outside 0..=5 -> {row}");
    assert_eq!(m.chord_conflicts, 0, "K2 chord conflict -> {row}");
    assert_eq!(m.h2_violations, 0, "K3 H2 violation -> {row}");
    assert!(m.k4() <= 0.02, "K4 ping-pong {:.2}% > 2% -> {row}", m.k4() * 100.0);
    if let Some(k5) = m.k5() {
        assert!(k5 >= 0.75, "K5 direction {:.1}% < 75% -> {row}", k5 * 100.0);
    }
    if balanced {
        assert!(
            m.k6_max() <= 0.35,
            "K6 single key {:.1}% > 35% -> {row}",
            m.k6_max() * 100.0
        );
        assert!(
            m.k6_edges() <= 0.35,
            "K6 S+L {:.1}% > 35% -> {row}",
            m.k6_edges() * 100.0
        );
    }
}

// ---------------------------------------------------------------- built-in songs

#[test]
fn k1_to_k6_hold_on_every_builtin_song() {
    for keep in [true, false] {
        for song in SONGS {
            let mapped = map_song(song.title, KeyLayout::Flow6, keep);
            assert_acceptance(&format!("{} keep={keep}", song.title), &mapped.notes, true);
        }
    }
}

#[test]
fn k7_flow6_is_deterministic() {
    for song in SONGS {
        let a = map_song(song.title, KeyLayout::Flow6, true);
        let b = map_song(song.title, KeyLayout::Flow6, true);
        let la: Vec<u8> = a.notes.iter().map(|n| n.flow_lane).collect();
        let lb: Vec<u8> = b.notes.iter().map(|n| n.flow_lane).collect();
        assert_eq!(la, lb, "{}", song.title);
    }
    for (name, notes) in synthetic() {
        let (mut a, mut b) = (notes.clone(), notes);
        assign_flow6_lanes(&mut a);
        assign_flow6_lanes(&mut b);
        assert_eq!(a, b, "{name}");
    }
}

#[test]
fn flow6_keeps_flow8_pitch_mapping_and_only_changes_lanes() {
    for song in SONGS {
        let six = map_song(song.title, KeyLayout::Flow6, true);
        let eight = map_song(song.title, KeyLayout::Flow8, true);
        assert_eq!(six.notes.len(), eight.notes.len(), "{}", song.title);
        for (a, b) in six.notes.iter().zip(&eight.notes) {
            assert_eq!(
                (a.pitch, a.sound_pitch, a.time_ms, a.role),
                (b.pitch, b.sound_pitch, b.time_ms, b.role)
            );
        }
        assert_eq!(six.transpose, eight.transpose, "{}", song.title);
    }
}

/// Prints the K4/K5/K6 table (`cargo test -p laptoppiano-mapper k_table -- --nocapture`).
#[test]
fn k_table() {
    for song in SONGS {
        println!(
            "{}",
            metrics(&map_song(song.title, KeyLayout::Flow6, true).notes).row(song.title)
        );
    }
    for (name, notes) in synthetic() {
        let mut notes = notes;
        assign_flow6_lanes(&mut notes);
        println!("{}", metrics(&notes).row(name));
    }
}

// ---------------------------------------------------------------- synthetic songs

fn note(time_ms: f64, duration_ms: f64, pitch: u8) -> TimelineNote {
    TimelineNote {
        id: 0,
        time_ms,
        duration_ms,
        beat: 0.0,
        pitch,
        sound_pitch: pitch,
        original_pitch: pitch,
        velocity: 90,
        role: NoteRole::Melody,
        is_black: false,
        channel: 0,
        program: 0,
        is_drum: false,
        harmony_pitches: Vec::new(),
        flow_lane: 0,
    }
}

fn line(pitches: &[u8], step_ms: f64) -> Vec<TimelineNote> {
    pitches
        .iter()
        .enumerate()
        .map(|(i, &p)| note(i as f64 * step_ms, step_ms, p))
        .collect()
}

fn fast_scale() -> Vec<TimelineNote> {
    let up = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81, 83, 84];
    let pitches: Vec<u8> = up.iter().chain(up.iter().rev().skip(1)).copied().collect();
    line(&pitches, 120.0)
}

fn fast_repeats() -> Vec<TimelineNote> {
    let mut notes = line(&[72; 16], 100.0);
    let slow: Vec<TimelineNote> = line(&[67; 8], 200.0)
        .into_iter()
        .map(|mut n| {
            n.time_ms += 2000.0;
            n
        })
        .collect();
    notes.extend(slow);
    notes
}

fn chords() -> Vec<TimelineNote> {
    let shapes: [&[u8]; 8] = [
        &[60, 64],
        &[62, 65],
        &[60, 64, 67],
        &[62, 65, 69],
        &[60, 64, 67, 72],
        &[59, 62, 65, 67],
        &[55, 59, 62, 65, 67, 71],
        &[48, 52, 55, 60, 64, 67, 72],
    ];
    let mut notes = Vec::new();
    for (i, shape) in shapes.iter().enumerate() {
        for (k, &p) in shape.iter().enumerate() {
            // Slightly rolled onsets inside the 30 ms window.
            notes.push(note(i as f64 * 400.0 + k as f64 * 5.0, 380.0, p));
        }
    }
    notes
}

fn big_leaps() -> Vec<TimelineNote> {
    line(&[60, 79, 62, 81, 64, 83, 62, 77, 60, 76, 55, 72, 57, 74, 59, 76], 300.0)
}

fn alternating_melody() -> Vec<TimelineNote> {
    // Low/high alternation at 8th notes, 120 BPM: what a naive pitch-split would ping-pong.
    line(
        &[60, 72, 62, 74, 64, 76, 65, 77, 67, 79, 65, 77, 64, 76, 62, 74, 60, 72],
        250.0,
    )
}

fn synthetic() -> Vec<(&'static str, Vec<TimelineNote>)> {
    vec![
        ("fast_scale", fast_scale()),
        ("fast_repeats", fast_repeats()),
        ("chords", chords()),
        ("big_leaps", big_leaps()),
        ("alternating_melody", alternating_melody()),
    ]
}

#[test]
fn k1_to_k5_hold_on_synthetic_songs() {
    for (name, mut notes) in synthetic() {
        assign_flow6_lanes(&mut notes);
        // K6 is a whole-song balance metric. `fast_repeats` is one pitch (H3 forces one key for
        // slow repeats) and `chords` is chords only, so K6 is checked on the melodic ones.
        let balanced = !matches!(name, "fast_repeats" | "chords");
        assert_acceptance(name, &notes, balanced);
    }
}

#[test]
fn h3_repeats_keep_the_key_when_slow_and_rotate_when_fast() {
    let mut notes = fast_repeats();
    assign_flow6_lanes(&mut notes);
    let (fast, slow) = notes.split_at(16);
    for w in fast.windows(2) {
        assert_ne!(w[0].flow_lane, w[1].flow_lane, "fast repeat must rotate: {fast:?}");
        let pair = (w[0].flow_lane.min(w[1].flow_lane), w[0].flow_lane.max(w[1].flow_lane));
        assert_eq!(pair.1 - pair.0, 1, "fast repeat rotates between adjacent keys or D<->J");
    }
    assert!(
        slow.windows(2).all(|w| w[0].flow_lane == w[1].flow_lane),
        "slow repeats keep one key"
    );
}

#[test]
fn chords_follow_the_chord_rules() {
    let mut notes = chords();
    assign_flow6_lanes(&mut notes);
    let gs = groups(&notes);
    assert_eq!(gs.len(), 8);
    for g in &gs {
        let lanes: Vec<u8> = g.notes.iter().map(|n| n.1).collect();
        // Low to high pitch -> left to right key, never decreasing.
        assert!(lanes.windows(2).all(|w| w[0] <= w[1]), "{lanes:?}");
        match lanes.len() {
            2 => assert!(
                g.hand() == Hand::Both || lanes[1] - lanes[0] == 2,
                "2-note chord: cross hands or skip one key in a hand, got {lanes:?}"
            ),
            3 => assert_eq!(
                g.hand(),
                Hand::Both,
                "3-note chord splits 2+1 across hands, got {lanes:?}"
            ),
            7 => assert_eq!(lanes, vec![0, 1, 2, 3, 3, 4, 5], "7-note chord shares the nearest keys"),
            _ => {}
        }
    }
}

#[test]
fn slow_contour_moves_with_pitch() {
    let mut notes = line(&[60, 62, 64, 65, 64, 62, 60], 400.0);
    assign_flow6_lanes(&mut notes);
    let lanes: Vec<u8> = notes.iter().map(|n| n.flow_lane).collect();
    assert!(
        lanes[1] > lanes[0] && lanes[2] > lanes[1] && lanes[3] > lanes[2],
        "{lanes:?}"
    );
    assert!(
        lanes[4] < lanes[3] && lanes[5] < lanes[4] && lanes[6] < lanes[5],
        "{lanes:?}"
    );
}

#[test]
fn flow6_leaves_accompaniment_and_handles_empty_input() {
    let mut empty: Vec<TimelineNote> = Vec::new();
    assign_flow6_lanes(&mut empty);
    let mut acc = note(0.0, 100.0, 48);
    acc.role = NoteRole::Accompaniment;
    acc.flow_lane = 3;
    let mut notes = vec![acc, note(0.0, 100.0, 72)];
    assign_flow6_lanes(&mut notes);
    assert_eq!(notes[0].flow_lane, 3);
    assert!(notes[1].flow_lane < LANES);
}

#[test]
fn long_dense_input_stays_fast() {
    // 2000 groups mixing triads and a wandering line (worst case for candidate counts).
    let mut notes = Vec::new();
    for i in 0..2000u32 {
        let t = f64::from(i) * 150.0;
        let base = 55 + (i * 7 % 24) as u8;
        if i % 3 == 0 {
            for (k, p) in [base, base + 4, base + 7].into_iter().enumerate() {
                notes.push(note(t + k as f64, 140.0, p));
            }
        } else {
            notes.push(note(t, 140.0, base));
        }
    }
    let start = std::time::Instant::now();
    assign_flow6_lanes(&mut notes);
    let elapsed = start.elapsed();
    println!("long_dense_input: {elapsed:?}");
    assert!(notes.iter().all(|n| n.flow_lane < LANES));
    assert!(elapsed.as_secs() < 20, "too slow: {elapsed:?}");
}

// ---------------------------------------------------------------- review follow-ups

/// Hand-built lane sequence: one note per group, `step_ms` apart.
fn with_lanes(lanes: &[u8], step_ms: f64) -> Vec<TimelineNote> {
    lanes
        .iter()
        .enumerate()
        .map(|(i, &lane)| {
            let mut n = note(i as f64 * step_ms, step_ms, 60 + i as u8);
            n.flow_lane = lane;
            n
        })
        .collect()
}

#[test]
fn k4_detector_counts_obvious_ping_pong() {
    // Hands L R L R L L L L L L, 100 ms apart: groups 2, 3 and 4 end a ping-pong -> 3 / 10.
    let m = metrics(&with_lanes(&[1, 4, 1, 4, 1, 1, 0, 1, 2, 1], 100.0));
    assert_eq!((m.pingpong, m.groups), (3, 10), "{}", m.row("ping-pong"));
    assert!((m.k4() - 0.3).abs() < 1e-9);

    // The same L-R-L spread over more than 500 ms is not a ping-pong.
    let m = metrics(&with_lanes(&[1, 4, 1], 260.0));
    assert_eq!(m.pingpong, 0, "{}", m.row("slow"));

    // A chord on both hands in the middle breaks the pattern.
    let mut notes = with_lanes(&[1, 4, 1], 100.0);
    let mut extra = note(100.0, 100.0, 50);
    extra.flow_lane = 0;
    notes.push(extra);
    assert_eq!(metrics(&notes).pingpong, 0);

    // A naive pitch split of the alternating melody (low -> D, high -> K) ping-pongs on every
    // group from the third on; Flow6 on the same notes scores 0.
    let mut naive = alternating_melody();
    for n in &mut naive {
        n.flow_lane = if n.sound_pitch >= 72 { 4 } else { 1 };
    }
    let m = metrics(&naive);
    assert_eq!((m.pingpong, m.groups), (16, 18), "{}", m.row("naive"));
    let mut solved = alternating_melody();
    assign_flow6_lanes(&mut solved);
    assert_eq!(metrics(&solved).pingpong, 0);
}

/// 5000 melody notes (2–4 note chords, fast runs, repeats, leaps) through `map_timeline`.
fn long_mixed_score() -> crate::Score {
    use crate::{Note, Score, TempoEvent, TrackInfo};
    let tpb = 480u64;
    let mut notes = Vec::new();
    let mut tick = 0u64;
    let mut i = 0u32;
    let push = |notes: &mut Vec<Note>, start: u64, len: u64, pitch: u8, track: usize| {
        notes.push(Note {
            start,
            end: start + len,
            pitch,
            track,
            velocity: 90,
            channel: 0,
            program: 0,
        });
    };
    let mut melody = 0usize;
    while melody < 5000 {
        let base = 60 + (i * 5 % 17) as u8;
        match i % 5 {
            // 2-4 note chord, quarter note.
            0 => {
                let size = 2 + (i / 5 % 3) as usize;
                for k in 0..size {
                    push(&mut notes, tick, tpb, base + [0, 4, 7, 12][k], 0);
                }
                melody += size;
                tick += tpb;
            }
            // Fast run, 16ths (125 ms at 120 BPM).
            1 => {
                for k in 0..8u8 {
                    push(
                        &mut notes,
                        tick,
                        tpb / 4,
                        base + [0, 2, 4, 5, 7, 5, 4, 2][usize::from(k)],
                        0,
                    );
                    tick += tpb / 4;
                }
                melody += 8;
            }
            // Repeats: 4 fast + 2 slow.
            2 => {
                for _ in 0..4 {
                    push(&mut notes, tick, tpb / 5, base, 0);
                    tick += tpb / 5;
                }
                for _ in 0..2 {
                    push(&mut notes, tick, tpb / 2, base, 0);
                    tick += tpb / 2;
                }
                melody += 6;
            }
            // Leaps, 8ths.
            3 => {
                for k in 0..6u8 {
                    let p = if k % 2 == 0 { base } else { base + 12 + k };
                    push(&mut notes, tick, tpb / 2, p, 0);
                    tick += tpb / 2;
                }
                melody += 6;
            }
            // Stepwise 8ths.
            _ => {
                for k in 0..4u8 {
                    push(&mut notes, tick, tpb / 2, base + k, 0);
                    tick += tpb / 2;
                }
                melody += 4;
            }
        }
        // Left hand: one bass note per block, on its own track.
        push(
            &mut notes,
            tick.saturating_sub(tpb / 2),
            tpb / 2,
            36 + (i % 12) as u8,
            1,
        );
        i += 1;
    }
    let count = |t: usize| notes.iter().filter(|n| n.track == t).count();
    let tracks = vec![
        TrackInfo {
            index: 0,
            name: "Melody".into(),
            note_count: count(0),
            program: Some(0),
            is_drum: false,
        },
        TrackInfo {
            index: 1,
            name: "Left hand".into(),
            note_count: count(1),
            program: Some(0),
            is_drum: false,
        },
    ];
    Score {
        notes,
        tracks,
        ticks_per_beat: tpb as u32,
        tempo_map: vec![TempoEvent {
            tick: 0,
            us_per_beat: 500_000,
        }],
        beats_per_bar: 4,
        beat_denominator: 4,
        pedal_events: Vec::new(),
    }
}

#[test]
fn long_song_map_timeline_flow6_timing() {
    let score = long_mixed_score();
    let options = |layout| TimelineOptions {
        layout,
        tracks: None,
        keep_original_key: true,
    };
    let start = std::time::Instant::now();
    let six = map_timeline(&score, &options(KeyLayout::Flow6));
    let flow6 = start.elapsed();
    let start = std::time::Instant::now();
    let _ = map_timeline(&score, &options(KeyLayout::Flow8));
    let flow8 = start.elapsed();
    let m = metrics(&six.notes);
    println!(
        "long_song: melody_notes={} map_timeline Flow6={flow6:?} Flow8={flow8:?} | {}",
        m.notes,
        m.row("long_song")
    );
    assert!(m.notes >= 5000, "{}", m.row("long_song"));
    assert_eq!(
        m.out_of_range + m.chord_conflicts + m.h2_violations,
        0,
        "{}",
        m.row("long_song")
    );
    let limit = if cfg!(debug_assertions) { 2.0 } else { 0.3 };
    assert!(
        flow6.as_secs_f64() < limit,
        "map_timeline Flow6 took {flow6:?} (limit {limit}s)"
    );
}

#[test]
fn unbalanceable_long_input_stays_fast() {
    // 5000 slow repeats of one pitch with 3-note chords every 8th group: H3 keeps one key, so
    // K6 balance can never be met and every balance pass runs. Bounds the worst case.
    let mut notes = Vec::new();
    for i in 0..5000u32 {
        let t = f64::from(i) * 300.0;
        if i % 8 == 0 {
            for (k, p) in [60u8, 64, 67].into_iter().enumerate() {
                notes.push(note(t + k as f64, 280.0, p));
            }
        } else {
            notes.push(note(t, 280.0, 72));
        }
    }
    let start = std::time::Instant::now();
    assign_flow6_lanes(&mut notes);
    let elapsed = start.elapsed();
    println!("unbalanceable_long_input: {elapsed:?}");
    // Slow CI runners can take ~2.7s in unoptimized debug builds; keep headroom for CI jitter
    // while still failing if the balance pass cap regresses or complexity degrades.
    let limit = if cfg!(debug_assertions) { 10.0 } else { 1.5 };
    assert!(elapsed.as_secs_f64() < limit, "took {elapsed:?} (limit {limit}s)");
}
