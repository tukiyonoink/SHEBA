import type { AttackCard } from './formula'
import type { UnitSpec, CeSpec, McSpec, Condition, PassiveSource, RelationOverride, Trigger, EnemySpec, CardType, CardMod } from './types'

export const RAND_MIN = 0.9
export const GAUGE_FULL = 10000
export const GAUGE_MAX = 30000
/** NP ゲージの上限は宝具レベルで変わる（Lv1 = 100%、Lv2〜4 = 200%、Lv5 = 300%） */

export const gaugeMax = (u: { spec: { npLevel: number} } ) => (u.spec.npLevel >= 5 ? GAUGE_MAX : u.spec.npLevel >= 2 ? 20000 : 10000)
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
  /** 敵の行動で付いたもの */
  byEnemy?: boolean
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
export const CODE_LABEL: Record<string, string> = {
  upDamage: '威力アップ',
  upDamageIndividuality: '特攻威力アップ',
  upDamageIndividualityActiveonly: '特攻威力アップ',
  addDamage: '与ダメージプラス',
  upCriticaldamage: 'クリティカル威力アップ',
  upDropstar: 'スター発生アップ',
  upDropnp: 'NP獲得量アップ',
  pierceDefence: '防御無視',
}
export interface UnitState {
  spec: UnitSpec
  ce: CeSpec | null
  atk: number
  traits: Set<number>
  gauge: number
  /** 残り HP（spec.hp が無ければ 0 のまま使わない） */
  hp: number
  /** 最大 HP（最大 HP アップの状態は含まない） */
  baseHp: number
  buffs: ActiveBuff[]
  cdReady: number[]
  /** 戦闘不能（自爆など）。控えにも出てこない */
  dead: boolean
  /** この番号のターンまで行動不能（宝具を撃てない） */
  stunUntil: number
  /** 変身する前の姿 */
  origin?: UnitSpec
  /** 切り替えた宝具（until のターンまで） */
  npForm?: { id: number; until: number} 
  /** クラスを変えている間の、元のクラスと特性 */
  classWas?: { className: string; until: number; added?: number; removed?: number} 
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
  /** たまっているチャージの段数 */
  charge: number
  /** バフで一時的に付いた特性（魅了 3012 など）。until のターンの終わりに外れる */
  tempTraits: { trait: number; until: number }[]
}
export interface NpRecord {
  actor: number
  oc: number
  gaugeBefore: number
  targets: { name: string; hp: number; damage: number; killed: boolean }[]
  refund: number
  gaugeAfter: number
  /** 好感度ゲージを持つ騎の、宝具を撃った時点のゲージと好感度レベル */
  favor?: { points: number; level: number} 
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
  cardTurn?: { actor: number; cards: CardAttackRecord[]} 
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
/** 手で選ぶコマンドカード 1 枚（手動のクエスト計算） */

export interface CommandPick {
  actor: number
  card: CardType | 'np'
  crit?: boolean
  /** 通常カードに刻印したコマンドコード・カード強化（そのカードの攻撃のあいだだけ付く） */
  mod?: CardMod
  /** 並びには残すが、攻撃しない（手順で目を閉じたカード） */
  off?: boolean
}
export interface CommandRecord {
  /** 'extra' は Extra Attack */
  card: CardType | 'np' | 'extra'
  actor: number
  crit: boolean
  oc?: number
  /** stars・np は、その敵への攻撃で出たスターと、増えた NP（10000 = 100%） */
  targets: { enemy: EnemyState; hp: number; damage: number; stars?: number; np?: number; instant?: boolean }[]
  /** このカードで出たスター（次のターンに配られる） */
  stars: number
  /** このカードで wave の敵が全員倒れた */
  cleared?: boolean
  /** 敵がいなくなって出なかったカード */
  skipped?: boolean
}
