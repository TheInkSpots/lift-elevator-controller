import React, { useEffect, useRef, useState } from 'react';
import { Video, Square, StickyNote } from 'lucide-react';
import { CarSnapshot, LevelSpec, PlayMode, PolicyConfig, SimSnapshot } from '../types/game';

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
  notes: string;
  onChangeNotes: (val: string) => void;
}

export const ShaftCanvas: React.FC<ShaftCanvasProps> = ({
  level,
  snapshot,
  mode,
  policy,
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

  // Keep selectedCarId valid when switching levels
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
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = container.getBoundingClientRect();
    const width = Math.max(280, Math.floor(rect.width));
    const height = Math.max(300, Math.floor(rect.height));

    if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = '#090d12';
    ctx.fillRect(0, 0, width, height);

    const floors = level.floors;
    const numCars = level.shafts.length;

    const topPad = 32;
    const bottomPad = 14;
    const floorLabelW = 42;
    const queueAreaW = Math.min(132, Math.max(76, Math.floor(width * 0.25)));
    const shaftsLeft = floorLabelW + queueAreaW + 8;
    const shaftsRight = width - 12;
    const shaftsTotalW = Math.max(80, shaftsRight - shaftsLeft);
    const shaftGap = numCars > 6 ? 4 : 8;
    const shaftW = Math.max(18, (shaftsTotalW - shaftGap * (numCars - 1)) / numCars);

    const usableH = height - topPad - bottomPad;
    const floorH = usableH / floors;

    const floorToY = (floorNum: number) => {
      // Floor 1 is at bottom, Floor N at top
      return topPad + (floors - floorNum) * floorH;
    };

    // Subtle CAD grid background
    ctx.strokeStyle = '#151e28';
    ctx.lineWidth = 1;
    for (let f = 1; f <= floors; f++) {
      const y = floorToY(f);
      const isSky = level.skyLobbyFloor === f;
      const isVip = level.sla.vipFloor === f;
      const isLobby = f === 1;

      if (isSky) {
        ctx.fillStyle = 'rgba(60, 198, 232, 0.08)';
        ctx.fillRect(0, y, width, floorH);
      } else if (isVip) {
        ctx.fillStyle = 'rgba(255, 176, 0, 0.09)';
        ctx.fillRect(0, y, width, floorH);
      } else if (isLobby) {
        ctx.fillStyle = 'rgba(56, 217, 124, 0.06)';
        ctx.fillRect(0, y, width, floorH);
      }

      ctx.beginPath();
      ctx.moveTo(0, y + floorH);
      ctx.lineTo(width, y + floorH);
      ctx.stroke();

      // Floor labels (thin out for 40-60 floor buildings so text never overlaps)
      const labelStep = floors > 40 ? 5 : floors > 24 ? 2 : 1;
      const showLabel =
        f === 1 || f === floors || isSky || isVip || f % labelStep === 0;
      if (showLabel) {
        ctx.font = `600 ${floorH < 12 ? 9 : 10}px "IBM Plex Mono", monospace`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isVip ? '#ffb000' : isSky ? '#3cc6e8' : isLobby ? '#38d97c' : '#6c7e93';
        const tag = isVip ? `V${f}` : isSky ? `S${f}` : `F${f}`;
        ctx.fillText(tag, floorLabelW - 6, y + floorH / 2);
      }
    }

    // Draw Waiting Passenger Queues & Hall Call LEDs
    if (snapshot) {
      const slaMax = level.sla.maxWaitSec;
      const nowPulse = Math.floor(Date.now() / 350) % 2 === 0;

      for (const fl of snapshot.floors) {
        const y = floorToY(fl.floor);
        const cy = y + floorH / 2;

        // Hall call Up/Down LED arrows
        const ledX = floorLabelW + 2;
        if (fl.upActive || fl.downActive) {
          ctx.font = `700 ${Math.max(8, Math.min(10, floorH * 0.75))}px "IBM Plex Mono", monospace`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          if (fl.upActive) {
            ctx.fillStyle = fl.upWaitSec > slaMax * 0.7 ? '#ff4757' : '#38d97c';
            ctx.fillText('▲', ledX, cy - (fl.downActive ? Math.min(3.5, floorH * 0.2) : 0));
          }
          if (fl.downActive) {
            ctx.fillStyle = fl.downWaitSec > slaMax * 0.7 ? '#ff4757' : '#ffb000';
            ctx.fillText('▼', ledX + (fl.upActive && floorH < 13 ? 8 : 0), cy + (fl.upActive && floorH >= 13 ? 3.5 : 0));
          }
        }

        // Draw individual waiting passengers as patience-colored pips
        if (fl.waiting.length > 0) {
          const paxStartX = floorLabelW + 18;
          const availW = queueAreaW - 22;
          const pipW = Math.max(3, Math.min(6, Math.floor(availW / Math.max(8, fl.waiting.length)) - 1));
          const pipH = Math.max(4, Math.min(floorH - 3, 12));
          const maxDraw = Math.floor(availW / (pipW + 1.5));

          for (let i = 0; i < Math.min(fl.waiting.length, maxDraw); i++) {
            const p = fl.waiting[i];
            const limit = p.isVip && level.sla.vipMaxWaitSec ? level.sla.vipMaxWaitSec : slaMax;
            const ratio = p.waitSec / Math.max(1, limit);
            let color = '#38d97c';
            if (ratio > 0.72) {
              color = nowPulse ? '#ff4757' : '#ff8a96';
            } else if (ratio > 0.38) {
              color = '#ffb000';
            }
            if (p.isVip) {
              color = ratio > 0.65 ? '#ff4757' : '#ffe066';
            }

            const px = paxStartX + i * (pipW + 1.5);
            const py = cy - pipH / 2;
            ctx.fillStyle = color;
            ctx.fillRect(px, py, pipW, pipH);
          }

          if (fl.waiting.length > maxDraw) {
            ctx.fillStyle = '#ff4757';
            ctx.font = '700 9px "IBM Plex Mono", monospace';
            ctx.textAlign = 'right';
            ctx.fillText(`+${fl.waiting.length - maxDraw}`, floorLabelW + queueAreaW - 2, cy);
          }
        }
      }
    }

    // Draw Elevator Shafts
    for (let i = 0; i < numCars; i++) {
      const spec = level.shafts[i];
      const car: CarSnapshot | undefined = snapshot?.cars[i];
      const sx = shaftsLeft + i * (shaftW + shaftGap);
      const color = CAR_COLORS[i % CAR_COLORS.length];
      const isSelected = i === selectedCarId;

      // Shaft header
      ctx.font = '700 10px "Share Tech Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isSelected ? '#ffffff' : color;
      ctx.fillText(spec.name, sx + shaftW / 2, 13);

      // Selected indicator bar
      if (isSelected) {
        ctx.fillStyle = color;
        ctx.fillRect(sx, 22, shaftW, 2);
      }

      // Shaft well background
      ctx.fillStyle = '#0d131a';
      ctx.fillRect(sx, topPad, shaftW, usableH);
      ctx.strokeStyle = isSelected ? color : '#22303e';
      ctx.lineWidth = isSelected ? 1.5 : 1;
      ctx.strokeRect(sx, topPad, shaftW, usableH);

      // Highlight unserved floors with dark diagonal hatch / blackout
      const servedSet = new Set(spec.servedFloors);
      for (let f = 1; f <= floors; f++) {
        if (!servedSet.has(f)) {
          const fy = floorToY(f);
          ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
          ctx.fillRect(sx + 1, fy, shaftW - 2, floorH);
        }
      }

      // Draw Mode 1 Zone Split bracket overlay
      if (mode === 'layman') {
        const z = policy.zones.find((item) => item.carId === spec.id);
        if (z && (z.minFloor > 1 || z.maxFloor < floors)) {
          const yTop = floorToY(z.maxFloor);
          const yBot = floorToY(z.minFloor) + floorH;
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.globalAlpha = 0.55;
          ctx.beginPath();
          ctx.moveTo(sx + 3, yTop);
          ctx.lineTo(sx, yTop);
          ctx.lineTo(sx, yBot);
          ctx.lineTo(sx + 3, yBot);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }

      // Center guide rail & hoist cable
      const cx = sx + shaftW / 2;
      ctx.strokeStyle = '#1b2633';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, topPad);
      ctx.lineTo(cx, topPad + usableH);
      ctx.stroke();

      if (car) {
        const carY = topPad + (floors - car.floorFloat) * floorH;
        const carH = Math.max(8, Math.min(floorH - 1, 26));
        const drawY = carY + (floorH - carH) / 2;

        // Hoist rope from motor room down to car roof
        ctx.strokeStyle = '#475b70';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx, topPad);
        ctx.lineTo(cx, drawY);
        ctx.stroke();

        // Counterweight block moving opposite the car along right wall!
        const normPos = (car.floorFloat - 1) / Math.max(1, floors - 1);
        const cwY = topPad + normPos * (usableH - 8);
        ctx.fillStyle = '#334457';
        ctx.fillRect(sx + shaftW - 4, cwY, 3, 8);

        // Stop queue target pips inside shaft
        for (const stopF of car.stopQueue) {
          const sy = floorToY(stopF) + floorH / 2;
          ctx.fillStyle = color;
          ctx.globalAlpha = 0.7;
          ctx.fillRect(sx + 2, sy - 1.5, 4, 3);
          ctx.globalAlpha = 1;
        }

        // Elevator Car Body
        const padX = 3;
        const carW = Math.max(10, shaftW - padX * 2);
        const carX = sx + padX;

        const isAlert =
          car.status === 'CODE_BLUE' ||
          car.status === 'MAINTENANCE' ||
          car.status === 'POWER_THROTTLED';

        ctx.fillStyle =
          car.status === 'CODE_BLUE'
            ? '#33121a'
            : car.status === 'MAINTENANCE'
              ? '#242014'
              : '#192430';
        ctx.fillRect(carX, drawY, carW, carH);

        // Weight fill bar along left edge of car
        const loadRatio = Math.min(1, car.loadKg / Math.max(1, car.maxLoadKg));
        const fillH = Math.round(carH * loadRatio);
        ctx.fillStyle =
          loadRatio > 0.9 ? '#ff4757' : loadRatio > 0.65 ? '#ffb000' : '#38d97c';
        ctx.fillRect(carX + 1, drawY + carH - fillH, Math.max(3, carW * 0.2), fillH);

        // Animated door slit in center
        if (car.doorProgress > 0.02) {
          const openW = (carW - 6) * car.doorProgress;
          ctx.fillStyle = '#ffe9a8';
          ctx.fillRect(cx - openW / 2, drawY + 1, openW, carH - 2);
        }

        // Car outline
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

        // Passenger count & direction chevron inside car (if tall enough)
        if (carH >= 11 && carW >= 18) {
          ctx.font = `700 ${carH < 14 ? 8 : 9}px "IBM Plex Mono", monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = car.doorProgress > 0.5 ? '#0b1016' : '#ffffff';
          const dirSym = car.direction === 'UP' ? '▲' : car.direction === 'DOWN' ? '▼' : '·';
          ctx.fillText(
            carW > 28 ? `${dirSym}${car.passengerCount}` : `${car.passengerCount}`,
            cx + 1,
            drawY + carH / 2 + 0.5
          );
        }

        // Inline Zachtronics-style Fault / Status Callout Badge on Shaft
        if (isAlert) {
          const badgeY = Math.max(topPad + 8, drawY - 12);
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

    // Active special event or SLA Breach banner overlaid at top of shaft viewport
    if (snapshot?.metrics.slaViolated) {
      ctx.fillStyle = 'rgba(255, 71, 87, 0.92)';
      ctx.fillRect(8, topPad + 4, width - 16, 20);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`! SLA VIOLATION: ${snapshot.metrics.slaViolationReason}`, width / 2, topPad + 14);
    } else if (snapshot?.activeEventBanner) {
      ctx.fillStyle = 'rgba(255, 176, 0, 0.92)';
      ctx.fillRect(8, topPad + 4, width - 16, 20);
      ctx.fillStyle = '#0d1116';
      ctx.font = '700 10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`EVENT: ${snapshot.activeEventBanner}`, width / 2, topPad + 14);
    }

    ctx.restore();
  }, [level, snapshot, mode, policy, selectedCarId]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const width = rect.width;
    const floorLabelW = 42;
    const queueAreaW = Math.min(132, Math.max(76, Math.floor(width * 0.25)));
    const shaftsLeft = floorLabelW + queueAreaW + 8;
    const shaftsRight = width - 12;
    const numCars = level.shafts.length;
    const shaftGap = numCars > 6 ? 4 : 8;
    const shaftW = Math.max(18, (shaftsRight - shaftsLeft - shaftGap * (numCars - 1)) / numCars);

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

        {/* Diegetic Sticky Design Annotation (SHENZHEN I/O style) */}
        {showNotes && (
          <div
            style={{
              position: 'absolute',
              top: 10,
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

      {/* Live Car State Inspector Strip (click any shaft to inspect) */}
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
