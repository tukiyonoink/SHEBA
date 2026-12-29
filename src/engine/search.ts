// 編成探索。
// 1. 前衛 3 騎の組み合わせを列挙し、「全スキル＋最強礼装」でも倒せない編成を枝刈りする
// 2. 残った編成について、wave ごとの宝具担当を決め、スキル・礼装・マスター礼装を
//    「失敗した箇所を直す」形で少しずつ足していく（ビームサーチ）
// 3. 成功したプランから不要なスキル・礼装を取り除き、評価基準で並べる
// 4. 設定でオーダーチェンジを許すときは、時間の残りで「前衛 3 騎＋控え 1 騎、礼装スキルで 1 回入れ替える」
//    編成も探す（CT が 13 ターン以上なので 1 回だけ。サポートは入れ替えない）
import { Battle, FRONT_SIZE, GAUGE_FULL, simulate } from './battle'
import type { Plan, SimResult, SkillUse } from './battle'
import { applySwap, initialFront, leaverOf, plannedLeaves, skillLeavesOf, stepNps } from './front'
import type { FrontState } from './front'
import { NP_GAIN_DEFAULTS, calcNpGain } from './formula'
import { groupEnd, groupSize, inGroup, isCarry } from './types'
import type { BuffEffect, CeSpec, Effect, McSpec, QuestSpec, Relations, SimOptions, SkillSpec, UnitSpec } from './types'
import { Tracer, moveInfo, moveLabel, waveRatios } from './trace'
import type { TraceBatch, TraceParty } from './trace'

/** 宝具担当の並びの説明（例: 「A / A+B / —」。宝具を撃たない wave は —） */
function npLabel(units: UnitSpec[], npOrder: number[][]): string {
  return npOrder.map((o) => (o.length ? o.map((i) => units[i]?.name ?? '?').join('+') : '—')).join(' / ')
}

export type Criterion = 'orderChange' | 'time' | 'skills' | 'freeCe' | 'npCount' | 'turns'

export const CRITERION_LABEL: Record<Criterion, string> = {
  orderChange: 'オダチェン・自爆の少なさ',
  time: '演出時間の短さ',
  skills: 'スキル使用の少なさ',
  freeCe: '礼装の自由枠の多さ',
  npCount: '宝具回数の少なさ',
  turns: 'ターン数の少なさ',
}

export interface SearchSettings extends SimOptions {
  maxNpPerWave: number
  skillSeconds: number
  punchSeconds: number
  timeLimitMs: number
  /** 全件探索の制限時間（ミリ秒。既定 10 分） */
  exhaustiveLimitMs?: number
  maxResults: number
  criteria: Criterion[]
  /** 礼装スキルのオーダーチェンジを使う編成も探す */
  allowOrderChange: boolean
  /** 編成コストの上限（0 = 制限なし）。サポートとその礼装は数えない */
  maxCost?: number
  /**
   * 全件探索：時間と結果数の上限をなくし、足切りの手前で打ち切る絞り込み（候補の数の制限）をやめて、条件に合う編成を取りこぼさないようにする。
   * 全員を許容育成まで強化した状態でも探し、必要な強化だけに絞って提案する。
   */
  exhaustive?: boolean
  /**
   * フェイズ 1-2：宝具火力 DB を使う。探索の開始時に騎ごとの「出せる最大の宝具火力」（wave ごと。特攻が敵に効くかも持つ）を 1 回計算し、
   * 編成を調べる前に「どの wave も撃てる騎がいない編成」を落とす（足切り理由 `db`）。OFF（1-1）は従来どおり。解は同じになるはず
   */
  npDb?: boolean
  /** 探索木を記録する（デバッグ用。`SearchInput.onTrace` に送る） */
  trace?: boolean
  /**
   * ステップ実行（デバッグ用）：探索の区切りごとに `StepEvent` を出す。呼び出し側（Worker）が次を引くまで探索は進まない。
   * 区切りを待つ間に時間が経つので、制限時間は無効にする
   */
  stepMode?: boolean
  /** 解が見つからなかったとき、自動で追加探索（許容育成まで上げて探す）を行う。既定 OFF（ボタンで行える） */
  autoExtra?: boolean
  /** 追加探索で、乱数 1.0（最高乱数ではなく平均）の場合も探す。既定 OFF */
  extraTryMaxRate?: boolean
  /** 追加探索だけを行う（本探索はしない。「追加探索」ボタン用） */
  extraOnly?: boolean
  /** 同じ礼装を、所持している枚数より多く使ってよい */
  ceOverCount?: boolean
  /** 仮想礼装（ATK・開始時 NP だけで効果は自由）で解けるかを、所持礼装より先に調べる。省略 = 使う */
  virtualCe?: boolean
  /** 全件探索 v2（Notion の仕様書 search-logic-v2 に沿った別実装）を使う。`exhaustive` も一緒に立てる */
  exhaustiveV2?: boolean
  /** v2：宝具威力ランキングで使う上位の騎の数（既定 30。0 = 全員） */
  v2NpTop?: number
  /** v2：カード威力ランキングで使う上位の騎の数（通常カードを使う設定のときだけ。既定 30。0 = 全員） */
  v2CardTop?: number
  /** v2：編成の人数の上限（3〜6。既定 6） */
  v2MaxSize?: number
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
  /** 並列探索：全体を count 個に分けた index 番目だけを調べる（省略すると全部） */
  shard?: { index: number; count: number }
  /** 探索木の記録の送り先（`settings.trace` が ON のとき。Worker の中で付ける） */
  onTrace?: (batch: TraceBatch) => void
  /** 「少しの強化」の提案に使う、所持サーヴァントの強化版（UnitSpec.key ごと。変更数の少ない順） */
  upgrades?: Record<string, UnitUpgrade[]>
  /** 追加探索：すでに見つかっている最良の解（これより良い編成を探す） */
  knownBest?: Metrics
  /** 再開：前回までに調べ終えた単位（`SearchCheckpoint.key`）。全件探索だけ。調べ終えた編成は飛ばす */
  resume?: { done: string[] }
}

/** 調べ終えた編成の印（再開用。IndexedDB に保存する） */
export interface SearchCheckpoint {
  checkpoint: string
}

export interface UnitUpgrade {
  label: string
  unit: UnitSpec
}

/** 編成が見つからない・もっと良い編成がある場合の、少しの強化（または乱数の変更）の提案 */
export interface Suggestion {
  /** 'found' = 強化すると編成が見つかる、'better' = 見つかった編成より良くなる */
  kind: 'found' | 'better'
  changes: string[]
  solution: Solution
  signature: string
}

/** 解が見つからなかったときの惜しい編成（全スキルを使った最良の形でも届かなかったもの） */
export interface NearMiss {
  near: {
    plan: Plan
    sim: SimResult
    metrics: Metrics
    /** 進み具合（0〜1。1 に近いほど惜しい） */
    progress: number
    failTurn?: number
    failKind?: SimResult['failKind']
    signature: string
  }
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
  turns: number
}

export interface Solution {
  plan: Plan
  sim: SimResult
  metrics: Metrics
  signature: string
  /** 礼装・マスター礼装の代わりに使えるもの（「礼装なしでも可」「下位互換の△△でも可」）。余裕が大きいときの提案 */
  ceAlt?: string[]
  /** 仮想礼装を使った騎（その礼装に求める最小の ATK・開始時 NP と、条件を満たす所持礼装） */
  virtualCe?: { unit: number; label: string; matches: string[] }[]
}

export interface SearchProgress {
  /** 'orderChange' = オーダーチェンジ編成の探索中 */
  phase?: 'party' | 'orderChange' | 'suggest'
  checkedParties: number
  totalParties: number
  candidates: number
  found: number
  elapsedMs: number
  done: boolean
  /** 全件探索が制限時間に達して打ち切られた（未完了） */
  timedOut?: boolean
  /** 足切りで落とした編成の数（理由別）。全件探索で、解が無いことの確認に使う */
  cuts?: { cost: number; damage: number; supply: number; db?: number; attacker?: number; assign?: number }
}

const EPS = 1e-9

export function isDamageBuff(e: Effect): boolean {
  return (
    e.kind === 'buff' &&
    [
      'upAtk',
      'upCommandall',
      'upCommandatk',
      'upNpdamage',
      'boostNpdamage',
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
export function isGaugeEffect(e: Effect): boolean {
  return e.kind === 'gainNp' || e.kind === 'mulNp' || (e.kind === 'buff' && e.buffType === 'upDropnp')
}

/** 宝具で攻撃できる（宝具で変身した後の宝具が攻撃のもの＝蒼崎青子も含む） */
const canDamage = (u: UnitSpec) => u.np.damaging || !!u.transform?.np.damaging

/** 変身しないと宝具で攻撃できない騎は、上限の見積もりでは変身した状態で撃つ */
function transformFirst(b: Battle, party: UnitSpec[], actor: number) {
  const u = party[actor]
  if (!u.np.damaging && u.transform?.np.damaging) b.applyEffect({ kind: 'transform', target: 'self', to: u.transform.svtId }, actor, actor, false)
}

/** 「全スキル・全マスター礼装スキル・最強礼装」で、その wave を倒しきれるかの上限チェック */
/** 上限チェック：敵を倒せるなら 1 以上（余裕の大きさ＝与ダメージ/HP の最小値）、倒せなければ 1 未満 */
function upperBoundRatio(
  party: UnitSpec[],
  npActor: number,
  wave: number,
  input: SearchInput,
  virtualCe: CeSpec,
  checkGauge: boolean,
): number {
  const plan: Plan = {
    units: party,
    ces: party.map((_, i) => (i === npActor ? virtualCe : null)),
    mc: null,
    npOrder: [],
    skillUses: [],
  }
  const b = new Battle(plan, input.quest, input.rel, { ...input.settings, allowStar: false })
  b.ctx.turn = wave + 1
  b.loadWave(wave)
  b.setMaxBp()
  transformFirst(b, party, npActor)
  party.forEach((u, i) => {
    for (const s of u.skills) for (const e of s.effects) b.applyEffect(e, i, npActor, false)
  })
  for (const mc of input.mcs)
    for (const s of mc.skills) for (const e of s.effects) if (isDamageBuff(e) || isGaugeEffect(e)) b.applyEffect(e, npActor, npActor, false)
  // 他の騎が先に撃った宝具が味方に付ける強化（ロウヒ宝具の宝具威力アップなど）。先の wave（または同じ wave の先の宝具）で撃てる前提で、最大 OC の値を足す（上限なので多めに）
  if (wave > 0 || input.settings.maxNpPerWave > 1)
    party.forEach((u, i) => {
      if (i === npActor) return
      const effs = u.np.effectsByOc[u.np.effectsByOc.length - 1] ?? []
      for (const e of effs)
        if (e.kind === 'buff' && e.target !== 'enemy' && e.target !== 'enemyAll' && e.target !== 'self' && isDamageBuff(e)) b.applyEffect(e, i, npActor, false)
    })
  const multi = inGroup(input.quest, wave)
  if (checkGauge && !multi && b.units[npActor].gauge < GAUGE_FULL) return 0
  b.units[npActor].gauge = Math.max(b.units[npActor].gauge, GAUGE_FULL)
  const brave = !!input.settings.allowBrave
  const rec = brave ? b.fireBrave(npActor) : b.fireNp(npActor, 0)
  if (multi) {
    // 複数ターンで戦うときは、1 回で倒せなくてよい。区間のターン数 × 1 ターンの宝具回数で届くかを見る
    let dmg = 0
    let hp = 0
    for (const t of rec?.targets ?? []) {
      dmg += t.damage
      hp += t.hp
    }
    const perTurn = Math.min(FRONT_SIZE, Math.max(input.settings.maxNpPerWave, 3))
    return hp > 0 ? (dmg / hp) * groupSize(input.quest, wave) * perTurn : 1
  }
  if (b.aliveEnemies().length === 0 && b.reserve.length === 0) {
    const worst = rec ? Math.min(...rec.targets.map((t) => (t.hp > 0 ? t.damage / t.hp : Infinity))) : 1
    return Math.max(1, Number.isFinite(worst) ? worst : 1)
  }
  if (!brave && input.settings.allowPunch && b.punch(1, party[npActor].np.card).ok) return 1
  return 0.5
}

/** 宝具を撃たずに通常カード 3 枚＋Extra Attack で、その wave を倒せる見込みがあるか（全スキル・最強礼装の上限チェック） */
export function cardUpperBound(party: UnitSpec[], actor: number, wave: number, input: SearchInput, virtualCe: CeSpec): boolean {
  if (actor < 0) return false
  const plan: Plan = { units: party, ces: party.map((_, i) => (i === actor ? virtualCe : null)), mc: null, npOrder: [], skillUses: [] }
  const b = new Battle(plan, input.quest, input.rel, { ...input.settings, allowStar: false })
  b.ctx.turn = wave + 1
  b.loadWave(wave)
  party.forEach((u, i) => {
    for (const s of u.skills) for (const e of s.effects) b.applyEffect(e, i, actor, false)
  })
  for (const mc of input.mcs)
    for (const s of mc.skills) for (const e of s.effects) if (isDamageBuff(e) || isGaugeEffect(e)) b.applyEffect(e, actor, actor, false)
  b.fireCardChain(actor)
  return b.aliveEnemies().length === 0 && b.reserve.length === 0
}

/** upperBoundRatio の連続版：倒せなくても「与ダメージ/HP」の最小値を返す（編成の有望さの見積もり用） */
function damageRatio(party: UnitSpec[], npActor: number, wave: number, input: SearchInput, virtualCe: CeSpec): number {
  const plan: Plan = { units: party, ces: party.map((_, i) => (i === npActor ? virtualCe : null)), mc: null, npOrder: [], skillUses: [] }
  const b = new Battle(plan, input.quest, input.rel, { ...input.settings, allowStar: false })
  b.ctx.turn = wave + 1
  b.loadWave(wave)
  b.setMaxBp()
  transformFirst(b, party, npActor)
  party.forEach((u, i) => {
    for (const s of u.skills) for (const e of s.effects) b.applyEffect(e, i, npActor, false)
  })
  for (const mc of input.mcs)
    for (const s of mc.skills) for (const e of s.effects) if (isDamageBuff(e) || isGaugeEffect(e)) b.applyEffect(e, npActor, npActor, false)
  b.units[npActor].gauge = Math.max(b.units[npActor].gauge, GAUGE_FULL)
  const rec = input.settings.allowBrave ? b.fireBrave(npActor) : b.fireNp(npActor, 0)
  const alive = b.aliveEnemies().length
  const worst = rec ? Math.min(...rec.targets.map((t) => (t.hp > 0 ? t.damage / t.hp : Infinity))) : 1
  const r = Number.isFinite(worst) ? worst : 1
  return alive === 0 ? Math.max(1, r) : Math.min(0.95, r)
}

/** 宝具火力 DB：騎ごとの最大の宝具火力（探索の開始時に 1 回だけ作る） */
export interface NpDb {
  /** 騎 → wave ごとの最大の与ダメージ/HP（全スキル・最強礼装・最良の支援込み）の最小値 */
  margin: Map<UnitSpec, number>
  /** 宝具に特攻（特性・クラス相性以外の倍率）があり、クエストの敵のどれかに当たるか */
  special: Map<UnitSpec, boolean>
  /** どの wave も、宝具で倒せる見込みの騎が編成にいるか */
  covers(party: UnitSpec[], waves: number): boolean
}
function buildNpDb(input: SearchInput, ok: Map<UnitSpec, boolean[]>, margin: Map<UnitSpec, number>): NpDb {
  const enemies = input.quest.waves.flat()
  const special = new Map<UnitSpec, boolean>()
  for (const u of [...input.owned, ...input.supports]) {
    const effs = u.np.effectsByOc.flat()
    special.set(
      u,
      effs.some((e) => e.kind === 'damage' && e.superTrait !== undefined && enemies.some((en) => en.traits.includes(e.superTrait as number))),
    )
  }
  return {
    margin,
    special,
    covers: (party, waves) => {
      for (let w = 0; w < waves; w++) if (!party.some((u) => ok.get(u)?.[w])) return false
      return true
    },
  }
}

/** 礼装プールから、上限チェック用に「ATK 最大・各効果の最大値」を合成した仮想礼装を作る */
export function makeVirtualCe(pool: CeSpec[]): CeSpec {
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
  return { key: 'virtual', equipId: 0, name: 'virtual', atk, cost: 0, mlb: true, effects, relevant: true }
}

/** 仮想礼装の ATK の上限（実在する礼装の最大は 2400 程度） */
export const VIRTUAL_ATK = 2400
/** 仮想礼装の開始時 NP の上限（100%） */
export const VIRTUAL_NP = 10000

/** 仮想礼装（ATK と開始時 NP だけを持つ。効果は戦闘と無関係＝自由） */
export function virtualCeSpec(kind: 'atk' | 'np' | 'both', atk: number, np: number): CeSpec {
  const parts = [kind !== 'np' ? `ATK ${atk} 以上` : '', kind !== 'atk' ? `開始時 NP ${np / 100}%` : ''].filter(Boolean)
  return {
    key: `v:${kind}:${atk}:${np}`,
    equipId: 0,
    name: `仮想礼装（${parts.join('・')}・効果は自由）`,
    atk,
    cost: 0,
    mlb: true,
    effects: kind === 'atk' ? [] : [{ kind: 'gainNp', target: 'self', value: np, rate: 1000, targetTraits: [] }],
    relevant: true,
    virtual: kind,
  }
}
const VIRTUAL_KINDS: ('atk' | 'np' | 'both')[] = ['atk', 'np', 'both']
const startNpOf = (c: CeSpec) => c.effects.reduce((n, e) => (e.kind === 'gainNp' && e.target !== 'enemy' && e.target !== 'enemyAll' && e.rate >= 1000 ? n + e.value : n), 0)

/** 礼装 y が x の上位互換（ATK・各効果が同じか上、コストが同じか低い。完全に同じ性能なら先の 1 つだけ残す） */
export function ceDominates(y: CeSpec, x: CeSpec): boolean {
  if (y.atk < x.atk || (y.cost ?? 0) > (x.cost ?? 0)) return false
  // 装備する騎やクエストで働かないことがある効果を持つ礼装は、上位互換とみなさない
  if (y.effects.some((e) => e.act || e.quest)) return false
  const key = (e: Effect) => (e.kind === 'buff' ? `b:${e.buffType}:${e.target}:${e.cond.self.join(',')}:${e.cond.holder.join(',')}` : `${e.kind}:${(e as { target?: string }).target ?? ''}`)
  const val = (e: Effect) => (e as { value?: number }).value ?? 0
  const ym = new Map<string, number>()
  for (const e of y.effects) ym.set(key(e), Math.max(ym.get(key(e)) ?? 0, val(e)))
  let strict = y.atk > x.atk || (y.cost ?? 0) < (x.cost ?? 0)
  for (const e of x.effects) {
    const v = ym.get(key(e))
    if (v === undefined || v < val(e)) return false
    if (v > val(e)) strict = true
  }
  if (y.effects.length > x.effects.length) strict = true
  return strict || y.key < x.key
}

export function* combinations<T>(arr: T[], k: number, start = 0, acc: T[] = []): Generator<T[]> {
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

export function planSignature(p: Plan): string {
  const units = p.units.map((u, i) => `${u.key}|${p.ces[i]?.key ?? '-'}`)
  const uses = [...p.skillUses].map(skillKey).sort()
  const brave = (p.brave ?? []).map((b) => (b ? 1 : 0)).join('')
  const cards = (p.cards ?? []).map((c) => (c === null || c === undefined ? '-' : c)).join('')
  return `${units.join(',')}#${p.mc?.key ?? '-'}#${p.npOrder.map((o) => o.join('.')).join('/')}#${uses.join(',')}#${brave}#${cards}`
}

/** 編成コスト（サポートとその礼装は数えない。オーダーチェンジの控えは数える） */
export function planCost(p: Pick<Plan, 'units' | 'ces'>): number {
  let c = 0
  p.units.forEach((u, i) => {
    if (u.isSupport) return
    c += (u.cost ?? 0) + (p.ces[i]?.cost ?? 0)
  })
  return c
}

export function unitsCost(units: UnitSpec[]): number {
  let c = 0
  for (const u of units) if (!u.isSupport) c += u.cost ?? 0
  return c
}

export function costLimit(settings: SearchSettings): number {
  return settings.maxCost && settings.maxCost > 0 ? settings.maxCost : Infinity
}

/** その wave で攻撃する騎：宝具を撃つ騎、なければ（宝具を撃たない wave の）通常カードで攻撃する騎 */
function actorsAt(p: Pick<Plan, 'npOrder' | 'cards'>, w: number): number[] {
  const o = p.npOrder[w] ?? []
  if (o.length) return o
  const c = p.cards?.[w]
  return c === null || c === undefined ? [] : [c]
}

/** 宝具・通常カードの攻撃を担当する騎（重複なし） */
function allActors(p: Pick<Plan, 'npOrder' | 'cards'>): number[] {
  return [...new Set(p.npOrder.flatMap((_, w) => actorsAt(p, w)))]
}

function cloneplan(p: Plan): Plan {
  return { ...p, ces: [...p.ces], skillUses: [...p.skillUses], npOrder: p.npOrder.map((o) => [...o]), ...(p.brave ? { brave: [...p.brave] } : {}), ...(p.cards ? { cards: [...p.cards] } : {}) }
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
  /** 進み具合が上がらなかった手が連続した回数（毎ターンの NP 獲得など、あとで効く手を許すため少しだけ許す） */
  stall: number
  /** 探索木の記録での id（記録しないとき・省かれたときは -1） */
  tid?: number
  /** 探索木の記録用：この手を足す前のプラン */
  from?: Plan
}

/** 進み具合が上がらない手を何手まで続けてよいか */
const MAX_STALL = 2
/** 全件探索のビームサーチ：幅・反復回数・止まってよい手数 */
const FULL_BEAM = 48
const FULL_ITER = 30
const FULL_STALL = 4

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
export function paretoFront<T extends { metrics: Metrics }>(sols: T[], criteria: Criterion[]): T[] {
  return sols.filter((s) => !sols.some((o) => o !== s && dominates(o.metrics, s.metrics, criteria)))
}

/** 項目ごとの最良の解（別枠）。同じ解が複数の項目で最良なら、まとめて項目を返す */
export function bestPerCriterion<T extends { metrics: Metrics }>(sols: T[], criteria: Criterion[]): { sol: T; criteria: Criterion[] }[] {
  const out: { sol: T; criteria: Criterion[] }[] = []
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

export function ocOf(plan: Plan): SkillUse | undefined {
  return plan.skillUses.find((u) => u.swapIn !== undefined)
}

/** t ターン目に、その騎がスキルを使える（前衛にいる）か。下がる騎はそのターンの入れ替え前まで、出る騎は入れ替え後から */
function actorFrontAt(res: SimResult, i: number, t: number): boolean {
  const r = res.turns[t - 1]
  if (!r) return i < FRONT_SIZE
  return r.frontStart.includes(i) || r.frontAfter.includes(i)
}

/** t ターン目に actor がスキルを使うとき、target を対象にできるか */
function canTarget(plan: Plan, res: SimResult, actor: number | 'mc', target: number, t: number): boolean {
  const r = res.turns[t - 1]
  if (!r) return target < FRONT_SIZE
  const oc = ocOf(plan)
  // 下がる騎が入れ替え前に使うスキルは、まだ入れ替わっていない前衛にしか使えない
  if (oc && actor === oc.target && t === oc.turn) return r.frontStart.includes(target)
  return r.frontAfter.includes(target)
}

export class Planner {
  sims = 0
  /** 探索木の記録（デバッグ用。null なら記録しない） */
  tracer: Tracer | null = null
  /** 解けなかったが惜しかった base（最大限の支援でも届かなかったもの）。強化の提案に使う */
  nears: { base: Plan; progress: number }[] = []
  private input: SearchInput
  private cePool: CePoolEntry[]
  private supportCes: CeSpec[]
  /** 全件探索：見込みの足切りをゆるめ、礼装の候補・ビームの幅を増やす */
  private full: boolean
  /** 礼装を足す段階：'virtual' = 仮想礼装だけ、'owned' = 所持礼装 */
  private ceStage: 'virtual' | 'owned' = 'owned'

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
    const targetsFor = (): number[] =>
      gaugeFail && res.failActor !== undefined ? [res.failActor] : npers.length ? npers : allNpers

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
  private timeline(plan: Plan): { start: number[]; after: number[] }[] {
    const oc = ocOf(plan)
    let st = initialFront(plan.units.length)
    const out: { start: number[]; after: number[] }[] = []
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
    const penalty = (sk: { effects: Effect[] }) => sk.effects.some((e) => e.kind === 'leave' && !e.optional)
    /** NP ゲージを増やす量（宝具担当に届く分） */
    const gainOf = (sk: { effects: Effect[] }) =>
      sk.effects.reduce((n, e) => n + (e.kind === 'gainNp' && e.target !== 'enemy' && e.target !== 'enemyAll' ? e.value : 0), 0)
    // 毎ターン NP が増える効果（regainNp）は何ターンにも効くので、NP ゲージの調整には使わず、すぐ使う
    const regains = (sk: { effects: Effect[] }) => sk.effects.some((e) => e.kind === 'buff' && (e.buffType === 'regainNp' || e.buffType === 'regainNpParty'))
    const gaugeOnly = (sk: { effects: Effect[] }) => gainOf(sk) > 0 && !regains(sk)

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
      const usable = (x: Slot) =>
        x.sk.relevant && !(penalty(x.sk) && t !== W) && ready(`${x.actor}:${x.slot}`, minCooldown(x.sk), t) &&
        !(x.sk.needsTarget && (x.leaving ? targetStart : targetAfter) === undefined)
      const isMul = (sk: { effects: Effect[] }) => sk.effects.some((e) => e.kind === 'mulNp')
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
  solve(base: Plan): { plan: Plan; res: SimResult }[] {
    // 成功したプランを返す。全件探索では、礼装つきで成功したときに、礼装なしの解も探して併せて返す（礼装を足した成功が先に見つかると、礼装なしの解が漏れるため）
    const win = (pl: Plan): { plan: Plan; res: SimResult }[] => {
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
    let res: { plan: Plan; res: SimResult }[] = []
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
    { const g = globalThis as any; if (g.__prof) { g.__prof.beam = (g.__prof.beam ?? 0) + (this.sims - s0); g.__prof.solves = (g.__prof.solves ?? 0) + 1; if (near >= 0.85) g.__prof.beamN = (g.__prof.beamN ?? 0) + 1 } }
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
  private virtualSpecCache: CeSpec[] | null = null
  private virtualSpecs(): CeSpec[] {
    if (this.input.settings.virtualCe === false) return []
    return (this.virtualSpecCache ??= VIRTUAL_KINDS.map((k) => virtualCeSpec(k, k === 'np' ? 0 : VIRTUAL_ATK, k === 'atk' ? 0 : VIRTUAL_NP)))
  }

  /** 仮想礼装を使った解の、仮想礼装に求める値を必要な最小まで下げる（ATK は 50 刻み、NP は 5% 刻みの二分探索） */
  refineVirtual(plan: Plan): { plan: Plan; res: SimResult; info: NonNullable<Solution['virtualCe']> } {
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

  private virtuals: { own?: CeSpec; support?: CeSpec } = {}
  /** 礼装プールの各効果の最大値を合成した仮想の礼装（足切り用。条件・コストは無視する） */
  private virtualCe(support: boolean): CeSpec {
    const k = support ? 'support' : 'own'
    return (this.virtuals[k] ??= makeVirtualCe([...(support ? this.supportCes : this.cePool.map((c) => c.spec)), ...this.virtualSpecs()]))
  }

  private ceRank: { own: { spec: CeSpec }[] | null; support: { spec: CeSpec }[] | null } = { own: null, support: null }
  private ceCandidates(room: number, support = false, n = this.full ? Infinity : 5, deficit?: number, allowed?: number[]): { spec: CeSpec }[] {
    const k = support ? 'support' : 'own'
    if (!this.ceRank[k]) {
      // 礼装の見込みの価値（与ダメージの %換算）。ATK は攻撃役の ATK を 1.1 万程度とみなして割る
      const sum = (c: CeSpec, types: string[], div: number) =>
        c.effects.reduce((n, e) => (e.kind === 'buff' && e.target !== 'enemy' && e.target !== 'enemyAll' && types.includes(e.buffType) ? n + e.value / div : n), 0)
      const gauge = (c: CeSpec) => c.effects.reduce((n, e) => (e.kind === 'gainNp' && e.target !== 'enemy' && e.target !== 'enemyAll' ? n + e.value / 100 : n), 0)
      const damage = (c: CeSpec) =>
        c.atk / 110 + sum(c, ['upNpdamage'], 16) + sum(c, ['upCommandall', 'upCommandatk', 'upAtk'], 14) + sum(c, ['upDamage'], 20) + sum(c, ['upChagetd'], 30)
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
    const first = deficit > 0 ? (c: { spec: CeSpec }) => gain(c.spec) >= deficit : (c: { spec: CeSpec }) => dmg(c.spec) || gain(c.spec) === 0
    return [...list.filter(first), ...list.filter((c) => !first(c))].slice(0, n)
  }

  /**
   * 惜しいプランの山登り：スキルを使う回を別のターンに動かす・対象を変える・外す、のうち一番進むものを選び続ける。
   * 最大限の支援は火力のバフを先に使い切るので、NP ゲージを増やすスキルの使い所（どのターンに回すか）は、ここで直す。
   */
  repair(plan: Plan, rounds = 8): { plan: Plan; res: SimResult }[] {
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
      const nb = bestNext as { p: Plan; r: SimResult }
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
  lateShift(plan: Plan): { plan: Plan; res: SimResult } {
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

  search(base: Plan, allowCe: boolean, beamWidth = 4, maxIter = 14): { plan: Plan; res: SimResult }[] {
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
    const out: { plan: Plan; res: SimResult }[] = []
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

/**
 * wave ごとの宝具担当の組み合わせ（宝具回数の少ない順）。
 * 自爆・退避・オーダーチェンジ・控えの自動投入で前衛が変わるので、wave ごとに FrontState を進めながら決める。
 * swap は「その wave の頭にオーダーチェンジする」指定。ubOk(actor, wave, state) は上限チェック。
 */
/** wave ごとの宝具担当。宝具を撃たない wave は空にして、通常カードで攻撃する騎を cards に持つ */
export type NpAssign = number[][] & { cards?: (number | null)[] }

export interface SLeave {
  /** スキルを使うターン（0 始まり）と、使う騎 */
  useWave: number
  actor: number
  slot: number
  /** 外れるターンと、外れる騎 */
  dueWave: number
  unit: number
  mode: 'death' | 'retreat'
  cond?: 'attack' | 'np'
  /** 対象を選ぶスキル（アスカラポス S3）の対象 */
  target?: number
  /** 任意効果を発動する（水着リリス S3） */
  choose?: boolean
}

export function npAssignments(
  party: UnitSpec[],
  input: SearchInput,
  swap: { wave: number; out: number; inn: number } | null,
  ubOk: (actor: number, wave: number, st: FrontState) => boolean,
  /** その騎が（最良の支援があっても）その wave を宝具で倒せる見込みがあるか。無ければ宝具担当に選ばない */
  possible: (unit: UnitSpec, wave: number) => boolean = () => true,
  /** 返す組み合わせの数の上限（全件探索では無制限） */
  limit = 200,
  /** 宝具を撃たずに通常カード 3 枚＋Extra Attack で、その騎がその wave を倒せる見込みがあるか（無ければ宝具なしの wave にしない） */
  cardOk?: (actor: number, wave: number, st: FrontState) => boolean,
  /** そのターンのスキルで、ターンの終わりに外れる騎（クロエ S2・ハベトロット S3 など） */
  sleaves: SLeave[] = [],
  /** 最後まで前衛に出ない騎がいる並びは捨てる（少人数の編成と同じ結果になるため） */
  requireAll = false,
): NpAssign[] {
  const waves = input.quest.waves
  const out: NpAssign[] = []
  /** これまでの wave で前衛にいた騎の延べ回数（requireAll 用） */
  const everFront = new Array<number>(party.length).fill(0)
  /** wave ごとの通常カード担当（宝具を撃つ wave は null） */
  const cardsAcc: (number | null)[] = []
  const rec = (w: number, st: FrontState, acc: number[][]) => {
    if (out.length > limit) return
    if (w === waves.length) {
      if (requireAll && everFront.some((n) => n === 0)) return
      const o: NpAssign = acc.map((x) => [...x])
      if (cardsAcc.some((c) => c !== null)) o.cards = [...cardsAcc]
      out.push(o)
      return
    }
    const cur = swap && swap.wave === w ? applySwap(st, swap.out, swap.inn) : st
    // オダチェンで下げる騎も、そのターンの前半（入れ替え前）は前衛にいたので、前衛に出たものとして数える
    const entered = [...new Set([...st.front, ...cur.front])]
    for (const i of entered) everFront[i]++
    try {
    // スキルを使う騎は使うターンに、外れる騎は外れるターンに、前衛にいる必要がある
    if (sleaves.some((x) => (x.useWave === w && !cur.front.includes(x.actor)) || (x.dueWave === w && !cur.front.includes(x.unit)))) return
    const lv = sleaves.filter((x) => x.dueWave === w)
    const stepW = (s0: FrontState, perm: number[], card: number | null = null) => stepNps(party, s0, perm, lv, card)
    // 宝具を撃ったときだけ外れる（水着リリス）・攻撃したときだけ外れる（マンドリカルド）ものは、その騎が撃つ組だけ
    const permOk = (perm: number[], card: number | null) => lv.every((x) => (x.cond === 'np' ? perm.includes(x.unit) : x.cond === 'attack' ? perm.includes(x.unit) || card === x.unit : true))
    const dmg = cur.front.filter((i) => canDamage(party[i]) && possible(party[i], w))
    // この wave の前に宝具を撃っていれば、変身した後の宝具になる
    const npNow = (i: number) => (!party[i].np.damaging && party[i].transform && acc.some((o) => o.includes(i)) ? party[i].transform!.np : party[i].np)
    const gEnd = groupEnd(input.quest, w)
    if (gEnd > w) {
      // 複数ターンで戦う区間：区間を通して同じ担当（撃てるターンに撃つ）。誰が撃つかだけを決める
      for (let k = 1; k <= Math.min(Math.max(input.settings.maxNpPerWave, FRONT_SIZE), dmg.length); k++) {
        for (const perm of permutations(dmg, k)) {
          let s = cur
          for (let x = w; x <= gEnd; x++) {
            acc.push(perm)
            cardsAcc.push(null)
            s = stepW(s, perm)
          }
          rec(gEnd + 1, s, acc)
          for (let x = w; x <= gEnd; x++) {
            acc.pop()
            cardsAcc.pop()
          }
        }
      }
      return
    }
    for (let k = 1; k <= Math.min(input.settings.maxNpPerWave, dmg.length); k++) {
      for (const perm of permutations(dmg, k)) {
        if (!permOk(perm, null)) continue
        // 変身の宝具だけでは敵を倒せない
        if (!perm.some((i) => npNow(i).damaging) && !input.settings.allowPunch) continue
        const aoe = perm.some((i) => npNow(i).aoe)
        if (!aoe && !input.settings.allowPunch && perm.length < waves[w].length) continue
        if (k === 1 && !ubOk(perm[0], w, cur)) continue
        acc.push(perm)
        cardsAcc.push(null)
        rec(w + 1, stepW(cur, perm), acc)
        acc.pop()
        cardsAcc.pop()
      }
    }
    // 宝具を撃たない wave（通常カード 3 枚＋Extra Attack で倒す）
    if (cardOk)
      for (const a of cur.front) {
        if (!cardOk(a, w, cur)) continue
        if (!permOk([], a)) continue
        acc.push([])
        cardsAcc.push(a)
        rec(w + 1, stepW(cur, [], a), acc)
        acc.pop()
        cardsAcc.pop()
      }
    } finally {
      for (const i of entered) everFront[i]--
    }
  }
  rec(0, initialFront(party.length), [])
  const count = (a: number[][]) => a.reduce((s, x) => s + x.length, 0)
  // 宝具回数が少ない順、次に担当者が少ない順（同じ人が撃ち続ける方が単純）
  out.sort((a, b) => count(a) - count(b) || new Set(a.flat()).size - new Set(b.flat()).size)
  return out
}

/** 時間の配分（上限時間に対する割合）。列挙 → 通常編成の詳細探索 → 控えのある編成の探索 */
const ENUM_SHARE = 0.12
const REGULAR_SHARE = 0.35

/** 支援役の効果を「各種類の最大値」で合成した仮想の騎。どんな支援を受けても勝てない攻撃役を除くために使う */
export function makeVirtualHelper(pool: UnitSpec[], proto: UnitSpec): UnitSpec {
  const best = new Map<string, Effect>()
  for (const u of pool) {
    const effects = [...u.skills.flatMap((s) => s.effects), ...u.passives]
    for (const e of effects) {
      if (!isDamageBuff(e) || e.kind !== 'buff') continue
      if (e.target === 'self' || e.target === 'unsupported') continue
      const enemy = e.target === 'enemy' || e.target === 'enemyAll'
      const key = `${e.buffType}:${enemy ? 'e' : 'a'}:${e.cond.self.join(',')}`
      const cur = best.get(key) as BuffEffect | undefined
      if (!cur || cur.value < e.value) best.set(key, e)
    }
  }
  const effects: Effect[] = [...best.values()].map((e) => {
    const b = e as BuffEffect
    const enemy = b.target === 'enemy' || b.target === 'enemyAll'
    return { ...b, target: enemy ? 'enemyAll' : 'ptOne', targetTraits: [], cond: { ...b.cond, holder: [] } } as Effect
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

/** 使い直せる最短の間隔（スキル再装填があれば 1 回だけ 1 短い。超えた分はシミュレータが「CT 中」で弾く） */
export const minCooldown = (sk: { cooldown: number; reload?: boolean }) => sk.cooldown - (sk.reload ? 1 : 0)

/** スキルを waves ターンのあいだに使える回数の上限 */
export const castsWithin = (cd: number, waves: number) => Math.floor((waves - 1) / Math.max(cd, 1)) + 1

/**
 * 宝具 1 回で、敵 1 体に当たったときの NP 獲得の上限（10000 = 100%）。
 * 全 hit オーバーキル、味方の NP 獲得量アップ・カード性能アップ（スキル・パッシブ・マスター礼装・礼装の最良）を全部乗せ、
 * 敵のカード耐性ダウンも全部乗せ、敵の NP 獲得補正は出現する敵の最大で、計算式（calcNpGain）に通す。
 */
function npRefundBound(party: UnitSpec[], u: UnitSpec, input: SearchInput, withCe: boolean): number {
  const waves = input.quest.waves.length
  const total = (types: string[], enemySide: boolean) => {
    let sum = 0
    const add = (e: Effect, times: number) => {
      if (e.kind === 'buff' && types.includes(e.buffType) && (e.target === 'enemy' || e.target === 'enemyAll') === enemySide) sum += Math.abs(e.value) * times
    }
    for (const s of party) {
      for (const e of s.passives) add(e, 1)
      for (const sk of s.skills) if (sk.relevant) for (const e of sk.effects) add(e, castsWithin(minCooldown(sk), waves))
    }
    let mcBest = 0
    for (const mc of input.mcs) {
      let t = 0
      for (const sk of mc.skills) for (const e of sk.effects) if (e.kind === 'buff' && types.includes(e.buffType) && (e.target === 'enemy' || e.target === 'enemyAll') === enemySide) t += Math.abs(e.value) * castsWithin(minCooldown(sk), waves)
      mcBest = Math.max(mcBest, t)
    }
    let ceBest = 0
    if (withCe)
      for (const c of [...input.ces.map((x) => x.spec), ...input.supportCes]) {
        let t = 0
        for (const e of c.effects) if (e.kind === 'buff' && types.includes(e.buffType) && (e.target === 'enemy' || e.target === 'enemyAll') === enemySide) t += Math.abs(e.value)
        ceBest = Math.max(ceBest, t)
      }
    return sum + mcBest + ceBest
  }
  const drop = Math.min(total(['upDropnp'], false), 4000)
  const cardUp = Math.min(total(['upCommandall', 'upCommandnp'], false), 4000)
  const resistDown = total(['downDefencecommandall', 'downDefenceCommandnp'], true)
  const tdRate = Math.max(1000, ...input.quest.waves.flat().map((e) => e.tdRate ?? 1000))
  const perHit = calcNpGain({
    ...NP_GAIN_DEFAULTS,
    attackerNpCharge: u.np.npGain,
    defenderNpRate: tdRate,
    isNp: true,
    card: u.np.card,
    cardBuff: 1000 + cardUp,
    cardResist: 1000 - resistDown,
    npGainBuff: 1000 + drop,
    isOverkill: true,
  })
  return perHit * Math.max(1, u.np.hits.length)
}

/**
 * NP ゲージの上限チェック：Buster 宝具には NP 獲得が無いので、撃つ回数 × 100% を、
 * 開始時のゲージ・礼装・全スキル・マスター礼装・他の騎の宝具で賄えない担当は成り立たない。
 * 返すのは 供給/必要 の最小値（1 未満なら不成立。Buster 担当がいなければ Infinity）。
 * （Arts / Quick は宝具の NP 獲得の目安を足す）
 */
export function gaugeSurplus(party: UnitSpec[], npOrder: NpAssign, input: SearchInput, ceGain: number, only?: number): number {
  const waves = input.quest.waves.length
  const uses = new Map<number, number>()
  const cardWaves = (npOrder.cards ?? []).filter((c) => c !== null && c !== undefined).length
  // 続きのターンの分は数えない（撃てるときに撃つので、回数は決まらない。最低 1 回で見る）
  npOrder.forEach((slot, w) => {
    if (isCarry(input.quest, w)) return
    for (const a of slot) uses.set(a, (uses.get(a) ?? 0) + 1)
  })
  const gainOf = (e: Effect, owner: number, a: number): number => {
    if (e.kind === 'gainNp') {
      if (e.rate < 1000) return 0
      if (e.target === 'self') return owner === a ? e.value : 0
      if (e.target === 'ptOther' || e.target === 'ptFirstOther') return owner === a ? 0 : e.value
      return e.target === 'ptOne' || e.target === 'ptAll' ? e.value : 0
    }
    // NP 倍化は、そこまでに溜めたゲージを 2 倍にする（最大でも 100% ぶんとして見る）
    if (e.kind === 'mulNp') return e.rate >= 1000 && e.target === 'self' && owner === a ? 10000 : 0
    if (e.kind === 'buff' && (e.buffType === 'regainNp' || e.buffType === 'regainNpParty') && e.rate >= 1000) {
      const own = e.target === 'self' ? owner === a : true
      return own ? e.value * Math.min(e.turn < 0 ? waves : e.turn, waves) : 0
    }
    return 0
  }
  // 宝具が当たる敵の数の最大（Buster 宝具の NP 獲得の見積もり用）
  const hitCount = Math.max(1, ...input.quest.waves.map((w, i) => Math.min(w.length, input.quest.fieldSizes?.[i] ?? 3)))
  let worst = Infinity
  for (const [a, n] of uses) {
    if (only !== undefined && a !== only) continue
    const u = party[a]
    // Arts / Quick は宝具自身の NP 獲得で賄える（目安：Arts 30%、Quick 15%。最後の宝具の分は要らない）
    // 宝具自身の NP 獲得（gainNp）と、Buster 宝具の「Buster 攻撃時の NP 獲得」（当たった敵の数ぶん）も数える
    const selfNp = (u.np.effectsByOc[0] ?? []).reduce((m, e) => (e.kind === 'gainNp' && e.target === 'self' && e.rate >= 1000 ? m + e.value : m), 0)
    const busterNp =
      u.np.card === 'buster'
        ? [...u.passives, ...u.skills.flatMap((sk) => sk.effects)].reduce((m, e) => (e.kind === 'buff' && e.buffType === 'attackAfterNpBuster' && e.rate >= 1000 ? m + e.value : m), 0) * hitCount
        : 0
    // 宝具で当たった敵ぶんの NP 獲得の上限：全 hit がオーバーキル・NP 獲得量アップとカード性能アップを最大・敵の補正を最大として、実際の計算式で出す
    const targets = u.np.aoe ? hitCount : 1
    const byRate = u.np.card === 'buster' ? 0 : npRefundBound(party, u, input, only === undefined) * targets
    const refund = Math.max(u.np.card === 'buster' ? 0 : u.np.card === 'arts' ? 3000 : 1500, byRate) + selfNp + busterNp
    // 宝具を撃たない wave（通常カード 3 枚）の NP 獲得も見込む（上限なので多めに：1 wave 60%）
    let supply = ceGain + refund * (n - 1) + cardWaves * 6000
    for (const e of u.passives) supply += gainOf(e, a, a)
    party.forEach((s, i) => {
      for (const sk of s.skills) {
        if (!sk.relevant) continue
        const casts = castsWithin(minCooldown(sk), waves)
        for (const e of sk.effects) supply += gainOf(e, i, a) * casts
      }
      // 他の騎の宝具の NP 獲得（蛇女房など）
      const k = uses.get(i) ?? 0
      if (k && i !== a) for (const e of s.np.effectsByOc[0] ?? []) supply += gainOf(e, i, a) * k
    })
    let mcBest = 0
    for (const mc of input.mcs) {
      let t = 0
      for (const sk of mc.skills) for (const e of sk.effects) t += gainOf(e, -1, a) * castsWithin(minCooldown(sk), waves)
      mcBest = Math.max(mcBest, t)
    }
    supply += mcBest
    worst = Math.min(worst, supply / (GAUGE_FULL * n))
  }
  return worst
}

/**
 * 宝具担当 actor が、スキル・マスター礼装・他の騎の NP 獲得を全部使っても足りない NP ゲージ量（礼装なしで。10000 = 100%）。
 * 供給は上限の見積もりなので、これは不足の下限（0 なら礼装なしで足りる可能性がある）
 */
function gaugeDeficit(party: UnitSpec[], npOrder: NpAssign, input: SearchInput, actor: number): number {
  const s = gaugeSurplus(party, npOrder, input, 0, actor)
  if (!Number.isFinite(s)) return 0
  let n = 0
  npOrder.forEach((slot, w) => {
    if (!isCarry(input.quest, w)) for (const a of slot) if (a === actor) n++
  })
  return Math.max(0, Math.round((1 - s) * GAUGE_FULL * n))
}

export const relevantSkillScore = (u: UnitSpec) =>
  u.skills.reduce((n, s) => n + (s.relevant ? s.effects.filter((e) => isDamageBuff(e) || isGaugeEffect(e)).length : 0), 0)

function choose2(n: number) {
  return (n * (n - 1)) / 2
}

/** 強化を 1 騎ぶん差し替えた base */
function withUnit(base: Plan, i: number, unit: UnitSpec): Plan {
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
  extraOnly = false,
  /** 強化版で探し直すときの探索（既定は従来の searchParties。全件探索 v2 は自分の探索を渡す） */
  runner: (i: SearchInput) => Iterable<unknown> = searchParties,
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
        : { ...settings, trace: false, timeLimitMs: Math.max(1000, settings.timeLimitMs * 0.25), exhaustiveLimitMs: Math.max(1000, (settings.exhaustiveLimitMs ?? 600_000) * 0.25), maxResults: 12 },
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
      let res: { plan: Plan; res: SimResult } = { plan: sol.plan, res: sol.sim }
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
      settings: { ...settings, trace: false, extraOnly: false, randomRate: 1, timeLimitMs: Math.max(1000, settings.timeLimitMs * 0.15), exhaustiveLimitMs: Math.max(1000, (settings.exhaustiveLimitMs ?? 600_000) * 0.15), maxResults: 3 },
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

/** 追加探索だけを行う（「追加探索」ボタン）：許容育成まで上げた状態で探し、必要な強化だけに絞って提案する */
function* extraSearch(input: SearchInput): Generator<SearchProgress | Suggestion, void, unknown> {
  const started = Date.now()
  const { settings } = input
  const T = settings.exhaustive ? (settings.exhaustiveLimitMs ?? 600_000) : settings.timeLimitMs
  const cePool = input.ces.filter((c) => c.spec.relevant || c.spec.atk >= 1000)
  const planner = new Planner(input, cePool, input.supportCes)
  const prog = (done: boolean): SearchProgress => ({ phase: 'suggest', checkedParties: 0, totalParties: 0, candidates: 0, found: 0, elapsedMs: Date.now() - started, done })
  yield prog(false)
  yield* suggest(input, planner, [], T, started, true)
  yield prog(true)
}

/** ステップ実行のフェーズ（番号は 1 から。画面に「フェーズ k / STEP_PHASES.length」と出す） */
export const STEP_PHASES = [
  '編成の足切り',
  '通常探索（宝具担当ごとの手順探し）',
  '控えのある編成の候補づくり',
  '控えのある編成（4 騎）の探索',
  '控えのある編成（5〜6 騎）の探索',
  '惜しい編成の集計',
  '終了',
] as const

/** ステップ実行の 1 区切り：フェーズ番号とそのフェーズの中のステップ番号、何をしたか */
export interface StepInfo {
  phase: number
  phaseName: string
  /** フェーズの中のステップ番号（1 から） */
  step: number
  /** フェーズの中のステップ数の見込み（分かるときだけ） */
  stepTotal?: number
  title: string
  lines: string[]
  /** ここまでに見つかった解の数 */
  found: number
}
export interface StepEvent {
  stepInfo: StepInfo
}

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
    yield* suggest(input, planner, solutions, Date.now() - started + T * 0.5, started)
  }
  if (stepMode) yield* stepEv(7, () => ({ title: '探索の終了', lines: [`見つかった解 ${solutions.length} 件`], total: 1 }))
  tracer?.flush()
  yield progress(true)
}
