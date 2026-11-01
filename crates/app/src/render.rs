//! `laptoppiano --render-wav out.wav`: play the first built-in song through the built-in
//! piano into a WAV file. Handy for checking the sound without a keyboard or speakers.

use laptoppiano_mapper::{map, notation, songs::SONGS, Options};

use crate::piano::Piano;

pub fn render_demo(path: &str) -> std::io::Result<()> {
    const SR: u32 = 44_100;
    let score = notation::parse(SONGS[0].notes).expect("built-in song parses");
    let mapped = map(&score, &Options::default());
    let mut piano = Piano::new(SR as f32);
    let beat = (SR as f32 * 0.42) as usize;
    let mut samples: Vec<f32> = Vec::new();
    for (i, step) in mapped.steps.iter().enumerate() {
        for k in &step.keys {
            piano.note_on(k.pitch());
        }
        // Every 7th note is held twice as long, like the song's phrase endings.
        let len = if i % 7 == 6 { beat * 2 } else { beat };
        for n in 0..len {
            if n == len * 9 / 10 {
                for k in &step.keys {
                    piano.note_off(k.pitch());
                }
            }
            samples.push(piano.next_sample());
        }
    }
    samples.extend((0..SR).map(|_| piano.next_sample()));
    write_wav(path, SR, &samples)
}

fn write_wav(path: &str, sr: u32, samples: &[f32]) -> std::io::Result<()> {
    let data_len = (samples.len() * 2) as u32;
    let mut out = Vec::with_capacity(44 + data_len as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(36 + data_len).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes()); // PCM
    out.extend_from_slice(&1u16.to_le_bytes()); // mono
    out.extend_from_slice(&sr.to_le_bytes());
    out.extend_from_slice(&(sr * 2).to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_len.to_le_bytes());
    for s in samples {
        let v = (s.clamp(-1.0, 1.0) * i16::MAX as f32) as i16;
        out.extend_from_slice(&v.to_le_bytes());
    }
    std::fs::write(path, out)
}
