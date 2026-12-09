// 編成探索。
// 1. 前衛 3 騎の組み合わせを列挙し、「全スキル＋最強礼装」でも倒せない編成を枝刈りする
// 2. 残った編成について、wave ごとの宝具担当を決め、スキル・礼装・マスター礼装を
//    「失敗した箇所を直す」形で少しずつ足していく（ビームサーチ）
// 3. 成功したプランから不要なスキル・礼装を取り除き、評価基準で並べる
import { Battle, GAUGE_FULL, simulate } from './battle'
import type { Plan, SimResult, SkillUse } from './battle'
import type { BuffEffect, CeSpec, Effect, McSpec, QuestSpec, Relations, SimOptions, UnitSpec } from './types'

export type Criterion = 'orderChange' | 'time' | 'skills' | 'freeCe' | 'npCount'

export const CRITERION_LABEL: Record<Criterion, string> = {
  orderChange: 'オダチェン・自滅の少なさ',
  time: '演出時間の短さ',
  skills: 'スキル使用の少なさ',
  freeCe: '礼装の自由枠の多さ',
  npCount: '宝具回数の少なさ',
}

export interface SearchSettings extends SimOptions {
  maxNpPerWave: number
  skillSeconds: number
  punchSeconds: number
  timeLimitMs: number
  maxResults: number
  criteria: Criterion[]
}

export interface CePoolEntry {
  spec: CeSpec
  count: number
}

export interface SearchInput {
  quest: QuestSpec
  rel: Relations
  owned: UnitSpec[]
  supports: UnitSpec[]
  ces: CePoolEntry[]
  supportCes: CeSpec[]
  mcs: McSpec[]
  settings: SearchSettings
}

export interface Metrics {
  orderChange: number
  skills: number
  mcSkills: number
  npCount: number
  punches: number
  ceUsed: number
  freeCe: number
  supportCe: boolean
  seconds: number
}

export interface Solution {
  plan: Plan
  sim: SimResult
  metrics: Metrics
  signature: string
}

export interface SearchProgress {
  checkedParties: number
  totalParties: number
  candidates: number
  found: number
  elapsedMs: number
  done: boolean
}

const EPS = 1e-9

function isDamageBuff(e: Effect): boolean {
  return (
    e.kind === 'buff' &&
    [
      'upAtk',
      'upCommandall',
      'upCommandatk',
      'upNpdamage',
      'upDamage',
      'upDamageIndividuality',
      'upDamageIndividualityActiveonly',
      'addDamage',
      'upCriticaldamage',
      'downDefence',
      'downDefencecommandall',
      'upChagetd',
    ].includes(e.buffType)
  )
}
function isGaugeEffect(e: Effect): boolean {
  return e.kind === 'gainNp' || (e.kind === 'buff' && e.buffType === 'upDropnp')
}

/** 「全スキル・全マスター礼装スキル・最強礼装」で、その wave を倒しきれるかの上限チェック */
function upperBoundOk(
  party: UnitSpec[],
  npActor: number,
  wave: number,
  input: SearchInput,
  virtualCe: CeSpec,
  checkGauge: boolean,
): boolean {
  const plan: Plan = {
    units: party,
    ces: party.map((_, i) => (i === npActor ? virtualCe : null)),
    mc: null,
    npOrder: [],
    skillUses: [],
  }
  const b = new Battle(plan, input.quest, input.rel, { ...input.settings })
  b.ctx.turn = wave + 1
  b.loadWave(wave)
  party.forEach((u, i) => {
    for (const s of u.skills) for (const e of s.effects) b.applyEffect(e, i, npActor, false)
  })
  for (const mc of input.mcs)
    for (const s of mc.skills) for (const e of s.effects) if (isDamageBuff(e) || isGaugeEffect(e)) b.applyEffect(e, npActor, npActor, false)
  if (checkGauge && b.units[npActor].gauge < GAUGE_FULL) return false
  b.units[npActor].gauge = Math.max(b.units[npActor].gauge, GAUGE_FULL)
  b.fireNp(npActor, 0)
  if (b.aliveEnemies().length === 0 && b.reserve.length === 0) return true
  if (!input.settings.allowPunch) return false
  return b.punch(1, party[npActor].np.card).ok
}

/** 礼装プールから、上限チェック用に「ATK 最大・各効果の最大値」を合成した仮想礼装を作る */
function makeVirtualCe(pool: CeSpec[]): CeSpec {
  const best = new Map<string, Effect>()
  let atk = 0
  for (const ce of pool) {
    atk = Math.max(atk, ce.atk)
    for (const e of ce.effects) {
      if (!(isDamageBuff(e) || isGaugeEffect(e))) continue
      const key = e.kind === 'buff' ? `${e.buffType}:${e.cond.self.join(',')}` : e.kind
      const cur = best.get(key)
      const val = (e as BuffEffect).value ?? 0
      if (!cur || ((cur as BuffEffect).value ?? 0) < val) best.set(key, e)
    }
  }
  // 仮想礼装は条件を無視して最大値を与える（上限なので楽観的でよい）
  const effects: Effect[] = []
  for (const e of best.values()) {
    if (e.kind === 'buff') effects.push({ ...e, target: 'self', cond: { ...e.cond, holder: [] } })
    else if (e.kind === 'gainNp') effects.push({ ...e, target: 'self' })
  }
  return { key: 'virtual', equipId: 0, name: 'virtual', atk, mlb: true, effects, relevant: true }
}

function* combinations<T>(arr: T[], k: number, start = 0, acc: T[] = []): Generator<T[]> {
  if (acc.length === k) {
    yield [...acc]
    return
  }
  for (let i = start; i < arr.length; i++) {
    acc.push(arr[i])
    yield* combinations(arr, k, i + 1, acc)
    acc.pop()
  }
}

function* permutations<T>(arr: T[], k: number): Generator<T[]> {
  if (k === 0) {
    yield []
    return
  }
  for (let i = 0; i < arr.length; i++) {
    const rest = arr.slice(0, i).concat(arr.slice(i + 1))
    for (const p of permutations(rest, k - 1)) yield [arr[i], ...p]
  }
}

function skillKey(u: SkillUse) {
  return `${u.turn}:${u.actor}:${u.slot}:${u.target ?? ''}`
}

function planSignature(p: Plan): string {
  const units = p.units.map((u, i) => `${u.key}|${p.ces[i]?.key ?? '-'}`)
  const uses = [...p.skillUses].map(skillKey).sort()
  return `${units.join(',')}#${p.mc?.key ?? '-'}#${p.npOrder.map((o) => o.join('.')).join('/')}#${uses.join(',')}`
}

function cloneplan(p: Plan): Plan {
  return { ...p, ces: [...p.ces], skillUses: [...p.skillUses], npOrder: p.npOrder.map((o) => [...o]) }
}

/** 同じスキルを使う他のターンと CT が衝突しないか */
function cooldownFree(uses: SkillUse[], actor: number | 'mc', slot: number, turn: number, cd: number): boolean {
  for (const u of uses) {
    if (u.actor !== actor || u.slot !== slot) continue
    if (Math.abs(u.turn - turn) < Math.max(cd, 1)) return false
  }
  return true
}

interface Node {
  plan: Plan
  res: SimResult
}

export function computeMetrics(plan: Plan, sim: SimResult, settings: SearchSettings): Metrics {
  const svtSkills = plan.skillUses.filter((u) => u.actor !== 'mc').length
  const mcSkills = plan.skillUses.length - svtSkills
  let seconds = 0
  for (const t of sim.turns) for (const np of t.nps) seconds += plan.units[np.actor].npSeconds
  seconds += plan.skillUses.length * settings.skillSeconds + sim.punchCount * settings.punchSeconds
  const ownSlots = plan.units.map((u, i) => (u.isSupport ? null : plan.ces[i]))
  const ownCount = plan.units.filter((u) => !u.isSupport).length
  const ceUsed = ownSlots.filter((c) => c).length
  return {
    orderChange: 0,
    skills: svtSkills + mcSkills,
    mcSkills,
    npCount: sim.npCount,
    punches: sim.punchCount,
    ceUsed,
    freeCe: ownCount - ceUsed,
    supportCe: plan.units.some((u, i) => u.isSupport && plan.ces[i]),
    seconds,
  }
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
    }
    if (Math.abs(d) > EPS) return d
  }
  return 0
}

export class Planner {
  sims = 0
  private input: SearchInput
  private cePool: CePoolEntry[]
  private supportCes: CeSpec[]

  constructor(input: SearchInput, cePool: CePoolEntry[], supportCes: CeSpec[]) {
    this.input = input
    this.cePool = cePool
    this.supportCes = supportCes
  }

  run(plan: Plan): SimResult {
    this.sims++
    return simulate(plan, this.input.quest, this.input.rel, this.input.settings)
  }

  /** 失敗箇所を改善しうる追加アクションを列挙 */
  candidates(node: Node, allowCe: boolean): Plan[] {
    const { plan, res } = node
    const T = res.failTurn ?? 1
    const out: Plan[] = []
    const npers = plan.npOrder[T - 1] ?? []
    const allNpers = [...new Set(plan.npOrder.flat())]
    const gaugeFail = res.failKind === 'gauge'
    const targetsFor = (): number[] =>
      gaugeFail && res.failActor !== undefined ? [res.failActor] : npers.length ? npers : allNpers

    const addSkill = (actor: number | 'mc', slot: number, cd: number, needsTarget: boolean, base: Plan) => {
      for (let t = 1; t <= T; t++) {
        if (!cooldownFree(base.skillUses, actor, slot, t, cd)) continue
        const targets = needsTarget ? targetsFor() : [undefined]
        for (const target of targets) {
          const p = cloneplan(base)
          p.skillUses.push({ turn: t, actor, slot, target })
          out.push(p)
        }
      }
    }

    plan.units.forEach((u, i) => {
      u.skills.forEach((s, k) => {
        if (!s.relevant) return
        if (gaugeFail && !s.effects.some(isGaugeEffect) && !s.effects.some((e) => e.kind === 'shortenSkill')) {
          // ゲージ不足のときでも、前のターンの火力不足を補うバフは意味がないので除外
          if (!s.effects.some((e) => e.kind === 'buff' && e.buffType === 'upCommandall')) return
        }
        addSkill(i, k, s.cooldown, s.needsTarget, plan)
      })
    })

    const mcs = plan.mc ? [plan.mc] : this.input.mcs
    for (const mc of mcs) {
      mc.skills.forEach((s, k) => {
        if (!s.relevant) return
        if (gaugeFail && !s.effects.some(isGaugeEffect)) return
        if (!gaugeFail && !s.effects.some((e) => isDamageBuff(e))) return
        const base = plan.mc ? plan : { ...cloneplan(plan), mc }
        addSkill('mc', k, s.cooldown, s.needsTarget, base)
      })
    }

    if (allowCe) {
      const usedCount = new Map<number, number>()
      plan.units.forEach((u, i) => {
        const ce = plan.ces[i]
        if (ce && !u.isSupport) usedCount.set(ce.equipId, (usedCount.get(ce.equipId) ?? 0) + 1)
      })
      plan.units.forEach((u, i) => {
        if (plan.ces[i]) return
        const isNper = allNpers.includes(i)
        const pool = u.isSupport ? this.supportCes : this.cePool.filter((c) => (usedCount.get(c.spec.equipId) ?? 0) < c.count).map((c) => c.spec)
        for (const ce of pool) {
          const sharesBuff = ce.effects.some((e) => e.target === 'ptAll' || e.target === 'ptOther')
          if (!isNper && !sharesBuff) continue
          if (gaugeFail && !ce.effects.some(isGaugeEffect)) continue
          const p = cloneplan(plan)
          p.ces[i] = ce
          out.push(p)
        }
      })
    }
    return out
  }

  /** 成功プランから不要なスキル・礼装・マスター礼装を取り除く */
  minimize(plan: Plan): { plan: Plan; res: SimResult } {
    let cur = cloneplan(plan)
    let res = this.run(cur)
    let changed = true
    while (changed) {
      changed = false
      for (let i = cur.skillUses.length - 1; i >= 0; i--) {
        const p = cloneplan(cur)
        p.skillUses.splice(i, 1)
        const r = this.run(p)
        if (r.ok) {
          cur = p
          res = r
          changed = true
        }
      }
      for (let i = 0; i < cur.ces.length; i++) {
        if (!cur.ces[i]) continue
        const p = cloneplan(cur)
        p.ces[i] = null
        const r = this.run(p)
        if (r.ok) {
          cur = p
          res = r
          changed = true
        }
      }
    }
    if (cur.mc && !cur.skillUses.some((u) => u.actor === 'mc')) cur = { ...cur, mc: null }
    return { plan: cur, res }
  }

  search(base: Plan, allowCe: boolean, beamWidth = 4, maxIter = 14): { plan: Plan; res: SimResult }[] {
    const first = this.run(base)
    if (first.ok) return [this.minimize(base)]
    let beam: Node[] = [{ plan: base, res: first }]
    const seen = new Set<string>([planSignature(base)])
    const successes: Plan[] = []
    for (let iter = 0; iter < maxIter && beam.length; iter++) {
      const next: Node[] = []
      for (const node of beam) {
        for (const p of this.candidates(node, allowCe)) {
          const sig = planSignature(p)
          if (seen.has(sig)) continue
          seen.add(sig)
          const r = this.run(p)
          if (r.ok) successes.push(p)
          else if (r.failKind !== 'cooldown' && r.progress > node.res.progress + EPS) next.push({ plan: p, res: r })
        }
      }
      if (successes.length) break
      next.sort((a, b) => b.res.progress - a.res.progress || a.plan.skillUses.length - b.plan.skillUses.length)
      beam = next.slice(0, beamWidth)
    }
    const out: { plan: Plan; res: SimResult }[] = []
    const outSig = new Set<string>()
    for (const s of successes.slice(0, 6)) {
      const m = this.minimize(s)
      const sig = planSignature(m.plan)
      if (outSig.has(sig)) continue
      outSig.add(sig)
      out.push(m)
    }
    return out
  }
}

/** wave ごとの宝具担当の組み合わせ（宝具回数の少ない順） */
function npAssignments(party: UnitSpec[], input: SearchInput, ubOk: (actor: number, wave: number) => boolean): number[][][] {
  const waves = input.quest.waves
  const perWave: number[][][] = waves.map((enemies, w) => {
    const opts: number[][] = []
    const dmg = party.map((u, i) => (u.np.damaging ? i : -1)).filter((i) => i >= 0)
    for (let k = 1; k <= Math.min(input.settings.maxNpPerWave, dmg.length); k++) {
      for (const perm of permutations(dmg, k)) {
        const aoe = perm.some((i) => party[i].np.aoe)
        if (!aoe && !input.settings.allowPunch && perm.length < enemies.length) continue
        if (k === 1 && !ubOk(perm[0], w)) continue
        opts.push(perm)
      }
    }
    return opts
  })
  const out: number[][][] = []
  const rec = (w: number, acc: number[][]) => {
    if (out.length > 200) return
    if (w === waves.length) {
      out.push(acc.map((x) => [...x]))
      return
    }
    for (const o of perWave[w]) {
      acc.push(o)
      rec(w + 1, acc)
      acc.pop()
    }
  }
  rec(0, [])
  const count = (a: number[][]) => a.reduce((s, x) => s + x.length, 0)
  // 宝具回数が少ない順、次に担当者が少ない順（同じ人が撃ち続ける方が単純）
  out.sort((a, b) => count(a) - count(b) || new Set(a.flat()).size - new Set(b.flat()).size)
  return out
}

export function* searchParties(input: SearchInput): Generator<SearchProgress | Solution, void, unknown> {
  const started = Date.now()
  const { owned, supports, settings } = input
  const cePool = input.ces.filter((c) => c.spec.relevant || c.spec.atk >= 1000)
  const virtualCe = makeVirtualCe([...cePool.map((c) => c.spec), ...input.supportCes])
  const planner = new Planner(input, cePool, input.supportCes)

  // 前衛候補の組み合わせ：サポートは 0〜1 騎
  const parties: UnitSpec[][] = []
  for (const trio of combinations(owned, 3)) parties.push(trio)
  for (const sup of supports) for (const pair of combinations(owned, 2)) parties.push([sup, ...pair])
  for (const sup of supports) if (owned.length < 2) parties.push([sup, ...owned])

  const solutions: Solution[] = []
  const seen = new Set<string>()
  let checked = 0
  let candidates = 0
  const total = parties.length
  let lastYield = Date.now()

  // まず上限チェックで候補を絞り込み、余裕の大きい編成から詳しく探す
  const viable: { party: UnitSpec[]; assigns: number[][][] }[] = []
  for (const party of parties) {
    checked++
    if (!party.some((u) => u.np.damaging)) continue
    const ub = new Map<string, boolean>()
    const ubOk = (actor: number, wave: number) => {
      const k = `${actor}:${wave}`
      if (!ub.has(k)) ub.set(k, upperBoundOk(party, actor, wave, input, virtualCe, wave === 0))
      return ub.get(k)!
    }
    const assigns = npAssignments(party, input, ubOk)
    if (assigns.length) {
      viable.push({ party, assigns })
      candidates++
    }
    if (Date.now() - lastYield > 200) {
      lastYield = Date.now()
      yield { checkedParties: checked, totalParties: total, candidates, found: solutions.length, elapsedMs: Date.now() - started, done: false }
    }
    if (Date.now() - started > settings.timeLimitMs) break
  }

  // 宝具担当が少ない（同じ人が撃ち続けられる）編成、サポート入りの編成を先に
  viable.sort((a, b) => {
    const ca = a.assigns[0].flat().length
    const cb = b.assigns[0].flat().length
    return ca - cb
  })

  for (const { party, assigns } of viable) {
    if (Date.now() - started > settings.timeLimitMs || solutions.length >= settings.maxResults) break
    for (const npOrder of assigns.slice(0, 12)) {
      if (Date.now() - started > settings.timeLimitMs) break
      const base: Plan = { units: party, ces: party.map(() => null), mc: null, npOrder, skillUses: [] }
      const results = [...planner.search(base, true), ...planner.search(base, false)]
      for (const r of results) {
        const sig = planSignature(r.plan)
        if (seen.has(sig)) continue
        seen.add(sig)
        const metrics = computeMetrics(r.plan, r.res, settings)
        const sol: Solution = { plan: r.plan, sim: r.res, metrics, signature: sig }
        solutions.push(sol)
        yield sol
      }
      if (Date.now() - lastYield > 200) {
        lastYield = Date.now()
        yield { checkedParties: checked, totalParties: total, candidates, found: solutions.length, elapsedMs: Date.now() - started, done: false }
      }
    }
  }
  yield { checkedParties: checked, totalParties: total, candidates, found: solutions.length, elapsedMs: Date.now() - started, done: true }
}
