//! Decoding audio files to mono samples, and resampling.

use std::f32::consts::PI;
use std::path::Path;

use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::codecs::CodecParameters;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, TrackType};
use symphonia::core::io::{MediaSourceStream, MediaSourceStreamOptions};
use symphonia::core::meta::MetadataOptions;

use crate::Error;

/// Decode any supported audio file to mono f32 samples. Returns (samples, sample rate).
pub fn decode_file(path: &Path) -> Result<(Vec<f32>, u32), Error> {
    let err = |e: symphonia::core::errors::Error| Error::Decode(e.to_string());
    let file = std::fs::File::open(path).map_err(|e| Error::Decode(e.to_string()))?;
    let mss = MediaSourceStream::new(Box::new(file), MediaSourceStreamOptions::default());
    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }
    let mut format = symphonia::default::get_probe()
        .probe(&hint, mss, FormatOptions::default(), MetadataOptions::default())
        .map_err(err)?;
    let track = format
        .default_track(TrackType::Audio)
        .ok_or_else(|| Error::Decode("文件里没有音频".into()))?;
    let track_id = track.id;
    let Some(CodecParameters::Audio(params)) = track.codec_params.clone() else {
        return Err(Error::Decode("文件里没有音频".into()));
    };
    let mut decoder = symphonia::default::get_codecs()
        .make_audio_decoder(&params, &AudioDecoderOptions::default())
        .map_err(err)?;

    let mut mono = Vec::new();
    let mut rate = params.sample_rate.unwrap_or(0);
    let mut planes: Vec<Vec<f32>> = Vec::new();
    while let Some(packet) = format.next_packet().map_err(err)? {
        if packet.track_id != track_id {
            continue;
        }
        let buf = match decoder.decode(&packet) {
            Ok(buf) => buf,
            // A damaged frame: skip it, like most players do.
            Err(symphonia::core::errors::Error::DecodeError(_)) => continue,
            Err(e) => return Err(err(e)),
        };
        rate = buf.spec().rate();
        buf.copy_to_vecs_planar(&mut planes);
        let channels = planes.len().max(1);
        let frames = planes.first().map_or(0, Vec::len);
        for i in 0..frames {
            mono.push(planes.iter().map(|p| p[i]).sum::<f32>() / channels as f32);
        }
    }
    if mono.is_empty() || rate == 0 {
        return Err(Error::Decode("文件里没有音频".into()));
    }
    Ok((mono, rate))
}

/// Band-limited resampling with a windowed-sinc filter (16 zero crossings, Blackman window).
pub fn resample(input: &[f32], from: u32, to: u32) -> Vec<f32> {
    if from == to || input.is_empty() {
        return input.to_vec();
    }
    let ratio = f64::from(to) / f64::from(from);
    // Low-pass at the lower Nyquist, with a little headroom.
    let cutoff = (ratio.min(1.0) * 0.95) as f32;
    const ZEROS: f32 = 16.0;
    let half_width = (ZEROS / cutoff).ceil() as i64;
    let out_len = (input.len() as f64 * ratio).floor() as usize;
    let mut out = Vec::with_capacity(out_len);
    for n in 0..out_len {
        let t = n as f64 / ratio;
        let center = t.floor() as i64;
        let frac = (t - center as f64) as f32;
        let mut acc = 0.0f32;
        let mut norm = 0.0f32;
        for k in (center - half_width + 1)..=(center + half_width) {
            let x = (k - center) as f32 - frac; // distance in input samples
            let arg = x * cutoff;
            let sinc = if arg.abs() < 1e-6 {
                1.0
            } else {
                (PI * arg).sin() / (PI * arg)
            };
            let w = x / (half_width as f32) * 0.5 + 0.5; // 0..1 across the window
            let window = if (0.0..=1.0).contains(&w) {
                0.42 - 0.5 * (2.0 * PI * w).cos() + 0.08 * (4.0 * PI * w).cos()
            } else {
                0.0
            };
            let h = sinc * window;
            norm += h;
            if k >= 0 && (k as usize) < input.len() {
                acc += input[k as usize] * h;
            }
        }
        out.push(if norm.abs() > 1e-9 { acc / norm } else { 0.0 });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(freq: f32, rate: u32, secs: f32) -> Vec<f32> {
        (0..(rate as f32 * secs) as usize)
            .map(|i| (2.0 * PI * freq * i as f32 / rate as f32).sin())
            .collect()
    }

    #[test]
    fn resample_keeps_a_tone_and_its_length() {
        let x = sine(440.0, 44_100, 1.0);
        let y = resample(&x, 44_100, 22_050);
        assert_eq!(y.len(), 22_050);
        // Same tone at the new rate: compare against an ideal sine, away from the edges.
        let ideal = sine(440.0, 22_050, 1.0);
        let err: f32 = y[1000..21000]
            .iter()
            .zip(&ideal[1000..21000])
            .map(|(a, b)| (a - b).abs())
            .fold(0.0, f32::max);
        assert!(err < 0.02, "max error {err}");
    }

    #[test]
    fn resample_removes_tones_above_nyquist() {
        let x = sine(15_000.0, 44_100, 0.5);
        let y = resample(&x, 44_100, 22_050);
        let peak = y[500..y.len() - 500].iter().fold(0.0f32, |m, v| m.max(v.abs()));
        assert!(peak < 0.05, "aliased peak {peak}");
    }
}
