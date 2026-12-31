// 編成探索。
// 1. 前衛 3 騎の組み合わせを列挙し、「全スキル＋最強礼装」でも倒せない編成を枝刈りする
// 2. 残った編成について、wave ごとの宝具担当を決め、スキル・礼装・マスター礼装を
//    「失敗した箇所を直す」形で少しずつ足していく（ビームサーチ）
// 3. 成功したプランから不要なスキル・礼装を取り除き、評価基準で並べる
// 4. 設定でオーダーチェンジを許すときは、時間の残りで「前衛 3 騎＋控え 1 騎、礼装スキルで 1 回入れ替える」
//    編成も探す（CT が 13 ターン以上なので 1 回だけ。サポートは入れ替えない）
import { STEP_PHASES, type StepEvent } from './steps'
import { FRONT_SIZE, type SimResult, type Plan, type SkillUse } from '../engine/battleTypes'
import { initialFront, leaverOf, skillLeavesOf, type FrontState } from '../engine/front'
import type { McSpec, UnitSpec } from '../engine/types'
import { Tracer, type TraceParty } from './trace'
import type { NearMiss, SearchCheckpoint, SearchInput, SearchProgress, Solution, Suggestion } from './types'
import { computeMetrics } from './metrics'
import { makeVirtualCe, VIRTUAL_ATK, VIRTUAL_NP, virtualCeSpec } from './virtualCe'
import { combinations, costLimit, npLabel, ocOf, planSignature, unitsCost } from './plan'
import { buildNpDb, canDamage, cardUpperBound, damageRatio, gaugeSurplus, makeVirtualHelper, relevantSkillScore, upperBoundRatio } from './bounds'
import { npAssignments, type NpAssign, type SLeave } from './assign'
import { Planner } from './planner'
import { choose2, nearMisses, suggest } from './suggest'

export function* searchParties(input: SearchInput): Generator<SearchProgress | Solution | Suggestion | NearMiss | SearchCheckpoint | StepEvent, void, unknown> {
  const doneKeys = new Set(input.resume?.done ?? [])
  if (input.settings.extraOnly) {
    yield* extraSearch(input)
    return
  }
  const started = Date.now()
  const { settings } = input
  const full = !!settings.exhaustive
  const stepMode = !!settings.stepMode
  const T = stepMode ? Infinity : full ? (settings.exhaustiveLimitMs ?? 600_000) : settings.timeLimitMs
  const maxResults = full ? Infinity : settings.maxResults
  const cuts = { cost: 0, damage: 0, supply: 0, db: 0 }
  const cePool = input.ces.filter((c) => c.spec.relevant || c.spec.atk >= 1000)
  const virtualCe = makeVirtualCe([...cePool.map((c) => c.spec), ...input.supportCes, ...(settings.virtualCe === false ? [] : [virtualCeSpec('both', VIRTUAL_ATK, VIRTUAL_NP)])])
  const planner = new Planner(input, cePool, input.supportCes)
  const tracer = settings.trace && input.onTrace ? new Tracer(input.onTrace) : null
  planner.tracer = tracer
  const viableRec = new Map<UnitSpec[], TraceParty>()
  const keysOf = (us: UnitSpec[]) => us.map((u) => u.key)
  const waveCount = input.quest.waves.length
  const maxCost = costLimit(settings)

  // 攻撃役になれる騎（最良の支援 2 騎・最強礼装があっても倒せない wave がある騎は、その wave の宝具担当にしない）
  const allUnits = [...input.owned, ...input.supports]
  const attackerOk = new Map<UnitSpec, boolean[]>()
  /** 最良の支援があるときの余裕（wave ごとの与ダメージ/HP の最小値）。大きいほど有力な攻撃役 */
  const attackerMargin = new Map<UnitSpec, number>()
  if (allUnits.length) {
    const helper = makeVirtualHelper(allUnits, allUnits[0])
    for (const u of allUnits) {
      if (!canDamage(u)) continue
      const ratios = input.quest.waves.map((_, w) => upperBoundRatio([u, helper, helper], 0, w, input, virtualCe, false))
      attackerOk.set(u, ratios.map((r) => r >= 1))
      attackerMargin.set(u, Math.min(...ratios))
    }
  }
  const possible = (u: UnitSpec, w: number) => attackerOk.get(u)?.[w] ?? false
  /** 宝具火力 DB（フェイズ 1-2）：騎ごとの wave 別の最大の与ダメージ比と、特攻が当たる敵がいるか */
  const npDb = settings.npDb && !settings.allowCardWave ? buildNpDb(input, attackerOk, attackerMargin) : null
  const canAttack = (u: UnitSpec) => attackerOk.get(u)?.some(Boolean) ?? false

  // 役に立たない騎（攻撃役にも支援役にもならない）は外し、強そうな順に並べる（時間切れでも有力な編成から調べられるように）
  const score = (u: UnitSpec) => (canAttack(u) ? 1000 + (attackerMargin.get(u) ?? 0) * 100 : 0) + relevantSkillScore(u) * 10 + (canDamage(u) ? 1 : 0)
  const useful = (u: UnitSpec) => canAttack(u) || u.skills.some((s) => s.relevant) || !!leaverOf(u)
  const byScore = (a: UnitSpec, b: UnitSpec) => score(b) - score(a)
  // 役に立たない騎でも、編成の頭数合わせ（3 騎そろえる）には要る。コストの安い順に 2 騎だけ残す
  const fillers = input.owned.filter((u) => !useful(u)).sort((a, b) => (a.cost ?? 0) - (b.cost ?? 0)).slice(0, 2)
  const owned = [...input.owned.filter(useful).sort(byScore), ...fillers]
  const supports = input.supports.filter(useful).sort(byScore)

  const ocMcs = settings.allowOrderChange ? input.mcs.filter((m) => m.skills.some((s) => s.orderChange)) : []
  const ocEnabled = ocMcs.length > 0 && waveCount >= 2
  const hasSuicide = [...owned, ...supports].some((u) => leaverOf(u)) && owned.length >= 3
  const quadEnabled = ocEnabled || hasSuicide
  const enumLimit = T * (quadEnabled ? ENUM_SHARE : 0.4)
  const regularLimit = T * (quadEnabled ? REGULAR_SHARE : 1)

  const solutions: Solution[] = []
  const seen = new Set<string>()
  let checked = 0
  let candidates = 0
  const shardCount = Math.max(1, input.shard?.count ?? 1)
  const shardIndex = input.shard?.index ?? 0
  const hashOf = (s: string) => {
    let h = 2166136261
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
    return h >>> 0
  }
  const mine = (key: string) => shardCount === 1 || hashOf(key) % shardCount === shardIndex
  let total = Math.ceil(((owned.length >= 3 ? (owned.length * choose2(owned.length - 1)) / 3 : 0) + supports.length * choose2(owned.length)) / shardCount)
  let lastYield = Date.now()
  let phase: SearchProgress['phase'] = 'party'
  const progress = (done: boolean): SearchProgress => ({
    phase,
    checkedParties: checked,
    totalParties: total,
    candidates,
    found: solutions.length,
    elapsedMs: Date.now() - started,
    done,
    ...(full && Date.now() - started > T ? { timedOut: true } : {}),
    cuts: { ...cuts },
  })
  const due = () => {
    if (Date.now() - lastYield <= 200) return false
    lastYield = Date.now()
    tracer?.flush()
    return true
  }

  // ステップ実行：区切りで探索木と進み具合を送ってから、StepEvent を出して止まる（stepMode のときだけ）
  const stepCount = new Map<number, number>()
  const nameOf = (us: UnitSpec[]) => us.map((u) => u.name + (u.isSupport ? '（サポート）' : '')).join('・')
  const stepEv = function* (phase: number, make: () => { title: string; lines: string[]; total?: number }): Generator<SearchProgress | StepEvent> {
    if (!stepMode) return
    const n = (stepCount.get(phase) ?? 0) + 1
    stepCount.set(phase, n)
    tracer?.flush()
    yield progress(false)
    const { title, lines, total: stepTotal } = make()
    yield { stepInfo: { phase, phaseName: STEP_PHASES[phase - 1], step: n, ...(stepTotal !== undefined ? { stepTotal } : {}), title, lines, found: solutions.length } }
  }
  const CUT_LABEL = { cost: 'コスト超過で足切り', db: '宝具火力 DB で足切り（どの wave も撃てる騎がいない）', damage: '火力不足で足切り（1 wave 目を倒せる攻撃役がいない）', supply: 'NP 供給不足で足切り（宝具担当を割り当てられない）', viable: '通過（宝具担当の割り当てあり）' } as const

  // 上限チェックの結果（同じ並びの前衛・同じ wave なら共通）
  const ubCache = new Map<string, boolean>()
  const ubCheck = (units: UnitSpec[], actor: number, wave: number) => {
    const key = `${units.map((u) => u.key).join(',')}:${actor}:${wave}`
    let v = ubCache.get(key)
    if (v === undefined) {
      v = upperBoundRatio(units, actor, wave, input, virtualCe, wave === 0) >= 1
      ubCache.set(key, v)
    }
    return v
  }
  // 上限チェックの対象：その wave の前衛と、それまでに前衛から外れた騎（外れる前に使ったスキルが残っているので）
  const ubFor = (units: UnitSpec[], st: FrontState, actor: number, wave: number) =>
    ubCheck([...st.front, ...st.gone].map((i) => units[i]), st.front.indexOf(actor), wave)
  // 宝具を撃たずに通常カード 3 枚＋Extra Attack で倒せるかの上限チェック（同じ並びの前衛・同じ wave なら共通）
  const cardCache = new Map<string, boolean>()
  const cardFor = (units: UnitSpec[], st: FrontState, actor: number, wave: number) => {
    const group = [...st.front, ...st.gone].map((i) => units[i])
    const idx = st.front.indexOf(actor)
    const key = `${group.map((u) => u.key).join(',')}:${idx}:${wave}`
    let v = cardCache.get(key)
    if (v === undefined) {
      v = cardUpperBound(group, idx, wave, input, virtualCe)
      cardCache.set(key, v)
    }
    return v
  }
  const assignsFor = (units: UnitSpec[], swap: { wave: number; out: number; inn: number } | null, sleaves: SLeave[] = []) =>
    npAssignments(
      units,
      input,
      swap,
      (actor, wave, st) => ubFor(units, st, actor, wave),
      possible,
      full ? Infinity : 200,
      settings.allowCardWave ? (actor, wave, st) => cardFor(units, st, actor, wave) : undefined,
      sleaves,
    )

  const record = function* (plan0: Plan, res0: SimResult): Generator<Solution> {
    // 全件探索は、手番だけ違う同じ意味の解を 1 つにまとめる（スキルの使用を後ろへずらした形に揃える）
    const shifted0 = full ? planner.lateShift(plan0) : { plan: plan0, res: res0 }
    // 仮想礼装を使った解は、仮想礼装に求める値を必要な最小まで下げる
    const hasVirtual = shifted0.plan.ces.some((c) => c?.virtual)
    const refined = hasVirtual ? planner.refineVirtual(shifted0.plan) : null
    const shifted = refined ? { plan: refined.plan, res: refined.res } : shifted0
    const res = shifted.res
    // 必要な NP が足りず発動しなかったスキル（シミュレータが飛ばしたもの）は、解の手順に残さない
    const useKey = (u: SkillUse) => `${u.turn}:${u.actor}:${u.slot}`
    const done = new Set(res.turns.flatMap((t) => t.skills.map(useKey)))
    const plan = { ...shifted.plan, skillUses: shifted.plan.skillUses.filter((u) => done.has(useKey(u)) || u.turn > res.turns.length) }
    const sig = planSignature(plan)
    if (seen.has(sig)) return
    seen.add(sig)
    const sol: Solution = { plan, sim: res, metrics: computeMetrics(plan, res, settings), signature: sig }
    if (plan.ces.some((c) => c && !c.virtual)) {
      const alt = planner.ceAlternatives(plan)
      if (alt.length) sol.ceAlt = alt
    }
    if (refined?.info.length) sol.virtualCe = refined.info
    solutions.push(sol)
    yield sol
  }

  // 1 wave 目を倒せる前衛と、最後まで前衛だけで倒せる編成（上限チェックで絞り込む）
  const front0: UnitSpec[][] = []
  const viable: { party: UnitSpec[]; assigns: NpAssign[]; surplus: number; margin: number }[] = []
  const withSurplus = (units: UnitSpec[], assigns: NpAssign[]) => {
    const scored = assigns.map((o) => ({ o, v: gaugeSurplus(units, o, input, ceGain) })).filter((x) => x.v >= 1)
    scored.sort((a, b) => b.v - a.v)
    return { assigns: scored.map((x) => x.o), surplus: scored.length ? scored[0].v : 0 }
  }
  const cap = (v: number) => Math.min(v, 2)
  // 編成の与ダメージの余裕：全スキル・最強礼装で、各 wave を一番強く殴れる騎が与えるダメージ/HP の、wave ごとの最小値。大きいほど有望
  const partyMargin = (party: UnitSpec[]) => {
    let worst = Infinity
    for (let w = 0; w < waveCount; w++) {
      let best = 0
      party.forEach((u, i) => {
        if (possible(u, w)) best = Math.max(best, damageRatio(party, i, w, input, virtualCe))
      })
      worst = Math.min(worst, best)
    }
    return Number.isFinite(worst) ? worst : 0
  }
  const ceGain = virtualCe.effects.reduce((n, e) => n + (e.kind === 'gainNp' ? e.value : 0), 0)
  // 足切りで落とした編成のうち、攻撃役の余裕（全スキル・最強礼装の与ダメージ/HP の最小値）が大きいもの：解が無いときの惜しい編成の候補
  const cutNear: { score: number; party: UnitSpec[] }[] = []
  const noteCut = (party: UnitSpec[]) => {
    let bi = -1
    let score = 0
    party.forEach((u, i) => {
      const m = attackerMargin.get(u)
      if (m !== undefined && m > score) {
        score = m
        bi = i
      }
    })
    if (bi < 0 || score < 0.3) return
    if (cutNear.length >= 40 && score <= cutNear[cutNear.length - 1].score) return
    cutNear.push({ score, party })
    cutNear.sort((a, b) => b.score - a.score)
    if (cutNear.length > 40) cutNear.pop()
  }
  const consider = (party: UnitSpec[]): keyof typeof CUT_LABEL => {
    checked++
    if (unitsCost(party) > maxCost) {
      cuts.cost++
      tracer?.cut(keysOf(party), 'cost')
      return 'cost'
    }
    // 宝具火力 DB：どれかの wave を撃てる騎が編成にいなければ、宝具担当を決められない
    if (npDb && !npDb.covers(party, waveCount)) {
      cuts.db++
      tracer?.cut(keysOf(party), 'damage')
      noteCut(party)
      return 'db'
    }
    // 1 wave 目を倒せる攻撃役がいなければ、前衛としても控えありの編成の前衛としても使えない
    if (!party.some((u, i) => possible(u, 0) && ubFor(party, initialFront(party.length), i, 0))) {
      cuts.damage++
      tracer?.cut(keysOf(party), 'damage')
      noteCut(party)
      return 'damage'
    }
    front0.push(party)
    const { assigns, surplus } = withSurplus(party, assignsFor(party, null))
    if (assigns.length) {
      viable.push({ party, assigns, surplus, margin: partyMargin(party) })
      if (tracer) viableRec.set(party, tracer.party(keysOf(party), 'viable'))
      candidates++
      return 'viable'
    } else {
      cuts.supply++
      tracer?.cut(keysOf(party), 'supply')
      noteCut(party)
      return 'supply'
    }
  }
  const partyGen = function* (): Generator<UnitSpec[]> {
    // サポートを含む編成は数が少なく、有力なことが多いので先に調べる（時間切れで列挙が途中で止まっても、取りこぼしにくい）
    for (const sup of supports) for (const pair of combinations(owned, 2)) yield [sup, ...pair]
    for (const sup of supports) if (owned.length < 2) yield [sup, ...owned]
    for (const trio of combinations(owned, 3)) yield trio
  }
  let partyNo = 0
  for (const party of partyGen()) {
    if (shardCount > 1 && partyNo++ % shardCount !== shardIndex) continue
    const verdict = consider(party)
    if (stepMode) yield* stepEv(1, () => ({ title: `編成 ${nameOf(party)}`, lines: [`判定：${CUT_LABEL[verdict]}`, `ここまで：調べた ${checked}・通過 ${candidates}・コスト ${cuts.cost}・火力 ${cuts.damage}・NP ${cuts.supply}${cuts.db ? `・DB ${cuts.db}` : ''}`], total: total + 1 }))
    if (due()) yield progress(false)
    if (Date.now() - started > enumLimit) break
  }
  if (stepMode) yield* stepEv(1, () => ({ title: '足切りの集計', lines: [`調べた編成 ${checked} 件のうち、通過 ${viable.length} 件`, `落とした編成：コスト ${cuts.cost}・火力 ${cuts.damage}・NP ${cuts.supply}${cuts.db ? `・DB ${cuts.db}` : ''}`, '次のフェーズ：通過した編成を、供給の余裕などの順に並べて、宝具担当の並びごとに手順を探します'], total: total + 1 }))

  // 宝具担当が少ない（同じ人が撃ち続けられる）編成を先に
  // 供給の余裕が大きい（NP を回しやすい）編成を先に。有限値どうしで比べる
  viable.sort(
    (a, b) =>
      a.assigns[0].flat().length - b.assigns[0].flat().length || Math.min(b.margin, 3) - Math.min(a.margin, 3) || cap(b.surplus) - cap(a.surplus),
  )

  let detailed = 0
  const npCap = full ? Infinity : input.quest.carry?.some(Boolean) ? 8 : 4
  const planTotal = viable.reduce((n, v) => n + Math.min(v.assigns.length, npCap), 0)
  for (const { party, assigns } of viable) {
    detailed++
    const ckey = `p:${party.map((u) => u.key).join('|')}`
    if (full && doneKeys.has(ckey)) continue
    if (Date.now() - started > regularLimit || solutions.length >= maxResults) break
    let orderNo = 0
    const orders = assigns.slice(0, npCap === Infinity ? assigns.length : npCap)
    for (const npOrder of orders) {
      if (Date.now() - started > regularLimit) break
      orderNo++
      const base: Plan = { units: party, ces: party.map(() => null), mc: null, npOrder, skillUses: [], ...(npOrder.cards ? { cards: npOrder.cards } : {}) }
      const tp = viableRec.get(party)
      const ts = tp ? tracer!.begin(tp, npLabel(party, npOrder), npOrder.map((o) => o.map((i) => party[i]?.key ?? '')), (npOrder.cards ?? []).map((c) => (c === null || c === undefined ? '' : (party[c]?.key ?? '')))) : null
      const results = planner.solve(base)
      if (ts) ts.ok = results.length > 0
      tracer?.end()
      for (const r of results) yield* record(r.plan, r.res)
      if (stepMode) yield* stepEv(2, () => ({ title: `${nameOf(party)} ／ 宝具担当 ${npLabel(party, npOrder)}`, lines: [`通った編成 ${detailed} / ${viable.length}・この編成の宝具担当の並び ${orderNo} / ${orders.length}`, `手順探し（最大限の支援 → 不要な手を削る → 惜しければビームサーチ）：${results.length ? `解 ${results.length} 件` : '解なし'}・見つかった解の累計 ${solutions.length}`], total: planTotal }))
      if (due()) yield progress(false)
    }
    const tp = viableRec.get(party)
    if (tp) {
      tracer!.push(tp)
      viableRec.delete(party)
    }
    if (full && Date.now() - started <= regularLimit) yield { checkpoint: ckey }
  }
  // 時間切れなどで調べなかった編成も、「通過」として記録する
  if (tracer) for (const tp of viableRec.values()) tracer.push(tp)
  viableRec.clear()

  // 控えのある編成：前衛 3 騎＋控え 1 騎。
  // - オーダーチェンジ：s ターン目に前衛 1 騎（サポート以外）と控えを入れ替える
  // - 自爆：前衛が宝具で倒れたら、ターンの終わりに控えが自動で前衛に出る（入れ替えなし）
  // 4 騎の組み合わせは多いので、攻撃役（余裕の大きい上位）＋支援役の候補から作り、NP の供給が足りる組み合わせを
  // 余裕の大きい順に調べる。
  if (quadEnabled) {
    phase = 'orderChange'
    yield progress(false)
    const attackers = owned.filter(canAttack).slice(0, full ? owned.length : 8)
    const helpers = [...owned].sort((x, y) => relevantSkillScore(y) - relevantSkillScore(x)).slice(0, full ? owned.length : 45)
    // 自爆する騎は支援役の点数が低くても、自爆の穴埋めで編成が成り立つので必ず入れる
    const suiciders = owned.filter((u) => leaverOf(u)).slice(0, full ? owned.length : 12)
    const pool = [...new Set([...helpers, ...attackers, ...suiciders])]
    interface Quad {
      units: UnitSpec[]
      surplus: number
      est: number
      raw: number
    }
    const quads: Quad[] = []
    const seenQuad = new Set<string>()
    const addQuad = (units: UnitSpec[]) => {
      const key = units.map((u) => u.key).sort().join('|')
      if (seenQuad.has(key)) return
      seenQuad.add(key)
      if (!mine(key)) return
      if (unitsCost(units) > maxCost) return
      if (!ocEnabled && !units.some((u) => leaverOf(u))) return
      // 各攻撃役が全 wave の宝具を撃つとして、NP の供給が足りる最大の余裕
      let surplus = 0
      units.forEach((u, i) => {
        if (!canAttack(u)) return
        const v = gaugeSurplus(units, Array.from({ length: waveCount }, () => [i]), input, ceGain)
        surplus = Math.max(surplus, v)
      })
      // 同じ騎が全 wave を撃つ編成で足りなければ、途中で宝具担当が替わる（入れ替え・自爆）場合も見る
      if (surplus < 1 && waveCount >= 2) {
        const atk = units.map((u, i) => (canAttack(u) ? i : -1)).filter((i) => i >= 0)
        for (const a of atk)
          for (const b of atk) {
            if (a === b) continue
            for (let k = 1; k < waveCount; k++) {
              const order = Array.from({ length: waveCount }, (_, w) => [w < k ? a : b])
              surplus = Math.max(surplus, gaugeSurplus(units, order, input, ceGain))
            }
          }
      }
      // 攻撃役が wave 数より少なく、自爆する騎がいるなら、控えに足す騎が残りの wave を撃つ編成がありうる（5〜6 騎）。NP の確認は後に回す
      if (surplus < 1 && waveCount > units.filter(canAttack).length && units.some((u) => leaverOf(u))) surplus = 1
      if (surplus >= 1) quads.push({ units, surplus, est: 0, raw: 0 })
    }
    // 見積もり：攻撃役 a が 1 騎の支援 h を受けたときの wave ごとの与ダメージ比。4 騎の有望さを足し算せず掛け算で近似する
    const ratioOf = new Map<string, number>()
    const baseOf = (a: UnitSpec, w: number) => {
      const k = `${a.key}||${w}`
      let v = ratioOf.get(k)
      if (v === undefined) {
        v = Math.max(damageRatio([a], 0, w, input, virtualCe), 1e-3)
        ratioOf.set(k, v)
      }
      return v
    }
    const pairOf = (a: UnitSpec, h: UnitSpec, w: number) => {
      const k = `${a.key}|${h.key}|${w}`
      let v = ratioOf.get(k)
      if (v === undefined) {
        v = Math.max(damageRatio([a, h], 0, w, input, virtualCe), 1e-3)
        ratioOf.set(k, v)
      }
      return v
    }
    const estimate = (units: UnitSpec[]) => {
      let worst = Infinity
      for (let w = 0; w < waveCount; w++) {
        let best = 0
        for (const a of units) {
          if (!canAttack(a)) continue
          const base = baseOf(a, w)
          const gains = units.filter((h) => h !== a).map((h) => pairOf(a, h, w) / base).sort((x, y) => y - x)
          best = Math.max(best, base * gains[0] * (gains[1] ?? 1))
        }
        worst = Math.min(worst, best)
      }
      return worst
    }
    for (const a of attackers) {
      const rest = pool.filter((u) => u !== a)
      for (const trio of combinations(rest, 3)) addQuad([a, ...trio])
      for (const sup of supports) for (const pair of combinations(rest, 2)) addQuad([sup, a, ...pair])
      if (Date.now() - started > T) break
    }
    for (const q of quads) {
      q.raw = estimate(q.units)
      q.est = Math.min(q.raw, 10)
    }
    quads.sort((x, y) => y.est - x.est || cap(y.surplus) - cap(x.surplus) || y.raw - x.raw)
    if (stepMode)
      yield* stepEv(3, () => ({
        title: `4 騎の候補 ${quads.length} 組を作って並べ替え`,
        lines: [`攻撃役 ${attackers.length} 騎・支援役 ${helpers.length} 騎・自爆する騎 ${suiciders.length} 騎から、NP の供給が足りる組を集めました`, ...quads.slice(0, 3).map((q, i) => `上位 ${i + 1}：${nameOf(q.units)}（見積もり ${q.est.toFixed(2)}）`), '次のフェーズ：上位から順に、前衛 3 騎＋控え 1 騎の並びごとに入れ替え・自爆のしかたを試します'],
        total: 1,
      }))
    // 進み具合は、これ以降は調べる 4 騎の組の数で数える
    checked = 0
    total = quads.length
    let stepP = 4
    // 1 つの編成（前衛 3 騎＋控え 1〜3 騎。控えの並びが自爆の穴埋めの順）について、入れ替え・自爆のしかたごとにプランを探す
    // 前衛の並びと、自爆の穴埋めが無いときの控えの並びは結果に影響しないので、同じ組は 1 回だけ調べる
    const ranParty = new Set<string>()
    const runParty = function* (units: UnitSpec[], primary: UnitSpec, deadline: number): Generator<SearchProgress | Solution | SearchCheckpoint | StepEvent> {
      if (unitsCost(units) > maxCost) {
        tracer?.cut(keysOf(units), 'cost')
        return
      }
      let ckey = ''
      {
        const keys = units.map((u) => u.key)
        const frontKeys = keys.slice(0, FRONT_SIZE).sort()
        const benchKeys = keys.slice(FRONT_SIZE)
        if (!units.some((u) => leaverOf(u))) benchKeys.sort()
        const canon = `${frontKeys.join(',')}/${benchKeys.join(',')}/${primary.key}`
        if (ranParty.has(canon)) return
        ranParty.add(canon)
        if (full && doneKeys.has(`q:${canon}`)) return
        ckey = `q:${canon}`
      }
      const front = units.slice(0, FRONT_SIZE)
      const arrangements: { swap: { wave: number; out: number; inn: number } | null; oc?: SkillUse; mc?: McSpec; sleaves?: SLeave[] }[] = []
      if (units.some((u) => leaverOf(u))) arrangements.push({ swap: null })
      // スキルで自分を外す騎（クロエ S2・ハベトロット S3 など）：どのターンに使うかの組み合わせ（最後のターンは maxPlan が自分で足す）
      if (waveCount >= 2) {
        let scheds: SLeave[][] = [[]]
        units.forEach((u, actor) => {
          const opts: SLeave[] = []
          for (const l of skillLeavesOf(u))
            for (let useWave = 0; useWave < waveCount - 1; useWave++) {
              const dueWave = useWave + l.delay
              if (dueWave > waveCount - 2) continue
              const base = { useWave, actor, slot: l.slot, dueWave, mode: l.mode, ...(l.cond ? { cond: l.cond } : {}), ...(l.optional ? { choose: true } : {}) }
              if (!l.pick) opts.push({ ...base, unit: actor })
              else units.forEach((_, j) => opts.push({ ...base, unit: j, target: j }))
            }
          if (!opts.length) return
          scheds = [...scheds, ...scheds.flatMap((sc) => opts.map((o) => [...sc, o]))]
        })
        scheds = scheds.filter((sc) => sc.length).sort((x, y) => x.length - y.length)
        for (const sc of scheds.slice(0, full ? scheds.length : 24)) arrangements.push({ swap: null, sleaves: sc })
      }
      if (ocEnabled)
        for (let out = 0; out < FRONT_SIZE; out++) {
          if (!full && front[out] === primary) continue
          for (let inn = FRONT_SIZE; inn < units.length; inn++) {
            if (units[inn].isSupport) continue // サポートは前衛に出さない（下げるのは可）
            // 入れ替えて出す騎は、役に立つスキルを持つか、宝具を撃てる騎に限る
            if (!canAttack(units[inn]) && !units[inn].skills.some((sk) => sk.relevant)) continue
            for (let swapTurn = 1; swapTurn <= waveCount; swapTurn++)
              for (const mc of ocMcs) {
                const slot = mc.skills.findIndex((sk) => sk.orderChange)
                arrangements.push({ swap: { wave: swapTurn - 1, out, inn }, oc: { turn: swapTurn, actor: 'mc', slot, target: out, swapIn: inn }, mc })
              }
          }
        }
      let foundHere = 0
      for (const arr of arrangements) {
        // 1 つの組で解が十分に出たら、他の組に時間を回す
        if (Date.now() - started > deadline || solutions.length >= maxResults || foundHere >= (full ? Infinity : 6)) return
        const { assigns } = withSurplus(units, assignsFor(units, arr.swap, arr.sleaves ?? []))
        const note = arr.sleaves ? `スキルで退場 ${arr.sleaves.map((l) => `T${l.useWave + 1} ${units[l.actor].name}S${l.slot + 1}${l.target !== undefined ? `→${units[l.target].name}` : ''}`).join('・')}` : arr.swap ? `T${arr.swap.wave + 1} オーダーチェンジ ${units[arr.swap.out].name}⇄${units[arr.swap.inn].name}` : units.some((u) => leaverOf(u)) ? '自爆の穴埋め' : undefined
        if (!assigns.length) {
          tracer?.cut(keysOf(units), 'supply', note)
          if (stepMode) yield* stepEv(stepP, () => ({ title: nameOf(units), lines: [`4 騎の組 ${checked} / ${total}・${note ?? '通常の並び'}`, '判定：NP 供給不足で足切り（宝具担当を割り当てられない）'] }))
          continue
        }
        candidates++
        const tp = tracer?.party(keysOf(units), 'viable', note)
        try {
          for (const npOrder of assigns.slice(0, full ? assigns.length : 6)) {
            if (Date.now() - started > deadline) return
            const base: Plan = { units, ces: units.map(() => null), mc: arr.mc ?? null, npOrder, skillUses: [...(arr.oc ? [arr.oc] : []), ...(arr.sleaves ?? []).map((l) => ({ turn: l.useWave + 1, actor: l.actor, slot: l.slot, ...(l.target !== undefined ? { target: l.target } : {}), ...(l.choose ? { choose: true } : {}) }))], ...(npOrder.cards ? { cards: npOrder.cards } : {}) }
            const ts = tp ? tracer!.begin(tp, npLabel(units, npOrder), npOrder.map((o) => o.map((i) => units[i]?.key ?? '')), (npOrder.cards ?? []).map((c) => (c === null || c === undefined ? '' : (units[c]?.key ?? '')))) : null
            const results = planner.solve(base)
            if (ts) ts.ok = results.length > 0
            tracer?.end()
            // 入れ替えが要らなかったプランは通常探索の結果と重なるので捨てる
            for (const r of results)
              if (arr.oc ? ocOf(r.plan) : true) {
                foundHere++
                yield* record(r.plan, r.res)
              }
            if (stepMode) yield* stepEv(stepP, () => ({ title: `${nameOf(units)} ／ 宝具担当 ${npLabel(units, npOrder)}`, lines: [`4 騎の組 ${checked} / ${total}・${note ?? '通常の並び'}`, `手順探し：${results.length ? `解 ${results.length} 件` : '解なし'}・見つかった解の累計 ${solutions.length}`] }))
            if (due()) yield progress(false)
          }
        } finally {
          if (tp) tracer!.push(tp)
        }
      }
      if (full && ckey && Date.now() - started <= deadline) yield { checkpoint: ckey }
    }
    const primaryOf = (us: UnitSpec[]) => us.reduce((m, u) => ((attackerMargin.get(u) ?? 0) > (attackerMargin.get(m) ?? 0) ? u : m), us[0])

    // 4 騎（前衛 3 騎＋控え 1 騎）。時間の 6 割まで
    const elapsed0 = Date.now() - started
    const quadDeadline = elapsed0 + (T - elapsed0) * 0.6
    for (const quad of quads) {
      checked++
      // 一番有力な攻撃役は前衛に残す（控えにも、入れ替えで下げもしない）。攻撃役が他にいれば、控えにして入れ替えで出す編成も見る
      const primary = primaryOf(quad.units)
      const hasOtherAttacker = quad.units.some((u) => u !== primary && canAttack(u))
      const benches = quad.units.map((_, i) => i).sort((x, y) => Number(quad.units[x] === primary) - Number(quad.units[y] === primary))
      for (const bi of benches) {
        if (quad.units[bi] === primary && !hasOtherAttacker) continue
        const units = [...quad.units.filter((_, i) => i !== bi), quad.units[bi]]
        if (Date.now() - started > quadDeadline || solutions.length >= maxResults) break
        yield* runParty(units, primary, quadDeadline)
      }
      if (Date.now() - started > quadDeadline || solutions.length >= maxResults) break
    }

    // 5〜6 騎（控えが 2〜3 騎）：有望な 4 騎に、自爆する騎や支援役を控えとして足す。控えの並びは自爆の穴埋めの順
    if (solutions.length < maxResults && owned.length >= 4) {
      const extras = [
        ...owned.filter((u) => leaverOf(u)).slice(0, full ? owned.length : 8),
        ...[...owned].sort((x, y) => relevantSkillScore(y) - relevantSkillScore(x)).slice(0, full ? owned.length : 8),
        // サポートも控えに置ける（自爆の穴埋めで入る）
        ...[...supports].sort((x, y) => relevantSkillScore(y) - relevantSkillScore(x)).slice(0, full ? supports.length : 4),
      ].filter((u, i, a) => a.indexOf(u) === i)
      const seenParty = new Set<string>()
      // 自爆する騎を含む組を先に（自爆の穴埋めで控えを足す編成が主な対象）
      const tops = [...quads.filter((q) => q.units.some((u) => leaverOf(u))).slice(0, 100000), ...quads.slice(0, full ? quads.length : 20)]
      checked = 0
      total = tops.length
      stepP = 5
      extended: for (const quad of tops) {
        checked++
        const primary = primaryOf(quad.units)
        const hasOtherAttacker = quad.units.some((u) => u !== primary && canAttack(u))
        // 一番有力な攻撃役は最後に回す（前衛に残す編成を先に）
        const benchOrder = quad.units.map((_, i) => i).sort((x, y) => Number(quad.units[x] === primary) - Number(quad.units[y] === primary))
        for (const bi of benchOrder) {
          if (quad.units[bi] === primary && !hasOtherAttacker) continue
          const front = quad.units.filter((_, i) => i !== bi)
          const bench = quad.units[bi]
          const pool2 = extras.filter((u) => !quad.units.includes(u))
          const subLists: UnitSpec[][] = []
          for (const e of pool2) subLists.push([bench, e], [e, bench])
          for (let a = 0; a < (full ? pool2.length : Math.min(pool2.length, 6)); a++)
            for (let b = a + 1; b < (full ? pool2.length : Math.min(pool2.length, 6)); b++) {
              subLists.push([bench, pool2[a], pool2[b]], [pool2[a], pool2[b], bench], [pool2[a], bench, pool2[b]])
            }
          for (const subs of subLists) {
            if (Date.now() - started > T || solutions.length >= maxResults) break extended
            const units = [...front, ...subs]
            const key = units.map((u) => u.key).join('|')
            if (seenParty.has(key) || units.filter((u) => u.isSupport).length > 1) continue
            seenParty.add(key)
            yield* runParty(units, primary, T)
          }
        }
      }
    }
  }
  // 解が無かったとき：惜しい編成（全スキルを使った最良の形で、どこまで届いたか）
  if (!solutions.length) {
    if (stepMode) yield* stepEv(6, () => ({ title: '解が無いので、惜しい編成を集計', lines: [`足切りで落とした編成のうち余裕の大きいもの ${cutNear.length} 件などから、全スキルを使った最良の形を作り、進み具合の高い順に上位 5 件を出します`], total: 1 }))
    const cutBases: Plan[] = cutNear.map(({ party }) => {
      let bi = 0
      party.forEach((u, i) => {
        if ((attackerMargin.get(u) ?? 0) > (attackerMargin.get(party[bi]) ?? 0)) bi = i
      })
      return { units: party, ces: party.map(() => null), mc: null, npOrder: Array.from({ length: waveCount }, () => [bi]), skillUses: [] }
    })
    // 足切りの前に攻撃役が見つからなかった（誰も届かない）ときのために、一番惜しい攻撃役と、スキルの強い支援役 2 騎の組も候補に足す
    const byMargin = allUnits.filter(canDamage).sort((x, y) => (attackerMargin.get(y) ?? 0) - (attackerMargin.get(x) ?? 0)).slice(0, 6)
    const helpers = [...allUnits].sort((x, y) => relevantSkillScore(y) - relevantSkillScore(x))
    for (const atk of byMargin) {
      const party: UnitSpec[] = [atk]
      for (const h of helpers) {
        if (party.length >= 3) break
        if (party.includes(h) || h.svtId === atk.svtId || party.some((u) => u.svtId === h.svtId)) continue
        if (h.isSupport && party.some((u) => u.isSupport)) continue
        party.push(h)
      }
      if (party.length === 3 && unitsCost(party) <= maxCost) cutBases.push({ units: party, ces: party.map(() => null), mc: null, npOrder: Array.from({ length: waveCount }, () => [0]), skillUses: [] })
    }
    yield* nearMisses(input, planner, 5, cutBases, (units) => npAssignments(units, input, null, () => true, canDamage, 12))
  }
  // 追加探索（許容育成まで上げて探す）：解が無く、設定で自動にしているときだけ、本探索のあとに続けて行う（制限時間の最大 5 割まで）。
  // それ以外は「追加探索」ボタン（extraOnly）で行う
  if (settings.autoExtra && !stepMode && !solutions.length) {
    phase = 'suggest'
    tracer?.flush()
    planner.tracer = null
    yield progress(false)
    yield* suggest(input, planner, solutions, Date.now() - started + T * 0.5, started, false, searchParties)
  }
  if (stepMode) yield* stepEv(7, () => ({ title: '探索の終了', lines: [`見つかった解 ${solutions.length} 件`], total: 1 }))
  tracer?.flush()
  yield progress(true)
}
/** 時間の配分（上限時間に対する割合）。列挙 → 通常編成の詳細探索 → 控えのある編成の探索 */
const ENUM_SHARE = 0.12
const REGULAR_SHARE = 0.35

/** 追加探索だけを行う（「追加探索」ボタン）：許容育成まで上げた状態で探し、必要な強化だけに絞って提案する */
function* extraSearch(input: SearchInput): Generator<SearchProgress | Suggestion, void, unknown> {
  const started = Date.now()
  const { settings } = input
  const T = settings.exhaustive ? (settings.exhaustiveLimitMs ?? 600000) : settings.timeLimitMs
  const cePool = input.ces.filter((c) => c.spec.relevant || c.spec.atk >= 1000)
  const planner = new Planner(input, cePool, input.supportCes)
  const prog = (done: boolean): SearchProgress => ({ phase: 'suggest', checkedParties: 0, totalParties: 0, candidates: 0, found: 0, elapsedMs: Date.now() - started, done })
  yield prog(false)
  yield* suggest(input, planner, [], T, started, true, searchParties)
  yield prog(true)
}
