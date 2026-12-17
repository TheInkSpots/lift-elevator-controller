import { createDefaultPolicy } from '../engine/levels';
import { createStarterEngineerCode } from '../engine/policyCompiler';
import { LevelSpec, SolutionSlot } from '../types/game';

const STORAGE_KEY = 'shaft90_solutions_v1';

type StoredState = Record<string, SolutionSlot[]>;

function loadAll(): StoredState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as StoredState;
  } catch {
    return {};
  }
}

function saveAll(state: StoredState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function getLevelSlots(level: LevelSpec): SolutionSlot[] {
  const all = loadAll();
  const existing = all[level.id];
  const defaultNames = ['SLOT 1 // PRIMARY', 'SLOT 2 // LOW WAIT', 'SLOT 3 // LOW ENERGY', 'SLOT 4 // EXP'];

  const slots: SolutionSlot[] = Array.from({ length: 4 }, (_, idx) => {
    const saved = existing?.[idx];
    if (saved) {
      // Ensure zone array length matches level shafts
      const zones =
        saved.policy?.zones?.length === level.shafts.length
          ? saved.policy.zones
          : createDefaultPolicy(level).zones;
      return {
        ...saved,
        slotIndex: idx,
        policy: { ...createDefaultPolicy(level), ...saved.policy, zones },
        code: saved.code || createStarterEngineerCode(level),
      };
    }
    return {
      slotIndex: idx,
      name: defaultNames[idx],
      mode: idx >= 2 ? 'engineer' : 'layman',
      policy: createDefaultPolicy(level),
      code: createStarterEngineerCode(level),
      notes: idx === 0 ? `Contract ${level.id}: ${level.coreConcept}` : '',
      verified: false,
      updatedAt: Date.now(),
    };
  });

  return slots;
}

export function saveLevelSlot(levelId: string, slot: SolutionSlot, allSlots: SolutionSlot[]) {
  const state = loadAll();
  const next = [...allSlots];
  next[slot.slotIndex] = { ...slot, updatedAt: Date.now() };
  state[levelId] = next;
  saveAll(state);
}

export function getCompletedLevelIds(): Record<string, { layman: boolean; engineer: boolean }> {
  const state = loadAll();
  const map: Record<string, { layman: boolean; engineer: boolean }> = {};
  for (const [levelId, slots] of Object.entries(state)) {
    const layman = slots.some((s) => s.verified && s.mode === 'layman');
    const engineer = slots.some((s) => s.verified && s.mode === 'engineer');
    if (layman || engineer) {
      map[levelId] = { layman, engineer };
    }
  }
  return map;
}
