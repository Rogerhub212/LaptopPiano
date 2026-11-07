//! Measures how well "只弹旋律" recovers a known melody from piano audio.
//!
//! `cargo run --release -p laptoppiano-transcribe --example melody_eval`
//!
//! Each case is a melody plus an accompaniment. The mix is rendered with the bundled piano
//! SoundFont, transcribed, and the melody picked from the transcription is compared with the
//! true melody (edit distance on pitch classes, so octave slips count as right).

use std::sync::Arc;

use laptoppiano_mapper::{midi::parse_midi, notation, picked, Mode, Note, Options, Score};
use rustysynth::{SoundFont, Synthesizer, SynthesizerSettings};

const RATE: u32 = laptoppiano_transcribe::SAMPLE_RATE;

fn main() {
    let sf2 = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../../assets/piano.sf2")).unwrap();
    let font = Arc::new(SoundFont::new(&mut &sf2[..]).unwrap());
    let mut total = (0usize, 0usize, 0usize);
    for (name, melody, accompany) in cases() {
        let truth = notation::parse(melody).unwrap();
        let mut mix = truth.clone();
        for n in &mut mix.notes {
            n.velocity = 96;
        }
        mix.notes.extend(accompany(&truth));
        let audio = render(&font, &mix);
        let act = laptoppiano_transcribe::infer(&audio, |_| {}).unwrap();
        let th = laptoppiano_transcribe::Thresholds {
            frame: env_or("FRAME", 0.3),
            onset: env_or("ONSET", 0.5),
            min_len: env_or("MINLEN", 11.0) as usize,
        };
        let events = laptoppiano_transcribe::decode_notes_with(&act, th);
        let midi = laptoppiano_transcribe::events_to_midi(&events);
        let heard = parse_midi(&midi).unwrap();
        if std::env::var("PROBE").is_ok_and(|v| v == name) {
            let fps = RATE as f64 / 256.0;
            for n in &truth.notes {
                let (a, b) = (
                    (truth.seconds(n.start) * fps) as usize,
                    (truth.seconds(n.end) * fps) as usize,
                );
                let p = usize::from(n.pitch) - 21;
                let frame = (a..b.min(act.note.len()))
                    .map(|t| act.note[t][p])
                    .fold(0.0f32, f32::max);
                let onset = (a.saturating_sub(3)..(a + 4).min(act.onset.len()))
                    .map(|t| act.onset[t][p])
                    .fold(0.0f32, f32::max);
                println!("  {} frame {:.2} onset {:.2}", names(&[n.pitch]), frame, onset);
            }
            for e in events.iter().filter(|e| e.pitch >= 72).take(15) {
                println!("  event {} {} {} {:.2}", e.start, e.end, names(&[e.pitch]), e.amplitude);
            }
            for n in heard.notes.iter().filter(|n| n.pitch >= 72).take(15) {
                println!("  heard {} {} {} v{}", n.start, n.end, names(&[n.pitch]), n.velocity);
            }
        }

        if std::env::var("NOTES").is_ok_and(|v| v == name) {
            for n in heard.notes.iter().take(60) {
                println!(
                    "  {:6} {:5} {} v{}",
                    n.start,
                    n.end - n.start,
                    names(&[n.pitch]),
                    n.velocity
                );
            }
        }
        let want: Vec<u8> = truth.notes.iter().map(|n| n.pitch).collect();
        let got: Vec<u8> = melody_of(&heard);
        let clean: Vec<u8> = melody_of(&mix);
        let old = old_top_notes(&heard);
        let d_old = distance(&want, &old);
        total.2 += d_old;
        let d = distance(&want, &got);
        let dc = distance(&want, &clean);
        total.0 += d;
        total.1 += want.len();
        println!(
            "{name:<16} notes {:3}  from audio: {:3} picked, {:3} errors ({:4.0}%; old top-note {:4.0}%)   from clean MIDI: {:3} errors",
            want.len(),
            got.len(),
            d,
            100.0 * d as f32 / want.len() as f32,
            100.0 * d_old as f32 / want.len() as f32,
            dc
        );
        if std::env::var("SHOW").is_ok() {
            println!("  want {}", names(&want));
            println!("  got  {}", names(&got));
        }
    }
    println!(
        "TOTAL error rate {:.1}% (old top-note {:.1}%)",
        100.0 * total.0 as f32 / total.1 as f32,
        100.0 * total.2 as f32 / total.1 as f32
    );
}

fn env_or(name: &str, default: f32) -> f32 {
    std::env::var(name).ok().and_then(|v| v.parse().ok()).unwrap_or(default)
}

fn melody_of(score: &Score) -> Vec<u8> {
    let options = Options {
        mode: Mode::Melody,
        tracks: None,
    };
    picked(score, &options).into_iter().map(|(_, p)| p[0]).collect()
}

/// The previous rule: highest note at each onset, skipped under a higher held note.
fn old_top_notes(score: &Score) -> Vec<u8> {
    let tpb = u64::from(score.ticks_per_beat);
    let (same, held) = (tpb / 24, tpb / 8);
    let mut notes = score.notes.clone();
    notes.sort_by_key(|n| (n.start, std::cmp::Reverse(n.pitch)));
    let mut out = Vec::new();
    let mut i = 0;
    while i < notes.len() {
        let onset = notes[i].start;
        let mut j = i;
        while j < notes.len() && notes[j].start <= onset + same {
            j += 1;
        }
        let top = notes[i..j].iter().map(|n| n.pitch).max().unwrap();
        if !notes[..i].iter().any(|n| n.end > onset + held && n.pitch > top) {
            out.push(top);
        }
        i = j;
    }
    out
}

fn names(pitches: &[u8]) -> String {
    const N: [&str; 12] = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    pitches
        .iter()
        .map(|p| format!("{}{}", N[*p as usize % 12], *p as i32 / 12 - 1))
        .collect::<Vec<_>>()
        .join(" ")
}

/// Levenshtein distance on pitch classes.
fn distance(a: &[u8], b: &[u8]) -> usize {
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for (i, x) in a.iter().enumerate() {
        let mut cur = vec![i + 1];
        for (j, y) in b.iter().enumerate() {
            let sub = prev[j] + usize::from(x % 12 != y % 12);
            cur.push(sub.min(prev[j + 1] + 1).min(cur[j] + 1));
        }
        prev = cur;
    }
    prev[b.len()]
}

fn render(font: &Arc<SoundFont>, score: &Score) -> Vec<f32> {
    let settings = SynthesizerSettings::new(RATE as i32);
    let mut synth = Synthesizer::new(font, &settings).unwrap();
    let mut events: Vec<(f64, bool, &Note)> = Vec::new();
    for n in &score.notes {
        events.push((score.seconds(n.start), true, n));
        events.push((score.seconds(n.end) - 0.02, false, n));
    }
    events.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    let end = events.last().map_or(0.0, |e| e.0) + 1.5;
    let total = (end * RATE as f64) as usize;
    let (mut left, mut right) = (vec![0.0; total], vec![0.0; total]);
    let mut at = 0usize;
    for (t, on, n) in events {
        let i = ((t.max(0.0) * RATE as f64) as usize).min(total);
        if i > at {
            synth.render(&mut left[at..i], &mut right[at..i]);
            at = i;
        }
        if on {
            synth.note_on(0, i32::from(n.pitch), i32::from(n.velocity));
        } else {
            synth.note_off(0, i32::from(n.pitch));
        }
    }
    synth.render(&mut left[at..], &mut right[at..]);
    left.iter().zip(&right).map(|(l, r)| (l + r) * 0.5).collect()
}

type Accompany = fn(&Score) -> Vec<Note>;

fn note(start: u64, len: u64, pitch: u8, velocity: u8) -> Note {
    Note {
        start,
        end: start + len,
        pitch,
        track: 1,
        velocity,
    }
}

/// Root of the chord under each beat, from the melody note (crude but plausible harmony).
fn root(pitch: u8) -> u8 {
    match pitch % 12 {
        0 | 4 | 7 => 48, // C
        2 | 5 | 9 => 53, // F
        11 => 55,        // G
        _ => 48,
    }
}

/// Left hand: Alberti bass in eighths (root, fifth, third, fifth).
fn alberti(s: &Score) -> Vec<Note> {
    let mut out = Vec::new();
    let end = s.notes.iter().map(|n| n.end).max().unwrap_or(0);
    let mut t = 0;
    while t < end {
        let m = s.notes.iter().rev().find(|n| n.start <= t).map_or(60, |n| n.pitch);
        let r = root(m);
        for (k, iv) in [0u8, 7, 4, 7].iter().enumerate() {
            out.push(note(t + k as u64 * 240, 240, r + iv, 62));
        }
        t += 960;
    }
    out
}

/// Loud repeated left-hand notes, like a driving pop accompaniment.
fn pulse(s: &Score) -> Vec<Note> {
    let mut out = Vec::new();
    let end = s.notes.iter().map(|n| n.end).max().unwrap_or(0);
    let mut t = 0;
    while t < end {
        let m = s.notes.iter().rev().find(|n| n.start <= t).map_or(60, |n| n.pitch);
        out.push(note(t, 240, root(m) + 12, 80));
        out.push(note(t, 960, root(m) - 12, 78));
        t += 240;
        if t % 960 != 0 {
            out.pop();
        }
    }
    out
}

/// Right hand plays the melody in octaves (lower octave quieter), left hand broken chords.
fn octaves(s: &Score) -> Vec<Note> {
    let mut out: Vec<Note> = s
        .notes
        .iter()
        .map(|n| note(n.start, n.end - n.start, n.pitch - 12, 75))
        .collect();
    out.extend(alberti(s));
    out
}

/// Block chords on every beat in the middle register, under the melody.
fn chords(s: &Score) -> Vec<Note> {
    let mut out = Vec::new();
    let end = s.notes.iter().map(|n| n.end).max().unwrap_or(0);
    let mut t = 0;
    while t < end {
        let m = s.notes.iter().rev().find(|n| n.start <= t).map_or(60, |n| n.pitch);
        let r = root(m);
        for iv in [12u8, 16, 19] {
            out.push(note(t, 480, r + iv, 64));
        }
        out.push(note(t, 960, r - 12, 74));
        t += 480;
    }
    out
}

fn cases() -> Vec<(&'static str, &'static str, Accompany)> {
    let ode = "bpm=110 E5 E5 F5 G5 | G5 F5 E5 D5 | C5 C5 D5 E5 | E5:1.5 D5:.5 D5:2 |
               E5 E5 F5 G5 | G5 F5 E5 D5 | C5 C5 D5 E5 | D5:1.5 C5:.5 C5:2";
    let farewell = "bpm=80 G5 E5:.5 G5:.5 C6:2 | A5 C6 G5:2 | G5 C5:.5 D5:.5 E5 D5:.5 C5:.5 | D5:4 |
                    G5 E5:.5 G5:.5 C6:1.5 B5:.5 | A5 C6 G5:2 | G5 D5:.5 E5:.5 F5:1.5 B4:.5 | C5:4";
    let twinkle = "bpm=100 C5 C5 G5 G5 | A5 A5 G5:2 | F5 F5 E5 E5 | D5 D5 C5:2 |
                   G5 G5 F5 F5 | E5 E5 D5:2 | G5 G5 F5 F5 | E5 E5 D5:2";
    let low = "bpm=96 E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | E4:1.5 D4:.5 D4:2";
    vec![
        ("ode+alberti", ode, alberti as Accompany),
        ("ode+pulse", ode, pulse),
        ("ode+octaves", ode, octaves),
        ("farewell+chords", farewell, chords),
        ("farewell+pulse", farewell, pulse),
        ("twinkle+chords", twinkle, chords),
        ("twinkle+octaves", twinkle, octaves),
        ("low-melody+alb", low, alberti),
    ]
}
