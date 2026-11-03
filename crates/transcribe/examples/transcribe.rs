//! `cargo run --release -p laptoppiano-transcribe --example transcribe -- song.mp3 out.mid`
//! Prints the detected notes and writes a MIDI file.

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let [_, input, output] = args.as_slice() else {
        eprintln!("usage: transcribe <audio file> <out.mid>");
        std::process::exit(2);
    };
    let started = std::time::Instant::now();
    let (samples, rate) = laptoppiano_transcribe::decode_file(input.as_ref()).expect("decode");
    let audio = laptoppiano_transcribe::resample(&samples, rate, laptoppiano_transcribe::SAMPLE_RATE);
    if let Ok(dump) = std::env::var("DUMP_AUDIO") {
        let bytes: Vec<u8> = audio.iter().flat_map(|v| v.to_le_bytes()).collect();
        std::fs::write(dump, bytes).expect("dump");
    }
    let act = laptoppiano_transcribe::infer(&audio, |_| {}).expect("infer");
    let events = laptoppiano_transcribe::decode_notes(&act);
    for e in &events {
        println!("{:5} {:5} {:3} {:.2}", e.start, e.end, e.pitch, e.amplitude);
    }
    std::fs::write(output, laptoppiano_transcribe::events_to_midi(&events)).expect("write");
    eprintln!(
        "{} notes from {:.1} s of audio in {:.1} s",
        events.len(),
        samples.len() as f32 / rate as f32,
        started.elapsed().as_secs_f32()
    );
}
