//! Synthesize a few plucked notes, run the whole transcription, and check the pitches.
//! (The Rust port was also checked against Basic Pitch's own Python decoding with
//! onnxruntime on a 21 s piano recording: identical note lists.)

use laptoppiano_transcribe::{decode_notes, infer, resample, SAMPLE_RATE};

fn pluck(pitches: &[u8], rate: u32) -> Vec<f32> {
    let note_len = (rate as f32 * 0.5) as usize;
    let mut out = vec![0.0f32; note_len * (pitches.len() + 1)];
    for (i, &p) in pitches.iter().enumerate() {
        let f = 440.0 * 2f32.powf((f32::from(p) - 69.0) / 12.0);
        for n in 0..note_len {
            let t = n as f32 / rate as f32;
            let env = (-t * 5.0).exp() * (t * 400.0).min(1.0);
            let s: f32 = (1..=4)
                .map(|k| (2.0 * std::f32::consts::PI * f * k as f32 * t).sin() / k as f32)
                .sum();
            out[i * note_len + n] += 0.3 * env * s;
        }
    }
    out
}

#[test]
fn hears_a_c_major_arpeggio() {
    let audio = resample(&pluck(&[60, 64, 67, 72], 44_100), 44_100, SAMPLE_RATE);
    let act = infer(&audio, |_| {}).unwrap();
    let pitches: Vec<u8> = decode_notes(&act).iter().map(|e| e.pitch).collect();
    assert_eq!(pitches, vec![60, 64, 67, 72]);
}
