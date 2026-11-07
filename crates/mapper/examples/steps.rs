//! `cargo run -p laptoppiano-mapper --example steps -- song.mid [chords]`
//! Prints the key sequence the app would prompt, with times.

use laptoppiano_mapper::{map, parse_midi, picked, Mode, Options};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let bytes = std::fs::read(&args[1]).expect("read");
    let score = parse_midi(&bytes).expect("parse");
    let mode = if args.get(2).map(String::as_str) == Some("chords") {
        Mode::Chords
    } else {
        Mode::Melody
    };
    let options = Options { mode, tracks: None };
    if std::env::var("RAW").is_ok() {
        const N: [&str; 12] = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
        for (t, pitches) in picked(&score, &options) {
            let names: Vec<String> = pitches
                .iter()
                .map(|p| format!("{}{}", N[*p as usize % 12], *p / 12 - 1))
                .collect();
            println!("{:7.2} {}", score.seconds(t), names.join("+"));
        }
        return;
    }
    let mapped = map(&score, &options);
    println!(
        "transpose {} snapped {} folded {}",
        mapped.transpose, mapped.snapped, mapped.folded
    );
    for s in &mapped.steps {
        let keys: String = s
            .keys
            .iter()
            .map(|k| format!("{}{}", k.letter(), k.degree()))
            .collect::<Vec<_>>()
            .join("+");
        println!("{:7.2} {}", score.seconds(s.start), keys);
    }
}
