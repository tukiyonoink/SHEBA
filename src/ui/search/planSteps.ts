// 立ち回りの表示用のまとめ。
import type { SkillUse } from '../../engine/battleTypes'

export const CARD_LABEL = { arts: 'Arts', buster: 'Buster', quick: 'Quick' } as const

export type Step = { actor: number | 'mc'; target?: number; swapIn?: number; slots: number[]} 

/** 同じ騎が同じ対象に続けて使うスキルを「S1,2,3 → 対象」にまとめる */
export function groupSkills(uses: SkillUse[]): Step[] {
  const steps: Step[] = []
  for (const u of uses) {
    const last = steps[steps.length - 1]
    if (last && last.actor === u.actor && last.target === u.target && last.swapIn === u.swapIn && u.swapIn === undefined) last.slots.push(u.slot)
    else steps.push({ actor: u.actor, target: u.target, swapIn: u.swapIn, slots: [u.slot] })
  }
  return steps
}
