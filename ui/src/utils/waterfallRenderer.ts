import {
  ALL_KEYS_BY_PITCH,
  PREROLL_SEC,
  WHITE_KEYS,
  effectivePitch,
  smartDisplayKeys,
  zoneColor,
} from '../constants/keyboard';
import type { BeamEffect, LayoutMode, RuntimeNote } from '../types/music';

export interface LaneGeometry {
  x: number;
  w: number;
  color: string;
  zone: 'low' | 'mid' | 'high';
  isBlack: boolean;
}

const ZONE_ACCENTS: Record<'low' | 'mid' | 'high', string> = {
  low: '#6d9dc5',
  mid: '#d6a957',
  high: '#d28a7c',
};

export function laneXAndW(pitch: number, width: number): LaneGeometry {
  const pad = 22;
  const usable = width - pad * 2;
  const whiteW = usable / WHITE_KEYS.length;
  const info = ALL_KEYS_BY_PITCH.get(pitch);
  if (!info) {
    return { x: pad, w: whiteW, color: '#d6a957', zone: 'mid', isBlack: false };
  }

  const color = zoneColor(info.zone);
  if (info.isBlack && info.whiteIndex !== undefined) {
    const bw = whiteW * 0.6;
    const x = pad + (info.whiteIndex + 0.68) * whiteW;
    return { x, w: bw, color: '#d28a7c', zone: 'high', isBlack: true };
  }

  const inset = Math.max(2.5, whiteW * 0.06);
  const x = pad + info.lane * whiteW + inset;
  return { x, w: Math.max(10, whiteW - inset * 2), color, zone: info.zone, isBlack: false };
}

function traceRoundRect(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + radius, y);
  c.lineTo(x + w - radius, y);
  c.quadraticCurveTo(x + w, y, x + w, y + radius);
  c.lineTo(x + w, y + h - radius);
  c.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  c.lineTo(x + radius, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - radius);
  c.lineTo(x, y + radius);
  c.quadraticCurveTo(x, y, x + radius, y);
  c.closePath();
}

export type PedalCueState = 'idle' | 'hold' | 'lift';

/** Compute whether the current playback moment should hold or briefly lift the sustain pedal. */
export function getPedalCueAt(
  time: number,
  totalTime: number,
  bpm: number,
  beatsPerBar: number,
): PedalCueState {
  if (time < PREROLL_SEC - 0.1 || time >= totalTime - 0.5) return 'idle';
  const barSec = (60 / Math.max(20, bpm || 90)) * Math.max(1, beatsPerBar || 4);
  const posInBar = ((time - PREROLL_SEC) % barSec + barSec) % barSec;
  const liftGap = Math.min(0.32, barSec * 0.14);
  return posInBar >= barSec - liftGap ? 'lift' : 'hold';
}

export interface DrawWaterfallParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dt: number;
  time: number;
  totalTime: number;
  lookahead: number;
  bpm: number;
  beatsPerBar: number;
  notes: RuntimeNote[];
  beams: BeamEffect[];
  layout: LayoutMode;
  autoAccomp: boolean;
  showAccompBars: boolean;
  ergoOverlap: boolean;
  lastMelodyPitch: number | null;
  pedalDown: boolean;
}

const PHRASE_GAP_SEC = 2.2;

export function drawWaterfall(params: DrawWaterfallParams): void {
  const {
    ctx,
    width: w,
    height: h,
    dt,
    time,
    totalTime,
    lookahead,
    bpm,
    beatsPerBar,
    notes,
    beams,
    layout,
    autoAccomp,
    showAccompBars,
    ergoOverlap,
    lastMelodyPitch,
    pedalDown,
  } = params;

  if (w <= 0 || h <= 0) return;

  // 1. Pure, calm obsidian velvet canvas — ZERO horizontal stripes & ZERO vertical grid clutter!
  ctx.clearRect(0, 0, w, h);

  const hitY = h - 4;
  const pxPerSec = (hitY - 14) / lookahead;
  const pad = 22;

  // 2. Minimalist Left-Edge Sustain Pedal Ribbon (shows exactly when to press/lift Spacebar)
  const safeBpm = Math.max(20, bpm || 90);
  const safeBeatsPerBar = Math.max(1, beatsPerBar || 4);
  const barSec = (60 / safeBpm) * safeBeatsPerBar;
  const liftGap = Math.min(0.32, barSec * 0.14);
  const firstBar = Math.max(0, Math.floor((time - PREROLL_SEC) / barSec));
  const lastBar = Math.ceil((time + lookahead - PREROLL_SEC) / barSec);

  const pedX = 8;
  const pedW = 4;
  for (let bar = firstBar; bar <= lastBar; bar++) {
    const tStart = PREROLL_SEC + bar * barSec;
    const tEnd = Math.min(totalTime - 0.5, tStart + barSec - liftGap);
    if (tEnd <= tStart || tEnd < time - 0.1 || tStart > time + lookahead) continue;
    const yBot = Math.min(hitY, hitY - (tStart - time) * pxPerSec);
    const yTop = Math.max(24, hitY - (tEnd - time) * pxPerSec);
    const segH = yBot - yTop;
    if (segH <= 2) continue;

    const isActive = tStart <= time + 0.05 && tEnd >= time;
    traceRoundRect(ctx, pedX, yTop, pedW, segH, 2);
    ctx.fillStyle = isActive
      ? pedalDown
        ? 'rgba(226, 184, 98, 0.92)'
        : 'rgba(226, 184, 98, 0.58)'
      : 'rgba(214, 169, 87, 0.22)';
    ctx.fill();
  }

  // Tiny "Ped" label at bottom-left next to hit line
  ctx.fillStyle = pedalDown ? 'rgba(226, 184, 98, 0.9)' : 'rgba(140, 146, 162, 0.45)';
  ctx.font = '600 9px "Inter", -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText('PED', 4, hitY - 4);

  // 3. Soft warm-champagne upward shimmer when keys are struck (restrained, zero neon)
  for (let i = beams.length - 1; i >= 0; i--) {
    const b = beams[i];
    b.life -= dt * 2.1;
    if (b.life <= 0) {
      beams.splice(i, 1);
      continue;
    }
    const ease = b.life * b.life;
    const beamH = 120;
    const g = ctx.createLinearGradient(0, hitY, 0, hitY - beamH);
    g.addColorStop(0, `rgba(232, 206, 152, ${(0.22 * ease).toFixed(3)})`);
    g.addColorStop(1, 'rgba(232, 206, 152, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(b.x, hitY - beamH, b.w, beamH);
  }

  // 4. Sculpted Ivory & Ebony Piano-Key Tiles (matching the exact aesthetic of the piano keyboard below!)
  let prevMelPitch: number | null = lastMelodyPitch;
  let prevMelTime = -Infinity;
  let prevPromotedErgo = false;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const n of notes) {
    if (n.is_drum) continue;
    const isAccompBar = n.role === 'accompaniment' && autoAccomp;
    if (isAccompBar && !showAccompBars) continue;

    const endT = n.time + n.dur;
    const p = effectivePitch(n.pitch, layout);

    if (endT < time - 0.12 || n.time > time + lookahead) {
      if (n.role === 'melody' && n.time < time) {
        const samePhrase = n.time - prevMelTime <= PHRASE_GAP_SEC;
        const decision = smartDisplayKeys(
          p,
          prevMelPitch,
          prevPromotedErgo,
          samePhrase,
          ergoOverlap,
        );
        prevMelPitch = p;
        prevMelTime = n.time;
        prevPromotedErgo = decision.promotedErgo;
      }
      continue;
    }

    const lane = laneXAndW(p, w);
    const yBottom = hitY - (n.time - time) * pxPerSec;
    const yTop = hitY - (endT - time) * pxPerSec;
    const barH = Math.max(22, yBottom - yTop - 6);
    const drawY = yBottom - barH;
    const radius = Math.min(6, lane.w * 0.22, barH * 0.35);

    if (isAccompBar) {
      // Ultra-minimalist smoked-silver sliver for auto-accompaniment
      const aw = Math.max(6, lane.w * 0.48);
      const ax = lane.x + (lane.w - aw) * 0.5;
      ctx.globalAlpha = n.hit ? 0.1 : 0.6;
      traceRoundRect(ctx, ax, drawY, aw, barH, Math.min(4, aw * 0.4));
      ctx.fillStyle = 'rgba(215, 222, 236, 0.09)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(215, 222, 236, 0.14)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
      ctx.globalAlpha = 1;
      continue;
    }

    const isImminent = n.time <= time + 0.16 && !n.hit;
    ctx.globalAlpha = n.hit ? 0.18 : 1;

    if (lane.isBlack) {
      // Matte Ebony Tile (echoes the black piano keys!)
      if (isImminent) {
        traceRoundRect(ctx, lane.x - 3, drawY - 2, lane.w + 6, barH + 4, radius + 2);
        ctx.fillStyle = 'rgba(214, 169, 87, 0.22)';
        ctx.fill();
      }
      const bg = ctx.createLinearGradient(0, drawY, 0, drawY + barH);
      bg.addColorStop(0, '#2e323f');
      bg.addColorStop(0.7, '#191c25');
      bg.addColorStop(1, '#101218');
      traceRoundRect(ctx, lane.x, drawY, lane.w, barH, radius);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.strokeStyle = isImminent ? 'rgba(226, 184, 98, 0.85)' : 'rgba(214, 169, 87, 0.38)';
      ctx.lineWidth = isImminent ? 1.2 : 0.9;
      ctx.stroke();
    } else {
      // Sculpted Satin-Ivory Tile (matches the white piano keys below!)
      if (isImminent) {
        traceRoundRect(ctx, lane.x - 3, drawY - 2, lane.w + 6, barH + 4, radius + 2);
        ctx.fillStyle = 'rgba(226, 184, 98, 0.24)';
        ctx.fill();
      }
      const ig = ctx.createLinearGradient(0, drawY, 0, drawY + barH);
      if (isImminent) {
        ig.addColorStop(0, '#fbf3e2');
        ig.addColorStop(0.65, '#f2dfa8');
        ig.addColorStop(1, '#e5c174');
      } else {
        ig.addColorStop(0, '#eef0f4');
        ig.addColorStop(0.72, '#e2e5ec');
        ig.addColorStop(1, '#cfd4df');
      }
      traceRoundRect(ctx, lane.x, drawY, lane.w, barH, radius);
      ctx.fillStyle = ig;
      ctx.fill();

      // Subtle top bevel sheen
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.fillRect(lane.x + radius * 0.6, drawY + 0.8, Math.max(0, lane.w - radius * 1.2), 1.2);

      // Minimalist 2.5px octave accent hairline at the top (clean low/mid/high cue without rainbow clutter)
      ctx.fillStyle = ZONE_ACCENTS[lane.zone];
      ctx.fillRect(lane.x + 5, drawY + 3, Math.max(6, lane.w - 10), 2.5);

      // Crisp refined border
      traceRoundRect(ctx, lane.x + 0.5, drawY + 0.5, lane.w - 1, barH - 1, radius);
      ctx.strokeStyle = isImminent ? 'rgba(214, 169, 87, 0.9)' : 'rgba(255, 255, 255, 0.32)';
      ctx.lineWidth = isImminent ? 1.15 : 0.8;
      ctx.stroke();
    }

    // Direct clean engraved typography (NO clunky dark pill box!)
    let promoted = prevPromotedErgo;
    if (barH >= 20) {
      const samePhrase = n.time - prevMelTime <= PHRASE_GAP_SEC;
      const { primary, secondary, promotedErgo } = smartDisplayKeys(
        p,
        prevMelPitch,
        prevPromotedErgo,
        samePhrase,
        ergoOverlap,
      );
      promoted = promotedErgo;

      const cx = lane.x + lane.w * 0.5;
      const primaryColor = lane.isBlack ? '#f4f5f8' : '#181a22';
      const secondaryColor = lane.isBlack ? 'rgba(244, 245, 248, 0.45)' : 'rgba(24, 26, 34, 0.42)';

      if (secondary && barH >= 36) {
        ctx.fillStyle = secondaryColor;
        ctx.font = '500 9px "Inter", -apple-system, sans-serif';
        ctx.fillText(secondary, cx, drawY + barH - 22);
        ctx.fillStyle = primaryColor;
        ctx.font = '700 12px "Inter", -apple-system, sans-serif';
        ctx.fillText(primary, cx, drawY + barH - 10);
      } else if (secondary) {
        ctx.fillStyle = primaryColor;
        ctx.font = '600 10.5px "Inter", -apple-system, sans-serif';
        ctx.fillText(`${primary}/${secondary}`, cx, drawY + barH - 10);
      } else {
        ctx.fillStyle = primaryColor;
        ctx.font = '700 11.5px "Inter", -apple-system, sans-serif';
        ctx.fillText(primary, cx, drawY + barH - 10);
      }
    }

    ctx.globalAlpha = 1;

    if (n.role === 'melody') {
      prevMelPitch = p;
      prevMelTime = n.time;
      prevPromotedErgo = promoted;
    }
  }

  // 5. Soft top obsidian fade-in so notes enter smoothly from the dark
  const topFade = ctx.createLinearGradient(0, 0, 0, 72);
  topFade.addColorStop(0, 'rgba(8, 9, 12, 0.94)');
  topFade.addColorStop(1, 'rgba(8, 9, 12, 0)');
  ctx.fillStyle = topFade;
  ctx.fillRect(0, 0, w, 72);

  // 6. Whisper-subtle champagne hairline right above the red piano felt
  const lineGrad = ctx.createLinearGradient(pad, 0, w - pad, 0);
  lineGrad.addColorStop(0, 'rgba(214,169,87,0)');
  lineGrad.addColorStop(0.5, 'rgba(214,169,87,0.38)');
  lineGrad.addColorStop(1, 'rgba(214,169,87,0)');
  ctx.fillStyle = lineGrad;
  ctx.fillRect(pad, hitY - 1, w - pad * 2, 1);
}

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
