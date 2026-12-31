import type { SimResult, Plan } from '../engine/battleTypes'
import type { McSpec, UnitSpec } from '../engine/types'
import type { NpAssign } from './assign'
import { computeMetrics, compareSolutions } from './metrics'
import { planSignature } from './plan'
import { Planner } from './planner'
import type { NearMiss, SearchInput, Solution, Suggestion } from './types'

export function choose2(n: number) {
  return (n * (n - 1)) / 2
}
/** 強化を 1 騎ぶん差し替えた base */
export function withUnit(base: Plan, i: number, unit: UnitSpec): Plan {
  return { ...base, units: base.units.map((u, k) => (k === i ? unit : u)) }
}
/**
 * 少しの強化の提案。
 * - 解けなかった惜しい編成（nears）を、1 騎だけ強化版（宝具 Lv・スキル Lv・フォウ・アペンド・Lv）に差し替えると倒せるか
 * - 見つかった上位の編成を 1 騎だけ強化すると、評価が良くなるか
 * - 見つからなかったときは、乱数を 1.0 にすれば倒せる編成があるか
 */

export function* suggest(
  input: SearchInput,
  planner: Planner,
  solutions: Solution[],
  deadline: number,
  started: number,
  extraOnly: boolean,
  /** 強化版で探し直すときの探索（全件探索 v2 は自分の探索を渡す） */
  runner: (i: SearchInput) => Iterable<unknown>,
): Generator<Suggestion> {
  const ups = input.upgrades
  const { settings } = input
  const out = () => Date.now() - started > deadline
  const sigSeen = new Set<string>()
  const emit = (kind: Suggestion['kind'], changes: string[], plan: Plan, res: SimResult): Suggestion | null => {
    const signature = planSignature(plan) + '|' + changes.join(',')
    if (sigSeen.has(signature)) return null
    sigSeen.add(signature)
    return { kind, changes, solution: { plan, sim: res, metrics: computeMetrics(plan, res, settings), signature: planSignature(plan) }, signature }
  }
  const unitsOf = (b: Plan) => b.units.map((u) => u.key).join(',') + '#' + b.npOrder.map((o) => o.join('.')).join('/')
  const nears = [...planner.nears].sort((a, b) => b.progress - a.progress)
  let given = 0
  if (ups) {
    // 解けなかった編成：1 騎の強化で倒せるか
    const doneBase = new Set<string>()
    for (const { base } of nears.slice(0, settings.exhaustive ? nears.length : 40)) {
      if (out() || given >= (settings.exhaustive ? 40 : 8)) break
      const k = unitsOf(base)
      if (doneBase.has(k)) continue
      doneBase.add(k)
      let hit = false
      // 変更の少ない順（全部の騎の 1 つ目の強化 → 2 つ目 …）
      const maxOpts = Math.max(0, ...base.units.map((u) => ups[u.key]?.length ?? 0))
      for (let o = 0; o < maxOpts && !hit; o++) {
        for (let i = 0; i < base.units.length && !hit; i++) {
          const opt = ups[base.units[i].key]?.[o]
          if (!opt) continue
          if (out()) break
          const rs = planner.solve(withUnit(base, i, opt.unit))
          if (rs.length) {
            const g = emit('found', [`${base.units[i].name}: ${opt.label}`], rs[0].plan, rs[0].res)
            if (g) {
              yield g
              given++
            }
            hit = true
          }
        }
      }
    }
    // 全騎を強化した状態で探し直し、見つかった編成について、必要な強化だけに絞る（枝刈りで落ちていた編成もここで見つかる）
    const upOwned = input.owned.map((u) => ups[u.key]?.[ups[u.key].length - 1]?.unit ?? u)
    const upInput: SearchInput = {
      ...input,
      owned: upOwned,
      upgrades: undefined,
      onTrace: undefined,
      // 追加探索ボタンのときは、時間を使い切る。本探索のあとの自動の提案は短くする
      settings: extraOnly
        ? { ...settings, trace: false, extraOnly: false, maxResults: 12 }
        : { ...settings, trace: false, timeLimitMs: Math.max(1000, settings.timeLimitMs * 0.25), exhaustiveLimitMs: Math.max(1000, (settings.exhaustiveLimitMs ?? 600000) * 0.25), maxResults: 12 },
    }
    const upFound: Solution[] = []
    const upSeen = new Set<string>()
    for (const r0 of runner(upInput)) {
      const r = r0 as Solution
      if ('plan' in r && !('changes' in r) && !upSeen.has(r.signature)) {
        upSeen.add(r.signature)
        upFound.push(r)
      }
    }
    upFound.sort((x, y) => compareSolutions(x.metrics, y.metrics, settings.criteria))
    const bestOrig = solutions.length ? [...solutions].sort((x, y) => compareSolutions(x.metrics, y.metrics, settings.criteria))[0] : input.knownBest ? { metrics: input.knownBest } : null
    const partySeen = new Set<string>()
    for (const sol of upFound) {
      if (given >= (settings.exhaustive ? 60 : 12)) break
      const pk = sol.plan.units.map((u) => u.key).join(',')
      if (partySeen.has(pk)) continue
      partySeen.add(pk)
      // 強化版が使われている騎を、変更の少ない候補から順に戻せるだけ戻す
      let plan: Plan = { ...sol.plan, skillUses: sol.plan.skillUses.filter((u) => u.swapIn !== undefined) }
      const changes: string[] = []
      let res: { plan: Plan; res: SimResult}  = { plan: sol.plan, res: sol.sim }
      for (let i = 0; i < plan.units.length; i++) {
        const list = ups[plan.units[i].key]
        if (!list || plan.units[i] !== list[list.length - 1].unit) continue
        let chosen = list.length - 1
        // 元のまま → 1 項目だけの強化 … の順に試す
        const order = [-1, ...list.slice(0, -1).map((_, k) => k)]
        for (const k of order) {
          const cand = k < 0 ? input.owned.find((u) => u.key === plan.units[i].key)! : list[k].unit
          const rs = planner.solve(withUnit(plan, i, cand))
          if (rs.length) {
            plan = { ...withUnit(plan, i, cand) }
            res = rs[0]
            chosen = k
            break
          }
        }
        // フォウだけの強化は、100 刻みの二分探索で、足りる最小のフォウにする（ATK は単調に効く）
        const fouLabel = chosen >= 0 ? /^フォウ \+(\d+)$/.exec(list[chosen].label) : null
        if (fouLabel) {
          const orig = input.owned.find((u) => u.key === plan.units[i].key)!
          const full = Number(fouLabel[1])
          const delta = list[chosen].unit.atk - orig.atk
          let lo = 0 // 足りない側（元のまま）
          let hi = Math.ceil(delta / 100) // 足りる側（100 刻みの段数）
          let best = { plan, res }
          while (hi - lo > 1 && !out()) {
            const mid = Math.floor((lo + hi) / 2)
            const cand = { ...list[chosen].unit, atk: orig.atk + Math.min(delta, mid * 100) }
            const rs = planner.solve(withUnit(plan, i, cand))
            if (rs.length) {
              hi = mid
              best = { plan: withUnit(plan, i, cand), res: rs[0] }
            } else lo = mid
          }
          if (hi < Math.ceil(delta / 100)) {
            plan = best.plan
            res = best.res
          }
          const add = Math.min(delta, hi * 100)
          changes.push(`${plan.units[i].name}: フォウ +${full - delta + add}`)
        } else if (chosen >= 0) changes.push(`${plan.units[i].name}: ${list[chosen].label}`)
      }
      if (!changes.length) continue
      const m = computeMetrics(res.plan, res.res, settings)
      const better = bestOrig ? compareSolutions(m, bestOrig.metrics, settings.criteria) < 0 : true
      if (!better) continue
      const g = emit(bestOrig ? 'better' : 'found', changes, res.plan, res.res)
      if (g) {
        yield g
        given++
      }
    }
  }
  // 乱数を平均にすれば倒せるか（編成が見つからなかったとき）
  const rate = settings.randomRate ?? 0.9
  if (settings.extraTryMaxRate && !solutions.length && !input.knownBest && rate < 1 && !out()) {
    const alt: SearchInput = {
      ...input,
      upgrades: undefined,
      onTrace: undefined,
      settings: { ...settings, trace: false, extraOnly: false, randomRate: 1, timeLimitMs: Math.max(1000, settings.timeLimitMs * 0.15), exhaustiveLimitMs: Math.max(1000, (settings.exhaustiveLimitMs ?? 600000) * 0.15), maxResults: 3 },
    }
    const found: Solution[] = []
    for (const r0 of runner(alt)) {
      const r = r0 as Solution
      if ('plan' in r && !('changes' in r)) found.push(r)
    }
    found.sort((x, y) => compareSolutions(x.metrics, y.metrics, settings.criteria))
    for (const sol of found.slice(0, 3)) {
      const g = emit('found', ['乱数を 1.0（平均）にする'], sol.plan, sol.sim)
      if (g) yield g
    }
  }
}
/** 惜しい編成：集めた「惜しかった編成」から、全スキルを使った場合の最良の形を作り、進み具合の高い順に上位を返す */

export function* nearMisses(input: SearchInput, planner: Planner, limit: number, extraBases: Plan[] = [], assignsOf?: (units: UnitSpec[]) => NpAssign[]): Generator<NearMiss> {
  const { settings } = input
  const nears = [...planner.nears].sort((a, b) => b.progress - a.progress)
  const seen = new Set<string>()
  const list: NearMiss['near'][] = []
  // 足切りで落とした編成は、宝具担当の並びがまだ無いので、制約をゆるめた並びをいくつか試す
  const expanded: Plan[] = []
  for (const b of extraBases) {
    const alts = assignsOf ? assignsOf(b.units).slice(0, 6) : []
    if (!alts.length) expanded.push(b)
    for (const a of alts) expanded.push({ ...b, npOrder: a, ...(a.cards ? { cards: a.cards } : {}) })
  }
  for (const base of [...nears.slice(0, 80).map((n) => n.base), ...expanded]) {
    const key = base.units.map((u) => u.key).join(',') + '#' + base.npOrder.map((o) => o.join('.')).join('/')
    if (seen.has(key)) continue
    seen.add(key)
    const mcs: (McSpec | null)[] = base.mc ? [base.mc] : input.mcs.length ? input.mcs : [null]
    let best: { plan: Plan; res: SimResult } | null = null
    for (const mc of mcs) {
      for (const [lazy, focus] of [[false, false], [true, false], [false, true], [true, true]] as const) {
        const plan = planner.maxPlan(base, mc, lazy, focus)
        const res = planner.run(plan)
        if (!best || res.progress > best.res.progress) best = { plan, res }
      }
    }
    if (!best || best.res.ok) continue
    list.push({ plan: best.plan, sim: best.res, metrics: computeMetrics(best.plan, best.res, settings), progress: best.res.progress, failTurn: best.res.failTurn, failKind: best.res.failKind, signature: planSignature(best.plan) })
  }
  list.sort((a, b) => b.progress - a.progress)
  for (const near of list.slice(0, limit)) yield { near }
}
