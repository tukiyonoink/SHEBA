import { simulate } from '../engine/simulate'
import { type SimResult, type Plan, type SkillUse, FRONT_SIZE } from '../engine/battleTypes'
import { initialFront, applySwap, plannedLeaves, stepNps } from '../engine/front'
import { type CeSpec, type McSpec, type Effect, type SkillSpec, inGroup } from '../engine/types'
import type { NpAssign } from './assign'
import { isGaugeEffect, isDamageBuff, gaugeDeficit, EPS } from './bounds'
import { computeMetrics } from './metrics'
import { actorsAt, allActors, actorFrontAt, cooldownFree, canTarget, cloneplan, minCooldown, costLimit, planCost, ocOf, planSignature } from './plan'
import { Tracer, waveRatios, moveLabel, moveInfo } from './trace'
import type { SearchInput, CePoolEntry, Solution } from './types'
import { VIRTUAL_KINDS, virtualCeSpec, VIRTUAL_ATK, VIRTUAL_NP, startNpOf, makeVirtualCe, ceDominates } from './virtualCe'

export interface Node {
  plan: Plan
  res: SimResult
  /** 進み具合が上がらなかった手が連続した回数（毎ターンの NP 獲得など、あとで効く手を許すため少しだけ許す） */
  stall: number
  /** 探索木の記録での id（記録しないとき・省かれたときは -1） */
  tid?: number
  /** 探索木の記録用：この手を足す前のプラン */
  from?: Plan
}
/** 進み具合が上がらない手を何手まで続けてよいか */
export const MAX_STALL = 2
/** 全件探索のビームサーチ：幅・反復回数・止まってよい手数 */
export const FULL_BEAM = 48
export const FULL_ITER = 30
export const FULL_STALL = 4
export class Planner {
  sims = 0;
  /** 探索木の記録（デバッグ用。null なら記録しない） */
  tracer: Tracer | null = null;
  /** 解けなかったが惜しかった base（最大限の支援でも届かなかったもの）。強化の提案に使う */
  nears: { base: Plan; progress: number} [] = [];
  private input: SearchInput
  private cePool: CePoolEntry[]
  private supportCes: CeSpec[]
  /** 全件探索：見込みの足切りをゆるめ、礼装の候補・ビームの幅を増やす */
  private full: boolean
  /** 礼装を足す段階：'virtual' = 仮想礼装だけ、'owned' = 所持礼装 */
  private ceStage: 'virtual' | 'owned' = 'owned';

  constructor(input: SearchInput, cePool: CePoolEntry[], supportCes: CeSpec[]) {
    this.input = input
    this.cePool = cePool
    this.supportCes = supportCes
    this.full = !!input.settings.exhaustive
  }

  run(plan: Plan): SimResult {
    this.sims++
    const g = globalThis as any
    if (g.__prof) {
      const t0 = performance.now()
      const r = simulate(plan, this.input.quest, this.input.rel, this.input.settings)
      g.__prof.sim += performance.now() - t0
      g.__prof.n++
      return r
    }
    return simulate(plan, this.input.quest, this.input.rel, this.input.settings)
  }

  /** 失敗箇所を改善しうる追加アクションを列挙 */
  candidates(node: Node, allowCe: boolean): Plan[] {
    const { plan, res } = node
    const T = res.failTurn ?? 1
    const out: Plan[] = []
    const npers = actorsAt(plan, T - 1)
    const allNpers = allActors(plan)
    const gaugeFail = res.failKind === 'gauge'
    const targetsFor = (): number[] => gaugeFail && res.failActor !== undefined ? [res.failActor] : npers.length ? npers : allNpers

    const addSkill = (actor: number | 'mc', slot: number, cd: number, needsTarget: boolean, base: Plan) => {
      for (let t = 1; t <= T; t++) {
        if (actor !== 'mc' && !actorFrontAt(res, actor, t)) continue
        if (!cooldownFree(base.skillUses, actor, slot, t, cd)) continue
        const targets = needsTarget ? targetsFor() : [undefined]
        for (const target of targets) {
          if (target !== undefined && !canTarget(base, res, actor, target, t)) continue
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
        addSkill(i, k, minCooldown(s), s.needsTarget, plan)
      })
    })

    const mcs = plan.mc ? [plan.mc] : this.input.mcs
    for (const mc of mcs) {
      mc.skills.forEach((s, k) => {
        if (!s.relevant) return
        if (gaugeFail && !s.effects.some(isGaugeEffect)) return
        if (!gaugeFail && !s.effects.some((e) => isDamageBuff(e))) return
        const base = plan.mc ? plan : { ...cloneplan(plan), mc }
        addSkill('mc', k, minCooldown(s), s.needsTarget, base)
      })
    }

    // NP 不足のときは、まずスキルで補い、使えるスキルが尽きた（すべて使用済み・CT 中）ときだけ NP 礼装を検討する
    if (allowCe && !(gaugeFail && out.length)) {
      const room = costLimit(this.input.settings) - planCost(plan)
      // 同じ礼装でも凸・レベルが違えば別の礼装（spec.key が違う）として枚数を数える
      const usedCount = new Map<string, number>()
      plan.units.forEach((u, i) => {
        const ce = plan.ces[i]
        if (ce && !u.isSupport) usedCount.set(ce.key, (usedCount.get(ce.key) ?? 0) + 1)
      })
      plan.units.forEach((u, i) => {
        if (plan.ces[i] || u.fixedCe) return
        const isNper = allNpers.includes(i)
        // 控えの礼装は、その騎自身が宝具を撃つときの初期 NP などにしか意味がない
        if (i >= FRONT_SIZE && !isNper) return
        const over = !!this.input.settings.ceOverCount
        const real = u.isSupport ? this.supportCes : this.cePool.filter((c) => over || (usedCount.get(c.spec.key) ?? 0) < c.count).map((c) => c.spec)
        const pool = this.ceStage === 'virtual' ? this.virtualSpecs() : u.allowedCes ? real.filter((c) => u.allowedCes!.includes(c.equipId)) : real
        for (const ce of pool) {
          const sharesBuff = ce.effects.some((e) => e.target === 'ptAll' || e.target === 'ptOther')
          if (!isNper && !sharesBuff) continue
          if (gaugeFail && !ce.effects.some(isGaugeEffect)) continue
          if (!u.isSupport && (ce.cost ?? 0) > room) continue
          const p = cloneplan(plan)
          p.ces[i] = ce
          out.push(p)
        }
      })
    }
    return out
  }

  /** 前衛の変化（自爆・オーダーチェンジ・控えの自動投入）を宝具担当から追って、ターンごとの前衛を返す */
  private timeline(plan: Plan): { start: number[]; after: number[]} [] {
    const oc = ocOf(plan)
    let st = initialFront(plan.units.length)
    const out: { start: number[]; after: number[]} [] = []
    for (let w = 0; w < this.input.quest.waves.length; w++) {
      const start = [...st.front]
      const cur = oc && oc.turn - 1 === w ? applySwap(st, oc.target!, oc.swapIn!) : st
      out.push({ start, after: [...cur.front] })
      // そのターンの終わりに外れる予定の騎（スキルで外れるもの）
      const leavers = plannedLeaves(plan.units, plan.skillUses).filter((x) => x.wave === w)
      st = stepNps(plan.units, cur, plan.npOrder[w] ?? [], leavers, plan.cards?.[w] ?? null)
    }
    return out
  }

  /**
   * 使えるスキル・マスター礼装のスキルを足したプラン（最大限の支援）。これでも倒せない編成は、どう減らしても倒せない。
   * 火力のバフは使えるようになり次第すべて使う。NP を増やすだけのスキルは、NP ゲージが足りないターンに、
   * 不足量を埋められる最小のものから足す（先に使っても宝具で消えるだけなので）。倒せれば minimize で不要な手を削る。
   * 使うと自分に不利な効果（自爆・行動不能・NP 減少）が付くスキルは最後のターンだけ。
   */
  maxPlan(base: Plan, mc: McSpec | null, lazy = false, focus = false): Plan {
    const p = cloneplan(base)
    // focus：対象を取るスキルは、そのターンの宝具担当ではなく、一番多く撃つ騎（前衛にいるとき）に使う
    // （早いターンで宝具を撃つ騎が NP を足りているときに、後のターンの宝具担当へ NP・火力を回すため）
    let focusUnit: number | undefined
    if (focus) {
      const cnt = new Map<number, number>()
      for (const w of base.npOrder.keys()) for (const a of actorsAt(base, w)) cnt.set(a, (cnt.get(a) ?? 0) + 1)
      focusUnit = [...cnt.entries()].sort((x, y) => y[1] - x[1])[0]?.[0]
    }
    p.mc = mc
    if (this.input.settings.allowBrave) p.brave = p.npOrder.map((o) => o.length === 1)
    const W = this.input.quest.waves.length
    const tl = this.timeline(p)
    const oc = ocOf(p)
    const last = new Map<string, number>()
    for (const u of p.skillUses) last.set(`${u.actor}:${u.slot}`, Math.max(u.turn, last.get(`${u.actor}:${u.slot}`) ?? 0))
    const ready = (key: string, cd: number, t: number) => {
      const l = last.get(key)
      return l === undefined || t - l >= Math.max(cd, 1)
    }
    const penalty = (sk: { effects: Effect[]} ) => sk.effects.some((e) => e.kind === 'leave' && !e.optional)
    /** NP ゲージを増やす量（宝具担当に届く分） */
    const gainOf = (sk: { effects: Effect[]} ) => sk.effects.reduce((n, e) => n + (e.kind === 'gainNp' && e.target !== 'enemy' && e.target !== 'enemyAll' ? e.value : 0), 0)
    // 毎ターン NP が増える効果（regainNp）は何ターンにも効くので、NP ゲージの調整には使わず、すぐ使う
    const regains = (sk: { effects: Effect[]} ) => sk.effects.some((e) => e.kind === 'buff' && (e.buffType === 'regainNp' || e.buffType === 'regainNpParty'))
    const gaugeOnly = (sk: { effects: Effect[]} ) => gainOf(sk) > 0 && !regains(sk)

    interface Slot {
      actor: number | 'mc'
      slot: number
      sk: SkillSpec
      leaving: boolean
    }
    // プランが変わらない間は、同じシミュレーション結果を使い回す
    let cached: SimResult | null = null
    const sim = () => (cached ??= this.run(p))
    for (let t = 1; t <= W; t++) {
      const { start, after } = tl[t - 1]
      const np = actorsAt(p, t - 1)
      const targetAfter = np.find((i) => after.includes(i)) ?? after[0]
      const targetStart = np.find((i) => start.includes(i)) ?? start[0]
      const slots: Slot[] = []
      for (const i of new Set([...start, ...after])) {
        const leaving = !!oc && i === oc.target && t === oc.turn
        if (!after.includes(i) && !leaving) continue
        p.units[i].skills.forEach((sk, k) => slots.push({ actor: i, slot: k, sk, leaving }))
      }
      p.mc?.skills.forEach((sk, k) => {
        if (!sk.orderChange) slots.push({ actor: 'mc', slot: k, sk, leaving: false })
      })
      const usable = (x: Slot) => x.sk.relevant && !(penalty(x.sk) && t !== W) && ready(`${x.actor}:${x.slot}`, minCooldown(x.sk), t) &&
        !(x.sk.needsTarget && (x.leaving ? targetStart : targetAfter) === undefined)
      const isMul = (sk: { effects: Effect[]} ) => sk.effects.some((e) => e.kind === 'mulNp')
      const add = (x: Slot, forceTarget?: number) => {
        let target = x.sk.needsTarget ? (x.leaving ? targetStart : targetAfter) : undefined
        if (x.sk.needsTarget) {
          if (forceTarget !== undefined && (x.leaving ? start : after).includes(forceTarget)) target = forceTarget
          else if (focusUnit !== undefined && (x.leaving ? start : after).includes(focusUnit)) target = focusUnit
        }
        const use: SkillUse = { turn: t, actor: x.actor, slot: x.slot, target }
        // NP 倍化は他の NP 獲得のあとに使う（先に使っても溜めた分が倍にならない）。倍化以外はそのターンの倍化の前に入れる
        let at = p.skillUses.length
        if (!isMul(x.sk)) {
          const mulAt = p.skillUses.findIndex((u) => {
            if (u.turn !== t) return false
            const sk = u.actor === 'mc' ? p.mc?.skills[u.slot] : p.units[u.actor]?.skills[u.slot]
            return !!sk && isMul(sk)
          })
          if (mulAt >= 0) at = mulAt
        }
        p.skillUses.splice(at, 0, use)
        cached = null
        last.set(`${x.actor}:${x.slot}`, t)
      }
      // NP を増やさないスキル（火力のバフなど）はすぐ使う
      // 複数ターンで戦う間は、NP を増やすスキルも先に使う（ゲージが溜まったターンに撃つので、ゲージ不足は失敗にならない）
      const multiTurn = inGroup(this.input.quest, t - 1)
      // lazy のときは先に使わず、足りないターンにだけ足す（クールタイムの長いスキルを後のターンに残せる）
      if (!lazy) for (const x of slots) if (usable(x) && (multiTurn || !gaugeOnly(x.sk)) && !isMul(x.sk)) add(x)
      // NP ゲージが足りなければ、不足を埋められる最小のスキル（無ければ最大のもの）から足す
      for (let guard = 0; guard < 12; guard++) {
        const r = sim()
        if (!(r.failKind === 'gauge' && r.failTurn === t)) break
        const need = r.gaugeShort ?? 0
        const pool = slots.filter((x) => usable(x) && gaugeOnly(x.sk))
        pool.sort((a, b) => gainOf(a.sk) - gainOf(b.sk))
        const enough = pool.find((x) => gainOf(x.sk) >= need)
        // 普通のスキルで足りなければ、宝具担当の NP 倍化を最後に足す
        const mul = slots.find((x) => usable(x) && isMul(x.sk) && x.actor === r.failActor)
        const pick = enough ?? (mul && pool.length ? mul : undefined) ?? pool[pool.length - 1] ?? mul
        if (!pick) break
        add(pick, focus && gaugeOnly(pick.sk) && r.failActor !== undefined ? r.failActor : undefined)
      }
      // 火力が足りなければ、まだ使っていないスキル（NP も増やすもの）も足す
      for (let guard = 0; guard < 12; guard++) {
        const r = sim()
        if (!(r.failKind === 'damage' && r.failTurn === t)) break
        const pool = slots.filter((x) => usable(x))
        if (!pool.length) break
        // focus：NP を増やすスキルは、後のターンのゲージ不足のために取っておく（火力のバフを先に足す）
        if (focus) pool.sort((a, b) => Number(gainOf(a.sk) > 0) - Number(gainOf(b.sk) > 0))
        add(pool[0])
      }
    }
    return p
  }

  /**
   * base（編成・宝具担当・必要ならオーダーチェンジ）に対するプランを探す。
   * まず「最大限の支援」で倒せるかを 1 回のシミュレーションで調べ、倒せれば不要な手を削って返す。
   * 礼装が要るときは、宝具担当に強そうな礼装を付けて試す。最大限の支援でもほとんど届かないものは捨てる。
   */
  solve(base: Plan): { plan: Plan; res: SimResult} [] {
    // 成功したプランを返す。全件探索では、礼装つきで成功したときに、礼装なしの解も探して併せて返す（礼装を足した成功が先に見つかると、礼装なしの解が漏れるため）
    const win = (pl: Plan): { plan: Plan; res: SimResult} [] => {
      const m = this.minimize(pl)
      if (!this.full || !m.plan.ces.some(Boolean)) return [m]
      return [m, ...this.search(base, false, FULL_BEAM, FULL_ITER)]
    }
    const mcs: (McSpec | null)[] = base.mc ? [base.mc] : this.input.mcs.length ? this.input.mcs : [null]
    const room = costLimit(this.input.settings) - planCost(base)
    // 礼装を付ける宝具担当：一番多く撃つ騎（同数なら先に撃つ騎）
    const shots = new Map<number, number>()
    for (const w of base.npOrder.keys()) for (const a of actorsAt(base, w)) shots.set(a, (shots.get(a) ?? 0) + 1)
    const primary = [...shots.entries()].sort((x, y) => y[1] - x[1])[0]?.[0]
    // 宝具を撃つ騎が複数いるときは、後のターンの担当に NP・火力を回す作り方も試す
    const focusUseful = shots.size > 1
    // スキルで退場する手を先に決めた編成は、最大限の支援（先に全部使う作り方）が前衛の入れ替わりに合わず低く出やすいので、見込みの足切りをゆるめる
    const leaving = plannedLeaves(base.units, base.skillUses).length > 0
    const scr = leaving ? 0.45 : focusUseful ? 0.75 : 0.85
    let near = 0
    let bestP: Plan | null = null
    const track = (pl: Plan, pr: number) => {
      if (pr > near) {
        near = pr
        bestP = pl
      }
    }
    // 先に、各効果の最大値を合成した仮想の礼装を宝具担当に付けて試す。これでも惜しくない（0.85 未満）なら、どの礼装でも届かないので、
    // 礼装ごとの試行（と、ビームサーチ）を省く
    if (primary !== undefined && !base.ces[primary] && !base.units[primary].fixedCe) {
      const virtual = this.virtualCe(base.units[primary].isSupport)
      let screen = 0
      let possible = false
      for (const mc of mcs) {
        const b = { ...cloneplan(base), ces: base.ces.map((c, i) => (i === primary ? virtual : c)) }
        const p0 = this.maxPlan(b, mc)
        const r0 = this.run(p0)
        screen = Math.max(screen, r0.progress)
        if (r0.ok) possible = true
        if (!r0.ok && p0.skillUses.length > 3) {
          const r1 = this.run(this.maxPlan(b, mc, true))
          screen = Math.max(screen, r1.progress)
          if (r1.ok) possible = true
        }
        if (!r0.ok && focusUseful) {
          for (const lz of [false, true]) {
            const rf = this.run(this.maxPlan(b, mc, lz, true))
            screen = Math.max(screen, rf.progress)
            if (rf.ok) possible = true
          }
        }
      }
      if (!possible && !this.full && screen < scr) {
        if (screen >= 0.8 && this.nears.length < (this.full ? 4000 : 400)) this.nears.push({ base, progress: screen })
        return []
      }
    }
    for (const mc of mcs) {
      // 礼装なし → 宝具担当に強そうな礼装を 1 枚ずつ付けて、最大限の支援で倒せるかを試す
      const variants: (CeSpec | null)[] = [null]
      // 礼装なしで足りなければ、仮想礼装（ATK・NP だけ。効果は自由）→ 所持礼装の順に試す
      if (primary !== undefined && !base.ces[primary] && !base.units[primary].fixedCe) {
        variants.push(...this.virtualSpecs())
        variants.push(...this.ceCandidates(room, base.units[primary].isSupport, undefined, gaugeDeficit(base.units, base.npOrder as NpAssign, this.input, primary), base.units[primary].allowedCes).map((c) => c.spec))
      }
      for (const ce of variants) {
        const b = ce ? { ...cloneplan(base), ces: base.ces.map((c, i) => (i === primary ? ce : c)) } : base
        const p0 = this.maxPlan(b, mc)
        const r0 = this.run(p0)
        if (r0.ok) return win(p0)
        track(p0, r0.progress)
        if (focusUseful) {
          for (const lz of [false, true]) {
            const pf = this.maxPlan(b, mc, lz, true)
            const rf = this.run(pf)
            if (rf.ok) return win(pf)
            track(pf, rf.progress)
          }
        }
        // 先に全部使うとクールタイムで後のターンに使えないことがあるので、足りないターンにだけ足す作り方も試す
        if (p0.skillUses.length > 3) {
          const p1 = this.maxPlan(b, mc, true)
          const r1 = this.run(p1)
          if (r1.ok) return win(p1)
          track(p1, r1.progress)
          // 足りないターンにだけ足した作り方は、威力を上げるスキルを使い残すことがある。使い残しを、悪くならない限り足していく
          if (r1.progress >= 0.9) {
            let cur = p1
            let curProgress = r1.progress
            for (const u of p0.skillUses) {
              if (cur.skillUses.some((x) => x.actor === u.actor && x.slot === u.slot)) continue
              const cand = cloneplan(cur)
              cand.skillUses.push({ ...u })
              const rc = this.run(cand)
              if (rc.ok) return win(cand)
              if (rc.progress >= curProgress) {
                cur = cand
                curProgress = rc.progress
              }
            }
            near = Math.max(near, curProgress)
          }
        }
      }
    }
    // 宝具担当が複数いるとき：主担当以外にも、NP ゲージを増やす礼装（開始時 NP など）を付けた編成も試す
    // （早いターンの担当は礼装でゲージを持たせ、スキルの NP 配りを後のターンの担当に回せる）
    const gce = focusUseful && primary !== undefined && !base.units[primary].isSupport ? this.gaugeCe() : null
    if (gce) {
      const others = allActors(base).filter((a) => a !== primary && !base.units[a].isSupport && !base.ces[a])
      if (others.length && (gce.cost ?? 0) * others.length <= room) {
        const pool = this.ceCandidates(room - (gce.cost ?? 0) * others.length, false, this.full ? Infinity : 40).map((c) => c.spec).filter((c) => c.key !== gce.key)
        const virtual = this.virtualCe(false)
        for (const mc of mcs) {
          // 先に、主担当に仮想の礼装を付けて見込みを確かめる（惜しくなければ、礼装ごとの試行を省く）
          let screenMax = 0
          {
            const vb = { ...cloneplan(base), ces: base.ces.map((c, i) => (i === primary ? virtual : others.includes(i) ? gce : c)) }
            for (const [lz, fc] of [[false, true], [true, true]] as const) screenMax = Math.max(screenMax, this.run(this.maxPlan(vb, mc, lz, fc)).progress)
          }
          if (screenMax < 0.7) continue
          for (const ce of [null, ...pool]) {
            const ces = base.ces.map((c, i) => (i === primary && ce ? ce : others.includes(i) ? gce : c))
            const b = { ...cloneplan(base), ces }
            for (const [lz, fc] of [[false, false], [false, true], [true, true]] as const) {
              const pp = this.maxPlan(b, mc, lz, fc)
              const rr = this.run(pp)
              if (rr.ok) return win(pp)
              track(pp, rr.progress)
            }
          }
        }
      }
    }
    const s0 = this.sims
    const beamBase = this.input.settings.allowBrave ? { ...base, brave: base.npOrder.map((o) => o.length === 1) } : base
    const allowCeBeam = this.full || leaving
    const beam = () => this.search(beamBase, allowCeBeam, this.full ? FULL_BEAM : leaving ? 16 : 4, this.full ? FULL_ITER : leaving ? 20 : 8)
    let res: { plan: Plan; res: SimResult} [] = []
    if (this.full || near >= scr) {
      // 礼装を足すときは、仮想礼装だけで解けるかを先に見て、解けなければ所持礼装を足す
      if (allowCeBeam && this.input.settings.virtualCe !== false) {
        this.ceStage = 'virtual'
        try {
          res = beam()
        } finally {
          this.ceStage = 'owned'
        }
      }
      if (!res.length) res = beam()
    }
    if (!res.length && focusUseful && bestP && (this.full || near >= 0.7)) res = this.repair(bestP, this.full ? 16 : 8)
    { const g = globalThis as any; if (g.__prof) { g.__prof.beam = (g.__prof.beam ?? 0) + (this.sims - s0); g.__prof.solves = (g.__prof.solves ?? 0) + 1; if (near >= 0.85) g.__prof.beamN = (g.__prof.beamN ?? 0) + 1}  }
    if (!res.length && near >= (this.full ? 0.5 : 0.8) && this.nears.length < (this.full ? 4000 : 400)) this.nears.push({ base, progress: near })
    return res
  }

  private gaugeCeCache: CeSpec | null | undefined
  /** 自分に NP ゲージを足す効果が一番大きい礼装（コストが低いものを優先） */
  private gaugeCe(): CeSpec | null {
    if (this.gaugeCeCache !== undefined) return this.gaugeCeCache
    let best: CeSpec | null = null
    let bv = 0
    for (const c of this.cePool) {
      const v = c.spec.effects.reduce((n, e) => n + (e.kind === 'gainNp' && e.target !== 'enemy' && e.target !== 'enemyAll' ? e.value : 0), 0)
      if (v > bv || (v === bv && best && v > 0 && (c.spec.atk > best.atk || (c.spec.atk === best.atk && (c.spec.cost ?? 0) < (best.cost ?? 0))))) {
        best = c.spec
        bv = v
      }
    }
    return (this.gaugeCeCache = best)
  }

  /** 仮想礼装（ATK だけ・NP だけ・両方）。最大の値で試し、解が見つかったあとに必要な最小の値まで下げる */
  private virtualSpecCache: CeSpec[] | null = null;
  private virtualSpecs(): CeSpec[] {
    if (this.input.settings.virtualCe === false) return []
    return (this.virtualSpecCache ??= VIRTUAL_KINDS.map((k) => virtualCeSpec(k, k === 'np' ? 0 : VIRTUAL_ATK, k === 'atk' ? 0 : VIRTUAL_NP)))
  }

  /** 仮想礼装を使った解の、仮想礼装に求める値を必要な最小まで下げる（ATK は 50 刻み、NP は 5% 刻みの二分探索） */
  refineVirtual(plan: Plan): { plan: Plan; res: SimResult; info: NonNullable<Solution['virtualCe']>}  {
    let cur = plan
    let res = this.run(cur)
    const info: NonNullable<Solution['virtualCe']> = []
    plan.ces.forEach((ce, i) => {
      if (!ce?.virtual) return
      const kind = ce.virtual
      let atk = ce.atk
      let np = startNpOf(ce)
      const ok = (a: number, n: number) => {
        const p = { ...cloneplan(cur), ces: cur.ces.map((c, j) => (j === i ? virtualCeSpec(kind, a, n) : c)) }
        const r = this.run(p)
        return r.ok ? p : null
      }
      const minimize = (hi: number, step: number, test: (v: number) => Plan | null) => {
        let lo = -1
        let h = Math.ceil(hi / step)
        while (h - lo > 1) {
          const mid = Math.floor((lo + h) / 2)
          if (test(mid * step)) h = mid
          else lo = mid
        }
        return Math.min(hi, h * step)
      }
      if (kind !== 'np') atk = minimize(atk, 50, (v) => ok(v, np))
      if (kind !== 'atk') np = minimize(np, 500, (v) => ok(atk, v))
      const fin = ok(atk, np)
      if (fin) {
        cur = fin
        res = this.run(cur)
      }
      const spec = cur.ces[i]!
      const matches = this.cePool
        .map((c) => c.spec)
        .filter((c) => !c.virtual && c.atk >= (kind === 'np' ? 0 : atk) && startNpOf(c) >= (kind === 'atk' ? 0 : np) && (!plan.units[i].allowedCes || plan.units[i].allowedCes!.includes(c.equipId)))
        .map((c) => c.name)
      info.push({ unit: i, label: spec.name, matches: [...new Set(matches)].slice(0, 12) })
    })
    return { plan: cur, res, info }
  }

  private virtuals: { own?: CeSpec; support?: CeSpec}  = {};
  /** 礼装プールの各効果の最大値を合成した仮想の礼装（足切り用。条件・コストは無視する） */
  private virtualCe(support: boolean): CeSpec {
    const k = support ? 'support' : 'own'
    return (this.virtuals[k] ??= makeVirtualCe([...(support ? this.supportCes : this.cePool.map((c) => c.spec)), ...this.virtualSpecs()]))
  }

  private ceRank: { own: { spec: CeSpec} [] | null; support: { spec: CeSpec} [] | null}  = { own: null, support: null };
  private ceCandidates(room: number, support = false, n = this.full ? Infinity : 5, deficit?: number, allowed?: number[]): { spec: CeSpec} [] {
    const k = support ? 'support' : 'own'
    if (!this.ceRank[k]) {
      // 礼装の見込みの価値（与ダメージの %換算）。ATK は攻撃役の ATK を 1.1 万程度とみなして割る
      const sum = (c: CeSpec, types: string[], div: number) => c.effects.reduce((n, e) => (e.kind === 'buff' && e.target !== 'enemy' && e.target !== 'enemyAll' && types.includes(e.buffType) ? n + e.value / div : n), 0)
      const gauge = (c: CeSpec) => c.effects.reduce((n, e) => (e.kind === 'gainNp' && e.target !== 'enemy' && e.target !== 'enemyAll' ? n + e.value / 100 : n), 0)
      const damage = (c: CeSpec) => c.atk / 110 + sum(c, ['upNpdamage'], 16) + sum(c, ['upCommandall', 'upCommandatk', 'upAtk'], 14) + sum(c, ['upDamage'], 20) + sum(c, ['upChagetd'], 30)
      const value = (c: CeSpec) => damage(c) + gauge(c)
      const specs0 = support ? this.supportCes : this.cePool.map((c) => c.spec)
      // 下位互換（効果・ATK が劣り、コストも同じか高い）の礼装は候補から外す。コストが低い礼装は下位互換にしない
      const specs = specs0.filter((x) => !specs0.some((y) => y !== x && ceDominates(y, x)))
      const lim = this.full ? specs.length : 40
      const by = (f: (c: CeSpec) => number) => [...specs].sort((x, y) => f(y) - f(x)).slice(0, lim)
      // 総合・威力（宝具威力・カード威力・攻撃力・ATK）・ゲージ（開始時 NP など）の 3 つの順位を交互に取る
      // （ATK の高い礼装ばかりが上位に並び、宝具威力アップの礼装が候補から漏れないように）
      const lists = [by(value), by((c) => sum(c, ['upNpdamage', 'upCommandall', 'upCommandatk', 'upAtk', 'upDamage'], 10) + c.atk / 400), by(gauge).filter((c) => gauge(c) > 0)]
      const merged: CeSpec[] = []
      for (let i = 0; i < lim; i++) for (const l of lists) if (l[i] && !merged.includes(l[i])) merged.push(l[i])
      // 全件探索では、3 つの順位に入らなかった礼装も最後に足す（足切りされた礼装を無くす）
      if (this.full) for (const c of specs) if (!merged.includes(c)) merged.push(c)
      this.ceRank[k] = merged.slice(0, lim).map((spec) => ({ spec }))
    }
    const list = this.ceRank[k]!.filter((c) => (support || (c.spec.cost ?? 0) <= room) && (!allowed || allowed.includes(c.spec.equipId)))
    if (deficit === undefined) return list.slice(0, n)
    // NP 礼装の段階づけ（並べ替えだけで、候補は減らさない）：
    // 礼装なしで NP が足りないなら、足りる NP 礼装を先に。最初から足りるなら、火力の礼装を先に（NP だけの礼装は後ろ）
    const gain = (c: CeSpec) => c.effects.reduce((m, e) => (e.kind === 'gainNp' && e.target !== 'enemy' && e.target !== 'enemyAll' && e.rate >= 1000 ? m + e.value : m), 0)
    const dmg = (c: CeSpec) => c.effects.some((e) => isDamageBuff(e))
    const first = deficit > 0 ? (c: { spec: CeSpec} ) => gain(c.spec) >= deficit : (c: { spec: CeSpec} ) => dmg(c.spec) || gain(c.spec) === 0
    return [...list.filter(first), ...list.filter((c) => !first(c))].slice(0, n)
  }

  /**
   * 惜しいプランの山登り：スキルを使う回を別のターンに動かす・対象を変える・外す、のうち一番進むものを選び続ける。
   * 最大限の支援は火力のバフを先に使い切るので、NP ゲージを増やすスキルの使い所（どのターンに回すか）は、ここで直す。
   */
  repair(plan: Plan, rounds = 8): { plan: Plan; res: SimResult} [] {
    let cur = plan
    let best = this.run(cur)
    const W = this.input.quest.waves.length
    for (let round = 0; round < rounds; round++) {
      let bestNext: { p: Plan; r: SimResult } | null = null
      const consider = (p: Plan) => {
        p.skillUses.sort((a, b) => a.turn - b.turn)
        const r = this.run(p)
        if (r.failKind === 'cooldown' || r.failKind === 'invalid') return
        if (r.ok || r.progress > (bestNext?.r.progress ?? best.progress) + EPS) bestNext = { p, r }
      }
      cur.skillUses.forEach((u, i) => {
        if (u.swapIn !== undefined) return
        for (let t = 1; t <= W; t++) {
          if (t === u.turn) continue
          const p = cloneplan(cur)
          p.skillUses[i] = { ...u, turn: t }
          consider(p)
        }
        const sk = u.actor === 'mc' ? cur.mc?.skills[u.slot] : cur.units[u.actor]?.skills[u.slot]
        if (sk?.needsTarget)
          for (let tg = 0; tg < cur.units.length; tg++) {
            if (tg === u.target) continue
            const p = cloneplan(cur)
            p.skillUses[i] = { ...u, target: tg }
            consider(p)
          }
        const p = cloneplan(cur)
        p.skillUses.splice(i, 1)
        consider(p)
      })
      if (!bestNext) break
      const nb = bestNext as { p: Plan; r: SimResult} 
      if (nb.r.ok) return [this.minimize(nb.p)]
      cur = nb.p
      best = nb.r
    }
    return []
  }

  /**
   * 成功プランの礼装を外す・下位の礼装に替えても同じ成績（成功・評価項目が同じ）になるかを調べ、提案の文を返す。
   * 余裕が大きいときの「礼装なしでも可」「下位互換の△△でも可」（候補は所持している礼装だけ）。
   */
  ceAlternatives(plan: Plan): string[] {
    const settings = this.input.settings
    const base = this.run(plan)
    if (!base.ok) return []
    const ref = JSON.stringify(computeMetrics(plan, base, settings))
    const out: string[] = []
    plan.ces.forEach((ce, i) => {
      if (!ce || plan.units[i].isSupport) return
      const name = plan.units[i].name
      const test = (c: CeSpec | null) => {
        const p = cloneplan(plan)
        p.ces[i] = c
        const r = this.run(p)
        return r.ok && JSON.stringify(computeMetrics(p, r, settings)) === ref
      }
      if (test(null)) {
        out.push(`${name}：礼装なしでも可（空いた枠に絆・ドロップ礼装などを付けられます）`)
        return
      }
      const used = new Set(plan.ces.filter((c): c is CeSpec => !!c).map((c) => c.key))
      const lower = this.cePool
        .map((c) => c.spec)
        .filter((c) => c.key !== ce.key && !used.has(c.key) && (c.cost ?? 0) <= (ce.cost ?? 0) && c.atk <= ce.atk)
        .sort((a, b) => b.atk - a.atk)
        .slice(0, this.full ? 30 : 8)
      const ok = lower.filter((c) => test(c)).slice(0, 3)
      if (ok.length) out.push(`${name}：${ce.name} の代わりに ${ok.map((c) => c.name).join('・')} でも可`)
    })
    return out
  }

  /**
   * 成功プランの各スキルの使用を、結果が変わらない範囲でできるだけ後のターンへずらす（遅延正規化）。
   * 手番だけ違う同じ意味の解を 1 つにまとめるため（人が手で組む手順にも近い）。
   * 成功のまま・評価項目（スキル数・演出時間など）が同じなら採用する。
   */
  lateShift(plan: Plan): { plan: Plan; res: SimResult}  {
    let cur = cloneplan(plan)
    let res = this.run(cur)
    if (!res.ok) return { plan: cur, res }
    const settings = this.input.settings
    const same = (a: Plan, ra: SimResult, b: Plan, rb: SimResult) => JSON.stringify(computeMetrics(a, ra, settings)) === JSON.stringify(computeMetrics(b, rb, settings))
    let changed = true
    while (changed) {
      changed = false
      const order = cur.skillUses.map((_, i) => i).sort((x, y) => cur.skillUses[y].turn - cur.skillUses[x].turn)
      for (const i of order) {
        // 戦闘が終わったターンより後ろへは動かさない（実行されない手になるため）
        for (let t = res.turns.length; t > cur.skillUses[i].turn; t--) {
          const p = cloneplan(cur)
          p.skillUses[i] = { ...p.skillUses[i], turn: t }
          const r = this.run(p)
          if (r.ok && same(cur, res, p, r)) {
            cur = p
            res = r
            changed = true
            break
          }
        }
      }
    }
    return { plan: cur, res }
  }

  /** 成功プランから不要なスキル・礼装・マスター礼装を取り除く */
  minimize(plan: Plan): { plan: Plan; res: SimResult}  {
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
      // ブレイブチェインが要らないターンは外す
      for (let w = 0; w < (cur.brave?.length ?? 0); w++) {
        if (!cur.brave![w]) continue
        const p = cloneplan(cur)
        p.brave![w] = false
        const r = this.run(p)
        if (r.ok) {
          cur = p
          res = r
          changed = true
        }
      }
      // 複数ターンで戦うときは、撃たなくてもよい宝具担当も外す
      const multiSlots = cur.npOrder.map((_, w) => w).filter((w) => inGroup(this.input.quest, w))
      for (const a of new Set(multiSlots.flatMap((w) => cur.npOrder[w]))) {
        const p = cloneplan(cur)
        for (const w of multiSlots) p.npOrder[w] = p.npOrder[w].filter((x) => x !== a)
        if (multiSlots.every((w) => p.npOrder[w].length === 0)) continue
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

  search(base: Plan, allowCe: boolean, beamWidth = 4, maxIter = 14): { plan: Plan; res: SimResult} [] {
    const first = this.run(base)
    const tr = this.tracer
    const rootId = tr ? tr.node({ parent: -1, iter: 0, move: '出発点', progress: first.progress, waves: waveRatios(first, this.input.quest), fail: first.failKind ?? '', success: first.ok }) : -1
    if (first.ok) return [this.minimize(base)]
    let beam: Node[] = [{ plan: base, res: first, stall: 0, tid: rootId }]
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
          if (r.ok) {
            successes.push(p)
            tr?.node({ parent: node.tid ?? -1, iter: iter + 1, move: moveLabel(node.plan, p), info: moveInfo(node.plan, p), progress: r.progress, waves: waveRatios(r, this.input.quest), fail: '', success: true })
          } else if (r.failKind !== 'cooldown' && r.failKind !== 'invalid') {
            const better = r.progress > node.res.progress + EPS
            // 同じ位置（または少し後ろ）で止まる手も、少しだけ続けて許す。途中で別のスキルを足して初めて効く手がある
            if (better || (r.progress >= node.res.progress - EPS && node.stall < (this.full ? FULL_STALL : MAX_STALL)))
              next.push({ plan: p, res: r, stall: better ? 0 : node.stall + 1, tid: node.tid, from: node.plan })
            else tr?.drop(node.tid ?? -1)
          } else tr?.drop(node.tid ?? -1)
        }
      }
      if (successes.length) break
      next.sort((a, b) => b.res.progress - a.res.progress || a.stall - b.stall || a.plan.skillUses.length - b.plan.skillUses.length)
      beam = next.slice(0, beamWidth)
      if (tr) {
        // 木には、ビームに残った手だけを記録する（幅からあふれた手は、親の「残さなかった数」に数える）
        for (const n of next.slice(beamWidth)) tr.drop(n.tid ?? -1)
        for (const n of beam) {
          const parent = n.tid ?? -1
          n.tid = tr.node({ parent, iter: iter + 1, move: moveLabel(n.from!, n.plan), info: moveInfo(n.from!, n.plan), progress: n.res.progress, waves: waveRatios(n.res, this.input.quest), fail: n.res.failKind ?? '', success: false })
        }
      }
    }
    const out: { plan: Plan; res: SimResult} [] = []
    const outSig = new Set<string>()
    for (const s of successes.slice(0, this.full ? successes.length : 6)) {
      const m = this.minimize(s)
      const sig = planSignature(m.plan)
      if (outSig.has(sig)) continue
      outSig.add(sig)
      out.push(m)
    }
    return out
  }
}
