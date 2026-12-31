// 1 つの周回プラン（編成・礼装・スキル使用・宝具の順番）を最低乱数でシミュレーションする。
import type {
  BuffEffect,
  CardType,
  CardMod,
  CeSpec,
  Condition,
  Effect,
  EnemySpec,
  LeaveEffect,
  McSpec,
  NpSpec,
  QuestSpec,
  RelationOverride,
  Relations,
  SimOptions,
  Trigger,
  UnitSpec,
  PassiveSource,
} from './types'
import { CARD_TRAIT, MAGIC_BULLET, groupEnd, inGroup, isCarry, matchTraits } from './types'
import { calcDamage, calcNpGain, DAMAGE_DEFAULTS, NP_GAIN_DEFAULTS, splitHits, starDropRate, starsFromRates } from './formula'
import type { AttackCard } from './formula'

export const RAND_MIN = 0.9
export const GAUGE_FULL = 10000
export const GAUGE_MAX = 30000
/** NP ゲージの上限は宝具レベルで変わる（Lv1 = 100%、Lv2〜4 = 200%、Lv5 = 300%） */
export const gaugeMax = (u: { spec: { npLevel: number } }) => (u.spec.npLevel >= 5 ? GAUGE_MAX : u.spec.npLevel >= 2 ? 20000 : 10000)

/** 前衛の人数 */
export const FRONT_SIZE = 3
/** クリティカルで殴るのに要るスターの数（スターを計算するとき） */
export const STAR_CRIT = 50

export interface SkillUse {
  turn: number
  /** plan.units の index（最初の 3 騎が前衛、残りは控え）、'mc' = マスター礼装 */
  actor: number | 'mc'
  slot: number
  /** 対象。オーダーチェンジでは「控えに下げる前衛」 */
  target?: number
  /** オーダーチェンジで前衛に出す控え */
  swapIn?: number
  /** 任意効果（水着リリス S3 の宝具後の即死など）を発動する */
  choose?: boolean
  /** 選択式のスキルで選ぶ番号（未指定は SkillSpec.defaultPick） */
  pick?: number
}

export interface Plan {
  /** 先頭の 3 騎が前衛。それ以降は控え（オーダーチェンジで入れ替える） */
  units: UnitSpec[]
  /** 開始時に前衛に出る騎の数（先頭から。手動のクエスト計算で前衛に空きがあるとき。未指定は 3） */
  frontCount?: number
  ces: (CeSpec | null)[]
  mc: McSpec | null
  /** wave ごとの宝具を撃つ前衛 index（撃つ順） */
  npOrder: number[][]
  skillUses: SkillUse[]
  /** ターンごとに、宝具 1 騎ならブレイブチェイン（通常 2 枚＋宝具＋Extra Attack）にするか */
  brave?: boolean[]
  /** wave ごとの、宝具を撃たずに通常カード 3 枚＋Extra Attack で攻撃する騎の index（npOrder が空の wave のみ）。null / 省略 = 攻撃しない */
  cards?: (number | null)[]
}

export interface ActiveBuff {
  buffType: string
  value: number
  until: number
  count: number
  cond: Condition
  relations?: RelationOverride[]
  /** このバフが付いている間、保持者が持つ特性 */
  grants?: number[]
  /** 攻撃の前後・ターン終了時に発動する中身 */
  trigger?: Trigger
  /** サーヴァント自身の常時効果（変身したら変身後のものに入れ替える） */
  innate?: boolean
  /** subIndividuality：働いている間、この特性を外す */
  revokes?: number[]
  /** 画面に出す名前（スキル・宝具で付いたものだけ。礼装やパッシブの常時効果には付けない） */
  label?: string
  /** クラススキル・概念礼装の常時効果（画面に出す） */
  passive?: PassiveSource
  /** クエスト計算で手で足したもの */
  manual?: boolean
  /** 付けたもの（画面の顔・スキル画像） */
  source?: BuffSource
}

/** バフを付けた騎（units の番号。マスタースキルは 'mc'）とスキル画像。np は宝具 */
export interface BuffSource {
  actor: number | 'mc'
  icon?: string
  /** スキル番号（0〜2） */
  slot?: number
  np?: boolean
  /** コマンドコードで付いたもの */
  code?: boolean
}

/** コマンドコードの効果（付くバフの欄に出す名前） */
const CODE_LABEL: Record<string, string> = {
  upDamage: '威力アップ',
  upDamageIndividuality: '特攻威力アップ',
  upDamageIndividualityActiveonly: '特攻威力アップ',
  addDamage: '与ダメージプラス',
  upCriticaldamage: 'クリティカル威力アップ',
  upDropstar: 'スター発生アップ',
  upDropnp: 'NP獲得量アップ',
  pierceDefence: '防御無視',
}

interface UnitState {
  spec: UnitSpec
  ce: CeSpec | null
  atk: number
  traits: Set<number>
  gauge: number
  buffs: ActiveBuff[]
  cdReady: number[]
  /** 戦闘不能（自爆など）。控えにも出てこない */
  dead: boolean
  /** この番号のターンまで行動不能（宝具を撃てない） */
  stunUntil: number
  /** 変身する前の姿 */
  origin?: UnitSpec
  /** 切り替えた宝具（until のターンまで） */
  npForm?: { id: number; until: number }
  /** クラスを変えている間の、元のクラスと特性 */
  classWas?: { className: string; until: number; added?: number; removed?: number }
  /** スキル再装填が働いたスキル番号 */
  reloaded?: number[]
  /** マスター好感度ゲージ（スペース・エレシュキガルだけ。0〜90。レベル = 1 + 10 ごと） */
  bp: number
}

export interface EnemyState {
  spec: EnemySpec
  hp: number
  traits: Set<number>
  buffs: ActiveBuff[]
  /** バフで一時的に付いた特性（魅了 3012 など）。until のターンの終わりに外れる */
  tempTraits: { trait: number; until: number }[]
}

/** クラスの特性 ID（クラスを変える効果で使う。表に無いクラスには変えられない） */
const CLASS_TRAIT: Record<string, number> = {
  saber: 100, lancer: 101, archer: 102, rider: 103, caster: 104, assassin: 105, berserker: 106, shielder: 107, ruler: 108,
  alterEgo: 109, avenger: 110, moonCancer: 115, foreigner: 117, pretender: 120,
}

/** 魅了（buffCharm）の特性 ID */
const CHARM_TRAIT = 3012
/** 混乱（buffConfusion）の特性 ID（水着リリス S1 の「混乱」。中の自己ターン終了時スキルは扱わない） */
const CONFUSION_TRAIT = 3052

export interface NpRecord {
  actor: number
  oc: number
  gaugeBefore: number
  targets: { name: string; hp: number; damage: number; killed: boolean }[]
  refund: number
  gaugeAfter: number
  /** 好感度ゲージを持つ騎の、宝具を撃った時点のゲージと好感度レベル */
  favor?: { points: number; level: number }
  /** デバッグ用：宝具を撃った時点で、最初の敵に対して効いているバフ（自分側・敵側。条件を満たすものだけ） */
  buffs?: { side: 'self' | 'enemy'; type: string; value: number }[]
  /** ブレイブチェインのときの通常カードと Extra Attack（宝具の前後の攻撃） */
  cards?: CardAttackRecord[]
}

export interface CardAttackRecord {
  card: AttackCard
  /** 'before' = 宝具の前の通常カード、'extra' = 宝具の後の Extra Attack */
  slot: 'first' | 'second' | 'third' | 'extra'
  enemy: string
  hp: number
  damage: number
  crit: boolean
}

export interface PunchRecord {
  enemy: string
  hp: number
  damage: number
  attacker: number
  card: CardType
  crit: boolean
}

export interface TurnRecord {
  turn: number
  /** ターン開始時の前衛（units の index。前のターンの自爆・退避の後） */
  frontStart: number[]
  /** スキルを使い終わった後の前衛（オーダーチェンジの後） */
  frontAfter: number[]
  skills: SkillUse[]
  gaugesBefore: number[]
  nps: NpRecord[]
  punches: PunchRecord[]
  /** 宝具を撃たない wave の、通常カード 3 枚＋Extra Attack */
  cardTurn?: { actor: number; cards: CardAttackRecord[] }
}

export type FailKind = 'gauge' | 'damage' | 'cooldown' | 'invalid'

export interface SimResult {
  ok: boolean
  turns: TurnRecord[]
  failTurn?: number
  failKind?: FailKind
  /** 失敗時の達成度 0〜1（探索の評価に使う） */
  progress: number
  failActor?: number
  /** ゲージ不足時の不足量 */
  gaugeShort?: number
  npCount: number
  punchCount: number
  /** 自爆・退避で前衛から外れた回数 */
  leaves: number
}

interface Ctx {
  rel: Relations
  opts: SimOptions
  field: Set<number>
  turn: number
  /** 「スターが〇個以上」の条件に使う数 */
  stars: number
}

/** 「水辺か虚数空間のフィールド」という 1 つの特性（礼装の条件に使われる。クエストの特性には入っていない） */
const SHORE_OR_IMAGINARY = 2732

function condOk(c: Condition, selfTraits: Set<number>, opTraits: Set<number>, holderTraits: Set<number>, stars: number): boolean {
  if (c.minStars !== undefined && stars < c.minStars) return false
  const self = (t: number) => selfTraits.has(t) || (t === SHORE_OR_IMAGINARY && (holderTraits.has(2039) || holderTraits.has(2730)))
  if (!matchTraits(self, c.self, c.any ? 'any' : c.selfAnd ? 'and' : undefined)) return false
  if (!matchTraits((t) => opTraits.has(t), c.op, c.any ? 'any' : c.opAnd ? 'and' : undefined)) return false
  if (c.holder.length) {
    const has = matchTraits((t) => holderTraits.has(t), c.holder, c.holderAnd ? 'and' : undefined)
    if (c.holderNegative ? has : !has) return false
  }
  return true
}

const signCache = new Map<string, number>()
function buffSign(type: string): number {
  let v = signCache.get(type)
  if (v === undefined) {
    v = /^(down|sub)/.test(type) ? -1 : 1
    signCache.set(type, v)
  }
  return v
}

/** 条件を満たすバフの合計値（1000 = 100%）。使ったカウント制バフを used に入れる */
function sumBuffs(
  buffs: ActiveBuff[],
  types: readonly string[],
  selfTraits: Set<number>,
  opTraits: Set<number>,
  holderTraits: Set<number>,
  turn: number,
  stars: number,
  used?: Set<ActiveBuff>,
): number {
  let total = 0
  for (const b of buffs) {
    if (b.until < turn || b.count === 0) continue
    if (!types.includes(b.buffType)) continue
    if (!condOk(b.cond, selfTraits, opTraits, holderTraits, stars)) continue
    // down〜 と sub〜（ダメージカット等）は、値が正でも減らす効果
    total += buffSign(b.buffType) * b.value
    if (used && b.count > 0) used.add(b)
  }
  return total
}

function clamp(v: number, lo: number, hi: number) {
  return Math.min(Math.max(v, lo), hi)
}

/** 元の特性に、働いているバフが付与（grants）・除去（revokes）する特性を反映する */
function effTraits(traits: Set<number>, buffs: ActiveBuff[], turn: number): Set<number> {
  const s = new Set(traits)
  for (const b of buffs) if (b.grants && b.until >= turn && b.count !== 0) for (const t of b.grants) s.add(t)
  for (const b of buffs) if (b.revokes && b.until >= turn && b.count !== 0) for (const t of b.revokes) s.delete(t)
  return s
}

function withField(traits: Set<number>, field: Set<number>, buffs: ActiveBuff[] = [], turn = 0): Set<number> {
  const s = effTraits(traits, buffs, turn)
  for (const t of field) s.add(t)
  return s
}

interface AttackParams {
  card: AttackCard
  /** Extra Attack の倍率（千分率） */
  extraRate?: number
  /** 固定値の加算（バスターチェイン） */
  flatAdd?: number
  isNp: boolean
  npMultiplier: number // 1000 = 100%
  superCorrection: number // 1000 = 1.0
  pierce: boolean
  /** 全体攻撃になるカードの、ダメージと NP 獲得の倍率（千分率） */
  damageRate?: number
  npRate?: number
  position: number // 0-based（通常カードのみ）
  firstCard: CardType | null
  /** NP 獲得の 1 枚目ボーナスの判定（省略は firstCard。マイティチェインは全色のボーナスが付く） */
  npFirstCard?: CardType | null
  crit: boolean
}

function attackTraits(u: UnitState, p: AttackParams, turn: number): Set<number> {
  const s = effTraits(u.traits, u.buffs, turn)
  s.add(CARD_TRAIT[p.card])
  s.add(p.isNp ? CARD_TRAIT.np : 4008)
  return s
}

/** 敵の常時効果を、戦闘開始時から付いているバフにする */
function enemyPassiveBuffs(spec: EnemySpec, traits: Set<number>): ActiveBuff[] {
  const out: ActiveBuff[] = []
  for (const p of spec.passives ?? []) {
    if (p.rate < 1000) continue
    if (!matchTraits((t) => traits.has(t), p.targetTraits)) continue
    out.push({ buffType: p.buffType, value: p.value, until: Infinity, count: p.count, cond: p.cond, relations: p.relations, label: p.label, passive: p.passive })
  }
  return out
}

/** クラス相性。敵のクラス相性上書きがあれば反映する */
function classTriangle(u: UnitState, e: EnemyState, rel: Relations, selfT: Set<number>, holderT: Set<number>, stars: number): number {
  let rate = rel.classRelation[u.spec.className]?.[e.spec.className] ?? 1000
  for (const b of e.buffs) {
    if (b.buffType !== 'overwriteClassRelation' || b.count === 0) continue
    if (!condOk(b.cond, e.traits, selfT, holderT, stars)) continue
    rate = overwriteRelation(rate, b.relations, u.spec.className, e.spec.className)
  }
  return rate
}

/** クラス相性の上書き（敵の「対〇〇の防御相性」など）を反映する */
function overwriteRelation(rate: number, relations: RelationOverride[] | undefined, atkClass: string, defClass: string): number {
  for (const r of relations ?? []) {
    if (r.atkClass !== atkClass || r.defClass !== defClass) continue
    rate = r.type === 'force' ? r.rate : r.type === 'min' ? Math.min(rate, r.rate) : Math.max(rate, r.rate)
  }
  return rate
}

/** 攻撃 1 回分の計算条件を、バフ・相性から組み立てる（最低乱数） */
function computeAttack(u: UnitState, e: EnemyState, p: AttackParams, ctx: Ctx, used: Set<ActiveBuff>) {
  const selfT = attackTraits(u, p, ctx.turn)
  const holderT = withField(u.traits, ctx.field, u.buffs, ctx.turn)
  const enemyHolderT = withField(e.traits, ctx.field, e.buffs, ctx.turn)
  const t = ctx.turn
  const enemyT = effTraits(e.traits, e.buffs, t)
  const mine = (types: readonly string[]) => sumBuffs(u.buffs, types, selfT, enemyT, holderT, t, ctx.stars, used)
  const theirs = (types: readonly string[]) => sumBuffs(e.buffs, types, enemyT, selfT, enemyHolderT, t, ctx.stars)

  // カードのダメージ補正は commandAtk（upCommandatk / upCommandall）、
  // NP 獲得の補正は commandNpAtk（upCommandnp / upCommandall）
  const cardAtk = clamp(mine(['upCommandall', 'downCommandall', 'upCommandatk', 'downCommandatk']), -1000, 4000)
  const cardNp = clamp(mine(['upCommandall', 'downCommandall', 'upCommandnp', 'downCommandnp']), -1000, 4000)
  const resistAtk = theirs(['upDefencecommandall', 'downDefencecommandall', 'upDefenceCommanddamage', 'downDefenceCommanddamage'])
  const resistNp = theirs(['upDefencecommandall', 'downDefencecommandall', 'upDefenceCommandnp', 'downDefenceCommandnp'])
  const atkBuff = clamp(mine(['upAtk', 'downAtk']), -1000, 4000)
  let defBuff = clamp(theirs(['upDefence', 'downDefence']), -1000, Infinity)
  const pierce = p.pierce || u.buffs.some((b) => b.buffType === 'pierceDefence' && b.until >= t && b.count !== 0)
  if (pierce && defBuff > 0) defBuff = 0
  const power = clamp(
    mine([
      'upDamage',
      'downDamage',
      'upDamageIndividuality',
      'downDamageIndividuality',
      'upDamageIndividualityActiveonly',
      'downDamageIndividualityActiveonly',
    ]),
    -1000,
    10000,
  )
  // 宝具威力アップブースト：宝具威力アップ（正の値）が (1000 + ブースト) / 1000 倍になる
  const npUp = p.isNp ? mine(['upNpdamage']) : 0
  const npBoost = p.isNp && npUp > 0 ? Math.max(mine(['boostNpdamage']), 0) : 0
  const npDmg = p.isNp ? clamp(Math.floor((npUp * (1000 + npBoost)) / 1000) + mine(['downNpdamage']), -1000, 5000) : 0
  // 敵の「クリティカル威力耐性ダウン」（沖田総司の宝具）は、クリティカル威力アップと同じ枠に足す
  const critDmg = p.crit ? clamp(mine(['upCriticaldamage', 'downCriticaldamage']) - theirs(['upDefenceCriticaldamage', 'downDefenceCriticaldamage']), -1000, 5000) : 0
  const special = mine(['upDamageSpecial'])
  const flat = mine(['addDamage', 'subDamage'])
  const npGainBuff = clamp(mine(['upDropnp', 'downDropnp']), -1000, 4000)

  const npDef = p.isNp ? theirs(['upDefenceNpdamage', 'downDefenceNpdamage']) : 0
  const specialDef = theirs(['upSpecialdefence', 'downSpecialdefence'])
  const receive = theirs(['addSelfdamage', 'subSelfdamage'])

  const rel = ctx.rel
  const damage = calcDamage({
    ...DAMAGE_DEFAULTS,
    attack: u.atk,
    card: p.card,
    damageRate: p.isNp ? p.npMultiplier : (p.damageRate ?? 1000),
    npSpecificAttackRate: p.superCorrection,
    classAttackRate: rel.classAttackRate[u.spec.className] ?? 1000,
    classAdvantage: classTriangle(u, e, rel, selfT, enemyHolderT, ctx.stars),
    attributeAdvantage: rel.attributeRelation[u.spec.attribute]?.[e.spec.attribute] ?? 1000,
    isNp: p.isNp,
    chainPos: p.position + 1,
    firstCard: p.firstCard,
    critical: p.crit,
    cardBuff: 1000 + cardAtk,
    cardResist: 1000 + resistAtk,
    attackBuff: 1000 + atkBuff,
    defenseBuff: 1000 + defBuff,
    damageBuff: power,
    criticalDamageBuff: critDmg,
    npDamageBuff: npDmg,
    npDamageDefBuff: npDef,
    specialDamageBuff: special,
    specialDefenseBuff: specialDef,
    extraRate: p.extraRate ?? 1000,
    damageAdditionBuff: flat + (p.flatAdd ?? 0),
    damageReceiveAdditionBuff: receive,
    random: Math.round((ctx.opts.randomRate ?? RAND_MIN) * 1000),
    totalHits: 100,
  })
  const gain = (charge: number, overkill: boolean) =>
    calcNpGain({
      ...NP_GAIN_DEFAULTS,
      attackerNpCharge: p.npRate === undefined ? charge : Math.floor((charge * p.npRate) / 1000),
      defenderNpRate: e.spec.tdRate,
      isNp: p.isNp,
      card: p.card,
      chainPos: p.position + 1,
      firstCard: p.npFirstCard !== undefined ? p.npFirstCard : p.firstCard,
      critical: p.crit,
      cardBuff: 1000 + cardNp,
      cardResist: 1000 + resistNp,
      npGainBuff: 1000 + npGainBuff,
      isOverkill: overkill,
    })
  return { damage, gain }
}

/** 手で選ぶコマンドカード 1 枚（手動のクエスト計算） */
export interface CommandPick {
  actor: number
  card: CardType | 'np'
  crit?: boolean
  /** 通常カードに刻印したコマンドコード・カード強化（そのカードの攻撃のあいだだけ付く） */
  mod?: CardMod
}

export interface CommandRecord {
  /** 'extra' は Extra Attack */
  card: CardType | 'np' | 'extra'
  actor: number
  crit: boolean
  oc?: number
  targets: { enemy: EnemyState; hp: number; damage: number }[]
  /** このカードで出たスター（次のターンに配られる） */
  stars: number
  /** このカードで wave の敵が全員倒れた */
  cleared?: boolean
  /** 敵がいなくなって出なかったカード */
  skipped?: boolean
}

export class Battle {
  /** 今の攻撃で出たスター（commandChain がカードごとに数える） */
  private starTally = 0
  /** 再使用に時間がかかるコマンドコード：札のキー → 次に発動できるターン */
  private codeReady = new Map<string, number>()
  /** 直前の commandChain で、コマンドコードから味方に付いたバフ（付いた時点の写し） */
  codeGranted: { unit: UnitState; buff: ActiveBuff }[] = []

  /** 手動で狙う敵。undefined = 自動（HP が最も多い敵）。倒したら先頭の生きている敵に移る */
  aim?: EnemyState | null
  /** true の間は、倒した敵の枠に控えを出さない（ゲームでは 3 枚の攻撃が終わってから出る） */
  holdRefill = false

  units: UnitState[]
  /** 現在の前衛（units の index）。スキル・宝具・全体バフは前衛にだけ働く */
  front: number[]
  enemies: EnemyState[] = []
  reserve: EnemyState[] = []
  fieldSize = 3
  ctx: Ctx
  mcReady: number[] = []

  plan: Plan
  quest: QuestSpec
  /** ターンの終わりに前衛から外れる予定（自爆・退避） */
  pendingLeaves: { unit: number; mode: LeaveEffect['mode']; value?: number; due: number }[] = []
  /** 攻撃したら（宝具を撃ったら）そのターンの終わりに外れる状態 */
  armedLeaves: { unit: number; mode: LeaveEffect['mode']; turn: number; until?: number }[] = []
  /** 控えの並び（先頭から前衛に出る。退避した騎は一番後ろに回る） */
  bench: number[] = []
  choosing = false
  /** スキルで付いたフィールドの特性（until のターンの終わりまで） */
  fieldTemp: { trait: number; until: number }[] = []
  /** 自爆して空いた前衛の位置（ターン終了時に控えが入る） */
  holes: number[] = []
  leaves = 0
  /** 今のターンに使えるスター（`allowStar` のとき。前のターンの攻撃で出たもの＋スキルで増えたもの） */
  stars = 0
  /** 次のターンに配られるスター */
  starsNext = 0
  /** 最後にスキルが使われたターン（好感度の「他より先にスキルを使用」の判定） */
  private lastSkillTurn = 0

  constructor(plan: Plan, quest: QuestSpec, rel: Relations, opts: SimOptions) {
    this.plan = plan
    this.quest = quest
    // スターを数えないときは、クリティカルを使える設定なら「足りている」とみなす
    const stars = () => (opts.allowStar ? this.stars : opts.allowCrit ? 99 : 0)
    this.ctx = {
      rel,
      opts,
      field: new Set(quest.fieldTraits),
      turn: 1,
      get stars() {
        return stars()
      },
    }
    this.units = plan.units.map((spec, i) => {
      const ce = plan.ces[i] ?? null
      return {
        spec,
        ce,
        atk: spec.atk + (ce?.atk ?? 0),
        traits: new Set(spec.traits),
        gauge: 0,
        buffs: [],
        cdReady: spec.skills.map(() => 1),
        dead: false,
        stunUntil: 0,
        // 絆 5 以上で +5、スターティングメンバー（前衛）で +5。サポートはゲージが増えない
        bp: spec.bp && !spec.isSupport ? (spec.bp.bond >= 5 ? 5 : 0) + (i < (plan.frontCount ?? FRONT_SIZE) ? 5 : 0) : 0,
      }
    })
    const frontCount = Math.min(plan.frontCount ?? FRONT_SIZE, this.units.length)
    this.front = this.units.slice(0, frontCount).map((_, i) => i)
    this.bench = this.units.slice(frontCount).map((_, i) => frontCount + i)
    this.mcReady = (plan.mc?.skills ?? []).map(() => 1)
    // 戦闘開始時の効果（パッシブ → 礼装）
    this.innate = true
    this.units.forEach((u, i) => {
      for (const e of u.spec.passives) this.applyEffect(e, i, i, true)
    })
    this.innate = false
    this.units.forEach((u, i) => {
      if (u.ce) for (const e of u.ce.effects) this.applyEffect(e, i, i, true)
    })
    for (const i of this.front) this.runEntry(i, false)
  }

  /** 好感度ゲージを持つ騎の好感度レベル（サポートは 0。それ以外は 1〜10） */
  private bpLevel(u: UnitState): number {
    return u.spec.isSupport ? 0 : Math.min(10, 1 + Math.floor(u.bp / 10))
  }

  private addBp(u: UnitState, v: number) {
    if (u.spec.bp && !u.spec.isSupport) u.bp = Math.min(90, u.bp + v)
  }

  /** 上限の見積もり用：好感度を最大にする */
  setMaxBp() {
    for (const u of this.units) if (u.spec.bp && !u.spec.isSupport) u.bp = 90
  }

  loadWave(w: number) {
    const all = this.quest.waves[w] ?? []
    const states = all.map((spec) => {
      const traits = new Set(spec.traits)
      return { spec, hp: spec.hp, traits, buffs: enemyPassiveBuffs(spec, traits), tempTraits: [] }
    })
    this.fieldSize = Math.max(3, this.quest.fieldSizes?.[w] ?? 3)
    this.enemies = states.slice(0, this.fieldSize)
    this.reserve = states.slice(this.fieldSize)
  }

  aliveEnemies() {
    return this.enemies.filter((e) => e.hp > 0)
  }

  refillEnemies() {
    if (this.holdRefill) return
    const alive = this.enemies.filter((e) => e.hp > 0)
    while (alive.length < this.fieldSize && this.reserve.length) alive.push(this.reserve.shift()!)
    this.enemies = alive
  }

  /** 単体の攻撃・効果が向く敵 */
  focusEnemy(): EnemyState | undefined {
    if (this.aim === undefined) return this.aliveEnemies().sort((a, c) => c.hp - a.hp)[0]
    return this.aim && this.aim.hp > 0 ? this.aim : this.aliveEnemies()[0]
  }

  /** 効果を 1 つ適用する。permanent は戦闘開始時の常時効果 */
  /** サーヴァント自身の常時効果を付けている最中 */
  private innate = false

  /** いま使う宝具（聖剣装填などで変化している間は変化後のもの） */
  npOf(u: UnitState): NpSpec {
    const form = u.npForm && u.npForm.until >= this.ctx.turn ? u.spec.npForms?.[u.npForm.id] : undefined
    if (form) return form
    const t = this.ctx.turn
    return u.spec.altNp && u.buffs.some((b) => b.buffType === 'tdTypeChangeBuster' && b.until >= t && b.count !== 0) ? u.spec.altNp : u.spec.np
  }

  /** いま通常カードの色が変わっていれば、その色（アルトリア S2「すべて Buster」） */
  cardTypeOf(u: UnitState): CardType | undefined {
    const t = this.ctx.turn
    const b = u.buffs.find((x) => x.buffType === 'changeCommandCardType' && x.until >= t && x.count !== 0)
    return b ? ({ 1: 'arts', 2: 'buster', 3: 'quick' } as const)[b.value as 1 | 2 | 3] : undefined
  }

  /** ターン終了時などに後から効くものを適用する。スターは次のターンに配る分に足し、バフは次のターンから数える */
  private applyLater(effects: Effect[], i: number) {
    const done = new Set<number>()
    for (const e of effects) {
      if (!this.triggered(e, done)) continue
      let ok = false
      if (e.kind === 'gainStar') {
        this.starsNext = Math.min(99, this.starsNext + e.value)
        ok = true
      } else ok = this.applyEffect(e.kind === 'buff' && e.turn > 0 ? { ...e, turn: e.turn + 1 } : e, i, i, false)
      if (ok && e.fn) done.add(e.fn)
    }
  }

  /** 登場時に発動するもの（登場時スター獲得） */
  private runEntry(i: number, later: boolean) {
    for (const b of this.units[i].buffs) {
      if (b.trigger?.phase !== 'entry') continue
      for (const e of b.trigger.effects) if (e.kind === 'gainStar') later ? (this.starsNext = Math.min(99, this.starsNext + e.value)) : (this.stars = Math.min(99, this.stars + e.value))
    }
  }

  /** 変身する。スキルの CT とスキル・宝具で付いた状態は引き継ぎ、ATK・カード・宝具・常時効果は変身後のものになる */
  private transform(i: number, to?: number): boolean {
    const u = this.units[i]
    // 変身後の姿で「元の姿」を選ぶと戻る
    const back = !!u.origin && (to === undefined || to === u.origin.svtId)
    const next = back ? u.origin : u.spec.transform
    if (!next || (!back && to !== undefined && to !== next.svtId)) return false
    u.origin = back ? undefined : u.spec
    u.npForm = undefined
    // 戻ったら、変身を解除する予約は消す
    u.buffs = u.buffs.filter((b) => !b.innate && !(back && b.trigger?.effects.some((e) => e.kind === 'transform')))
    u.spec = next
    u.atk = next.atk + (u.ce?.atk ?? 0)
    u.traits = new Set(next.traits)
    const source = this.source
    this.innate = true
    // 開始時 NP などは付け直さない
    for (const e of next.passives) if (e.kind === 'buff') this.applyEffect(e, i, i, true)
    this.innate = false
    this.source = source
    return true
  }

  /** 攻撃の前後に発動する状態（攻撃時に NP 増加・防御力ダウンなど）を、条件に合う敵に対して働かせる */
  private runTriggers(i: number, phase: 'before' | 'after', attack: AttackParams, targets: EnemyState[]) {
    const u = this.units[i]
    const t = this.ctx.turn
    for (const b of [...u.buffs]) {
      const tr = b.trigger
      if (!tr || tr.phase !== phase || b.until < t || b.count === 0 || (tr.command && attack.isNp) || (tr.np && !attack.isNp)) continue
      const selfT = attackTraits(u, attack, t)
      const holderT = withField(u.traits, this.ctx.field, u.buffs, t)
      const hit = targets.filter((en) => condOk(b.cond, selfT, effTraits(en.traits, en.buffs, t), holderT, this.ctx.stars))
      if (!hit.length) continue
      const source = this.source
      this.source = { actor: i, icon: b.source?.icon, slot: b.source?.slot }
      const done = new Set<number>()
      for (const e of tr.effects) {
        if (!this.triggered(e, done)) continue
        // 敵への効果は当たった敵ごと。NP 獲得も当たった敵ごと（全体宝具なら敵の数だけ）
        const perEnemy = !tr.mainOnly && (e.kind === 'gainNp' || (e.kind === 'buff' && (e.target === 'enemy' || e.target === 'enemyAll')))
        for (const en of perEnemy ? hit : [hit[0]]) if (this.attackEffect(e, i, en) && e.fn) done.add(e.fn)
      }
      this.source = source
      if (b.count > 0) b.count--
    }
  }

  /** 攻撃時に発動する効果。出るスターは、攻撃で出るスターと同じく次のターンに配る */
  private attackEffect(e: Effect, i: number, en: EnemyState): boolean {
    if (e.kind !== 'gainStar') return this.applyEffect(e, i, i, false, en)
    if (this.ctx.opts.allowStar) {
      this.starsNext = Math.min(99, this.starsNext + e.value)
      this.starTally += e.value
    }
    return true
  }

  /** コマンドコードの「攻撃時」の効果。敵への効果は当たる敵ごと */
  private runCode(i: number, list: Effect[], targets: EnemyState[], icon?: string) {
    const source = this.source
    this.source = { actor: i, icon, code: true }
    const before = new Set(this.units.flatMap((u) => u.buffs))
    const done = new Set<number>()
    for (const e of list) {
      if (!this.triggered(e, done)) continue
      const each = e.kind === 'buff' || e.kind === 'remove' ? e.target === 'enemy' : false
      for (const en of each ? targets : [targets[0]]) if (this.attackEffect(e, i, en) && e.fn) done.add(e.fn)
    }
    // この攻撃で使い切るバフもあるので、付いた時点で控える
    for (const unit of this.units) for (const b of unit.buffs) if (!before.has(b)) this.codeGranted.push({ unit, buff: { ...b } })
    this.source = source
  }

  /** コマンドコードのいつもの効果（そのカードの攻撃にだけ付く）も、欄に出せるように控える。条件に合わないものは出さない */
  private noteCode(i: number, mod: CardMod, card: AttackCard, targets: EnemyState[]) {
    if (!mod.key || (!mod.icon && !mod.coded)) return
    const unit = this.units[i]
    const t = this.ctx.turn
    const note = (buffType: string, value: number) => {
      const label = CODE_LABEL[buffType]
      const same = this.codeGranted.some((g) => g.unit === unit && g.buff.label === label && g.buff.value === value && g.buff.source?.icon === mod.icon)
      if (label && !same) this.codeGranted.push({ unit, buff: { buffType, label, value, until: Infinity, count: -1, source: { actor: i, icon: mod.icon, code: true }, cond: { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false } } })
    }
    for (const b of mod.coded ?? []) {
      if (b.self.length && !b.self.includes(CARD_TRAIT[card])) continue
      if (b.op.length && !targets.some((en) => b.op.some((x) => effTraits(en.traits, en.buffs, t).has(x)))) continue
      note(b.buffType, b.value)
    }
    if (mod.pierce) note('pierceDefence', 0)
  }

  /** いま使っているスキル・宝具（付くバフに覚えておく） */
  private source?: BuffSource

  applyEffect(e: Effect, source: number, target: number | undefined, permanent: boolean, enemyTarget?: EnemyState): boolean {
    const t = this.ctx.turn
    if (e.kind === 'damage') return false
    // 控えの常時効果は、自分自身に付くものだけ（他者へのオーラは前衛にいる間だけ）
    if (permanent && e.target !== 'self' && !this.front.includes(source)) return false
    if (e.act && !e.act.some((x) => this.units[source]?.spec.traits.includes(x))) return false
    if (e.quest && !e.quest.some((x) => this.ctx.field.has(x))) return false
    const allyTargets = (): number[] => {
      switch (e.target) {
        case 'self':
          return [source]
        case 'ptOne':
          return target === undefined ? [] : [target]
        case 'ptAll':
          return [...this.front]
        case 'ptOther':
          return this.front.filter((i) => i !== source)
        case 'ptFirstOther': {
          const first = this.front.find((i) => i !== source)
          return first === undefined ? [] : [first]
        }
        default:
          return []
      }
    }
    const traitOk = (traits: Set<number>, need: number[], buffs: ActiveBuff[] = []) => {
      const has = (x: number) => traits.has(x) || buffs.some((b) => b.grants?.includes(x) && b.until >= t && b.count !== 0)
      return e.targetGroups ? e.targetGroups.some((g) => matchTraits(has, g, 'and')) : matchTraits(has, need)
    }

    if (e.kind === 'transform') return this.transform(source, e.to)
    if (e.kind === 'npChange') {
      const u = this.units[source]
      if (!u.spec.npForms?.[e.npId]) return false
      u.npForm = { id: e.npId, until: e.turn < 0 ? Infinity : t + e.turn - 1 }
      return true
    }
    if (e.kind === 'classChange') return this.changeClass(source, enemyTarget ?? this.focusEnemy(), e.turn)
    if (e.kind === 'heal') {
      const hit = allyTargets()
      for (const i of hit) this.onHeal(i)
      return hit.length > 0
    }
    if (e.kind === 'remove') {
      let hit = false
      for (const i of allyTargets()) {
        let left = e.max ?? Infinity
        this.units[i].buffs = this.units[i].buffs.filter((b) => {
          // サーヴァント自身の常時効果は取り除けない（宝具タイプの状態は切り替えで入れ替わる）
          if (left <= 0 || (b.innate && !b.buffType.startsWith('tdTypeChange')) || !b.grants?.some((x) => e.traits.includes(x))) return true
          left--
          hit = true
          return false
        })
      }
      return hit
    }
    if (e.kind === 'gainNp' || e.kind === 'lossNp' || e.kind === 'mulNp') {
      if (e.rate < 1000) return false
      let hit = false
      for (const i of allyTargets()) {
        const u = this.units[i]
        if (!traitOk(u.traits, e.targetTraits, u.buffs)) continue
        hit = true
        if (e.kind === 'gainNp' && e.perTarget) {
          const { trait, value, scope } = e.perTarget
          const enemies = scope === 'others' || scope === 'enemy' || scope === 'field' ? this.aliveEnemies().filter((en) => effTraits(en.traits, en.buffs, t).has(trait)).length : 0
          const allies = scope === 'enemy' ? 0 : this.front.filter((j) => (scope === 'field' || j !== i) && effTraits(this.units[j].traits, this.units[j].buffs, t).has(trait)).length
          u.gauge = clamp(u.gauge + value * (enemies + allies), 0, gaugeMax(u))
          if (!(enemies + allies)) hit = false
          continue
        }
        if (e.kind === 'gainNp' && e.drain) {
          let got = 0
          for (const j of this.front) {
            if (j === i) continue
            const v = Math.min(this.units[j].gauge, e.value)
            this.units[j].gauge -= v
            got += v
          }
          u.gauge = clamp(u.gauge + got, 0, gaugeMax(u))
          continue
        }
        if (e.kind === 'gainNp' && e.perEnemy) {
          const n = this.aliveEnemies().filter((en) => effTraits(en.traits, en.buffs, t).has(e.perEnemy!.trait)).length
          u.gauge = clamp(u.gauge + e.perEnemy.value * n, 0, gaugeMax(u))
          continue
        }
        if (e.perCurse !== undefined) {
          // 呪い（reduceHp）の数だけ増える
          const n = u.buffs.filter((x) => x.buffType === 'reduceHp' && x.until >= t && x.count !== 0).length
          u.gauge = clamp(u.gauge + e.perCurse * n, 0, gaugeMax(u))
          continue
        }
        u.gauge = clamp(e.kind === 'mulNp' ? Math.floor((u.gauge * (1000 + e.value)) / 1000) : u.gauge + (e.kind === 'gainNp' ? e.value : -e.value), 0, gaugeMax(u))
      }
      return hit
    }
    if (e.kind === 'leave') {
      if (e.optional && !this.choosing) return false
      let hit = false
      for (const i of allyTargets()) {
        if (!traitOk(this.units[i].traits, e.targetTraits, this.units[i].buffs)) continue
        // デメリット無効（蒼崎青子 S3）
        if (this.units[i].buffs.some((b) => b.buffType === 'avoidFunctionExecuteSelf' && b.until >= t)) continue
        // 宝具の後などの自分のスタンは、弱体無効があれば防ぐ
        if (e.mode === 'stun' && e.target === 'self' && this.avoids(i)) continue
        hit = true
        if (e.timing === 'immediate') this.leave(i, e.mode)
        else if (e.timing === 'afterAttack') this.armedLeaves.push({ unit: i, mode: e.mode, turn: t })
        else if (e.timing === 'afterNp') this.armedLeaves.push({ unit: i, mode: e.mode, turn: t, until: t + e.turns - 1 })
        else this.pendingLeaves.push({ unit: i, mode: e.mode, value: e.value, due: t + e.turns - 1 })
      }
      return hit
    }
    if (e.kind === 'kill') {
      if (!this.ctx.opts.allowInstantDeath) return false
      let killed = false
      const src = this.units[source]
      const up = src ? src.buffs.reduce((s, x) => (x.buffType === 'upGrantInstantdeath' && x.until >= t && x.count !== 0 ? s + x.value : s), 0) : 0
      const targets = e.target === 'enemyAll' ? this.aliveEnemies() : enemyTarget ? [enemyTarget] : this.focusList()
      for (const en of targets) {
        if (en.hp <= 0 || !traitOk(en.traits, e.targetTraits, en.buffs)) continue
        // 確殺（成功率 100% 以上）のときだけ倒す。敵の即死率が不明（undefined）なら効かない扱い
        const chance = e.force ? e.rate + up : ((e.rate + up) * (en.spec.deathRate ?? 0)) / 1000
        if (chance >= 1000) {
          en.hp = 0
          killed = true
        }
      }
      this.refillEnemies()
      return killed
    }
    if (e.kind === 'gainStar') {
      if (this.ctx.opts.allowStar && allyTargets().length) this.stars = Math.min(99, this.stars + e.value)
      return allyTargets().length > 0
    }
    if (e.kind === 'shortenSkill') {
      for (const i of allyTargets()) this.units[i].cdReady = this.units[i].cdReady.map((c, k) => (e.slot === undefined || e.slot === k ? c - e.value : c))
      return allyTargets().length > 0
    }
    const b = e as BuffEffect
    if (b.buffType === 'fieldChange') {
      if (b.rate < 1000) return false
      for (const tr of b.fieldTraits ?? []) {
        this.ctx.field.add(tr)
        this.fieldTemp.push({ trait: tr, until: b.turn < 0 ? Infinity : t + b.turn - 1 })
      }
      return true
    }
    if (b.buffType === 'absorbCurse') {
      // 自分以外の前衛と敵全体から呪い（reduceHp）を取り除き、その数だけ自分に付ける
      if (b.rate < 1000) return false
      const src = this.units[source]
      const isCurse = (x: ActiveBuff) => x.buffType === 'reduceHp' && x.until >= t && x.count !== 0
      let n = 0
      const take = (buffs: ActiveBuff[]) => {
        const got = buffs.filter(isCurse)
        n += got.length
        return buffs.filter((x) => !isCurse(x))
      }
      for (const i of this.front) if (i !== source) this.units[i].buffs = take(this.units[i].buffs)
      for (const en of this.aliveEnemies()) en.buffs = take(en.buffs)
      const proto = src.buffs.find((x) => x.buffType === 'reduceHp') ?? { buffType: 'reduceHp', value: 100, until: t + b.turn - 1, count: -1, cond: b.cond }
      for (let k = 0; k < n; k++) src.buffs.push({ ...proto, until: t + b.turn - 1 })
      return n > 0
    }
    if (b.buffType === 'charm' || b.buffType === 'confuse') {
      // 魅了：成功率（魅了耐性ダウンを足す。敵の耐性は 0 として）が 100% 以上なら敵に特性 3012 が付く
      const targets = b.target === 'enemyAll' ? this.aliveEnemies() : enemyTarget ? [enemyTarget] : this.focusList()
      let hit = false
      for (const en of targets) {
        const down = en.buffs.reduce((s, x) => (x.buffType === 'downTolerance' && x.cond.op.includes(CHARM_TRAIT) && x.until >= t && x.count !== 0 ? s + x.value : s), 0)
        if (b.rate + (b.buffType === 'charm' ? down : 0) < 1000) continue
        const trait = b.buffType === 'charm' ? CHARM_TRAIT : CONFUSION_TRAIT
        en.traits.add(trait)
        en.tempTraits.push({ trait, until: b.turn < 0 ? Infinity : t + b.turn - 1 })
        hit = true
      }
      return hit
    }
    // 確率付与（Rate < 100%）は安定しないので使わない
    if (b.rate < 1000) return false
    let hit = false
    const active: ActiveBuff = {
      buffType: b.buffType,
      value: b.value,
      until: permanent || b.turn < 0 ? Infinity : t + b.turn - 1,
      count: b.count,
      cond: b.cond,
      ...(b.label && !permanent ? { label: b.label, source: this.source } : {}),
      // 常時効果は、出どころが分かるもの（クラススキル・礼装）だけ名前を残す
      ...(b.label && permanent && b.passive ? { label: b.label, passive: b.passive, source: { actor: source } } : {}),
      ...(b.grants ? { grants: b.grants } : {}),
      // 特性の付与・除去（Value = 特性 ID。蛇女房の「1 回使った」目印など）。期間・対象（敵も可）は普通のバフと同じ
      ...(b.buffType === 'addIndividuality' ? { grants: [...(b.grants ?? []), b.value] } : {}),
      ...(b.buffType === 'subIndividuality' ? { revokes: [b.value] } : {}),
      ...(b.trigger ? { trigger: b.trigger } : {}),
      ...(this.innate ? { innate: true } : {}),
    }
    if (b.target === 'enemy' || b.target === 'enemyAll') {
      const targets = b.target === 'enemyAll' ? this.aliveEnemies() : enemyTarget ? [enemyTarget] : this.focusList()
      for (const en of targets) {
        if (!traitOk(en.traits, b.targetTraits, en.buffs)) continue
        en.buffs.push({ ...active })
        hit = true
      }
      return hit
    }
    for (const i of allyTargets()) {
      const u = this.units[i]
      if (!traitOk(u.traits, b.targetTraits, u.buffs)) continue
      // 〔魔弾〕は 20 個まで
      if (active.grants?.includes(MAGIC_BULLET) && u.buffs.filter((x) => x.grants?.includes(MAGIC_BULLET)).length >= 20) continue
      u.buffs.push({ ...active })
      hit = true
    }
    return hit
  }

  /** 敵単体と同じクラスになる。一部の特殊なクラスは変えられない */
  private changeClass(i: number, en: EnemyState | undefined, turn: number): boolean {
    const u = this.units[i]
    const to = en && CLASS_TRAIT[en.spec.className]
    if (!en || to === undefined) return false
    const was = u.classWas?.className ?? u.spec.className
    this.restoreClass(u)
    const from = CLASS_TRAIT[was]
    const removed = from !== undefined && u.traits.delete(from) ? from : undefined
    const added = u.traits.has(to) ? undefined : to
    u.traits.add(to)
    u.classWas = { className: was, until: turn < 0 ? Infinity : this.ctx.turn + turn - 1, added, removed }
    u.spec = { ...u.spec, className: en.spec.className }
    return true
  }

  private restoreClass(u: UnitState) {
    const w = u.classWas
    if (!w) return
    u.spec = { ...u.spec, className: w.className }
    if (w.added !== undefined) u.traits.delete(w.added)
    if (w.removed !== undefined) u.traits.add(w.removed)
    u.classWas = undefined
  }

  /** HP 回復・最大 HP アップを受けたときに発動する状態 */
  private onHeal(i: number) {
    for (const b of [...this.units[i].buffs]) {
      if (b.buffType !== 'onHeal' || !b.trigger || b.until < this.ctx.turn || b.count === 0) continue
      for (const e of b.trigger.effects) this.applyEffect(e, i, i, false)
      if (b.count > 0) b.count--
    }
  }

  /** 弱体無効があれば 1 回分使って true */
  private avoids(i: number): boolean {
    const t = this.ctx.turn
    const b = this.units[i].buffs.find((x) => x.buffType === 'avoidState' && x.until >= t && x.count !== 0 && (!x.cond.op.length || x.cond.op.includes(3005)))
    if (b && b.count > 0) b.count--
    return !!b
  }

  /** 「n 番目の効果が成功したとき（しなかったとき）だけ」の条件。done は成功した効果の番号 */
  private triggered(e: Effect, done: Set<number>): boolean {
    return e.after === undefined || (e.after > 0 ? done.has(e.after) : !done.has(-e.after))
  }

  /** 控えの先頭（前衛・戦闘不能以外。サポートも控えにいれば入る）。自爆の穴埋めと退避の入れ替え先 */
  private nextSub(): number | undefined {
    while (this.bench.length) {
      const i = this.bench.shift()!
      if (!this.units[i].dead && !this.front.includes(i)) return i
    }
    return undefined
  }

  /** 前衛から外れる。death は即座に前衛から消え（穴埋めはターン終了時）、retreat は控えと入れ替わる */
  private leave(i: number, mode: LeaveEffect['mode']): boolean {
    if (mode === 'stun' || mode === 'lossNp') return false
    const pos = this.front.indexOf(i)
    if (pos < 0) return false
    if (mode === 'retreat') {
      const sub = this.nextSub()
      if (sub === undefined) return false // フィールドが 1 騎だけなど、退避できない
      this.front[pos] = sub
      this.bench.push(i) // 退避した騎は編成の一番後ろに回る
    } else {
      this.units[i].dead = true
      this.front.splice(pos, 1)
      this.holes.push(pos)
    }
    this.leaves++
    return true
  }

  /** オーダーチェンジ：前衛 1 騎と控え 1 騎を入れ替える。控えに下げるのはサポートでもよい（入れ替えて前衛に出すのはサポート以外） */
  private orderChange(out: number | undefined, inn: number | undefined): boolean {
    if (out === undefined || inn === undefined) return false
    if (!this.front.includes(out) || this.front.includes(inn) || !this.units[inn]) return false
    if (this.units[inn].spec.isSupport && !this.ctx.opts.allowSupportSwapIn) return false
    this.front[this.front.indexOf(out)] = inn
    const bi = this.bench.indexOf(inn)
    if (bi >= 0) this.bench[bi] = out
    else this.bench.push(out)
    return true
  }

  /** そのスキルを使う条件のスターが足りないか（スターを数えるときだけ） */
  blockedByStars(use: SkillUse): boolean {
    if (use.actor === 'mc' || !this.ctx.opts.allowStar) return false
    const need = this.units[use.actor]?.spec.skills[use.slot]?.needStars
    return need !== undefined && this.stars < need
  }

  /** そのスキルを使う条件（必要な NP）を満たしていないか */
  blockedByGauge(use: SkillUse): boolean {
    if (use.actor === 'mc') return false
    const u = this.units[use.actor]
    const need = u?.spec.skills[use.slot]?.needGauge
    return need !== undefined && u.gauge < need
  }

  /** 使えなければ false（控えはスキルを使えず、対象にもできない。CT も確認する） */
  useSkill(use: SkillUse): boolean {
    const t = this.ctx.turn
    if (use.actor === 'mc') {
      const sk = this.plan.mc?.skills[use.slot]
      if (!sk || this.mcReady[use.slot] > t) return false
      if (sk.orderChange) {
        if (!this.orderChange(use.target, use.swapIn)) return false
      } else {
        if (use.target !== undefined && !this.front.includes(use.target)) return false
        this.source = { actor: 'mc', icon: sk.icon, slot: use.slot }
        // マスタースキル効果アップ（テスカトリポカ・アビゲイル〔サンタ〕）
        const up = this.front.reduce((s, i) => s + this.units[i].buffs.reduce((n, b) => (b.buffType === 'masterSkillValueUp' && b.until >= t ? n + b.value : n), 0), 0)
        for (const e of sk.effects) {
          const boosted = up && (e.kind === 'buff' || e.kind === 'gainNp' || e.kind === 'gainStar') ? { ...e, value: Math.floor((e.value * (1000 + up)) / 1000) } : e
          this.applyEffect(boosted, use.target ?? 0, use.target, false)
        }
        this.source = undefined
      }
      this.mcReady[use.slot] = t + Math.max(sk.cooldown, 1)
      this.lastSkillTurn = t
      // マスタースキルの対象になると好感度 +5
      if (!sk.orderChange)
        for (const u of this.units) {
          const i = this.units.indexOf(u)
          if (!this.front.includes(i)) continue
          if (sk.allyTarget === 'all' || (sk.allyTarget === 'one' && use.target === i)) this.addBp(u, 5)
        }
      return true
    }
    const bench = !!this.ctx.opts.allowBenchSkills && !!this.units[use.actor] && !this.units[use.actor].dead
    if (!this.front.includes(use.actor) && !bench) return false
    if (use.target !== undefined && !this.front.includes(use.target)) return false
    const u = this.units[use.actor]
    const sk = u?.spec.skills[use.slot]
    if (!sk || u.cdReady[use.slot] > t || u.stunUntil >= t || this.blockedByStars(use)) return false
    this.choosing = !!use.choose
    this.source = { actor: use.actor, icon: sk.icon, slot: use.slot }
    // 選択式：選んだ番号の効果だけ。スターが足りなければ、消費しない方
    let pick = use.pick ?? sk.defaultPick ?? 0
    const stars = sk.choices?.[pick]?.needStars
    if (stars && this.ctx.opts.allowStar) {
      if (this.stars < stars) pick = 0
      else this.stars -= stars
    }
    // スキルランクアップ：付いている数だけ後の内容を使う
    const ups = sk.ranks ? u.buffs.filter((b) => b.buffType === 'skillRankUp' && b.until >= t && b.count !== 0) : []
    let rank = ups.reduce((n, b) => n + b.value, 0)
    if (sk.ranks) rank = sk.rankLoop ? rank % (sk.ranks.length + 1) : Math.min(rank, sk.ranks.length)
    const effects = rank > 0 ? sk.ranks![rank - 1] : sk.effects
    if (rank > 0 && !sk.rankLoop && !sk.rankKeep) u.buffs = u.buffs.filter((b) => !ups.includes(b))
    // CT は効果の前に入れる（自身や全体のスキルチャージ短縮は、使ったスキル自身にも掛かる）
    u.cdReady[use.slot] = t + Math.max(sk.cooldown, 1)
    // アペンド 5（スキル再装填）：各スキル 1 回だけ、合計はレベルで決まる回数まで
    const reload = sk.reload ? u.buffs.find((b) => b.buffType === 'shortenSkillAfterUseSkill' && b.count !== 0) : undefined
    if (reload && !u.reloaded?.includes(use.slot)) {
      u.cdReady[use.slot] = Math.max(t + 1, u.cdReady[use.slot] - reload.value)
      u.reloaded = [...(u.reloaded ?? []), use.slot]
      if (reload.count > 0) reload.count--
    }
    const done = new Set<number>()
    for (const e of effects) {
      if (e.pick !== undefined && e.pick !== pick) continue
      if (this.triggered(e, done) && this.applyEffect(e, use.actor, use.target, false) && e.fn) done.add(e.fn)
    }
    this.source = undefined
    this.choosing = false
    // 好感度：スキル使用 +3、そのターンの最初のスキルなら +2
    this.addBp(u, 3 + (this.lastSkillTurn !== t ? 2 : 0))
    this.lastSkillTurn = t
    return true
  }

  consume(used: Set<ActiveBuff>) {
    for (const b of used) if (b.count > 0) b.count--
  }

  fireNp(actor: number, chainPos: number): NpRecord | null {
    const u = this.units[actor]
    const t = this.ctx.turn
    const holderT = withField(u.traits, this.ctx.field)
    // 宝具で変身しても、この宝具の内容は撃った時点のもの
    const np = this.npOf(u)
    const npTraits = effTraits(u.traits, u.buffs, t)
    npTraits.add(CARD_TRAIT[np.card])
    npTraits.add(CARD_TRAIT.np)
    const used = new Set<ActiveBuff>()
    const ocUp = Math.floor(sumBuffs(u.buffs, ['upChagetd'], npTraits, new Set(), holderT, t, this.ctx.stars, used))
    // ゲージが 100% 未満で撃つ場合（クエスト計算の「NP を無視」）も、1 段階目から数える
    const oc = clamp(Math.max(1, Math.floor(u.gauge / GAUGE_FULL)) + chainPos + ocUp, 1, 5)
    const gaugeBefore = u.gauge
    u.gauge = 0
    // 好感度：有効なコマンドカード +3、オーバーチャージ 2 段階目から 1 段階ごとに +5
    this.addBp(u, 3 + 5 * (oc - 1))
    const effects = np.effectsByOc[oc - 1] ?? []
    const armedNow = (a: { unit: number; turn: number; until?: number }) => a.unit === actor && t >= a.turn && t <= (a.until ?? a.turn)
    for (const a of this.armedLeaves) if (armedNow(a)) this.pendingLeaves.push({ unit: actor, mode: a.mode, due: t })
    this.armedLeaves = this.armedLeaves.filter((a) => !armedNow(a))
    const rec: NpRecord = { actor, oc, gaugeBefore, targets: [], refund: 0, gaugeAfter: 0 }
    if (u.spec.bp) rec.favor = { points: u.bp, level: this.bpLevel(u) }
    let stTarget: EnemyState | undefined
    const done = new Set<number>()
    for (const e of effects) {
      this.source = { actor, np: true }
      if (e.kind !== 'damage') {
        if (!this.triggered(e, done)) continue
        const enemy = (e.kind === 'buff' || e.kind === 'kill') && e.target === 'enemy'
        if (enemy) stTarget ??= this.focusEnemy()
        if (this.applyEffect(e, actor, actor, false, enemy ? stTarget : undefined) && e.fn) done.add(e.fn)
        continue
      }
      stTarget ??= this.focusEnemy()
      const targets = e.target === 'enemyAll' ? this.aliveEnemies() : stTarget ? [stTarget] : []
      const attack = { card: np.card, isNp: true } as AttackParams
      this.runTriggers(actor, 'before', attack, targets)
      for (const en of targets) {
        const counted = e.countBonus && Math.min(e.countBonus.max, u.buffs.filter((b) => b.until >= t && b.count !== 0 && b.grants?.some((x) => e.countBonus!.traits.includes(x))).length)
        const superCorr = e.countBonus ? e.countBonus.base + e.countBonus.per * counted! : e.bpPhase ? e.bpPhase.base + e.bpPhase.per * this.bpLevel(u) : e.superTrait !== undefined && effTraits(en.traits, en.buffs, t).has(e.superTrait) ? (e.superCorrection ?? 1000) : 1000
        const atk = computeAttack(
          u,
          en,
          {
            card: np.card,
            isNp: true,
            npMultiplier: e.multiplier,
            superCorrection: superCorr,
            pierce: e.pierce,
            position: 0,
            firstCard: null,
            crit: false,
          },
          this.ctx,
          used,
        )
        if (!rec.buffs) {
          const selfT = attackTraits(u, { card: np.card, isNp: true } as AttackParams, t)
          const holderT = withField(u.traits, this.ctx.field, u.buffs, t)
          const enemyHolderT = withField(en.traits, this.ctx.field, en.buffs, t)
          rec.buffs = [
            ...u.buffs.filter((b) => b.until >= t && b.count !== 0 && condOk(b.cond, selfT, effTraits(en.traits, en.buffs, t), holderT, this.ctx.stars)).map((b) => ({ side: 'self' as const, type: b.buffType, value: buffSign(b.buffType) * b.value })),
            ...en.buffs.filter((b) => b.until >= t && b.count !== 0 && condOk(b.cond, effTraits(en.traits, en.buffs, t), selfT, enemyHolderT, this.ctx.stars)).map((b) => ({ side: 'enemy' as const, type: b.buffType, value: buffSign(b.buffType) * b.value })),
          ]
        }
        const hpBefore = en.hp
        let dealt = 0
        const overkills: boolean[] = []
        for (const hitDmg of splitHits(atk.damage, np.hits)) {
          dealt += hitDmg
          // ゲームでは hit 後の HP が 0 未満ならオーバーキル。既定では、とどめの hit は数えない（保守的）
          const overkill = this.ctx.opts.overkillOnKillingHit ? dealt > hpBefore : dealt - hitDmg >= hpBefore
          overkills.push(overkill)
          rec.refund += atk.gain(np.npGain, overkill)
        }
        this.addStars(u, en, np.card, Math.min(chainPos, 2), false, overkills)
        en.hp = hpBefore - dealt
        // Buster 宝具なら、当たった敵 1 体ごとに「Buster 攻撃時の NP 獲得」が入る
        if (np.card === 'buster')
          for (const b of u.buffs) if (b.buffType === 'attackAfterNpBuster' && b.until >= t) rec.refund += b.value
        rec.targets.push({ name: en.spec.name, hp: hpBefore, damage: dealt, killed: en.hp <= 0 })
      }
      this.runTriggers(actor, 'after', attack, targets)
    }
    this.consume(used)
    u.gauge = clamp(u.gauge + rec.refund, 0, gaugeMax(u))
    rec.gaugeAfter = u.gauge
    this.refillEnemies()
    this.source = undefined
    // 味方の宝具に反応して NP を増やす（ソロモン S2：ほかのキャスターが宝具を使うと、消費量に応じて）
    if (u.spec.className === 'caster')
      for (const i of this.front) {
        if (i === actor) continue
        const v = this.units[i]
        for (const b of v.buffs) if (b.buffType === 'gainNpFromAllyNp' && b.until >= t && b.count !== 0) v.gauge = clamp(v.gauge + Math.floor((gaugeBefore * b.value) / 1000), 0, gaugeMax(v))
      }
    return rec
  }

  /**
   * 通常カード・Extra Attack の 1 回（hit ごとに切り捨て）。倒したら控えの敵を出す。
   * 全体攻撃になるカードは敵全体に当たり、all に敵ごとの結果が入る（dealt・hp は狙った敵の分）
   */
  private strike(u: UnitState, en: EnemyState, p: AttackParams): { dealt: number; crit: boolean; hp: number; all: { enemy: EnemyState; hp: number; damage: number }[] } {
    const actor = this.units.indexOf(u)
    const t = this.ctx.turn
    // Extra Attack の全体化（Ｕ－オルガマリー・ファンタズムーン）。敵が 1 体なら等倍のものがある
    const all104 = p.card === 'extra' && u.buffs.some((b) => b.buffType === 'overwriteSvtCardType' && b.value === 104 && b.until >= t && b.count !== 0) ? u.spec.extraAll : undefined
    const aoe = u.spec.aoeCards?.[p.card] ?? (all104 && all104.single && this.aliveEnemies().length === 1 ? { damage: 1000, np: 1000, star: 1000 } : all104)
    const targets = aoe && this.aliveEnemies().length ? this.aliveEnemies() : [en]
    const temp = this.spendBullets(u, p.card)
    this.runTriggers(actor, 'before', p, targets)
    const used = new Set<ActiveBuff>()
    let hits = p.card === 'extra' ? (u.spec.exHits ?? [100]) : u.spec.cardHits[p.card]
    // 通常攻撃のヒット数 2 倍（宮本武蔵）。1 hit あたりの威力は下がり、NP とスターは増える
    const traits = attackTraits(u, p, t)
    const multi = u.buffs.find((b) => b.buffType === 'multiattack' && b.until >= t && b.count !== 0 && condOk(b.cond, traits, new Set(), u.traits, this.ctx.stars))
    if (multi && multi.value > 1) hits = hits.flatMap((h) => Array<number>(multi.value).fill(h / multi.value))
    let refund = 0
    const all = targets.map((target) => {
      const atk = computeAttack(u, target, aoe ? { ...p, damageRate: aoe.damage, npRate: aoe.np } : p, this.ctx, used)
      const hpBefore = target.hp
      let dealt = 0
      const overkills: boolean[] = []
      for (const hitDmg of splitHits(atk.damage, hits)) {
        dealt += hitDmg
        const overkill = this.ctx.opts.overkillOnKillingHit ? dealt > hpBefore : dealt - hitDmg >= hpBefore
        overkills.push(overkill)
        refund += atk.gain(u.spec.cardNpGain, overkill)
      }
      this.addStars(u, target, p.card as AttackCard, p.card === 'extra' ? 0 : p.position, p.crit, overkills, aoe?.star)
      target.hp = hpBefore - dealt
      return { enemy: target, hp: hpBefore, damage: dealt }
    })
    this.consume(used)
    u.gauge = clamp(u.gauge + refund, 0, gaugeMax(u))
    this.runTriggers(actor, 'after', p, targets)
    if (temp) u.buffs = u.buffs.filter((b) => b !== temp)
    this.refillEnemies()
    const main = all.find((x) => x.enemy === en) ?? all[0]
    return { dealt: main.damage, crit: p.crit, hp: main.hp, all }
  }

  /** 〔魔弾〕を消費して、その攻撃のあいだだけ攻撃力を上げる（通常カードは 1 個、Extra Attack は全部） */
  private spendBullets(u: UnitState, card: AttackCard): ActiveBuff | undefined {
    if (!u.spec.magicBullet) return undefined
    let n = 0
    u.buffs = u.buffs.filter((b) => {
      if (!b.grants?.includes(MAGIC_BULLET) || (card !== 'extra' && n >= 1)) return true
      n++
      return false
    })
    if (!n) return undefined
    const buff: ActiveBuff = { buffType: 'upAtk', value: 500 * n, until: Infinity, count: -1, cond: { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false } }
    u.buffs.push(buff)
    return buff
  }

  /** クリティカルで殴れるか。スターを計算するときは、そのターンのスターが 50 個以上のときだけ */
  private critOk(): boolean {
    if (!this.ctx.opts.allowCrit) return false
    return !this.ctx.opts.allowStar || this.stars >= STAR_CRIT
  }

  /** 攻撃で出るスターを、次のターンに足す（`allowStar` のときだけ） */
  private addStars(u: UnitState, en: EnemyState, card: AttackCard, position: number, crit: boolean, overkills: boolean[], rate = 1000) {
    if (!this.ctx.opts.allowStar) return
    const t = this.ctx.turn
    const selfT = effTraits(u.traits, u.buffs, t)
    selfT.add(CARD_TRAIT[card])
    const buff = sumBuffs(u.buffs, ['upDropstar', 'upCriticalpoint', 'downCriticalpoint'], selfT, effTraits(en.traits, en.buffs, t), withField(u.traits, this.ctx.field), t, this.ctx.stars)
    const rates = overkills.map((overkill) => Math.floor((starDropRate({ starGen: u.spec.starGen ?? 0, card, position, buff, enemyMod: en.spec.starRate ?? 0, critical: crit, overkill }) * rate) / 1000))
    const mode = this.ctx.opts.starMode
    const n = !mode ? starsFromRates(rates) : mode === 'expected' ? rates.reduce((s, r) => s + r, 0) / 1000 : rates.reduce((s, r) => s + (mode === 'sure' ? Math.floor(r / 1000) : Math.ceil(r / 1000)), 0)
    this.starTally += n
    // 小数（期待値）の足し算の誤差は丸める
    this.starsNext = Math.min(99, Math.round((this.starsNext + n) * 1000) / 1000)
  }

  private focusList(): EnemyState[] {
    const e = this.focusEnemy()
    return e ? [e] : []
  }

  private biggestEnemy(): EnemyState | undefined {
    return this.aliveEnemies().sort((a, c) => c.hp - a.hp)[0]
  }

  /**
   * 手で選んだ最大 3 枚で攻撃する（配られたカードは問わない）。
   * 宝具の OC は、前に撃った宝具 1 枚ごとに +1。1 枚目の色のボーナス（3 色そろえば全色分）、
   * 同色 3 枚のチェイン、同じ騎 3 枚の Extra Attack を計算する。撃てないカードは呼ぶ側で除くこと。
   */
  commandChain(picks: CommandPick[]): CommandRecord[] {
    const out: CommandRecord[] = []
    this.codeGranted = []
    if (!picks.length) return out
    const typeOf = (p: CommandPick): CardType => (p.card === 'np' ? this.npOf(this.units[p.actor]).card : (this.cardTypeOf(this.units[p.actor]) ?? p.card))
    const color = typeOf
    const colors = picks.map(color)
    const full = picks.length === 3
    const mighty = full && new Set(colors).size === 3
    const same = full && new Set(colors).size === 1 ? colors[0] : null
    const brave = full && picks.every((p) => p.actor === picks[0].actor)
    const firstCard: CardType = mighty ? 'buster' : colors[0]
    const npFirstCard: CardType = mighty ? 'arts' : colors[0]
    const flat = (u: UnitState, card: CardType) => (same === 'buster' && card === 'buster' ? Math.floor(u.atk * 0.2) : 0)
    const hit = (actor: number, p: Omit<AttackParams, 'isNp' | 'npMultiplier' | 'superCorrection' | 'pierce' | 'firstCard' | 'npFirstCard'>, mod?: CardMod) => {
      // 全滅していたら、最後に狙っていた敵をそのまま叩く（オーバーキル扱いで NP が入る）
      const en = this.focusEnemy() ?? this.aim ?? this.enemies[0]
      if (!en) return []
      const u = this.units[actor]
      // コマンドコード・カード強化は、そのカードの攻撃のあいだだけ付ける
      const temp: ActiveBuff[] = (mod?.buffs ?? []).map((b) => ({
        buffType: b.buffType,
        value: b.value,
        until: Infinity,
        count: -1,
        cond: { self: b.self, selfAnd: false, op: b.op, opAnd: false, holder: [], holderNegative: false },
      }))
      u.buffs.push(...temp)
      const code = mod?.onAttack && (this.codeReady.get(mod.key ?? '') ?? 0) <= this.ctx.turn ? mod.onAttack : undefined
      if (code && mod?.cooldown) this.codeReady.set(mod.key ?? '', this.ctx.turn + mod.cooldown)
      const targets = u.spec.aoeCards?.[p.card] && this.aliveEnemies().length ? this.aliveEnemies() : [en]
      if (mod) this.noteCode(actor, mod, p.card, targets)
      if (code) this.runCode(actor, code.before, targets, mod?.icon)
      const r = this.strike(u, en, { ...p, isNp: false, npMultiplier: 1000, superCorrection: 1000, pierce: !!mod?.pierce, firstCard, npFirstCard })
      if (code) this.runCode(actor, code.after, targets, mod?.icon)
      u.buffs = u.buffs.filter((b) => !temp.includes(b))
      return r.all
    }
    if (brave) {
      this.addBp(this.units[picks[0].actor], 6)
      for (const e of this.units[picks[0].actor].spec.braveEffects ?? []) this.applyEffect(e, picks[0].actor, picks[0].actor, false)
    }
    let nps = 0
    let wiped = false
    let halted = false
    // 全体攻撃・宝具の前、宝具の後、カードを出す騎が変わるときに生死を確かめ、場に敵がいなければ残りのカードは出ない
    const halt = () => (halted ||= !this.aliveEnemies().length)
    const isAoe = (actor: number, card: AttackCard) => !!this.units[actor].spec.aoeCards?.[card] || (card === 'extra' && this.units[actor].buffs.some((b) => b.buffType === 'overwriteSvtCardType' && b.value === 104 && b.until >= this.ctx.turn && b.count !== 0))
    const run = (rec: Omit<CommandRecord, 'stars' | 'targets'>, attack: () => { targets: CommandRecord['targets']; oc?: number }) => {
      if (halted) {
        out.push({ ...rec, targets: [], stars: 0, skipped: true })
        return
      }
      this.starTally = 0
      const stars = this.stars
      const r = attack()
      const cleared = !wiped && [...this.enemies, ...this.reserve].every((e) => e.hp <= 0)
      wiped ||= cleared
      out.push({ ...rec, ...r, stars: Math.round((this.starTally + this.stars - stars) * 1000) / 1000, ...(cleared ? { cleared } : {}) })
    }
    picks.forEach((p, i) => {
      const u = this.units[p.actor]
      if (p.card === 'np') {
        halt()
        run({ card: 'np', actor: p.actor, crit: false }, () => {
          const before = [...this.enemies, ...this.reserve].map((e) => ({ e, hp: e.hp }))
          const rec = this.fireNp(p.actor, nps++)
          return { oc: rec?.oc, targets: before.filter((b) => b.e.hp !== b.hp).map((b) => ({ enemy: b.e, hp: b.hp, damage: b.hp - b.e.hp })) }
        })
        halt()
        return
      }
      const card = typeOf(p)
      if (isAoe(p.actor, card) || (i > 0 && picks[i - 1].actor !== p.actor)) halt()
      run({ card, actor: p.actor, crit: !!p.crit }, () => {
        this.addBp(u, 3)
        return { targets: hit(p.actor, { card, position: i, crit: !!p.crit, flatAdd: flat(u, card) }, p.mod) }
      })
    })
    if (brave) {
      const a = picks[0].actor
      if (isAoe(a, 'extra')) halt()
      run({ card: 'extra', actor: a, crit: false }, () => ({ targets: hit(a, { card: 'extra', position: 0, crit: false, extraRate: same ? 3500 : 2000 }) }))
    }
    // アーツチェイン：カードを出した騎の NP ゲージ +20%
    if (same === 'arts') for (const i of new Set(picks.map((p) => p.actor))) this.units[i].gauge = clamp(this.units[i].gauge + 2000, 0, gaugeMax(this.units[i]))
    return out
  }

  /**
   * 通常カードの選び方：配られたカードは問わず、デッキの中から「通常 2 枚」の強い組み合わせを選ぶ（必要なカードが配られる前提）。
   * 見積もりは、カードの倍率・1 枚目のバスター補正・同じ色のチェイン・Extra Attack の倍率で行う。
   */
  private chooseBraveCards(u: UnitState): [CardType, CardType] {
    const deck = u.spec.cards
    const base: Record<CardType, number> = { buster: 1.5, arts: 1, quick: 0.8 }
    const pos = [1, 1.2]
    const np = this.npOf(u).card
    let best: [CardType, CardType] = [deck[0] ?? 'buster', deck[1] ?? deck[0] ?? 'buster']
    let bestScore = -1
    const types = [...new Set(deck)]
    for (const a of types)
      for (const b of types) {
        if (a === b && deck.filter((c) => c === a).length < 2) continue
        const fb = a === 'buster' ? 0.5 : 0
        const same = a === b && b === np
        let s = base[a] * pos[0] + base[b] * pos[1] + 2 * fb
        s += (1 + fb) * (same ? 3.5 : 2) // Extra Attack
        if (same && np === 'buster') s += 3 * 0.87 // バスターチェイン（ATK の 20% を 3 回）
        if (same && np === 'arts') s += 1 // アーツチェインの NP
        if (a === 'arts' && b === 'arts') s += 0.3
        // ブレイブチェインで各色 1 回の威力アップが付くなら、色が揃わない方が全部使える
        if (u.spec.braveEffects?.length) s += new Set([a, b, np]).size * 0.4
        if (s > bestScore) {
          bestScore = s
          best = [a, b]
        }
      }
    return best
  }

  /**
   * ブレイブチェイン：通常カード 2 枚 → 宝具（3 枚目。OC +2）→ Extra Attack。宝具だけを撃つより NP 獲得・威力が増える。
   * 宝具の前の通常カードの NP 獲得は、宝具でゲージを使い切るので無視する（保守的）。
   */
  fireBrave(actor: number): NpRecord | null {
    const u = this.units[actor]
    const npCard = this.npOf(u).card
    const [c1, c2] = this.chooseBraveCards(u)
    const same = c1 === c2 && c2 === npCard
    const crit = this.critOk()
    const flatAdd = same && npCard === 'buster' ? Math.floor(u.atk * 0.2) : 0
    // 好感度：通常カード 2 枚の選択 +3×2、ブレイブチェイン +6
    this.addBp(u, 12)
    for (const e of u.spec.braveEffects ?? []) this.applyEffect(e, actor, actor, false)
    const cards: CardAttackRecord[] = []
    const slots = ['first', 'second'] as const
    ;[c1, c2].forEach((card, i) => {
      const en = this.biggestEnemy()
      if (!en) return
      const r = this.strike(u, en, { card, isNp: false, npMultiplier: 1000, superCorrection: 1000, pierce: false, position: i, firstCard: c1, crit, flatAdd })
      cards.push({ card, slot: slots[i], enemy: en.spec.name, hp: r.hp, damage: r.dealt, crit })
    })
    const rec = this.fireNp(actor, 2)
    if (!rec) return null
    const ex = this.biggestEnemy()
    if (ex) {
      const r = this.strike(u, ex, { card: 'extra', isNp: false, npMultiplier: 1000, superCorrection: 1000, pierce: false, position: 0, firstCard: c1, crit, flatAdd, extraRate: same ? 3500 : 2000 })
      cards.push({ card: 'extra', slot: 'extra', enemy: ex.spec.name, hp: r.hp, damage: r.dealt, crit })
      rec.gaugeAfter = u.gauge
    }
    // アーツチェイン：前衛全員の NP ゲージ +20%
    if (same && npCard === 'arts') {
      for (const i of this.front) this.units[i].gauge = clamp(this.units[i].gauge + 2000, 0, gaugeMax(this.units[i]))
      rec.gaugeAfter = u.gauge
    }
    rec.cards = cards
    return rec
  }

  /**
   * 通常カード 3 枚の選び方：デッキの中から強い組み合わせを選ぶ（必要なカードが配られる前提。カード固定のスキルで揃える想定）。
   * 見積もりは、カードの倍率・位置補正・1 枚目のバスター補正・同じ色のチェイン・Extra Attack の倍率で行う。
   */
  private chooseCardTriple(u: UnitState): [CardType, CardType, CardType] {
    const deck = u.spec.cards
    const base: Record<CardType, number> = { buster: 1.5, arts: 1, quick: 0.8 }
    const pos = [1, 1.2, 1.4]
    const count = (c: CardType) => deck.filter((x) => x === c).length
    const types = [...new Set(deck)]
    let best: [CardType, CardType, CardType] = [deck[0] ?? 'buster', deck[1] ?? deck[0] ?? 'buster', deck[2] ?? deck[0] ?? 'buster']
    let bestScore = -1
    for (const a of types)
      for (const b of types)
        for (const c of types) {
          const need = new Map<CardType, number>()
          for (const x of [a, b, c]) need.set(x, (need.get(x) ?? 0) + 1)
          if ([...need].some(([x, n]) => n > count(x))) continue
          const fb = a === 'buster' ? 0.5 : 0
          const same = a === b && b === c
          let s = base[a] * pos[0] + base[b] * pos[1] + base[c] * pos[2] + 3 * fb
          s += (1 + fb) * (same ? 3.5 : 2) // Extra Attack
          if (same && a === 'buster') s += 3 * 0.87 // バスターチェイン
          if (same && a === 'arts') s += 1 // アーツチェインの NP
          if (same && a === 'quick') s += 0.3 // クイックチェインのスター
          if (s > bestScore) {
            bestScore = s
            best = [a, b, c]
          }
        }
    return best
  }

  /** 宝具を撃たない wave：通常カード 3 枚 → Extra Attack。通常カードの NP 獲得も数える */
  fireCardChain(actor: number): CardAttackRecord[] | null {
    const u = this.units[actor]
    const [c1, c2, c3] = this.chooseCardTriple(u)
    const same = c1 === c2 && c2 === c3
    const crit = this.critOk()
    const flatAdd = same && c1 === 'buster' ? Math.floor(u.atk * 0.2) : 0
    const cards: CardAttackRecord[] = []
    const slots = ['first', 'second', 'third'] as const
    ;[c1, c2, c3].forEach((card, i) => {
      const en = this.biggestEnemy()
      if (!en) return
      const r = this.strike(u, en, { card, isNp: false, npMultiplier: 1000, superCorrection: 1000, pierce: false, position: i, firstCard: c1, crit, flatAdd })
      cards.push({ card, slot: slots[i], enemy: en.spec.name, hp: r.hp, damage: r.dealt, crit })
    })
    const ex = this.biggestEnemy()
    if (ex) {
      const r = this.strike(u, ex, { card: 'extra', isNp: false, npMultiplier: 1000, superCorrection: 1000, pierce: false, position: 0, firstCard: c1, crit, flatAdd, extraRate: same ? 3500 : 2000 })
      cards.push({ card: 'extra', slot: 'extra', enemy: ex.spec.name, hp: r.hp, damage: r.dealt, crit })
    }
    // アーツチェイン：前衛全員の NP ゲージ +20%
    if (same && c1 === 'arts') for (const i of this.front) this.units[i].gauge = clamp(this.units[i].gauge + 2000, 0, gaugeMax(this.units[i]))
    return cards
  }

  /** 宝具で倒しきれなかった敵を通常カードで倒せるか（最低乱数・最弱カード） */
  punch(npUsed: number, firstCard: CardType | null): { ok: boolean; records: PunchRecord[]; progress: number } {
    const remaining = [...this.aliveEnemies(), ...this.reserve]
    const cards = 3 - npUsed
    const totalHp = remaining.reduce((s, e) => s + e.hp, 0)
    if (!this.ctx.opts.allowPunch || remaining.length > cards) return { ok: false, records: [], progress: 0 }
    const position = npUsed
    const crit = this.critOk()
    const cardFix = this.front.some((i) => this.units[i].spec.hasCardFix)
    const records: PunchRecord[] = []
    let dealtSum = 0
    for (const en of remaining) {
      let pick: PunchRecord | null = null
      for (const i of this.front) {
        const u = this.units[i]
        for (const card of new Set(u.spec.cards)) {
          const atk = computeAttack(
            u,
            en,
            { card, isNp: false, npMultiplier: 1000, superCorrection: 1000, pierce: false, position, firstCard, crit },
            this.ctx,
            new Set(),
          )
          const rec = { enemy: en.spec.name, hp: en.hp, damage: atk.damage, attacker: i, card, crit }
          // カード固定効果があれば最も強いカード、なければ最も弱いカードで判定する
          if (!pick || (cardFix ? atk.damage > pick.damage : atk.damage < pick.damage)) pick = rec
        }
      }
      if (!pick) return { ok: false, records, progress: 0 }
      const p = pick as PunchRecord
      records.push(p)
      dealtSum += Math.min(p.damage, en.hp)
      if (p.damage < en.hp) return { ok: false, records, progress: totalHp ? dealtSum / totalHp : 0 }
    }
    return { ok: true, records, progress: 1 }
  }

  endTurn() {
    const turn = this.ctx.turn
    const next = turn + 1
    // ターンの終わりに外れる予定のもの → 空いた枠に控えが入る
    const due = this.pendingLeaves.filter((p) => p.due <= turn)
    this.pendingLeaves = this.pendingLeaves.filter((p) => p.due > turn)
    for (const p of due) {
      const u = this.units[p.unit]
      if (p.mode === 'lossNp') u.gauge = clamp(u.gauge - (p.value ?? 0), 0, gaugeMax(u))
      else if (p.mode === 'stun') u.stunUntil = next
      else this.leave(p.unit, p.mode)
    }
    // ターン終了時に〔魔弾〕を付けるもの（スーパー青子の魔弾展開）と、毎ターンのスター獲得
    for (const i of this.front) {
      const u = this.units[i]
      for (const b of [...u.buffs]) {
        if (b.until < turn) continue
        if (b.trigger?.phase === 'turnEnd' || (b.trigger?.phase === 'expire' && b.until === turn)) {
          const source = this.source
          this.source = { actor: i, icon: b.source?.icon, slot: b.source?.slot }
          this.applyLater(b.trigger.effects, i)
          this.source = source
        }
        if (b.buffType === 'regainStar' && this.ctx.opts.allowStar) this.starsNext = Math.min(99, this.starsNext + b.value)
      }
    }
    // 毎ターン終了時の NP 獲得（regainNp）
    for (const i of this.front) {
      const u = this.units[i]
      for (const b of u.buffs) {
        const party = b.buffType === 'regainNpParty'
        if ((!party && b.buffType !== 'regainNp') || b.until < turn) continue
        // 「〔水辺〕のフィールドにいるとき」などの条件
        if (!condOk(b.cond, effTraits(u.traits, u.buffs, turn), new Set(), withField(u.traits, this.ctx.field, u.buffs, turn), this.ctx.stars)) continue
        for (const j of party ? this.front : [i]) {
          const v = this.units[j]
          v.gauge = clamp(v.gauge + b.value, 0, gaugeMax(v))
        }
      }
    }
    this.holes.sort((a, b) => a - b)
    for (const pos of this.holes) {
      const sub = this.nextSub()
      if (sub === undefined) break
      this.front.splice(Math.min(pos, this.front.length), 0, sub)
      this.runEntry(sub, true)
    }
    this.holes = []
    for (const u of this.units) if (u.classWas && u.classWas.until < next) this.restoreClass(u)
    // ターン経過で減るのは前衛のバフだけ（控えのバフは減らない）
    for (const i of this.front) {
      const u = this.units[i]
      u.buffs = u.buffs.filter((b) => b.until >= next && b.count !== 0)
    }
    // 期限の切れた一時的な特性（魅了・フィールド変化）を外す
    for (const en of [...this.enemies, ...this.reserve]) {
      for (const x of en.tempTraits) if (x.until < next && !en.spec.traits.includes(x.trait)) en.traits.delete(x.trait)
      en.tempTraits = en.tempTraits.filter((x) => x.until >= next)
    }
    this.fieldTemp = this.fieldTemp.filter((x) => {
      if (x.until >= next) return true
      if (!this.quest.fieldTraits.includes(x.trait) && !this.fieldTemp.some((y) => y !== x && y.trait === x.trait && y.until >= next)) this.ctx.field.delete(x.trait)
      return false
    })
    // スター：このターンの攻撃で出た分が次のターンに配られる（残ったスターは持ち越さない）
    this.stars = Math.min(99, this.starsNext)
    this.starsNext = 0
    this.ctx.turn = next
    // ターン開始時に発動する状態（カズラドロップ S1）
    for (const i of this.front)
      for (const b of [...this.units[i].buffs]) {
        if (b.trigger?.phase !== 'turnStart' || b.until < next || b.count === 0) continue
        for (const e of b.trigger.effects) this.applyEffect(e, i, i, false)
        if (b.count > 0) b.count--
      }
  }
}

/**
 * そのターンのスキル使用順。基本はプランの並び順だが、オーダーチェンジがあるターンは
 * 「入れ替わって下がる騎の自身のスキル → オーダーチェンジ → その他」の順にする
 * （下がる前にバフを配り、出てきた騎のスキルは入れ替えの後に使う）。
 */
export function orderedUses(uses: SkillUse[], turn: number): SkillUse[] {
  const list = uses.filter((u) => u.turn === turn)
  const oc = list.find((u) => u.swapIn !== undefined)
  if (!oc) return list
  const before = list.filter((u) => u !== oc && u.actor === oc.target)
  const after = list.filter((u) => u !== oc && u.actor !== oc.target)
  return [...before, oc, ...after]
}

export function simulate(plan: Plan, quest: QuestSpec, rel: Relations, opts: SimOptions): SimResult {
  const battle = new Battle(plan, quest, rel, opts)
  const turns: TurnRecord[] = []
  const waves = quest.waves.length
  // 続きのターン（carry）は同じ wave の続きなので、wave の数としては数えない
  const realLeft = (w: number) => {
    let n = 0
    for (let i = w; i < waves; i++) if (!isCarry(quest, i)) n++
    return Math.max(n, 0)
  }
  const realWaves = Math.max(realLeft(0), 1)
  let npCount = 0
  let punchCount = 0
  // 最初の失敗（探索が「どこを直すか」に使う）と、失敗しても最後まで進めたときの不足量の合計（探索の進み具合に使う）
  let fail: Pick<SimResult, 'failTurn' | 'failKind' | 'failActor' | 'gaugeShort'> | null = null
  let shortfall = 0
  const hard = (turn: number, kind: FailKind, actor?: number): SimResult => ({
    ok: false,
    turns,
    failTurn: turn,
    failKind: kind,
    ...(actor !== undefined ? { failActor: actor } : {}),
    progress: Math.max(0, 1 - (shortfall + realLeft(turn - 1)) / realWaves),
    npCount,
    punchCount,
    leaves: battle.leaves,
  })
  let groupHp = 0
  for (let w = 0; w < waves; w++) {
    const turn = w + 1
    const carry = isCarry(quest, w)
    // 続きのターンで敵がもういなければ、前のターンで倒しきっている
    if (carry && battle.aliveEnemies().length === 0 && battle.reserve.length === 0) break
    battle.ctx.turn = turn
    if (!carry) {
      battle.loadWave(w)
      groupHp = [...battle.enemies, ...battle.reserve].reduce((s, e) => s + e.hp, 0)
    }
    const multi = inGroup(quest, w)
    const closing = groupEnd(quest, w) === w
    const rec: TurnRecord = { turn, frontStart: [...battle.front], frontAfter: [], skills: [], gaugesBefore: [], nps: [], punches: [] }
    turns.push(rec)
    for (const use of orderedUses(plan.skillUses, turn)) {
      // 必要な NP が足りないスキルは押せないので、使わなかったことにする（CT も始まらない）
      if (battle.blockedByGauge(use)) continue
      if (!battle.useSkill(use)) return hard(turn, 'cooldown')
      rec.skills.push(use)
    }
    rec.frontAfter = [...battle.front]
    rec.gaugesBefore = battle.units.map((u) => u.gauge)
    let order = plan.npOrder[w] ?? []
    if (multi) {
      // 複数ターンで戦うときは、ゲージが溜まっている担当だけが撃つ（撃てないターンは撃たない）
      order = order.filter((a) => battle.front.includes(a) && battle.units[a].stunUntil < turn && battle.units[a].gauge >= GAUGE_FULL)
    } else {
      // ゲージ確認は宝具を撃つ前にまとめて行う（宝具選択時点のゲージで判定される）。
      // 足りなくても最後まで進めて、不足量を数える
      for (const a of order) {
        if (!battle.front.includes(a) || battle.units[a].stunUntil >= turn) return hard(turn, 'invalid', a)
        const g = battle.units[a].gauge
        if (g < GAUGE_FULL) {
          shortfall += (GAUGE_FULL - g) / GAUGE_FULL
          fail ??= { failTurn: turn, failKind: 'gauge', failActor: a, gaugeShort: GAUGE_FULL - g }
        }
      }
    }
    let fired = 0
    // 宝具を撃たない wave：通常カード 3 枚 → Extra Attack で倒す
    const cardActor = !multi && order.length === 0 && opts.allowCardWave ? plan.cards?.[w] ?? null : null
    if (cardActor !== null) {
      if (!battle.front.includes(cardActor) || battle.units[cardActor].stunUntil >= turn) return hard(turn, 'invalid', cardActor)
      const cs = battle.fireCardChain(cardActor)
      if (cs) rec.cardTurn = { actor: cardActor, cards: cs }
      fired = 3
    }
    const brave = !!opts.allowBrave && !!plan.brave?.[w] && order.length === 1
    for (const a of order) {
      if (battle.aliveEnemies().length === 0 && battle.reserve.length === 0) break
      // 同じターンの前の宝具で自爆・退避させられた騎は撃てない
      if (!battle.front.includes(a)) {
        if (multi) continue
        return hard(turn, 'invalid', a)
      }
      const r = brave ? battle.fireBrave(a) : battle.fireNp(a, fired)
      if (r) {
        rec.nps.push(r)
        fired++
        npCount++
        if (brave) fired = 3 // 通常カード 2 枚＋宝具で 3 枚すべて使った
      }
    }
    // 続きのターンがある間は、倒しきれなくても次のターンに持ち越す
    if ((battle.aliveEnemies().length > 0 || battle.reserve.length > 0) && closing) {
      const remainHp = [...battle.aliveEnemies(), ...battle.reserve].reduce((s, e) => s + Math.max(e.hp, 0), 0)
      const firstCard = order.length ? battle.npOf(battle.units[order[0]]).card : null
      const p = battle.punch(fired, firstCard)
      if (!p.ok) {
        const left = groupHp ? Math.max(0.001, Math.min(remainHp / groupHp, 1)) : 1
        shortfall += left
        fail ??= { failTurn: turn, failKind: 'damage' }
      } else {
        rec.punches = p.records
        punchCount += p.records.length
      }
    }
    battle.endTurn()
  }
  if (fail) {
    return {
      ok: false,
      turns,
      ...fail,
      progress: Math.max(0, 1 - shortfall / realWaves),
      npCount,
      punchCount,
      leaves: battle.leaves,
    }
  }
  return { ok: true, turns, progress: 1, npCount, punchCount, leaves: battle.leaves }
}
