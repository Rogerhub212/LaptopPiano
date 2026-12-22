import {
  ALL_KEYS_BY_PITCH,
  PREROLL_SEC,
  WHITE_KEYS,
  clampFlowLane,
  effectivePitch,
  flowKeyDefs,
  keyLabelForPitch,
  pitchToName,
  smartDisplayKeys,
  zoneColor,
  type FlowKeyCount,
} from '../constants/keyboard.ts';
import type { BeamEffect, HarmonyMode, LayoutMode, RuntimeNote } from '../types/music';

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

/**
 * Geometry for Flow mode, `A S D | J K L` (6 keys) or `A S D F | J K L ;` (8 keys): one lane per
 * key, centered, with a gap in the middle like the real keyboard. Every lane has the same colour
 * (no left / right hand colouring). Matches the PianoDeck flow keys.
 */
export function flowLaneXAndW(lane: number, width: number, count: FlowKeyCount = 8): LaneGeometry {
  const half = count / 2;
  const safeLane = clampFlowLane(lane, count);
  const maxDeckW = Math.min(width - 44, 780);
  const startX = (width - maxDeckW) * 0.5;
  const centerGap = 24;
  const keyGap = 8;
  const keyW = (maxDeckW - centerGap - keyGap * (count - 2)) / count;
  const left = safeLane < half;
  const x = left
    ? startX + safeLane * (keyW + keyGap)
    : startX + half * keyW + (half - 1) * keyGap + centerGap + (safeLane - half) * (keyW + keyGap);
  return {
    x,
    w: keyW,
    color: '#d6a957',
    zone: 'mid',
    isBlack: false,
  };
}

/** Key count implied by the Flow labels handed to the renderer (6 labels = 6-key mode). */
export function flowCountForLabels(labels: readonly string[]): FlowKeyCount {
  return labels.length === 6 ? 6 : 8;
}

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
  harmonyMode: HarmonyMode;
  autoAccomp: boolean;
  showAccompBars: boolean;
  ergoOverlap: boolean;
  lastMelodyPitch: number | null;
  pedalDown: boolean;
  flowKeyLabels: string[];
  holdTag: string;
}

const PHRASE_GAP_SEC = 2.2;

/** Correct-press light on the key edge: fades out linearly over this long. */
export const HIT_LIGHT_SEC = 0.2;
const HIT_LIGHT_ALPHA = 0.85;
const HIT_HALO_HEIGHT = 10;
/** Pedal afterglow: slow fade while the pedal holds, gone ~0.4 s after it lifts. */
export const AFTERGLOW_HOLD_SEC = 4.5;
export const AFTERGLOW_LIFT_SEC = 0.4;
const AFTERGLOW_ALPHA = 0.11;
const AFTERGLOW_HEIGHT = 56;

/** Ages one effect by `dt`; false once it has faded out and should be dropped. */
export function advanceBeam(b: BeamEffect, dt: number, pedalDown: boolean): boolean {
  if (b.kind === 'afterglow') {
    b.life -= dt / (pedalDown ? AFTERGLOW_HOLD_SEC : AFTERGLOW_LIFT_SEC);
  } else {
    b.life -= dt / HIT_LIGHT_SEC;
  }
  return b.life > 0;
}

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
    harmonyMode,
    autoAccomp,
    showAccompBars,
    ergoOverlap,
    lastMelodyPitch,
    pedalDown,
    flowKeyLabels,
    holdTag,
  } = params;

  if (w <= 0 || h <= 0) return;
  const flowCount = flowCountForLabels(flowKeyLabels);
  const flowDefs = flowKeyDefs(flowCount);

  // 1. Pure obsidian velvet stage — zero background clutter
  ctx.clearRect(0, 0, w, h);

  const hitY = h - 4;
  const pxPerSec = (hitY - 14) / lookahead;
  const pad = 22;

  // Subtle center hand-divider hairline in Flow mode
  if (layout === 'flow') {
    const cx = Math.round(w * 0.5) + 0.5;
    const divGrad = ctx.createLinearGradient(0, 48, 0, hitY);
    divGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    divGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.055)');
    divGrad.addColorStop(1, 'rgba(214, 169, 87, 0.16)');
    ctx.strokeStyle = divGrad;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, 48);
    ctx.lineTo(cx, hitY);
    ctx.stroke();
  }

  // 2. Left-Edge Minimalist Sustain Pedal Ribbon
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

  ctx.fillStyle = pedalDown ? 'rgba(226, 184, 98, 0.9)' : 'rgba(140, 146, 162, 0.45)';
  ctx.font = '600 9px "Inter", -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText('PED', 4, hitY - 4);

  // 3. Pedal afterglow, under the tiles (hit lights are drawn over them in step 5)
  for (let i = beams.length - 1; i >= 0; i--) {
    const b = beams[i];
    if (!advanceBeam(b, dt, pedalDown)) {
      beams.splice(i, 1);
      continue;
    }
    if (b.kind === 'afterglow') {
      const glowH = AFTERGLOW_HEIGHT;
      const g = ctx.createLinearGradient(0, hitY, 0, hitY - glowH);
      g.addColorStop(0, `rgba(232, 206, 152, ${(AFTERGLOW_ALPHA * b.life).toFixed(3)})`);
      g.addColorStop(1, 'rgba(232, 206, 152, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(b.x + 2, hitY - glowH, Math.max(2, b.w - 4), glowH);
    }
  }

  // 4. Sculpted Ivory & Ebony Tiles
  let prevMelPitch: number | null = lastMelodyPitch;
  let prevMelTime = -Infinity;
  let prevPromotedErgo = false;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const n of notes) {
    if (n.is_drum) continue;
    const isAccompBar = n.role === 'accompaniment' && (autoAccomp || layout === 'flow');
    if (isAccompBar && (!showAccompBars || layout === 'flow')) continue;

    const endT = n.time + n.dur;
    const p = effectivePitch(n.pitch, layout);

    if (endT < time - 0.12 || n.time > time + lookahead) {
      if (n.role === 'melody' && n.time < time && layout !== 'flow') {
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

    const flowIdx = clampFlowLane(n.flow_lane, flowCount);
    const lane = layout === 'flow' ? flowLaneXAndW(flowIdx, w, flowCount) : laneXAndW(p, w);
    const yBottom = hitY - (n.time - time) * pxPerSec;
    const yTop = hitY - (endT - time) * pxPerSec;
    const rawH = yBottom - yTop - 6;
    const tapH = layout === 'flow' ? 28 : 22;
    const isHoldNote = n.isHold && rawH > tapH + 14;
    const barH = isHoldNote ? rawH : tapH;
    const drawY = yBottom - barH;
    const radius = Math.min(layout === 'flow' ? 8 : 6, lane.w * 0.22, barH * 0.35);

    if (isAccompBar) {
      const aw = Math.max(6, lane.w * 0.48);
      const ax = lane.x + (lane.w - aw) * 0.5;
      ctx.globalAlpha = n.hit ? 0.1 : 0.6;
      traceRoundRect(ctx, ax, drawY, aw, Math.max(16, rawH), Math.min(4, aw * 0.4));
      ctx.fillStyle = 'rgba(215, 222, 236, 0.09)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(215, 222, 236, 0.14)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
      ctx.globalAlpha = 1;
      continue;
    }

    const isImminent = n.time <= time + 0.16 && !n.hit;
    const isHolding = n.holdState === 'holding';
    const isShortRelease = n.holdState === 'short';
    const isHoldCompleted = n.holdState === 'completed';

    if (isHoldNote) {
      // === LONG-HOLD NOTE: Distinct translucent sustain ribbon + rounded top release cap + strike head ===
      const headH = tapH;
      const headY = Math.min(hitY - headH, yBottom - headH);
      const tailW = Math.max(10, lane.w * 0.44);
      const tailX = lane.x + (lane.w - tailW) * 0.5;
      const tailTop = yTop;
      const tailBottom = isHolding ? hitY : yBottom - headH * 0.5;
      const tailH = Math.max(6, tailBottom - tailTop);

      ctx.globalAlpha = isHoldCompleted ? 0.24 : 1;

      // Sustain ribbon body (changes to coral-rose if released too early!)
      traceRoundRect(ctx, tailX, tailTop, tailW, tailH, tailW * 0.42);
      if (isShortRelease) {
        ctx.fillStyle = 'rgba(224, 114, 114, 0.36)';
        ctx.strokeStyle = 'rgba(240, 140, 140, 0.65)';
      } else {
        const tg = ctx.createLinearGradient(0, tailTop, 0, tailBottom);
        tg.addColorStop(0, 'rgba(214, 169, 87, 0.18)');
        tg.addColorStop(1, 'rgba(232, 194, 118, 0.46)');
        ctx.fillStyle = tg;
        ctx.strokeStyle = isHolding ? 'rgba(244, 212, 138, 0.85)' : 'rgba(214, 169, 87, 0.42)';
      }
      ctx.fill();
      ctx.lineWidth = isHolding ? 1.2 : 0.85;
      ctx.stroke();

      // Live golden fill while user holds the key!
      const prog = Math.max(0, Math.min(1, n.holdProgress ?? 0));
      if ((isHolding || isHoldCompleted || isShortRelease) && prog > 0.01) {
        const fillH = Math.max(4, tailH * prog);
        const fillY = tailBottom - fillH;
        traceRoundRect(ctx, tailX + 1, fillY, tailW - 2, fillH, tailW * 0.36);
        ctx.fillStyle = isShortRelease
          ? 'rgba(214, 169, 87, 0.48)'
          : 'rgba(242, 206, 126, 0.88)';
        ctx.fill();
      }

      // Crisp rounded release cap at top of sustain ribbon (exact release moment!)
      traceRoundRect(ctx, tailX - 2, tailTop - 2, tailW + 4, 5, 2.5);
      ctx.fillStyle = isShortRelease ? '#e88a8a' : '#f2d99d';
      ctx.fill();

      // Strike head cap at bottom (stays pinned at hitY while holding!)
      if (!isHoldCompleted && headY + headH > 0) {
        const hg = ctx.createLinearGradient(0, headY, 0, headY + headH);
        if (isHolding || isImminent) {
          hg.addColorStop(0, '#fdf5e4');
          hg.addColorStop(1, '#e5c174');
        } else {
          hg.addColorStop(0, '#f2f4f8');
          hg.addColorStop(1, '#d2d7e2');
        }
        traceRoundRect(ctx, lane.x, headY, lane.w, headH, radius);
        ctx.fillStyle = hg;
        ctx.fill();
        ctx.strokeStyle = isHolding ? 'rgba(244, 212, 138, 0.95)' : 'rgba(214, 169, 87, 0.65)';
        ctx.lineWidth = 1.1;
        ctx.stroke();

        // Micro "HOLD / 长按" tag just above the head
        if (tailH >= 28) {
          ctx.fillStyle = isShortRelease ? '#f2a4a4' : 'rgba(242, 217, 157, 0.82)';
          ctx.font = '600 8.5px "Inter", -apple-system, sans-serif';
          ctx.fillText(holdTag, lane.x + lane.w * 0.5, headY - 8);
        }
      }

      // Draw keycap letter inside the strike head
      if (!isHoldCompleted) {
        const cx = lane.x + lane.w * 0.5;
        const cy = headY + headH * 0.5 + 0.5;
        ctx.fillStyle = '#181a22';
        if (layout === 'flow') {
          const keyLbl = flowKeyLabels[flowIdx] ?? flowDefs[flowIdx]?.label ?? '?';
          ctx.font = '700 14px "Inter", -apple-system, sans-serif';
          ctx.fillText(keyLbl, cx, cy);
        } else {
          const lbl = keyLabelForPitch(p, layout) ?? '';
          ctx.font = '700 11.5px "Inter", -apple-system, sans-serif';
          ctx.fillText(lbl, cx, cy);
        }
      }

      ctx.globalAlpha = 1;
      if (n.role === 'melody') {
        prevMelPitch = p;
        prevMelTime = n.time;
      }
      continue;
    }

    // === SHORT TAP NOTE: Crisp compact ivory/ebony key tile ===
    ctx.globalAlpha = n.hit ? 0.18 : 1;

    if (layout !== 'flow' && lane.isBlack) {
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
      if (isImminent) {
        traceRoundRect(ctx, lane.x - 3, drawY - 2, lane.w + 6, barH + 4, radius + 2);
        ctx.fillStyle = 'rgba(226, 184, 98, 0.25)';
        ctx.fill();
      }
      const ig = ctx.createLinearGradient(0, drawY, 0, drawY + barH);
      if (isImminent) {
        ig.addColorStop(0, '#fbf3e2');
        ig.addColorStop(0.65, '#f2dfa8');
        ig.addColorStop(1, '#e5c174');
      } else {
        ig.addColorStop(0, '#f0f2f6');
        ig.addColorStop(0.72, '#e2e5ec');
        ig.addColorStop(1, '#cfd4df');
      }
      traceRoundRect(ctx, lane.x, drawY, lane.w, barH, radius);
      ctx.fillStyle = ig;
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.fillRect(lane.x + radius * 0.6, drawY + 0.8, Math.max(0, lane.w - radius * 1.2), 1.2);

      ctx.fillStyle = ZONE_ACCENTS[lane.zone];
      ctx.fillRect(lane.x + 6, drawY + 3.5, Math.max(6, lane.w - 12), 2.5);

      if (harmonyMode !== 'off' && (n.harmony_pitches?.length ?? 0) > 0 && barH >= 24) {
        ctx.fillStyle = 'rgba(182, 134, 48, 0.55)';
        ctx.beginPath();
        ctx.arc(lane.x + lane.w - 8, drawY + 10, 2, 0, Math.PI * 2);
        ctx.fill();
      }

      traceRoundRect(ctx, lane.x + 0.5, drawY + 0.5, lane.w - 1, barH - 1, radius);
      ctx.strokeStyle = isImminent ? 'rgba(214, 169, 87, 0.92)' : 'rgba(255, 255, 255, 0.34)';
      ctx.lineWidth = isImminent ? 1.2 : 0.85;
      ctx.stroke();
    }

    let promoted = prevPromotedErgo;
    if (layout === 'flow') {
      const cx = lane.x + lane.w * 0.5;
      const keyLbl = flowKeyLabels[flowIdx] ?? flowDefs[flowIdx]?.label ?? '?';
      if (barH >= 38) {
        ctx.fillStyle = 'rgba(24, 26, 34, 0.42)';
        ctx.font = '500 9.5px "Inter", -apple-system, sans-serif';
        ctx.fillText(pitchToName(n.sound_pitch ?? n.pitch), cx, drawY + barH - 25);
      }
      ctx.fillStyle = '#181a22';
      ctx.font = '700 14px "Inter", -apple-system, sans-serif';
      ctx.fillText(keyLbl, cx, drawY + barH * 0.5 + 2);
    } else if (barH >= 20) {
      const samePhrase = n.time - prevMelTime <= PHRASE_GAP_SEC;
      const { primary, secondary, promotedErgo } =
        layout === 'cluster'
          ? { primary: keyLabelForPitch(p, layout) ?? '', secondary: null, promotedErgo: false }
          : smartDisplayKeys(p, prevMelPitch, prevPromotedErgo, samePhrase, ergoOverlap);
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

  // 5. Correct-press light on the key edge, over the tiles so a waiting note can't hide it.
  //    Fixed brightness: only its 0.2 s fade changes it, never the combo.
  for (const b of beams) {
    if (b.kind === 'afterglow') continue;
    const a = HIT_LIGHT_ALPHA * b.life;
    const halo = ctx.createLinearGradient(0, hitY, 0, hitY - HIT_HALO_HEIGHT);
    halo.addColorStop(0, `rgba(244, 226, 186, ${(a * 0.28).toFixed(3)})`);
    halo.addColorStop(1, 'rgba(244, 226, 186, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(b.x, hitY - HIT_HALO_HEIGHT, b.w, HIT_HALO_HEIGHT);
    ctx.fillStyle = `rgba(248, 234, 202, ${a.toFixed(3)})`;
    ctx.fillRect(b.x + 1, hitY - 2, Math.max(2, b.w - 2), 2);
  }

  // 6. Soft top obsidian fade-in
  const topFade = ctx.createLinearGradient(0, 0, 0, 72);
  topFade.addColorStop(0, 'rgba(8, 9, 12, 0.94)');
  topFade.addColorStop(1, 'rgba(8, 9, 12, 0)');
  ctx.fillStyle = topFade;
  ctx.fillRect(0, 0, w, 72);

  // 7. Whisper-subtle champagne hairline right above the felt strip
  const lineGrad = ctx.createLinearGradient(pad, 0, w - pad, 0);
  lineGrad.addColorStop(0, 'rgba(214,169,87,0)');
  lineGrad.addColorStop(0.5, 'rgba(214,169,87,0.42)');
  lineGrad.addColorStop(1, 'rgba(214,169,87,0)');
  ctx.fillStyle = lineGrad;
  ctx.fillRect(pad, hitY - 1, w - pad * 2, 1);
}

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
