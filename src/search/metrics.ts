import type { SimResult, Plan } from '../engine/battleTypes'
import { EPS } from './bounds'
import type { SearchSettings, Metrics, Criterion } from './types'


export function computeMetrics(plan: Plan, sim: SimResult, settings: SearchSettings): Metrics {
  const svtSkills = plan.skillUses.filter((u) => u.actor !== 'mc').length
  const mcSkills = plan.skillUses.length - svtSkills
  let seconds = 0
  for (const t of sim.turns) for (const np of t.nps) seconds += plan.units[np.actor].npSeconds + (np.cards?.length ?? 0) * settings.punchSeconds
  for (const t of sim.turns) seconds += (t.cardTurn?.cards.length ?? 0) * settings.punchSeconds
  seconds += plan.skillUses.length * settings.skillSeconds + sim.punchCount * settings.punchSeconds
  const ownSlots = plan.units.map((u, i) => (u.isSupport ? null : plan.ces[i]))
  const ownCount = plan.units.filter((u) => !u.isSupport).length
  const ceUsed = ownSlots.filter((c) => c).length
  return {
    orderChange: plan.skillUses.filter((u) => u.swapIn !== undefined).length + sim.leaves,
    skills: svtSkills + mcSkills,
    mcSkills,
    npCount: sim.npCount,
    punches: sim.punchCount,
    ceUsed,
    freeCe: ownCount - ceUsed,
    supportCe: plan.units.some((u, i) => u.isSupport && plan.ces[i]),
    seconds,
    turns: sim.turns.length,
  }
}
/** 評価項目の値（小さいほど良い） */

export function criterionValue(m: Metrics, c: Criterion): number {
  switch (c) {
    case 'orderChange': return m.orderChange
    case 'time': return m.seconds
    case 'skills': return m.skills
    case 'freeCe': return -m.freeCe + (m.supportCe ? 0.5 : 0)
    case 'npCount': return m.npCount
    case 'turns': return m.turns
  }
}
/** a が b に勝っている（すべての項目で同じかよく、1 つ以上で厳密によい） */

export function dominates(a: Metrics, b: Metrics, criteria: Criterion[]): boolean {
  let better = false
  for (const c of criteria) {
    const d = criterionValue(a, c) - criterionValue(b, c)
    if (d > EPS) return false
    if (d < -EPS) better = true
  }
  return better
}
/** パレート解：他のどの解にも勝たれていない解だけ。同じ値の解は全部残す */

export function paretoFront<T extends { metrics: Metrics} >(sols: T[], criteria: Criterion[]): T[] {
  return sols.filter((s) => !sols.some((o) => o !== s && dominates(o.metrics, s.metrics, criteria)))
}
/** 項目ごとの最良の解（別枠）。同じ解が複数の項目で最良なら、まとめて項目を返す */

export function bestPerCriterion<T extends { metrics: Metrics} >(sols: T[], criteria: Criterion[]): { sol: T; criteria: Criterion[]} [] {
  const out: { sol: T; criteria: Criterion[]} [] = []
  for (const c of criteria) {
    let best: T | undefined
    for (const s of sols) if (!best || criterionValue(s.metrics, c) < criterionValue(best.metrics, c) - EPS || (Math.abs(criterionValue(s.metrics, c) - criterionValue(best.metrics, c)) <= EPS && compareSolutions(s.metrics, best.metrics, criteria) < 0)) best = s
    if (!best) continue
    const hit = out.find((o) => o.sol === best)
    if (hit) hit.criteria.push(c)
    else out.push({ sol: best, criteria: [c] })
  }
  return out
}
export function compareSolutions(a: Metrics, b: Metrics, criteria: Criterion[]): number {
  for (const c of criteria) {
    let d = 0
    switch (c) {
      case 'orderChange':
        d = a.orderChange - b.orderChange
        break
      case 'time':
        d = a.seconds - b.seconds
        break
      case 'skills':
        d = a.skills - b.skills
        break
      case 'freeCe':
        d = b.freeCe - a.freeCe + (a.supportCe ? 0.5 : 0) - (b.supportCe ? 0.5 : 0)
        break
      case 'npCount':
        d = a.npCount - b.npCount
        break
      case 'turns':
        d = a.turns - b.turns
        break
    }
    if (Math.abs(d) > EPS) return d
  }
  return 0
}
