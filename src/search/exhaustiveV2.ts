// 全件探索 v2：Notion の仕様書「SHEBA 探索ロジック（search-logic-v2）」の 3〜9 章に沿った、別の探索の流れ。
// 既存の簡易探索・全件探索（search.ts の searchParties）とは独立していて、戦闘シミュレータ（battle.ts）と手順の探索（Planner）だけを共有する。
//
//   3 章  使用サーヴァントの選定（宝具威力・カード威力のランキングの上位 + 補助宝具持ち + サポート）
//   5 章  3〜6 騎の組み合わせを番号つきで全部作る（番号 = 作った順。再開・並列の分担は番号で決める）
//   6 章  足切り（コスト → 攻撃役の不在 → 火力 → NP 供給。最初に当てはまった理由 1 つだけに数える）
//   7 章  前衛と控えの並び・オダチェン・退場のスキルの組み合わせごとに、突破担当（宝具・カード）の割り当てを決める
//   8 章  手順の探索（Planner.solve：最大限の支援 → 不要な手を削る → ビームサーチ）
//   9 章  解の仕上げ（スキルを後ろへずらす・仮想礼装の最小化・署名で重複を除く・礼装の代替の提示）
//
// 仕様との差（未実装）は docs/exhaustive-v2.md に書いてある。
import { Battle } from '../engine/battle'
import { FRONT_SIZE, GAUGE_FULL, type SimResult, type Plan, type SkillUse } from '../engine/battleTypes'
import { leaverOf, npLeaveOf, skillLeavesOf } from '../engine/front'
import { nearMisses, suggest } from './suggest'
import { Planner } from './planner'
import { npAssignments, type SLeave, type NpAssign } from './assign'
import { gaugeSurplus, cardUpperBound, isDamageBuff } from './bounds'
import { castsWithin, minCooldown, costLimit, unitsCost, planSignature, combinations } from './plan'
import { virtualCeSpec, VIRTUAL_NP, VIRTUAL_ATK, makeVirtualCe } from './virtualCe'
import { computeMetrics } from './metrics'
import type { StepEvent } from './steps'
import type { SearchProgress, Solution, NearMiss, Suggestion, SearchCheckpoint, SearchInput } from './types'
import { groupEnd, inGroup, type BuffEffect, type CeSpec, type Effect, type EnemySpec, type McSpec, type QuestSpec, type UnitSpec } from '../engine/types'

export type V2Event = SearchProgress | Solution | Suggestion | NearMiss | SearchCheckpoint | StepEvent

const NP_TOP_DEFAULT = 30
const CARD_TOP_DEFAULT = 30
const MAX_SIZE_DEFAULT = 6

// ───────────────────────── 3 章：使用サーヴァントの選定 ─────────────────────────

/** クエストの敵のうち HP が最も高い 1 体（同じ HP なら後のウェーブの敵）。3.2 */
export function strongestEnemy(quest: QuestSpec): EnemySpec | null {
  let best: EnemySpec | null = null
  for (const wave of quest.waves) for (const e of wave) if (!best || e.hp >= best.hp) best = e
  return best
}

export interface RankEntry {
  unit: UnitSpec
  damage: number
}

export interface Selection {
  /** 5 章の列挙に使う所持サーヴァント（宝具威力の順位の順 → カード威力のみの騎 → 補助宝具の騎） */
  owned: UnitSpec[]
  /** サポート候補（すべて使う） */
  supports: UnitSpec[]
  npRank: RankEntry[]
  cardRank: RankEntry[]
  /** 順位から外れて使わない所持サーヴァント */
  excluded: UnitSpec[]
  enemy: string
}

/** 自分のスキルとパッシブで自分に付く効果だけを乗せて、最強の敵 1 体に撃った 1 回の与ダメージ。3.2・3.3 */
function soloDamage(u: UnitSpec, input: SearchInput, enemy: EnemySpec, kind: 'np' | 'card'): number {
  const quest: QuestSpec = { ...input.quest, waves: [[{ ...enemy, hp: 1e12 }]], fieldSizes: [3], carry: undefined }
  const plan: Plan = { units: [u], ces: [null], mc: null, npOrder: [], skillUses: [] }
  const b = new Battle(plan, quest, input.rel, { ...input.settings, allowStar: false, allowCrit: false })
  b.ctx.turn = 1
  b.loadWave(0)
  b.setMaxBp()
  const selfOnly = (e: Effect) => e.kind !== 'leave' && e.kind !== 'kill' && !('target' in e && (e.target === 'enemy' || e.target === 'enemyAll' || e.target === 'ptOther' || e.target === 'ptFirstOther' || e.target === 'unsupported'))
  for (const s of u.skills) {
    if (!s.relevant || s.needGauge) continue
    for (const e of s.effects) if (selfOnly(e)) b.applyEffect(e, 0, 0, false)
  }
  if (kind === 'np') {
    b.units[0].gauge = GAUGE_FULL
    const rec = b.fireNp(0, 0)
    return (rec?.targets ?? []).reduce((n, t) => n + t.damage, 0)
  }
  const recs = b.fireCardChain(0)
  return (recs ?? []).reduce((n, r) => n + r.damage, 0)
}

export function selectUnits(input: SearchInput): Selection {
  const { settings } = input
  const enemy = strongestEnemy(input.quest)
  const npTop = settings.v2NpTop ?? NP_TOP_DEFAULT
  const cardTop = settings.v2CardTop ?? CARD_TOP_DEFAULT
  const useCards = !!(settings.allowCardWave || settings.allowBrave)
  const rank = (list: UnitSpec[], kind: 'np' | 'card'): RankEntry[] =>
    list
      .map((unit, i) => ({ unit, damage: enemy ? soloDamage(unit, input, enemy, kind) : 0, i }))
      .sort((a, b) => b.damage - a.damage || a.i - b.i)
      .map(({ unit, damage }) => ({ unit, damage }))
  // 補助宝具（敵にダメージを与えない宝具）を持つ騎はランキングの対象外で、すべて使う
  const ranked = input.owned.filter((u) => u.np.damaging)
  const helpers = input.owned.filter((u) => !u.np.damaging)
  const npRank = rank(ranked, 'np')
  const cardRank = useCards ? rank(ranked, 'card') : []
  const take = (r: RankEntry[], n: number) => (n > 0 ? r.slice(0, n) : r).map((x) => x.unit)
  const chosen = new Set<UnitSpec>([...take(npRank, npTop), ...(useCards ? take(cardRank, cardTop) : []), ...helpers])
  // 順位の順に並べる（並べ方は列挙の番号を決めるので、入力が同じなら同じ並びにする）
  const owned = [...take(npRank, npTop), ...(useCards ? take(cardRank, cardTop) : []), ...helpers].filter((u, i, a) => a.indexOf(u) === i)
  return {
    owned,
    supports: [...input.supports],
    npRank,
    cardRank,
    excluded: input.owned.filter((u) => !chosen.has(u)),
    enemy: enemy?.name ?? '',
  }
}

// ───────────────────────── 6 章：足切りの見積もり ─────────────────────────

function isAllyBuff(e: Effect): e is BuffEffect {
  return e.kind === 'buff' && isDamageBuff(e) && e.target !== 'self' && e.target !== 'unsupported'
}

/**
 * 仮想の支援役（6.3）：騎ごとに、味方か敵に効く火力の効果を種類別に合計し（スキルはウェーブ数のターンに使える回数ぶん）、
 * 種類ごとに合計が最も大きい騎の値を取って、1 騎に持たせる。
 */
export function makeHelper(pool: UnitSpec[], proto: UnitSpec, waves: number): UnitSpec {
  const best = new Map<string, { e: BuffEffect; value: number }>()
  for (const u of pool) {
    const sum = new Map<string, { e: BuffEffect; value: number }>()
    const add = (e: Effect, times: number) => {
      if (!isAllyBuff(e)) return
      const enemy = e.target === 'enemy' || e.target === 'enemyAll'
      const key = `${e.buffType}:${enemy ? 'e' : 'a'}:${e.cond.self.join(',')}`
      const cur = sum.get(key)
      if (cur) cur.value += e.value * times
      else sum.set(key, { e, value: e.value * times })
    }
    for (const e of u.passives) add(e, 1)
    for (const s of u.skills) if (s.relevant) for (const e of s.effects) add(e, castsWithin(minCooldown(s), waves))
    for (const e of u.np.effectsByOc[u.np.effectsByOc.length - 1] ?? []) add(e, 1)
    for (const [k, v] of sum) {
      const cur = best.get(k)
      if (!cur || cur.value < v.value) best.set(k, v)
    }
  }
  const effects: Effect[] = [...best.values()].map(({ e, value }) => {
    const enemy = e.target === 'enemy' || e.target === 'enemyAll'
    return { ...e, value, turn: -1, count: -1, target: enemy ? 'enemyAll' : 'ptOne', targetTraits: [], cond: { ...e.cond, holder: [] } } as Effect
  })
  return {
    ...proto,
    key: 'virtual-helper',
    isSupport: false,
    cost: 0,
    skills: [{ owner: 'svt', slot: 0, name: 'virtual', cooldown: 1, effects, relevant: true, needsTarget: true }],
    passives: [],
    np: { ...proto.np, damaging: false },
  }
}

const isGaugeLike = (e: Effect) => e.kind === 'gainNp' || e.kind === 'mulNp' || (e.kind === 'buff' && e.buffType === 'upDropnp')

/**
 * 火力の上限（6.3・6.4）：そのウェーブを、npActor の宝具 1 回（ブレイブチェイン可なら含む）で倒せるか。
 * 倒せるなら 1 以上（余裕 = 与ダメージ/HP の最小値）、倒せなければ 1 未満。
 * 編成の全スキルを「使える回数ぶん」乗せる（v1 は 1 回分だけ）。マスター礼装の火力・NP のスキル、最強の仮想礼装、
 * 他の騎の宝具が味方に付ける火力の強化（先のウェーブか 1 ターンに複数撃てるとき）も乗せる。好感度は最大。
 */
function boundRatio(party: UnitSpec[], npActor: number, wave: number, input: SearchInput, virtualCe: CeSpec, checkGauge: boolean): number {
  const plan: Plan = { units: party, ces: party.map((_, i) => (i === npActor ? virtualCe : null)), mc: null, npOrder: [], skillUses: [] }
  const b = new Battle(plan, input.quest, input.rel, { ...input.settings, allowStar: false })
  b.ctx.turn = wave + 1
  b.loadWave(wave)
  b.setMaxBp()
  const turns = Math.min(input.quest.waves.length, wave + 1)
  party.forEach((u, i) => {
    for (const s of u.skills) {
      const casts = castsWithin(minCooldown(s), turns)
      for (const e of s.effects) for (let k = 0; k < casts; k++) b.applyEffect(e, i, npActor, false)
    }
  })
  for (const mc of input.mcs)
    for (const s of mc.skills) {
      const casts = castsWithin(minCooldown(s), turns)
      for (const e of s.effects) if (isDamageBuff(e) || isGaugeLike(e)) for (let k = 0; k < casts; k++) b.applyEffect(e, npActor, npActor, false)
    }
  if (wave > 0 || input.settings.maxNpPerWave > 1)
    party.forEach((u, i) => {
      if (i === npActor) return
      for (const e of u.np.effectsByOc[u.np.effectsByOc.length - 1] ?? [])
        if (e.kind === 'buff' && e.target !== 'enemy' && e.target !== 'enemyAll' && e.target !== 'self' && isDamageBuff(e)) b.applyEffect(e, i, npActor, false)
    })
  const multi = inGroup(input.quest, wave)
  if (checkGauge && !multi && b.units[npActor].gauge < GAUGE_FULL) return 0
  b.units[npActor].gauge = Math.max(b.units[npActor].gauge, GAUGE_FULL)
  const brave = !!input.settings.allowBrave
  const rec = brave ? b.fireBrave(npActor) : b.fireNp(npActor, 0)
  if (multi) {
    // 複数ターンで戦う区間：区間のターン数 × 1 ターンの宝具回数で届くか
    let dmg = 0
    let hp = 0
    for (const t of rec?.targets ?? []) {
      dmg += t.damage
      hp += t.hp
    }
    const perTurn = Math.min(FRONT_SIZE, Math.max(input.settings.maxNpPerWave, 3))
    const size = groupEnd(input.quest, wave) - wave + 1
    return hp > 0 ? (dmg / hp) * Math.max(size, 1) * perTurn : 1
  }
  if (b.aliveEnemies().length === 0 && b.reserve.length === 0) {
    const worst = rec ? Math.min(...rec.targets.map((t) => (t.hp > 0 ? t.damage / t.hp : Infinity))) : 1
    return Math.max(1, Number.isFinite(worst) ? worst : 1)
  }
  if (!brave && input.settings.allowPunch && b.punch(1, party[npActor].np.card).ok) return 1
  const worst = rec ? Math.min(...rec.targets.map((t) => (t.hp > 0 ? t.damage / t.hp : Infinity))) : 0
  return Math.min(0.95, Number.isFinite(worst) ? worst : 0)
}

// ───────────────────────── 5 章：編成の列挙 ─────────────────────────

/** 3〜maxSize 騎の組み合わせ（サポートは 1 枠まで）の総数の見込み（進み具合の表示用。控えの条件で省かれる分は引かない） */
export function countParties(owned: number, supports: number, maxSize: number): number {
  const c = (n: number, k: number) => {
    if (k < 0 || k > n) return 0
    let r = 1
    for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i
    return Math.round(r)
  }
  let total = 0
  for (let n = 3; n <= maxSize; n++) total += c(owned, n) + supports * c(owned, n - 1)
  return total
}

/**
 * 編成の列挙（5.2）：3 人、4 人、… の順に、所持サーヴァントの組（同じ svtId は 1 騎まで）にサポートを 0〜1 騎足す。
 * 並び順は区別しない。控えが前衛に出る手段（オダチェン 1 回 + 退場役の数）が足りない人数は作らない。
 */
export function* enumerateParties(owned: UnitSpec[], supports: UnitSpec[], maxSize: number, ocEnabled: boolean): Generator<UnitSpec[]> {
  for (let n = 3; n <= maxSize; n++) {
    const fits = (party: UnitSpec[]) => {
      if (n === 3) return true
      const slots = party.filter((u) => leaverOf(u)).length + (ocEnabled ? 1 : 0)
      return n - FRONT_SIZE <= slots
    }
    const distinct = (party: UnitSpec[]) => new Set(party.filter((u) => !u.isSupport).map((u) => u.svtId)).size === party.filter((u) => !u.isSupport).length
    // サポートを含む編成を先に（数が少なく、有力なことが多い）
    for (const sup of supports)
      for (const combo of combinations(owned, n - 1)) {
        const party = [...combo, sup]
        if (distinct(party) && fits(party)) yield party
      }
    for (const combo of combinations(owned, n)) if (distinct(combo) && fits(combo)) yield combo
  }
}

// ───────────────────────── 7 章：前衛と控えの並び ─────────────────────────

function* permutationsOf<T>(arr: T[]): Generator<T[]> {
  if (arr.length <= 1) {
    yield [...arr]
    return
  }
  for (let i = 0; i < arr.length; i++) {
    const rest = arr.slice(0, i).concat(arr.slice(i + 1))
    for (const p of permutationsOf(rest)) yield [arr[i], ...p]
  }
}

/**
 * 前衛 3 騎と控えの並び（7.2）。前衛の中の順番は陳宮（宝具で自分以外の前衛の先頭を倒す騎）がいるときだけ区別し、
 * 控えの順番は前衛に出る順番が変わるので区別する。
 */
export function* orderings(party: UnitSpec[]): Generator<UnitSpec[]> {
  const n = party.length
  const chen = party.some((u) => npLeaveOf(u)?.target === 'other')
  if (n <= FRONT_SIZE) {
    if (chen) yield* permutationsOf(party)
    else yield [...party]
    return
  }
  const idx = party.map((_, i) => i)
  for (const front of combinations(idx, FRONT_SIZE)) {
    const bench = idx.filter((i) => !front.includes(i))
    for (const fo of chen ? permutationsOf(front) : [front])
      for (const bo of permutationsOf(bench)) yield [...fo, ...bo].map((i) => party[i])
  }
}

interface Arrangement {
  swap: { wave: number; out: number; inn: number } | null
  oc?: SkillUse
  mc?: McSpec
  sleaves?: SLeave[]
}

/** オダチェンと退場の組み合わせ（7.3・7.4）。使わない場合を含め、オダチェンと退場スキルは同じ編成の中で組み合わせる */
function arrangementsOf(units: UnitSpec[], ocMcs: McSpec[], waveCount: number): Arrangement[] {
  const out: Arrangement[] = []
  // スキルで自分を外す騎（クロエ S2・ハベトロット S3 など）：どのターンに使うかの組み合わせ（最後のターンは maxPlan が自分で足す）
  let scheds: SLeave[][] = [[]]
  if (waveCount >= 2) {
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
    scheds.sort((x, y) => x.length - y.length)
  }
  for (const sc of scheds) out.push({ swap: null, ...(sc.length ? { sleaves: sc } : {}) })
  if (ocMcs.length && waveCount >= 2)
    for (let o = 0; o < FRONT_SIZE; o++)
      for (let inn = FRONT_SIZE; inn < units.length; inn++) {
        if (units[inn].isSupport) continue // サポートは前衛に出さない（下げるのは可）
        for (let turn = 1; turn <= waveCount; turn++)
          for (const mc of ocMcs) {
            const slot = mc.skills.findIndex((sk) => sk.orderChange)
            for (const sc of scheds) out.push({ swap: { wave: turn - 1, out: o, inn }, oc: { turn, actor: 'mc', slot, target: o, swapIn: inn }, mc, ...(sc.length ? { sleaves: sc } : {}) })
          }
      }
  return out
}

// ───────────────────────── 本体 ─────────────────────────

export function* searchPartiesV2(input: SearchInput): Generator<V2Event, void, unknown> {
  const { settings } = input
  const doneKeys = new Set(input.resume?.done ?? [])
  const started = Date.now()
  if (settings.extraOnly) {
    // 追加探索：許容育成まで上げた状態で、v2 の流れで探し直して提案する
    const cePool0 = input.ces.filter((c) => c.spec.relevant || c.spec.atk >= 1000)
    const planner0 = new Planner(input, cePool0, input.supportCes)
    const prog = (done: boolean): SearchProgress => ({ phase: 'suggest', checkedParties: 0, totalParties: 0, candidates: 0, found: 0, elapsedMs: Date.now() - started, done })
    yield prog(false)
    yield* suggest(input, planner0, [], settings.exhaustiveLimitMs ?? 600_000, started, true, searchPartiesV2)
    yield prog(true)
    return
  }
  const T = settings.exhaustiveLimitMs ?? 600_000
  const waveCount = input.quest.waves.length
  const maxCost = costLimit(settings)
  const cuts = { cost: 0, attacker: 0, damage: 0, supply: 0, assign: 0 }
  const shardCount = Math.max(1, input.shard?.count ?? 1)
  const shardIndex = input.shard?.index ?? 0

  const cePool = input.ces.filter((c) => c.spec.relevant || c.spec.atk >= 1000)
  const virtualCe = makeVirtualCe([...cePool.map((c) => c.spec), ...input.supportCes, ...(settings.virtualCe === false ? [] : [virtualCeSpec('both', VIRTUAL_ATK, VIRTUAL_NP)])])
  const ceGain = virtualCe.effects.reduce((n, e) => (e.kind === 'gainNp' ? n + e.value : n), 0)
  const planner = new Planner(input, cePool, input.supportCes)

  // 3 章：使う騎
  const sel = selectUnits(input)
  const pool = [...sel.owned, ...sel.supports]
  const maxSize = Math.min(MAX_SIZE_DEFAULT, Math.max(3, settings.v2MaxSize ?? MAX_SIZE_DEFAULT))
  const ocMcs = settings.allowOrderChange ? input.mcs.filter((m) => m.skills.some((s) => s.orderChange)) : []
  const ocEnabled = ocMcs.length > 0 && waveCount >= 2
  const cardEnabled = !!settings.allowCardWave
  const skip63 = (w: number) => inGroup(input.quest, w) || settings.maxNpPerWave > 1

  // 6.3：騎・ウェーブ・編成の人数ごとの攻撃役の見込み（使い回す）
  const helperProto = pool[0]
  const helper = helperProto ? makeHelper(pool, helperProto, waveCount) : null
  const okCache = new Map<string, number>()
  const ratio63 = (u: UnitSpec, w: number, n: number): number => {
    if (!helper || !u.np.damaging) return 0
    const key = `${u.key}|${w}|${n}`
    let v = okCache.get(key)
    if (v === undefined) {
      v = boundRatio([u, ...Array.from({ length: n - 1 }, () => helper)], 0, w, input, virtualCe, false)
      okCache.set(key, v)
    }
    return v
  }
  const ok63 = (u: UnitSpec, w: number, n: number) => ratio63(u, w, n) >= 1
  // 惜しい編成の候補用：騎ごとの余裕（編成 3 人のときの、wave ごとの比の最小値）
  const margin = new Map<UnitSpec, number>()
  for (const u of pool) if (u.np.damaging) margin.set(u, Math.min(...input.quest.waves.map((_, w) => ratio63(u, w, 3))))

  // 足切りで落とした編成のうち、攻撃役の余裕が大きいもの：解が無いときの惜しい編成の候補
  const cutNear: { score: number; party: UnitSpec[] }[] = []
  const noteCut = (party: UnitSpec[]) => {
    const score = Math.max(0, ...party.map((u) => margin.get(u) ?? 0))
    if (score < 0.3) return
    if (cutNear.length >= 40 && score <= cutNear[cutNear.length - 1].score) return
    cutNear.push({ score, party })
    cutNear.sort((a, b) => b.score - a.score)
    if (cutNear.length > 40) cutNear.pop()
  }

  const solutions: Solution[] = []
  const seen = new Set<string>()
  let checked = 0
  let passed = 0
  let lastYield = Date.now()
  const total = Math.ceil(countParties(sel.owned.length, sel.supports.length, maxSize) / shardCount)
  const timedOut = () => Date.now() - started > T
  const progress = (done: boolean): SearchProgress => ({
    phase: 'party',
    checkedParties: checked,
    totalParties: total,
    candidates: passed,
    found: solutions.length,
    elapsedMs: Date.now() - started,
    done,
    ...(timedOut() ? { timedOut: true } : {}),
    cuts: { ...cuts },
  })
  const due = () => {
    if (Date.now() - lastYield <= 200) return false
    lastYield = Date.now()
    return true
  }

  // 6.5 の NP 供給の見積もり：各ウェーブの攻撃役の候補から 1 騎ずつ選ぶすべての並びで、供給が足りる並びがあるか
  const supplyOk = (party: UnitSpec[]): boolean => {
    if (cardEnabled || settings.maxNpPerWave > 1 || input.quest.carry?.some(Boolean)) return true
    const n = party.length
    const cand = input.quest.waves.map((_, w) => party.map((_, i) => i).filter((i) => ok63(party[i], w, n)))
    if (cand.some((c) => !c.length)) return true // 攻撃役の不在は別の理由で見る
    let count = 1
    for (const c of cand) count *= c.length
    if (count > 5000) return true
    const rec = (w: number, acc: number[][]): boolean => {
      if (w === cand.length) return gaugeSurplus(party, acc as NpAssign, input, ceGain) >= 1
      for (const i of cand[w]) {
        acc.push([i])
        const r = rec(w + 1, acc)
        acc.pop()
        if (r) return true
      }
      return false
    }
    return rec(0, [])
  }

  type Verdict = 'cost' | 'attacker' | 'damage' | 'supply' | 'pass'
  /** 6 章の足切り。最初に当てはまった理由 1 つだけに数える */
  const cut = (party: UnitSpec[]): Verdict => {
    const n = party.length
    if (unitsCost(party) > maxCost) return 'cost'
    for (let w = 0; w < waveCount; w++) {
      if (skip63(w)) continue
      if (party.some((u) => ok63(u, w, n))) continue
      if (cardEnabled && party.some((_, i) => cardUpperBound(party, i, w, input, virtualCe))) continue
      return 'attacker'
    }
    for (let w = 0; w < waveCount; w++) {
      let any = false
      for (let i = 0; i < n && !any; i++) {
        if (!skip63(w) && !ok63(party[i], w, n)) continue
        if (boundRatio(party, i, w, input, virtualCe, w === 0) >= 1) any = true
      }
      if (!any && cardEnabled) any = party.some((_, i) => cardUpperBound(party, i, w, input, virtualCe))
      if (!any) return 'damage'
    }
    if (!supplyOk(party)) return 'supply'
    return 'pass'
  }

  // 7 章：突破担当の割り当て
  const ubCache = new Map<string, boolean>()
  const cardCache = new Map<string, boolean>()
  const assignsFor = (units: UnitSpec[], arr: Arrangement): NpAssign[] => {
    const n = units.length
    const group = (st: { front: number[]; gone: number[] }) => [...st.front, ...st.gone].map((i) => units[i])
    const found = npAssignments(
      units,
      input,
      arr.swap,
      (actor, wave, st) => {
        const g = group(st)
        const key = `${g.map((u) => u.key).join(',')}:${st.front.indexOf(actor)}:${wave}`
        let v = ubCache.get(key)
        if (v === undefined) {
          v = boundRatio(g, st.front.indexOf(actor), wave, input, virtualCe, wave === 0) >= 1
          ubCache.set(key, v)
        }
        return v
      },
      (u, w) => skip63(w) || ok63(u, w, n),
      Infinity,
      cardEnabled
        ? (actor, wave, st) => {
            const g = group(st)
            const key = `${g.map((u) => u.key).join(',')}:${st.front.indexOf(actor)}:${wave}`
            let v = cardCache.get(key)
            if (v === undefined) {
              v = cardUpperBound(g, st.front.indexOf(actor), wave, input, virtualCe)
              cardCache.set(key, v)
            }
            return v
          }
        : undefined,
      arr.sleaves ?? [],
      true,
    )
    // NP 供給が足りない並びを捨て、並べる：カードの枚数が少ない順 → 宝具回数 → 担当の人数 → 供給の余裕が大きい順（7.5）
    const scored = found.map((o) => ({ o, v: gaugeSurplus(units, o, input, ceGain) })).filter((x) => x.v >= 1)
    const cardsOf = (o: NpAssign) => (o.cards ?? []).filter((c) => c !== null && c !== undefined).length
    const npsOf = (o: NpAssign) => o.reduce((s, x) => s + x.length, 0)
    scored.sort((a, b) => cardsOf(a.o) - cardsOf(b.o) || npsOf(a.o) - npsOf(b.o) || new Set(a.o.flat()).size - new Set(b.o.flat()).size || Math.min(b.v, 3) - Math.min(a.v, 3))
    return scored.map((x) => x.o)
  }

  // 9 章：解の仕上げ
  const record = function* (plan0: Plan, res0: SimResult): Generator<Solution> {
    void res0
    const shifted0 = planner.lateShift(plan0)
    const hasVirtual = shifted0.plan.ces.some((c) => c?.virtual)
    const refined = hasVirtual ? planner.refineVirtual(shifted0.plan) : null
    const shifted = refined ? { plan: refined.plan, res: refined.res } : shifted0
    const res = shifted.res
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

  let no = -1
  yield progress(false)
  for (const party of enumerateParties(sel.owned, sel.supports, maxSize, ocEnabled)) {
    no++
    if (no % shardCount !== shardIndex) continue
    if (timedOut()) break
    const ckey = `v2:${no}`
    if (doneKeys.has(ckey)) continue
    checked++
    const verdict = cut(party)
    if (verdict !== 'pass') {
      cuts[verdict]++
      if (verdict !== 'cost') noteCut(party)
      if (due()) yield progress(false)
      continue
    }
    passed++
    let anyAssign = false
    let complete = true
    for (const units of orderings(party)) {
      for (const arr of arrangementsOf(units, ocMcs, waveCount)) {
        if (timedOut()) {
          complete = false
          break
        }
        const assigns = assignsFor(units, arr)
        if (!assigns.length) continue
        anyAssign = true
        for (const npOrder of assigns) {
          if (timedOut()) {
            complete = false
            break
          }
          const skillUses: SkillUse[] = [
            ...(arr.oc ? [arr.oc] : []),
            ...(arr.sleaves ?? []).map((l) => ({ turn: l.useWave + 1, actor: l.actor, slot: l.slot, ...(l.target !== undefined ? { target: l.target } : {}), ...(l.choose ? { choose: true } : {}) })),
          ]
          const base: Plan = { units, ces: units.map(() => null), mc: arr.mc ?? null, npOrder, skillUses, ...(npOrder.cards ? { cards: npOrder.cards } : {}) }
          for (const r of planner.solve(base)) {
            // 入れ替えを予定したのに入れ替えが要らなかったプランは、入れ替えなしの結果と重なるので捨てる
            if (arr.oc && !r.plan.skillUses.some((u) => u.swapIn !== undefined)) continue
            yield* record(r.plan, r.res)
          }
          if (due()) yield progress(false)
        }
        if (!complete) break
      }
      if (!complete) break
    }
    if (!anyAssign) {
      cuts.assign++
      noteCut(party)
    }
    if (complete) yield { checkpoint: ckey }
    if (due()) yield progress(false)
  }

  // 9.4 解が無いとき：惜しい編成
  if (!solutions.length) {
    const cutBases: Plan[] = cutNear.map(({ party }) => {
      let bi = 0
      party.forEach((u, i) => {
        if ((margin.get(u) ?? 0) > (margin.get(party[bi]) ?? 0)) bi = i
      })
      return { units: party, ces: party.map(() => null), mc: null, npOrder: Array.from({ length: waveCount }, () => [bi]), skillUses: [] }
    })
    yield* nearMisses(input, planner, 5, cutBases, (units) => npAssignments(units, input, null, () => true, (u) => u.np.damaging, 12))
  }
  if (settings.autoExtra && !solutions.length) {
    yield { ...progress(false), phase: 'suggest' }
    yield* suggest(input, planner, solutions, Date.now() - started + T * 0.5, started, false, searchPartiesV2)
  }
  yield progress(true)
}
