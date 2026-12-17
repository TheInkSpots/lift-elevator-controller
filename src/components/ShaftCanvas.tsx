import React, { useEffect, useRef, useState } from 'react';
import { Video, Square, StickyNote } from 'lucide-react';
import { CarSnapshot, LevelSpec, PlayMode, PolicyConfig, SimSnapshot } from '../types/game';
import type { PlaySpeed } from './TopBar';

export const CAR_COLORS = [
  '#ffb000', // Amber
  '#3cc6e8', // Cyan
  '#38d97c', // Phosphor Green
  '#ff6b81', // Coral Red
  '#c792ea', // Violet
  '#f7d794', // Sand
  '#70a1ff', // Sky
  '#ff7f50', // Orange
  '#2ed573', // Mint
  '#eccc68', // Gold
];

interface ShaftCanvasProps {
  level: LevelSpec;
  snapshot: SimSnapshot | null;
  mode: PlayMode;
  policy: PolicyConfig;
  speed: PlaySpeed;
  notes: string;
  onChangeNotes: (val: string) => void;
}

function formatClock(totalSec: number): string {
  const s = Math.floor(totalSec) % 86400;
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

/** Draws a crisp, readable human silhouette (or cargo crate in freight mode) standing on floorY */
function drawPerson(
  ctx: CanvasRenderingContext2D,
  x: number,
  floorBottomY: number,
  height: number,
  color: string,
  opts: { isVip?: boolean; isCargo?: boolean; pressingButton?: boolean }
) {
  if (opts.isCargo) {
    const w = Math.max(5, height * 0.72);
    const h = Math.max(5, height * 0.65);
    ctx.fillStyle = color;
    ctx.fillRect(x - w / 2, floorBottomY - h - 1, w, h);
    ctx.strokeStyle = '#090d12';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(x - w / 2, floorBottomY - h - 1, w, h);
    return;
  }

  const h = Math.max(6, Math.min(18, height));
  const headR = Math.max(1.4, h * 0.17);
  const headY = floorBottomY - h + headR + 1;
  const shoulderY = headY + headR + 0.8;
  const hipY = floorBottomY - h * 0.34;

  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';

  // Head
  ctx.beginPath();
  ctx.arc(x, headY, headR, 0, Math.PI * 2);
  ctx.fill();

  // VIP crown glint
  if (opts.isVip && h >= 9) {
    ctx.fillStyle = '#ffe66d';
    ctx.fillRect(x - headR, headY - headR - 2, headR * 2, 1.5);
    ctx.fillStyle = color;
  }

  // Torso
  const torsoW = Math.max(2.2, h * 0.28);
  ctx.fillRect(x - torsoW / 2, shoulderY, torsoW, Math.max(2, hipY - shoulderY));

  // Legs
  ctx.lineWidth = Math.max(1, h * 0.11);
  ctx.beginPath();
  ctx.moveTo(x - torsoW * 0.25, hipY);
  ctx.lineTo(x - torsoW * 0.32, floorBottomY - 1);
  ctx.moveTo(x + torsoW * 0.25, hipY);
  ctx.lineTo(x + torsoW * 0.32, floorBottomY - 1);
  ctx.stroke();

  // Reaching arm when pressing the hall call button!
  if (opts.pressingButton && h >= 8) {
    ctx.lineWidth = Math.max(1, h * 0.1);
    ctx.beginPath();
    ctx.moveTo(x + torsoW * 0.4, shoulderY + 1);
    ctx.lineTo(x + torsoW * 1.45, shoulderY - 0.5);
    ctx.stroke();
  }
}

export const ShaftCanvas: React.FC<ShaftCanvasProps> = ({
  level,
  snapshot,
  mode,
  policy,
  speed,
  notes,
  onChangeNotes,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [selectedCarId, setSelectedCarId] = useState<number>(0);
  const [showNotes, setShowNotes] = useState(false);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // Mutable ref holding latest props so 60fps animation loop stays buttery without restarting
  const stateRef = useRef({ level, snapshot, mode, policy, speed, selectedCarId });
  stateRef.current = { level, snapshot, mode, policy, speed, selectedCarId };

  // Wheel rotation angle per car for realistic spinning traction sheaves
  const sheaveAnglesRef = useRef<number[]>([]);

  useEffect(() => {
    if (selectedCarId >= level.shafts.length) {
      setSelectedCarId(0);
    }
  }, [level.id, level.shafts.length, selectedCarId]);

  const toggleRecording = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }

    try {
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const mr = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `shaft90-${level.id}-replay.webm`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      };
      mr.start();
      recorderRef.current = mr;
      setRecording(true);
    } catch {
      setRecording(false);
    }
  };

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) {
        rafId = requestAnimationFrame(render);
        return;
      }

      const {
        level: curLevel,
        snapshot: curSnap,
        mode: curMode,
        policy: curPolicy,
        speed: curSpeed,
        selectedCarId: curSelCar,
      } = stateRef.current;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = container.getBoundingClientRect();
      const width = Math.max(300, Math.floor(rect.width));
      const height = Math.max(320, Math.floor(rect.height));

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        rafId = requestAnimationFrame(render);
        return;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. Deep architectural cutaway backdrop
      ctx.fillStyle = '#080c11';
      ctx.fillRect(0, 0, width, height);

      const floors = curLevel.floors;
      const numCars = curLevel.shafts.length;

      const clockBarH = 38;
      const machineRoomH = 26;
      const topPad = clockBarH + machineRoomH + 6;
      const bottomPad = 14;
      const floorLabelW = 38;
      const buttonPanelW = 24;
      const queueAreaW = Math.min(136, Math.max(82, Math.floor(width * 0.25)));
      const shaftsLeft = floorLabelW + queueAreaW + buttonPanelW + 8;
      const shaftsRight = width - 10;
      const shaftsTotalW = Math.max(90, shaftsRight - shaftsLeft);
      const shaftGap = numCars > 6 ? 4 : 8;
      const shaftW = Math.max(20, (shaftsTotalW - shaftGap * (numCars - 1)) / numCars);

      const usableH = Math.max(120, height - topPad - bottomPad);
      const floorH = usableH / floors;

      const floorToY = (floorNum: number) => topPad + (floors - floorNum) * floorH;

      // 2. DIEGETIC MASTER BUILDING CLOCK HEADER
      ctx.fillStyle = '#0d141c';
      ctx.fillRect(0, 0, width, clockBarH);
      ctx.strokeStyle = '#243242';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, clockBarH);
      ctx.lineTo(width, clockBarH);
      ctx.stroke();

      const elapsed = curSnap?.metrics.elapsedSec ?? 0;
      const clockSec = curSnap?.metrics.clockSec ?? curLevel.startClockSec;
      const shiftPct = Math.min(1, elapsed / Math.max(1, curLevel.durationSec));
      const phaseLabel =
        shiftPct < 0.33 ? 'MORNING' : shiftPct < 0.66 ? 'MIDDAY' : 'EVENING';

      // Recessed LED clock bezel
      ctx.fillStyle = '#05080c';
      ctx.fillRect(8, 5, 118, 28);
      ctx.strokeStyle = '#3c4e63';
      ctx.strokeRect(8, 5, 118, 28);

      // Phosphor-amber glowing digital clock
      ctx.font = '700 18px "Share Tech Mono", "IBM Plex Mono", monospace';
      ctx.fillStyle = '#ffb000';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(255, 176, 0, 0.45)';
      ctx.shadowBlur = 6;
      ctx.fillText(formatClock(clockSec), 67, 19);
      ctx.shadowBlur = 0;

      // Shift phase + Elapsed T+ timer + Speed pill
      ctx.textAlign = 'left';
      ctx.font = '700 10px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#3cc6e8';
      ctx.fillText(`PHASE: ${phaseLabel}`, 136, 13);

      ctx.font = '500 10px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#8b9eb3';
      ctx.fillText(`T+${elapsed}s / ${curLevel.durationSec}s`, 136, 26);

      // Progress bar inside clock bar
      const barX = Math.min(width - 90, 255);
      const barW = Math.max(40, width - barX - 66);
      if (barW > 36) {
        ctx.fillStyle = '#141d28';
        ctx.fillRect(barX, 15, barW, 8);
        ctx.fillStyle = curSnap?.metrics.slaViolated ? '#ff4757' : '#ffb000';
        ctx.fillRect(barX, 15, Math.round(barW * shiftPct), 8);
        ctx.strokeStyle = '#2d3d4f';
        ctx.strokeRect(barX, 15, barW, 8);
      }

      // Live Speed LED badge
      const speedText = curSpeed === 0 ? 'PAUSED' : `${curSpeed}×`;
      ctx.fillStyle = curSpeed === 0 ? '#1b2430' : 'rgba(56, 217, 124, 0.18)';
      ctx.fillRect(width - 58, 9, 50, 20);
      ctx.strokeStyle = curSpeed === 0 ? '#3a4a5e' : '#38d97c';
      ctx.strokeRect(width - 58, 9, 50, 20);
      ctx.fillStyle = curSpeed === 0 ? '#7b8c9f' : '#38d97c';
      ctx.font = '700 10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(speedText, width - 33, 19.5);

      // 3. MACHINE ROOM PENTHOUSE STRIP
      ctx.fillStyle = '#0e151d';
      ctx.fillRect(shaftsLeft - 4, clockBarH + 1, shaftsTotalW + 8, machineRoomH + 3);
      ctx.strokeStyle = '#223142';
      ctx.strokeRect(shaftsLeft - 4, clockBarH + 1, shaftsTotalW + 8, machineRoomH + 3);

      // 4. BUILDING FLOORS, LOBBIES, PEOPLE & HALL CALL BUTTONS
      for (let f = 1; f <= floors; f++) {
        const y = floorToY(f);
        const floorBottom = y + floorH;
        const isSky = curLevel.skyLobbyFloor === f;
        const isVip = curLevel.sla.vipFloor === f;
        const isLobby = f === 1;

        // Subtle alternating floor tint for architectural depth
        if (isSky) {
          ctx.fillStyle = 'rgba(60, 198, 232, 0.10)';
          ctx.fillRect(0, y, shaftsLeft - 4, floorH);
        } else if (isVip) {
          ctx.fillStyle = 'rgba(255, 176, 0, 0.10)';
          ctx.fillRect(0, y, shaftsLeft - 4, floorH);
        } else if (isLobby) {
          ctx.fillStyle = 'rgba(56, 217, 124, 0.08)';
          ctx.fillRect(0, y, shaftsLeft - 4, floorH);
        } else if (f % 2 === 0) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.015)';
          ctx.fillRect(0, y, shaftsLeft - 4, floorH);
        }

        // Concrete floor slab line
        ctx.strokeStyle = isLobby || isSky || isVip ? '#34495e' : '#1b2633';
        ctx.lineWidth = isLobby ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(0, floorBottom);
        ctx.lineTo(width, floorBottom);
        ctx.stroke();

        // Floor number label
        const labelStep = floors > 40 ? 5 : floors > 24 ? 2 : 1;
        if (f === 1 || f === floors || isSky || isVip || f % labelStep === 0) {
          ctx.font = `700 ${floorH < 12 ? 8 : 10}px "IBM Plex Mono", monospace`;
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = isVip ? '#ffb000' : isSky ? '#3cc6e8' : isLobby ? '#38d97c' : '#6c7e93';
          const tag = isVip ? `V${f}` : isSky ? `S${f}` : `F${f}`;
          ctx.fillText(tag, floorLabelW - 5, y + floorH / 2);
        }
      }

      // Draw Waiting People + Hall Call Push-Button Panels + Live Button-Press Ripples
      if (curSnap) {
        const slaMax = curLevel.sla.maxWaitSec;
        const pulse = 0.55 + 0.45 * Math.sin(now * 0.009);

        for (const fl of curSnap.floors) {
          const y = floorToY(fl.floor);
          const floorBottom = y + floorH;
          const cy = y + floorH / 2;

          // Physical Hall Call Button Plate mounted right beside the shafts
          const btnX = floorLabelW + queueAreaW + 2;
          const btnCenterX = btnX + buttonPanelW / 2;
          const plateH = Math.min(floorH - 2, 18);

          if (plateH >= 6) {
            ctx.fillStyle = '#141d27';
            ctx.fillRect(btnX + 3, cy - plateH / 2, buttonPanelW - 6, plateH);
            ctx.strokeStyle = '#2c3b4d';
            ctx.lineWidth = 0.8;
            ctx.strokeRect(btnX + 3, cy - plateH / 2, buttonPanelW - 6, plateH);
          }

          // Check if someone JUST pressed the button on this floor (waitSec <= 3s)
          const freshPress = fl.waiting.find((p) => p.waitSec <= 3.0);

          // Illuminated UP / DOWN call buttons
          const btnFont = Math.max(7, Math.min(9, floorH * 0.65));
          ctx.font = `700 ${btnFont}px "IBM Plex Mono", monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';

          const upY = cy - (plateH >= 12 ? 4 : 0);
          const downY = cy + (plateH >= 12 ? 4 : 0);

          if (fl.upActive) {
            const urgentUp = fl.upWaitSec > slaMax * 0.7;
            ctx.fillStyle = urgentUp ? `rgba(255, 71, 87, ${pulse})` : '#38d97c';
            ctx.shadowColor = urgentUp ? '#ff4757' : '#38d97c';
            ctx.shadowBlur = 5;
            ctx.fillText('▲', btnCenterX, plateH >= 12 ? upY : cy);
            ctx.shadowBlur = 0;
          }
          if (fl.downActive) {
            const urgentDn = fl.downWaitSec > slaMax * 0.7;
            ctx.fillStyle = urgentDn ? `rgba(255, 71, 87, ${pulse})` : '#ffb000';
            ctx.shadowColor = urgentDn ? '#ff4757' : '#ffb000';
            ctx.shadowBlur = 5;
            ctx.fillText('▼', btnCenterX + (plateH < 12 && fl.upActive ? 7 : 0), plateH >= 12 ? downY : cy);
            ctx.shadowBlur = 0;
          }

          // Expanding button-press ripple & micro-callout when a passenger presses the button!
          if (freshPress) {
            const phase = ((now * 0.0022) % 1);
            const rippleR = 3 + phase * 11;
            const pressColor = freshPress.direction === 'UP' ? '#38d97c' : '#ffb000';
            ctx.strokeStyle = pressColor;
            ctx.globalAlpha = 1 - phase;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(
              btnCenterX,
              freshPress.direction === 'UP' ? upY : downY,
              rippleR,
              0,
              Math.PI * 2
            );
            ctx.stroke();
            ctx.globalAlpha = 1;

            // Crisp floating callout tag when floor height allows
            if (floorH >= 13) {
              const tagText = curLevel.dcsEnabled
                ? `DCS→F${freshPress.targetFloor}`
                : `${freshPress.direction === 'UP' ? '▲' : '▼'} PRESS`;
              ctx.font = '700 8px "IBM Plex Mono", monospace';
              ctx.fillStyle = pressColor;
              ctx.textAlign = 'right';
              ctx.fillText(tagText, btnX - 2, y + 6);
            }
          }

          // Draw Waiting People (human silhouettes queued from right-to-left facing the button!)
          if (fl.waiting.length > 0) {
            const personH = Math.max(7, Math.min(floorH - 3, 17));
            const spacing = Math.max(6, Math.min(11, personH * 0.65));
            const rightEdge = btnX - 6;
            const leftEdge = floorLabelW + 4;
            const maxVisible = Math.max(1, Math.floor((rightEdge - leftEdge) / spacing));

            for (let i = 0; i < Math.min(fl.waiting.length, maxVisible); i++) {
              const p = fl.waiting[i];
              const limit = p.isVip && curLevel.sla.vipMaxWaitSec ? curLevel.sla.vipMaxWaitSec : slaMax;
              const ratio = p.waitSec / Math.max(1, limit);
              let pColor = '#4ce58c';
              if (ratio > 0.72) pColor = pulse > 0.6 ? '#ff4757' : '#ff8a96';
              else if (ratio > 0.38) pColor = '#ffb000';
              if (p.isVip) pColor = ratio > 0.65 ? '#ff4757' : '#ffe66d';

              const px = rightEdge - i * spacing;
              drawPerson(ctx, px, floorBottom, personH, pColor, {
                isVip: p.isVip,
                isCargo: Boolean(curLevel.cargoMode),
                pressingButton: i === 0 && p.waitSec <= 3.0,
              });
            }

            // Overflow counter & oldest wait-time readout
            if (fl.waiting.length > maxVisible) {
              ctx.fillStyle = '#ff4757';
              ctx.font = '700 9px "IBM Plex Mono", monospace';
              ctx.textAlign = 'left';
              ctx.fillText(`+${fl.waiting.length - maxVisible}`, floorLabelW + 2, cy);
            } else if (floorH >= 15 && fl.maxWaitSec >= 8) {
              ctx.fillStyle = fl.maxWaitSec > slaMax * 0.7 ? '#ff4757' : '#7b8c9f';
              ctx.font = '600 8px "IBM Plex Mono", monospace';
              ctx.textAlign = 'left';
              ctx.fillText(`${Math.round(fl.maxWaitSec)}s`, floorLabelW + 3, cy);
            }
          }
        }
      }

      // 5. ELEVATOR SHAFTS, TRACTION SHEAVES, COUNTERWEIGHTS & ADVANCED CARS
      while (sheaveAnglesRef.current.length < numCars) {
        sheaveAnglesRef.current.push(0);
      }

      for (let i = 0; i < numCars; i++) {
        const spec = curLevel.shafts[i];
        const car: CarSnapshot | undefined = curSnap?.cars[i];
        const sx = shaftsLeft + i * (shaftW + shaftGap);
        const cx = sx + shaftW / 2;
        const color = CAR_COLORS[i % CAR_COLORS.length];
        const isSelected = i === curSelCar;

        // Spin traction sheave proportionally to real car velocity
        if (car && curSpeed > 0) {
          sheaveAnglesRef.current[i] += car.velocityMps * dt * 2.2;
        }
        const wheelAngle = sheaveAnglesRef.current[i];

        // Machine Room Traction Sheave Wheel
        const wheelY = clockBarH + 14;
        const wheelR = Math.min(8, shaftW * 0.28);
        ctx.strokeStyle = isSelected ? '#ffffff' : color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, wheelY, wheelR, 0, Math.PI * 2);
        ctx.stroke();

        // Rotating spokes on traction sheave
        ctx.strokeStyle = '#6c8299';
        ctx.lineWidth = 1;
        for (let sp = 0; sp < 3; sp++) {
          const a = wheelAngle + (sp * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(cx - Math.cos(a) * wheelR, wheelY - Math.sin(a) * wheelR);
          ctx.lineTo(cx + Math.cos(a) * wheelR, wheelY + Math.sin(a) * wheelR);
          ctx.stroke();
        }

        // Shaft name label under sheave
        ctx.font = '700 9px "Share Tech Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isSelected ? '#ffffff' : color;
        ctx.fillText(spec.name, cx, topPad - 5);

        // Shaft Well
        ctx.fillStyle = '#0b1016';
        ctx.fillRect(sx, topPad, shaftW, usableH);

        // Metallic T-guide rails on left & right walls
        ctx.strokeStyle = '#1b2735';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx + 2, topPad);
        ctx.lineTo(sx + 2, topPad + usableH);
        ctx.moveTo(sx + shaftW - 2, topPad);
        ctx.lineTo(sx + shaftW - 2, topPad + usableH);
        ctx.stroke();

        ctx.strokeStyle = isSelected ? color : '#22303e';
        ctx.lineWidth = isSelected ? 1.5 : 1;
        ctx.strokeRect(sx, topPad, shaftW, usableH);

        // Unserved floors masked out
        const servedSet = new Set(spec.servedFloors);
        for (let f = 1; f <= floors; f++) {
          if (!servedSet.has(f)) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
            ctx.fillRect(sx + 1, floorToY(f), shaftW - 2, floorH);
          }
        }

        // Mode 1 Zone Split Bracket Overlay
        if (curMode === 'layman') {
          const z = curPolicy.zones.find((item) => item.carId === spec.id);
          if (z && (z.minFloor > 1 || z.maxFloor < floors)) {
            const yTop = floorToY(z.maxFloor);
            const yBot = floorToY(z.minFloor) + floorH;
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.globalAlpha = 0.6;
            ctx.beginPath();
            ctx.moveTo(sx + 4, yTop);
            ctx.lineTo(sx, yTop);
            ctx.lineTo(sx, yBot);
            ctx.lineTo(sx + 4, yBot);
            ctx.stroke();
            ctx.globalAlpha = 1;
          }
        }

        if (car) {
          const carY = topPad + (floors - car.floorFloat) * floorH;
          const carH = Math.max(11, Math.min(floorH - 1, 32));
          const drawY = carY + (floorH - carH) / 2;
          const padX = 3;
          const carW = Math.max(12, shaftW - padX * 2);
          const carX = sx + padX;

          // Counterweight Assembly (moves opposite the car!)
          const normPos = (car.floorFloat - 1) / Math.max(1, floors - 1);
          const cwH = Math.max(10, Math.min(20, carH * 0.7));
          const cwY = topPad + 4 + normPos * Math.max(1, usableH - cwH - 8);
          const cwX = sx + shaftW - 5.5;

          // Counterweight hoist cable
          ctx.strokeStyle = '#384b60';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(cx + wheelR * 0.7, wheelY);
          ctx.lineTo(cwX + 1.5, cwY);
          ctx.stroke();

          // Stacked counterweight iron plates
          ctx.fillStyle = '#3f546b';
          ctx.fillRect(cwX, cwY, 3.5, cwH);
          ctx.fillStyle = '#1b2633';
          for (let py = cwY + 3; py < cwY + cwH - 2; py += 3.5) {
            ctx.fillRect(cwX, py, 3.5, 1);
          }

          // Dual Steel Hoist Ropes from sheave to car crosshead
          ctx.strokeStyle = '#5a718a';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx - 1.5, wheelY + wheelR * 0.5);
          ctx.lineTo(cx - 1.5, drawY - 2);
          ctx.moveTo(cx + 1.5, wheelY + wheelR * 0.5);
          ctx.lineTo(cx + 1.5, drawY - 2);
          ctx.stroke();

          // Flexible Traveling Power Cable looping beneath car
          ctx.strokeStyle = '#253445';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx - 2, drawY + carH);
          ctx.quadraticCurveTo(
            sx + 5,
            Math.min(topPad + usableH - 2, drawY + carH + 22),
            sx + 3,
            topPad + usableH * 0.55
          );
          ctx.stroke();

          // Queued destination floor markers inside shaft
          for (const stopF of car.stopQueue) {
            const sy = floorToY(stopF) + floorH / 2;
            ctx.fillStyle = color;
            ctx.globalAlpha = 0.85;
            ctx.fillRect(sx + 2, sy - 1.5, 4, 3);
            ctx.globalAlpha = 1;
          }

          // Car Crosshead / Guide Shoe Assembly
          ctx.fillStyle = '#4e6378';
          ctx.fillRect(carX + 2, drawY - 2, carW - 4, 2);

          // Car Interior Warm Cabin Background (lit brighter when occupied or doors open)
          const interiorLit = car.passengerCount > 0 || car.doorProgress > 0.05;
          const grad = ctx.createLinearGradient(carX, drawY, carX, drawY + carH);
          if (car.status === 'CODE_BLUE') {
            grad.addColorStop(0, '#591623');
            grad.addColorStop(1, '#290b12');
          } else if (car.status === 'MAINTENANCE') {
            grad.addColorStop(0, '#3a3014');
            grad.addColorStop(1, '#1d180a');
          } else if (interiorLit) {
            grad.addColorStop(0, '#3e3319');
            grad.addColorStop(1, '#1e2833');
          } else {
            grad.addColorStop(0, '#18222e');
            grad.addColorStop(1, '#101821');
          }
          ctx.fillStyle = grad;
          ctx.fillRect(carX, drawY, carW, carH);

          // Overhead cabin ceiling light bar
          if (interiorLit && car.status === 'NORMAL') {
            ctx.fillStyle = 'rgba(255, 224, 130, 0.85)';
            ctx.fillRect(carX + 3, drawY + 1, carW - 6, 1.5);
          }

          // Visible Passenger Silhouettes riding INSIDE the elevator cabin!
          if (car.passengerCount > 0 && carW >= 16) {
            const insideMax = Math.min(car.passengerCount, Math.max(1, Math.floor((carW - 6) / 5)));
            const pSpan = Math.min(carW - 6, insideMax * 5.5);
            const startX = cx - pSpan / 2 + 2.5;
            const riderH = Math.max(5, Math.min(carH - 6, 12));
            for (let r = 0; r < insideMax; r++) {
              drawPerson(ctx, startX + r * (pSpan / Math.max(1, insideMax)), drawY + carH - 3, riderH, '#ffd97d', {
                isCargo: Boolean(curLevel.cargoMode),
              });
            }
          }

          // Realistic Center-Parting Brushed-Steel Sliding Doors
          const closedFrac = 1 - car.doorProgress;
          if (closedFrac > 0.04) {
            const halfDoorW = ((carW - 2) / 2) * closedFrac;
            ctx.fillStyle = 'rgba(34, 48, 63, 0.82)';
            // Left door leaf
            ctx.fillRect(carX + 1, drawY + 1, halfDoorW, carH - 4);
            // Right door leaf
            ctx.fillRect(carX + carW - 1 - halfDoorW, drawY + 1, halfDoorW, carH - 4);

            // Metallic door edge seam
            ctx.strokeStyle = 'rgba(130, 160, 190, 0.45)';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(carX + 1 + halfDoorW, drawY + 1);
            ctx.lineTo(carX + 1 + halfDoorW, drawY + carH - 3);
            ctx.moveTo(carX + carW - 1 - halfDoorW, drawY + 1);
            ctx.lineTo(carX + carW - 1 - halfDoorW, drawY + carH - 3);
            ctx.stroke();
          }

          // Bottom Weight Load Gauge Bar
          const loadRatio = Math.min(1, car.loadKg / Math.max(1, car.maxLoadKg));
          ctx.fillStyle = '#090d12';
          ctx.fillRect(carX + 1, drawY + carH - 3, carW - 2, 2.5);
          ctx.fillStyle = loadRatio > 0.9 ? '#ff4757' : loadRatio > 0.65 ? '#ffb000' : '#38d97c';
          ctx.fillRect(carX + 1, drawY + carH - 3, Math.round((carW - 2) * loadRatio), 2.5);

          // Outer Metallic Cabin Frame
          const isAlert =
            car.status === 'CODE_BLUE' ||
            car.status === 'MAINTENANCE' ||
            car.status === 'POWER_THROTTLED';
          ctx.strokeStyle =
            car.status === 'CODE_BLUE'
              ? '#ff4757'
              : car.status === 'MAINTENANCE'
                ? '#ffb000'
                : car.status === 'POWER_THROTTLED'
                  ? '#c792ea'
                  : color;
          ctx.lineWidth = isAlert ? 2 : 1.5;
          ctx.strokeRect(carX, drawY, carW, carH);

          // Direction & Passenger Count Readout on Car Front
          if (carH >= 13 && carW >= 18) {
            ctx.font = `700 ${carH < 16 ? 8 : 9}px "IBM Plex Mono", monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#ffffff';
            const dirSym = car.direction === 'UP' ? '▲' : car.direction === 'DOWN' ? '▼' : '·';
            ctx.fillText(
              carW > 26 ? `${dirSym}${car.passengerCount}` : `${car.passengerCount}`,
              cx,
              drawY + (carH - 3) / 2
            );
          }

          // Inline Fault / Status Callout Badge
          if (isAlert) {
            const badgeY = Math.max(topPad + 6, drawY - 13);
            ctx.fillStyle =
              car.status === 'CODE_BLUE'
                ? '#ff4757'
                : car.status === 'MAINTENANCE'
                  ? '#ffb000'
                  : '#a55eea';
            ctx.fillRect(sx - 2, badgeY, shaftW + 4, 11);
            ctx.fillStyle = '#090d12';
            ctx.font = '700 8px "IBM Plex Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const shortTag =
              car.status === 'CODE_BLUE'
                ? 'BLUE'
                : car.status === 'MAINTENANCE'
                  ? 'MAINT'
                  : 'PWR';
            ctx.fillText(shortTag, cx, badgeY + 5.5);
          }
        }
      }

      // 6. Active Event or SLA Breach Overlay Banner
      if (curSnap?.metrics.slaViolated) {
        ctx.fillStyle = 'rgba(255, 71, 87, 0.92)';
        ctx.fillRect(8, topPad + 4, width - 16, 20);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 10px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`! SLA VIOLATION: ${curSnap.metrics.slaViolationReason}`, width / 2, topPad + 14);
      } else if (curSnap?.activeEventBanner) {
        ctx.fillStyle = 'rgba(255, 176, 0, 0.92)';
        ctx.fillRect(8, topPad + 4, width - 16, 20);
        ctx.fillStyle = '#0d1116';
        ctx.font = '700 10px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`EVENT: ${curSnap.activeEventBanner}`, width / 2, topPad + 14);
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const width = rect.width;
    const floorLabelW = 38;
    const buttonPanelW = 24;
    const queueAreaW = Math.min(136, Math.max(82, Math.floor(width * 0.25)));
    const shaftsLeft = floorLabelW + queueAreaW + buttonPanelW + 8;
    const shaftsRight = width - 10;
    const numCars = level.shafts.length;
    const shaftGap = numCars > 6 ? 4 : 8;
    const shaftW = Math.max(20, (shaftsRight - shaftsLeft - shaftGap * (numCars - 1)) / numCars);

    for (let i = 0; i < numCars; i++) {
      const sx = shaftsLeft + i * (shaftW + shaftGap);
      if (x >= sx && x <= sx + shaftW) {
        setSelectedCarId(i);
        break;
      }
    }
  };

  const inspectedCar = snapshot?.cars[selectedCarId];

  return (
    <div className="panel" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div className="panel-header">
        <span>SHAFT CROSS-SECTION // {level.floors}F × {level.shafts.length} CARS</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className={`btn ${showNotes ? 'btn-active' : ''}`}
            style={{ padding: '2px 6px', fontSize: 10 }}
            onClick={() => setShowNotes((v) => !v)}
            title="Toggle Design Annotation Note"
          >
            <StickyNote size={11} /> NOTE
          </button>
          <button
            className={`btn ${recording ? 'btn-red' : ''}`}
            style={{ padding: '2px 6px', fontSize: 10 }}
            onClick={toggleRecording}
            title="Record looping WebM animation of the shaft simulation"
          >
            {recording ? <Square size={10} /> : <Video size={11} />}
            {recording ? 'STOP REC' : 'REC'}
          </button>
        </div>
      </div>

      {/* Main Canvas Container */}
      <div ref={containerRef} style={{ position: 'relative', flex: 1, minHeight: 0 }}>
        <canvas
          ref={canvasRef}
          onClick={handleCanvasClick}
          style={{ width: '100%', height: '100%', display: 'block', cursor: 'crosshair' }}
        />

        {/* Diegetic Sticky Design Annotation */}
        {showNotes && (
          <div
            style={{
              position: 'absolute',
              top: 46,
              right: 10,
              width: 220,
              background: '#2c2510',
              border: '1px solid var(--amber)',
              boxShadow: '0 6px 18px rgba(0,0,0,0.65)',
              padding: 8,
              zIndex: 10,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 10,
                color: 'var(--amber)',
                marginBottom: 4,
                fontWeight: 700,
              }}
            >
              <span>ENGINEER ANNOTATION</span>
              <button
                onClick={() => setShowNotes(false)}
                style={{ background: 'none', border: 0, color: 'var(--amber)', cursor: 'pointer' }}
              >
                ×
              </button>
            </div>
            <textarea
              value={notes}
              onChange={(e) => onChangeNotes(e.target.value)}
              rows={4}
              placeholder="Document zoning, dispatch heuristics, or Pareto goals..."
              style={{
                width: '100%',
                background: '#1c1709',
                color: '#ffe599',
                border: '1px solid #594716',
                fontFamily: 'var(--font-mono)',
                fontSize: 11,
                padding: 5,
                resize: 'vertical',
                outline: 'none',
              }}
            />
          </div>
        )}
      </div>

      {/* Live Car State Inspector Strip */}
      <div
        style={{
          borderTop: '1px solid var(--border-mid)',
          background: 'var(--bg-inset)',
          padding: '6px 10px',
          display: 'grid',
          gridTemplateColumns: 'auto 1fr',
          gap: 10,
          alignItems: 'center',
          fontSize: 11,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span
            style={{
              width: 8,
              height: 18,
              background: CAR_COLORS[selectedCarId % CAR_COLORS.length],
              display: 'inline-block',
            }}
          />
          <div>
            <div style={{ color: '#fff', fontWeight: 700, fontSize: 11 }}>
              {inspectedCar?.name ?? level.shafts[selectedCarId]?.name}
            </div>
            <div style={{ color: 'var(--text-dim)', fontSize: 9 }}>
              {inspectedCar?.status ?? 'READY'}
            </div>
          </div>
        </div>

        {inspectedCar ? (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: '2px 8px',
              fontSize: 10,
            }}
          >
            <div>
              <span style={{ color: 'var(--text-muted)' }}>FLR </span>
              <span style={{ color: 'var(--amber)' }}>{inspectedCar.floorFloat.toFixed(1)}</span>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>VEL </span>
              <span>{inspectedCar.velocityMps.toFixed(1)}m/s</span>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>LOAD </span>
              <span style={{ color: inspectedCar.loadKg > inspectedCar.maxLoadKg * 0.85 ? 'var(--red)' : 'var(--green)' }}>
                {inspectedCar.loadKg}/{inspectedCar.maxLoadKg}kg
              </span>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>PWR </span>
              <span>{inspectedCar.powerKw.toFixed(1)}kW</span>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>DOOR </span>
              <span>{inspectedCar.doorState}</span>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>PAX </span>
              <span>{inspectedCar.passengerCount}</span>
            </div>
            <div style={{ gridColumn: 'span 2', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Q: </span>
              <span style={{ color: 'var(--cyan)' }}>
                {inspectedCar.stopQueue.length > 0
                  ? inspectedCar.stopQueue.map((f) => `F${f}`).join('→')
                  : 'IDLE'}
              </span>
            </div>
          </div>
        ) : (
          <div style={{ color: 'var(--text-dim)', fontSize: 10 }}>Click any shaft to inspect live telemetry.</div>
        )}
      </div>
    </div>
  );
};
