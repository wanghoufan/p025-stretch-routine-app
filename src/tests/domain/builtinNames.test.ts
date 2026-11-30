import { SEED_ACTIONS, SEED_ROUTINES } from '../../data/seeds';
import {
  BUILTIN_ACTION_NAMES,
  BUILTIN_ROUTINE_NAMES,
  localizedBuiltinName,
} from '../../shared/builtinNames';

/**
 * Built-in name display mapping (English UI).
 *
 * The map is generated from the web build's catalog (`web/js/seed.js`), so the
 * first job of these tests is to prove nothing was lost in translation: every
 * shipped routine and action name in `src/data/seeds.ts` must resolve.
 */

const CJK = /[\u3400-\u9fff]/;

describe('built-in name map', () => {
  it('covers the 9 shipped routines and 59 shipped actions', () => {
    expect(Object.keys(BUILTIN_ROUTINE_NAMES)).toHaveLength(9);
    expect(Object.keys(BUILTIN_ACTION_NAMES)).toHaveLength(59);
    expect(SEED_ROUTINES).toHaveLength(9);
    expect(SEED_ACTIONS).toHaveLength(59);
  });

  it('resolves every shipped routine name to English', () => {
    for (const routine of SEED_ROUTINES) {
      const english = localizedBuiltinName(routine.name, 'en');
      expect([routine.name, english]).not.toContain(undefined);
      expect(english).not.toBe(routine.name);
      expect(english).not.toMatch(CJK);
    }
  });

  it('resolves every shipped action name to English', () => {
    for (const action of SEED_ACTIONS) {
      const english = localizedBuiltinName(action.name, 'en');
      expect(english).not.toBe(action.name);
      expect(english).not.toMatch(CJK);
    }
  });

  it('keeps the left/right side suffix that bilateral steps carry', () => {
    expect(localizedBuiltinName('颈部侧屈拉伸（左）', 'en')).toBe('Neck Side Bend (Left)');
    expect(localizedBuiltinName('颈部侧屈拉伸（右）', 'en')).toBe('Neck Side Bend (Right)');
    // A side suffix alone is not enough — the base must be a built-in name.
    expect(localizedBuiltinName('自创动作（左）', 'en')).toBe('自创动作（左）');
  });

  it('leaves user-created and renamed content untouched in English', () => {
    expect(localizedBuiltinName('我的自定义流程', 'en')).toBe('我的自定义流程');
    expect(localizedBuiltinName('Custom Routine', 'en')).toBe('Custom Routine');
    expect(localizedBuiltinName('', 'en')).toBe('');
  });

  it('never changes anything in the Chinese UI', () => {
    for (const routine of SEED_ROUTINES) {
      expect(localizedBuiltinName(routine.name, 'zh')).toBe(routine.name);
    }
    for (const action of SEED_ACTIONS) {
      expect(localizedBuiltinName(action.name, 'zh')).toBe(action.name);
    }
    expect(localizedBuiltinName('颈部侧屈拉伸（左）', 'zh')).toBe('颈部侧屈拉伸（左）');
    expect(localizedBuiltinName('自定义', 'zh')).toBe('自定义');
  });
});
