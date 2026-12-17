import React, { useEffect, useRef } from 'react';
import { LevelSpec, SimSnapshot } from '../types/game';
import { CAR_COLORS } from './ShaftCanvas';

interface SpaceTimeChartProps {
  level: LevelSpec;
  snapshot: SimSnapshot | null;
}

/**
 * Authentic Vertical Transportation Engineering Space-Time Diagram:
 * Floor on Y-axis, Time (seconds) on X-axis, each car's trajectory as a colored line.
 * Empty deadhead trips are drawn dashed/dimmed so inefficiencies pop out immediately!
 */
export const SpaceTimeChart: React.FC<SpaceTimeChartProps> = ({ level, snapshot }) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = wrap.getBoundingClientRect();
    const width = Math.max(320, Math.floor(rect.width));
    const height = Math.max(240, Math.floor(rect.height));

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#080c11';
    ctx.fillRect(0, 0, width, height);

    const padL = 44;
    const padR = 16;
    const padT = 18;
    const padB = 34;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const history = snapshot?.spaceTimeHistory ?? [];
    const maxT = Math.max(120, snapshot?.metrics.elapsedSec ?? 0, level.durationSec * 0.25);
    const minT = Math.max(0, maxT - 360); // Sliding 6-minute high-res engineering window
    const spanT = Math.max(60, maxT - minT);

    const xOfT = (t: number) => padL + ((t - minT) / spanT) * plotW;
    const yOfFloor = (f: number) =>
      padT + ((level.floors - f) / Math.max(1, level.floors - 1)) * plotH;

    // Grid lines: floors
    const floorStep = level.floors > 40 ? 10 : level.floors > 20 ? 5 : level.floors > 10 ? 2 : 1;
    ctx.strokeStyle = '#18222d';
    ctx.lineWidth = 1;
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#6f8296';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (let f = 1; f <= level.floors; f++) {
      if (f === 1 || f === level.floors || f % floorStep === 0 || f === level.skyLobbyFloor) {
        const y = yOfFloor(f);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
        ctx.fillStyle = f === level.skyLobbyFloor ? '#3cc6e8' : '#6f8296';
        ctx.fillText(`F${f}`, padL - 6, y);
      }
    }

    // Grid lines: time ticks every 30s or 60s
    const timeStep = spanT > 240 ? 60 : 30;
    const firstTick = Math.ceil(minT / timeStep) * timeStep;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let t = firstTick; t <= maxT; t += timeStep) {
      const x = xOfT(t);
      ctx.strokeStyle = '#18222d';
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
      ctx.fillStyle = '#6f8296';
      ctx.fillText(`+${t}s`, x, padT + plotH + 6);
    }

    // Plot axes border
    ctx.strokeStyle = '#324254';
    ctx.strokeRect(padL, padT, plotW, plotH);

    // Draw each car's trajectory
    const visible = history.filter((s) => s.t >= minT - 4);
    if (visible.length >= 2) {
      for (let cIdx = 0; cIdx < level.shafts.length; cIdx++) {
        const color = CAR_COLORS[cIdx % CAR_COLORS.length];

        for (let i = 1; i < visible.length; i++) {
          const prev = visible[i - 1];
          const curr = visible[i];
          const pCar = prev.cars[cIdx];
          const cCar = curr.cars[cIdx];
          if (!pCar || !cCar) continue;

          const x1 = xOfT(prev.t);
          const y1 = yOfFloor(pCar.floor);
          const x2 = xOfT(curr.t);
          const y2 = yOfFloor(cCar.floor);

          ctx.beginPath();
          ctx.strokeStyle = color;
          ctx.lineWidth = cCar.empty ? 1.3 : 2.2;
          ctx.globalAlpha = cCar.empty ? 0.45 : 0.95;
          ctx.setLineDash(cCar.empty ? [4, 3] : []);
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();

          // Highlight door stop dwell points
          if (cCar.doorOpen) {
            ctx.setLineDash([]);
            ctx.globalAlpha = 0.9;
            ctx.fillStyle = color;
            ctx.fillRect(x2 - 1.5, y2 - 1.5, 3, 3);
          }
        }
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = '#5f7285';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '12px "Share Tech Mono", monospace';
      ctx.fillText('PRESS PLAY OR STEP TO RECORD CAR TRAJECTORIES', padL + plotW / 2, padT + plotH / 2);
    }

    // SLA Violation vertical marker
    if (snapshot?.metrics.slaViolationSec !== null && snapshot?.metrics.slaViolationSec !== undefined) {
      const vt = snapshot.metrics.slaViolationSec;
      if (vt >= minT && vt <= maxT) {
        const vx = xOfT(vt);
        ctx.strokeStyle = '#ff4757';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(vx, padT);
        ctx.lineTo(vx, padT + plotH);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#ff4757';
        ctx.font = '700 9px "IBM Plex Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`SLA BREACH @${vt}s`, vx + 4, padT + 10);
      }
    }

    ctx.restore();
  }, [level, snapshot]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: 10, gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>
          <strong style={{ color: 'var(--amber)' }}>SPACE-TIME TRAJECTORY CHART</strong> — Solid line = loaded trip · Dashed = empty deadhead · Watch for parallel convoys (bunching)!
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {level.shafts.map((s, idx) => (
            <span key={s.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10 }}>
              <span
                style={{
                  width: 10,
                  height: 3,
                  background: CAR_COLORS[idx % CAR_COLORS.length],
                  display: 'inline-block',
                }}
              />
              {s.name}
            </span>
          ))}
        </div>
      </div>

      <div
        ref={wrapRef}
        style={{ flex: 1, minHeight: 0, border: '1px solid var(--border-mid)', background: '#080c11' }}
      >
        <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
      </div>
    </div>
  );
};
