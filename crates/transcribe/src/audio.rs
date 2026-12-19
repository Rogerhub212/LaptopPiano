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
            mono.push(finite_or_zero(
                planes.iter().map(|p| p[i]).sum::<f32>() / channels as f32,
            ));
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

fn finite_or_zero(sample: f32) -> f32 {
    if sample.is_finite() {
        sample
    } else {
        0.0
    }
}

/// Default high-pass cutoff frequency (A0, lowest piano key, 27.5 Hz).
pub const HPF_CUTOFF_HZ: f32 = 27.5;

/// 2nd-order Butterworth high-pass filter (Direct Form II Transposed in f64 for low-frequency stability).
///
/// Removes DC offset, sub-bass rumble, and kick-drum sub-energy below `cutoff_hz`.
pub fn high_pass_filter(input: &[f32], sample_rate: u32, cutoff_hz: f32) -> Vec<f32> {
    if input.is_empty()
        || sample_rate == 0
        || !cutoff_hz.is_finite()
        || cutoff_hz <= 0.0
        || f64::from(cutoff_hz) >= f64::from(sample_rate) * 0.5
    {
        return input.iter().copied().map(finite_or_zero).collect();
    }

    let w0 = 2.0 * std::f64::consts::PI * f64::from(cutoff_hz) / f64::from(sample_rate);
    let cos_w0 = w0.cos();
    let sin_w0 = w0.sin();
    let q = std::f64::consts::FRAC_1_SQRT_2; // Butterworth Q = 1 / sqrt(2)
    let alpha = sin_w0 / (2.0 * q);

    let a0 = 1.0 + alpha;
    let b0 = ((1.0 + cos_w0) * 0.5) / a0;
    let b1 = -(1.0 + cos_w0) / a0;
    let b2 = ((1.0 + cos_w0) * 0.5) / a0;
    let a1 = (-2.0 * cos_w0) / a0;
    let a2 = (1.0 - alpha) / a0;

    let mut out = Vec::with_capacity(input.len());
    let mut z1 = 0.0f64;
    let mut z2 = 0.0f64;
    for &s in input {
        if !s.is_finite() {
            // A bad frame must not poison the recursive state for the rest of the track.
            z1 = 0.0;
            z2 = 0.0;
            out.push(0.0);
            continue;
        }
        let x = f64::from(s);
        let y = b0 * x + z1;
        z1 = b1 * x - a1 * y + z2;
        z2 = b2 * x - a2 * y;
        out.push(finite_or_zero(y as f32));
    }
    out
}

/// Gentle RMS/peak loudness normalization so quiet recordings don't miss Basic Pitch's fixed
/// activation thresholds, while capping gain at +12 dB and keeping peaks `<= 0.92` so silence
/// isn't boosted into noise and transients never clip.
pub fn normalize_loudness(input: &[f32]) -> Vec<f32> {
    const TARGET_RMS: f64 = 0.12;
    const MAX_PEAK: f64 = 0.92;
    /// +12 dB linear gain cap (10^(12/20)).
    const MAX_GAIN: f64 = 3.981_071_7;
    /// Below -80 dBFS RMS, treat as silence and leave untouched.
    const SILENCE_RMS_FLOOR: f64 = 1e-4;

    if input.is_empty() {
        return Vec::new();
    }

    let mut sum_sq = 0.0f64;
    let mut peak = 0.0f64;
    for &s in input {
        let v = f64::from(finite_or_zero(s));
        sum_sq += v * v;
        peak = peak.max(v.abs());
    }
    let rms = (sum_sq / input.len() as f64).sqrt();
    if rms < SILENCE_RMS_FLOOR || peak <= 1e-6 {
        return input.iter().copied().map(finite_or_zero).collect();
    }

    let rms_gain = (TARGET_RMS / rms).min(MAX_GAIN);
    let peak_cap_gain = MAX_PEAK / peak;
    let gain = rms_gain.min(peak_cap_gain) as f32;

    if (gain - 1.0).abs() < 1e-4 {
        return input.iter().copied().map(finite_or_zero).collect();
    }
    input.iter().map(|&s| finite_or_zero(s) * gain).collect()
}

/// Full audio preprocessing pipeline before model inference:
/// 27.5 Hz Butterworth high-pass filter followed by gentle RMS/peak loudness normalization.
pub fn preprocess_audio(input: &[f32], sample_rate: u32) -> Vec<f32> {
    let filtered = high_pass_filter(input, sample_rate, HPF_CUTOFF_HZ);
    normalize_loudness(&filtered)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(freq: f32, rate: u32, secs: f32) -> Vec<f32> {
        (0..(rate as f32 * secs) as usize)
            .map(|i| (2.0 * PI * freq * i as f32 / rate as f32).sin())
            .collect()
    }

    fn rms(samples: &[f32]) -> f32 {
        if samples.is_empty() {
            return 0.0;
        }
        let sum_sq: f64 = samples.iter().map(|&s| f64::from(s) * f64::from(s)).sum();
        (sum_sq / samples.len() as f64).sqrt() as f32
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

    #[test]
    fn hpf_removes_sub_bass_rumble_and_preserves_440hz() {
        let rate = 22_050;
        // 10 Hz sub-bass rumble + DC offset
        let rumble: Vec<f32> = sine(10.0, rate, 2.0).into_iter().map(|s| s + 0.5).collect();
        let filtered_rumble = high_pass_filter(&rumble, rate, HPF_CUTOFF_HZ);
        // Measure steady-state after filter settles (second half)
        let steady_rumble = &filtered_rumble[rate as usize..];
        let rumble_rms = rms(steady_rumble);
        assert!(
            rumble_rms < 0.15,
            "expected <20 Hz rumble attenuated, got rms={rumble_rms}"
        );

        // 440 Hz musical tone should pass with ~unity gain
        let tone = sine(440.0, rate, 1.0);
        let filtered_tone = high_pass_filter(&tone, rate, HPF_CUTOFF_HZ);
        let in_rms = rms(&tone[2000..]);
        let out_rms = rms(&filtered_tone[2000..]);
        let gain_ratio = out_rms / in_rms;
        assert!(
            (gain_ratio - 1.0).abs() < 0.02,
            "expected 440 Hz preserved near unity, got ratio={gain_ratio}"
        );
    }

    #[test]
    fn loudness_normalization_scales_quiet_audio_safely() {
        let rate = 22_050;
        // Quiet 440 Hz tone (amplitude 0.04 -> RMS ~0.0283); target RMS 0.12 needs ~4.24x, capped at +12 dB (~3.981x)
        let quiet: Vec<f32> = sine(440.0, rate, 0.5).into_iter().map(|s| s * 0.04).collect();
        let norm = normalize_loudness(&quiet);
        let in_rms = rms(&quiet);
        let out_rms = rms(&norm);
        let gain = out_rms / in_rms;
        assert!(
            gain > 3.5 && gain <= 3.99,
            "expected gain capped near +12 dB, got {gain}"
        );
        let peak = norm.iter().fold(0.0f32, |m, v| m.max(v.abs()));
        assert!(peak <= 0.92 + 1e-4, "peak exceeded ceiling: {peak}");

        // Quiet signal with a sharp transient peak must respect peak <= 0.92
        let mut spiky = vec![0.02f32; 4000];
        spiky[100] = 0.50;
        let norm_spiky = normalize_loudness(&spiky);
        let spiky_peak = norm_spiky.iter().fold(0.0f32, |m, v| m.max(v.abs()));
        assert!(spiky_peak <= 0.92 + 1e-4, "spiky peak exceeded 0.92: {spiky_peak}");

        // Near-silence must not be boosted into noise
        let silence: Vec<f32> = sine(440.0, rate, 0.2).into_iter().map(|s| s * 1e-5).collect();
        let norm_silence = normalize_loudness(&silence);
        assert_eq!(norm_silence, silence);
    }

    #[test]
    fn invalid_samples_do_not_poison_following_audio() {
        for rate in [22_050, 44_100, 48_000] {
            let mut input = sine(440.0, rate, 0.1);
            input[10..13].copy_from_slice(&[f32::NAN, f32::INFINITY, f32::NEG_INFINITY]);
            let clean = preprocess_audio(&input, rate);
            assert_eq!(clean.len(), input.len());
            assert_eq!(&clean[10..13], &[0.0; 3]);
            assert!(clean.iter().all(|x| x.is_finite() && x.abs() <= 0.9201));
            assert!(rms(&clean[13..]) > 0.05);
        }
        assert_eq!(normalize_loudness(&[f32::NAN, 0.0]), [0.0, 0.0]);
    }
}
