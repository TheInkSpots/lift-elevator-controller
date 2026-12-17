import { LevelSpec } from '../types/game';
import { SeededRNG } from './prng';

export interface ScheduledPassenger {
  id: number;
  spawnSec: number;
  originFloor: number;
  targetFloor: number;
  finalTargetFloor: number;
  weightKg: number;
  abandonSec: number;
  isVip: boolean;
  doublePressGhost: boolean;
}

/**
 * Deterministically generates the entire passenger arrival stream for a level and seed.
 * Stress seeds (passIndex > 0) slightly perturb burst timing & mix while staying fair.
 */
export function generatePassengerSchedule(
  level: LevelSpec,
  seed: number,
  passIndex = 0
): ScheduledPassenger[] {
  const rng = new SeededRNG(seed);
  const list: ScheduledPassenger[] = [];
  let nextId = 1;

  // Stress pass introduces slight time shift (-20..+20s) and +-6% rate variance
  const shiftSec = passIndex === 0 ? 0 : rng.int(-20, 20);
  const rateScale = passIndex === 0 ? 1.0 : rng.range(0.95, 1.06);

  // Stop spawning new passengers in the final 45 seconds so shift can drain cleanly
  const spawnEndSec = Math.max(60, level.durationSec - 50);

  const pickOtherFloor = (origin: number, min = 1, max = level.floors): number => {
    for (let tries = 0; tries < 10; tries++) {
      const f = rng.int(min, max);
      if (f !== origin) return f;
    }
    return origin === min ? max : min;
  };

  const addPax = (
    spawnSec: number,
    origin: number,
    finalTarget: number,
    opts?: { isVip?: boolean; weightKg?: number; abandonSec?: number; ghost?: boolean }
  ) => {
    if (origin === finalTarget) return;
    if (spawnSec < 1 || spawnSec > spawnEndSec) return;

    // Sky-lobby multi-leg routing: if no single shaft serves both origin & finalTarget,
    // first leg goes to skyLobbyFloor!
    let legTarget = finalTarget;
    if (level.skyLobbyFloor) {
      const directShaft = level.shafts.some(
        (s) => s.servedFloors.includes(origin) && s.servedFloors.includes(finalTarget)
      );
      if (!directShaft && origin !== level.skyLobbyFloor) {
        legTarget = level.skyLobbyFloor;
      }
    }

    const weightKg =
      opts?.weightKg ??
      (level.cargoMode
        ? Math.round(rng.range(360, 445))
        : Math.round(rng.range(62, 92)));

    list.push({
      id: nextId++,
      spawnSec: Math.round(spawnSec),
      originFloor: origin,
      targetFloor: legTarget,
      finalTargetFloor: finalTarget,
      weightKg,
      abandonSec: opts?.abandonSec ?? level.defaultAbandonSec,
      isVip: opts?.isVip ?? (level.sla.vipFloor !== undefined && origin === level.sla.vipFloor),
      doublePressGhost: opts?.ghost ?? Boolean(level.adversarialDoublePress && rng.next() < 0.55),
    });
  };

  const profile = level.trafficProfile;

  // Iterate 5-second windows for clean Poisson arrivals
  const windowSec = 5;
  for (let t = 5; t <= spawnEndSec; t += windowSec) {
    const progress = t / level.durationSec; // 0..1
    const shiftedT = t + shiftSec;

    if (profile === 'clinic_steady') {
      // 1-1: ~1.8 pax/min steady Poisson
      const count = rng.poisson((1.85 / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const ts = t + rng.int(0, windowSec - 1);
        const r = rng.next();
        if (r < 0.42) addPax(ts, 1, rng.int(2, level.floors));
        else if (r < 0.84) addPax(ts, rng.int(2, level.floors), 1);
        else {
          const o = rng.int(2, level.floors);
          addPax(ts, o, pickOtherFloor(o, 2, level.floors));
        }
      }
    } else if (profile === 'hotel_checkout') {
      // 1-2: Steady inter-floor + checkout waves at t=240..420 and t=600..780
      const inWave = (shiftedT >= 220 && shiftedT <= 400) || (shiftedT >= 580 && shiftedT <= 760);
      const perMin = inWave ? 5.6 : 2.6;
      const count = rng.poisson((perMin / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const ts = t + rng.int(0, windowSec - 1);
        if (inWave && rng.next() < 0.72) {
          addPax(ts, rng.int(3, level.floors), 1);
        } else {
          const o = rng.next() < 0.35 ? 1 : rng.int(2, level.floors);
          addPax(ts, o, o === 1 ? rng.int(2, level.floors) : pickOtherFloor(o));
        }
      }
    } else if (profile === 'morning_up_peak') {
      // 1-3: Up-peak burst 85% from Floor 1
      const inPeak = shiftedT >= 150 && shiftedT <= 720;
      const perMin = inPeak ? 9.5 : 3.2;
      const count = rng.poisson((perMin / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const ts = t + rng.int(0, windowSec - 1);
        if (rng.next() < 0.85) {
          addPax(ts, 1, rng.int(2, level.floors));
        } else {
          const o = rng.int(2, level.floors);
          addPax(ts, o, rng.next() < 0.6 ? 1 : pickOtherFloor(o));
        }
      }
    } else if (profile === 'lunch_two_way') {
      // 1-4: Heavy down to F2 cafeteria and up from F2 back to F3..16
      const inPeak = shiftedT >= 160 && shiftedT <= 820;
      const perMin = inPeak ? 8.8 : 3.5;
      const count = rng.poisson((perMin / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const ts = t + rng.int(0, windowSec - 1);
        const r = rng.next();
        if (r < 0.44) {
          addPax(ts, rng.int(3, level.floors), 2);
        } else if (r < 0.86) {
          addPax(ts, 2, rng.int(3, level.floors));
        } else {
          const o = rng.int(1, level.floors);
          addPax(ts, o, pickOtherFloor(o));
        }
      }
    } else if (profile === 'dead_zones') {
      // 2-1: Heavy F1-F5 and F16-F20, sparse F6-F15
      const perMin = 10.5;
      const count = rng.poisson((perMin / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const ts = t + rng.int(0, windowSec - 1);
        const r = rng.next();
        if (r < 0.44) {
          const o = rng.next() < 0.5 ? 1 : rng.int(2, 5);
          const d = o === 1 ? rng.int(2, 5) : rng.next() < 0.7 ? 1 : pickOtherFloor(o, 2, 5);
          addPax(ts, o, d);
        } else if (r < 0.88) {
          const o = rng.next() < 0.5 ? 1 : rng.int(16, 20);
          const d = o === 1 ? rng.int(16, 20) : rng.next() < 0.75 ? 1 : pickOtherFloor(o, 16, 20);
          addPax(ts, o, d);
        } else {
          // Sparse middle floors F6..15
          const o = rng.int(6, 15);
          addPax(ts, o, rng.next() < 0.7 ? 1 : pickOtherFloor(o));
        }
      }
    } else if (profile === 'penthouse_vip') {
      // 2-2: Moderate traffic + periodic VIP calls from F24
      const perMin = 6.2;
      const count = rng.poisson((perMin / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const ts = t + rng.int(0, windowSec - 1);
        const r = rng.next();
        if (r < 0.45) addPax(ts, 1, rng.int(2, 23));
        else if (r < 0.88) addPax(ts, rng.int(2, 23), 1);
        else {
          const o = rng.int(2, 23);
          addPax(ts, o, pickOtherFloor(o, 2, 23));
        }
      }
      // Deterministic VIP bursts on Floor 24
      if ((t + shiftSec) % 145 < windowSec && t > 60) {
        addPax(t + 1, 24, 1, { isVip: true, abandonSec: 90 });
      }
    } else if (profile === 'freight_heavy') {
      // 2-3: Heavy cargo pallets (max 2 per car)
      const perMin = 4.0;
      const count = rng.poisson((perMin / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const ts = t + rng.int(0, windowSec - 1);
        const r = rng.next();
        if (r < 0.5) addPax(ts, 1, rng.int(2, level.floors));
        else if (r < 0.85) addPax(ts, rng.int(2, level.floors), 1);
        else {
          const o = rng.int(2, level.floors);
          addPax(ts, o, pickOtherFloor(o));
        }
      }
    } else if (profile === 'shift_step_waves') {
      // 2-4: Light ambient traffic + 3 massive step waves
      const perMin = 2.8;
      const count = rng.poisson((perMin / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const o = rng.int(1, level.floors);
        addPax(t + rng.int(0, windowSec - 1), o, pickOtherFloor(o));
      }
      const bells = [120, 420, 720];
      for (const bell of bells) {
        if (t === bell) {
          const waveCount = Math.round(32 * rateScale);
          const shiftFloors = [1, 6, 12, 18];
          for (let i = 0; i < waveCount; i++) {
            const ts = Math.max(5, bell + shiftSec + rng.int(0, 14));
            const o = rng.pick(shiftFloors);
            const d = o === 1 ? rng.pick([6, 12, 18]) : 1;
            addPax(ts, o, d);
          }
        }
      }
    } else if (profile === 'hospital_mixed') {
      // 3-1: Continuous hospital visitors + staff inter-floor
      const perMin = 9.0;
      const count = rng.poisson((perMin / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const ts = t + rng.int(0, windowSec - 1);
        const r = rng.next();
        if (r < 0.38) addPax(ts, 1, rng.int(2, level.floors));
        else if (r < 0.72) addPax(ts, rng.int(2, level.floors), 1);
        else {
          const o = rng.int(2, level.floors);
          addPax(ts, o, pickOtherFloor(o, 2, level.floors));
        }
      }
    } else if (profile === 'sky_lobby_transfer') {
      // 3-2: 40-floor supertall with F1<->F20 express and F20..40 transfers
      const perMin = 11.0;
      const count = rng.poisson((perMin / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const ts = t + rng.int(0, windowSec - 1);
        const r = rng.next();
        if (r < 0.42) {
          // Lobby -> Upper tower (requires express transfer at F20!)
          addPax(ts, 1, rng.int(21, 40));
        } else if (r < 0.68) {
          // Lobby -> Lower tower
          addPax(ts, 1, rng.int(2, 19));
        } else if (r < 0.85) {
          // Upper tower -> Lobby (requires transfer at F20)
          addPax(ts, rng.int(21, 40), 1);
        } else {
          // Within lower or upper zone
          if (rng.next() < 0.5) {
            const o = rng.int(2, 20);
            addPax(ts, o, pickOtherFloor(o, 1, 20));
          } else {
            const o = rng.int(20, 40);
            addPax(ts, o, pickOtherFloor(o, 20, 40));
          }
        }
      }
    } else if (profile === 'dcs_financial_burst') {
      // 3-3: Extreme 08:59 up-peak burst with DCS enabled
      const inBurst = shiftedT >= 150 && shiftedT <= 780;
      const perMin = inBurst ? 19.0 : 6.0;
      const count = rng.poisson((perMin / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const ts = t + rng.int(0, windowSec - 1);
        if (rng.next() < 0.86) {
          addPax(ts, 1, rng.int(2, level.floors));
        } else {
          const o = rng.int(2, level.floors);
          addPax(ts, o, rng.next() < 0.6 ? 1 : pickOtherFloor(o));
        }
      }
    } else if (profile === 'brownout_mixed') {
      // 3-4: Steady mixed demand across 22 floors under 2-car accel cap
      const perMin = 8.4;
      const count = rng.poisson((perMin / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const ts = t + rng.int(0, windowSec - 1);
        const r = rng.next();
        if (r < 0.42) addPax(ts, 1, rng.int(2, level.floors));
        else if (r < 0.82) addPax(ts, rng.int(2, level.floors), 1);
        else {
          const o = rng.int(2, level.floors);
          addPax(ts, o, pickOtherFloor(o));
        }
      }
    } else if (profile === 'metro_down_surge') {
      // 4-1: Heavy afternoon egress + surge during CAR-C maintenance
      const inSurge = shiftedT >= 380 && shiftedT <= 620;
      const perMin = inSurge ? 14.5 : 8.5;
      const count = rng.poisson((perMin / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const ts = t + rng.int(0, windowSec - 1);
        const r = rng.next();
        if (r < 0.65) addPax(ts, rng.int(2, level.floors), 1);
        else if (r < 0.85) addPax(ts, 1, rng.int(2, level.floors));
        else {
          const o = rng.int(2, level.floors);
          addPax(ts, o, pickOtherFloor(o));
        }
      }
    } else if (profile === 'convention_adversarial') {
      // 4-2: Moderate traffic, double button presses, strict 55s abandonment
      const perMin = 9.0;
      const count = rng.poisson((perMin / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const ts = t + rng.int(0, windowSec - 1);
        const r = rng.next();
        if (r < 0.35) addPax(ts, 1, rng.int(2, level.floors));
        else if (r < 0.7) addPax(ts, rng.int(2, level.floors), 1);
        else {
          const o = rng.int(2, level.floors);
          addPax(ts, o, pickOtherFloor(o, 2, level.floors));
        }
      }
    } else if (profile === 'diurnal_24h') {
      // 4-3: 3 distinct regimes across 1350s:
      // 0..33%: Checkout down-peak, 33..66%: Midday inter-floor, 66..100%: Check-in up-peak
      const perMin = progress < 0.33 ? 13.5 : progress < 0.66 ? 10.5 : 14.5;
      const count = rng.poisson((perMin / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const ts = t + rng.int(0, windowSec - 1);
        if (progress < 0.33) {
          // Checkout: 80% down to lobby
          if (rng.next() < 0.8) addPax(ts, rng.int(2, level.floors), 1);
          else addPax(ts, 1, rng.int(2, level.floors));
        } else if (progress < 0.66) {
          // Midday inter-floor cleaning & conference
          const o = rng.int(1, level.floors);
          addPax(ts, o, pickOtherFloor(o));
        } else {
          // Evening check-in: 82% up from lobby
          if (rng.next() < 0.82) addPax(ts, 1, rng.int(2, level.floors));
          else addPax(ts, rng.int(2, level.floors), 1);
        }
      }
    } else if (profile === 'spire_capstone') {
      // 4-4: 60 floors, 10 shafts, surge storm + VIP on F60
      const inSurge = shiftedT >= 290 && shiftedT <= 420;
      const perMin = inSurge ? 21.0 : 14.5;
      const count = rng.poisson((perMin / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const ts = t + rng.int(0, windowSec - 1);
        const r = rng.next();
        if (r < 0.5) {
          addPax(ts, 1, rng.int(2, 59));
        } else if (r < 0.78) {
          addPax(ts, rng.int(2, 59), 1);
        } else {
          const o = rng.int(2, 59);
          addPax(ts, o, pickOtherFloor(o, 2, 59));
        }
      }
      if ((t + shiftSec) % 160 < windowSec && t > 80) {
        addPax(t + 1, 60, 1, { isVip: true, abandonSec: 95 });
      }
    } else if (profile === 'custom_curve' && level.customCurve) {
      const buckets = level.customCurve.buckets;
      const idx = Math.min(buckets.length - 1, Math.floor(progress * buckets.length));
      const perMin = Math.max(0, buckets[idx] ?? 4);
      const count = rng.poisson((perMin / 60) * windowSec * rateScale);
      for (let i = 0; i < count; i++) {
        const ts = t + rng.int(0, windowSec - 1);
        const r = rng.next();
        if (r < level.customCurve.upPeakRatio) {
          addPax(ts, 1, rng.int(2, level.floors));
        } else if (r < level.customCurve.upPeakRatio + level.customCurve.downPeakRatio) {
          addPax(ts, rng.int(2, level.floors), 1);
        } else {
          const o = rng.int(1, level.floors);
          addPax(ts, o, pickOtherFloor(o));
        }
      }
    }
  }

  list.sort((a, b) => a.spawnSec - b.spawnSec || a.id - b.id);
  return list;
}
