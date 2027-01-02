// 計算エンジン内部で使う型。Atlas のデータを parse.ts でこの形に変換してから使う。

export type CardType = 'arts' | 'buster' | 'quick'

export const CARD_TRAIT: Record<CardType | 'extra' | 'np', number> = {
  arts: 4001,
  buster: 4002,
  quick: 4003,
  extra: 4004,
  np: 4007,
}

/** 〔魔弾〕の特性（蒼崎青子） */
export const MAGIC_BULLET = 2885

export type TargetKind = 'self' | 'ptOne' | 'ptAll' | 'ptOther' | 'ptFirstOther' | 'enemy' | 'enemyAll' | 'unsupported'

/**
 * 特性の条件。負の ID は「その特性を持たない」。
 * 既定は「負の特性をどれも持たず、正の特性があればどれかを持つ」。and = 全部満たす、any = どれか 1 つを満たす
 */
export function matchTraits(has: (t: number) => boolean, need: number[], mode?: 'and' | 'any'): boolean {
  if (!need.length) return true
  const ok = (t: number) => (t < 0 ? !has(-t) : has(t))
  if (mode === 'and') return need.every(ok)
  if (mode === 'any') return need.some(ok)
  const positive = need.filter((t) => t > 0)
  return need.every((t) => t > 0 || ok(t)) && (!positive.length || positive.some(has))
}

export interface Condition {
  /** バフ保持者（＋攻撃カード）側に必要な特性 */
  self: number[]
  selfAnd: boolean
  /** 相手側に必要な特性 */
  op: number[]
  opAnd: boolean
  /** script.INDIVIDUALITIE 系：保持者またはフィールドが持つ/持たない特性 */
  holder: number[]
  holderNegative: boolean
  /** holder を全部持つことが必要 */
  holderAnd?: boolean
  /** self・op の特性は、どれか 1 つ（符号つき）を満たせばよい */
  any?: boolean
  /** 働くのに必要なスターの数 */
  minStars?: number
}

/** 効果そのものが働く条件（バフの付与・NP 獲得などの時点で見る） */
export interface EffectGate {
  /** 対象で内容が変わるスキル：対象がこの条件のときだけ働く（SkillBranch） */
  when?: 'self' | 'other' | 'attacker' | 'support'
  /** 使う騎（礼装は装備している騎）がどれかの特性を持つこと（絆礼装の「〇〇装備時のみ」） */
  act?: number[]
  /** クエスト（フィールド）がどれかの特性を持つこと */
  quest?: number[]
  /** 対象の特性の組（内側は全部、外側はどれか） */
  targetGroups?: number[][]
  /** 同じスキル・宝具の中の何番目の効果か（after がある組だけ付く） */
  fn?: number
  /** n > 0 は n 番目の効果が成功したときだけ、n < 0 は -n 番目が成功しなかったときだけ */
  after?: number
  /** 選択式のスキルで、この番号の選択肢を選んだときだけ働く */
  pick?: number
}

/** クラス相性の上書き（overwriteClassRelation）。防御側として受けるときの値 */
export interface RelationOverride {
  /** 攻撃してくる側のクラス */
  atkClass: string
  /** バフを持つ（防御する）側のクラス */
  defClass: string
  /** 上書き後の相性倍率（千分率） */
  rate: number
  /** force = 常に上書き、min = 現在値より小さいときだけ、max = 現在値より大きいときだけ */
  type: 'force' | 'min' | 'max'
}

export interface PassiveSource {
  kind: 'class' | 'ce' | 'append' | 'score' | 'event'
  /** スキル画像・礼装の画像 */
  icon?: string
}

export interface BuffEffect extends EffectGate {
  kind: 'buff'
  target: TargetKind
  buffType: string
  value: number
  turn: number // -1 = 永続
  count: number // -1 = 無制限
  rate: number
  cond: Condition
  /** このバフが付いている間、保持者が持つ特性（バフ固有の特性。他のバフの発動条件になる） */
  grants?: number[]
  /** 対象に必要な特性（functvals） */
  targetTraits: number[]
  /** buffType が overwriteClassRelation のときの上書き内容 */
  relations?: RelationOverride[]
  /** buffType が onAttack / onTurnEnd のときに発動する中身 */
  trigger?: Trigger
  /** buffType が fieldChange のとき、フィールドに付く特性（ロウヒ S1 の暗闇 2884 など。turn 間だけ） */
  fieldTraits?: number[]
  /** 画面に出すバフの名前（手動のクエスト計算） */
  label?: string
  /** 画面に出す常時効果の出どころ。無いものは出さない */
  passive?: PassiveSource
}

/** 攻撃の前後・ターン終了時に発動する状態の中身（attackAfterFunction などの呼び先スキル） */
export interface Trigger {
  phase: 'before' | 'after' | 'turnEnd' | 'turnStart' | 'expire' | 'entry' | 'heal'
  /** 全体攻撃でも 1 回だけ（狙った敵に対して） */
  mainOnly?: boolean
  /** 通常カードと Extra Attack でだけ発動する（宝具では発動しない） */
  command: boolean
  /** 宝具の攻撃だけ */
  np?: boolean
  effects: Effect[]
}

export interface GaugeEffect extends EffectGate {
  /** mulNp = 今のゲージを (1 + value/1000) 倍にする（静希草十郎「借転輪自在趺坐」の NP 倍化。value 1000 で 2 倍） */
  kind: 'gainNp' | 'lossNp' | 'mulNp'
  target: TargetKind
  value: number // gainNp / lossNp は 1/100 % 単位（10000 = 100%）
  rate: number
  targetTraits: number[]
  /**
   * 「NP を〔呪い〕状態の数だけ増やす」（ヴァン・ゴッホ S1。gainNpBuffIndividualSum）：呪い 1 つあたりの獲得量。
   * 使った時点で対象に付いている呪い（buffType 'reduceHp'）の数だけ増える。value は探索の上限見積もり用に、呪い最大 5 つ分を入れる。
   */
  perCurse?: number
  /** 「特定の状態の敵の数だけ NP を増やす」（エリザベート〔ハロウィン〕S1）。value は敵 3 体分の上限見積もり */
  /** 対象の特性を持つ者 1 体ごとの NP 増加（enemy = 敵、field = 場の全員、others = 自分以外の全員） */
  perTarget?: { trait: number; value: number; scope: 'enemy' | 'field' | 'others' }
  /** 自分以外の味方から NP を吸う（value = 1 騎から吸う上限） */
  drain?: boolean
  perEnemy?: { trait: number; value: number }
}

export interface DamageEffect extends EffectGate {
  kind: 'damage'
  target: 'enemy' | 'enemyAll'
  funcType: string
  multiplier: number // 宝具倍率（1000 = 100%）
  superTrait?: number
  superCorrection?: number // 1000 = 1.0倍
  /** マスター好感度に応じて威力が上がる宝具（スペース・エレシュキガル）：倍率 × (base + per × 好感度レベル) / 1000 */
  bpPhase?: { base: number; per: number }
  /** 自分に付いている状態の数で威力が上がる宝具（スーパー青子の魔弾）：(base + per × min(数, max)) / 1000 */
  countBonus?: { traits: number[]; base: number; per: number; max: number }
  pierce: boolean
}

export interface ShortenSkillEffect extends EffectGate {
  kind: 'shortenSkill'
  target: TargetKind
  value: number
  /** このスキル番号（0 始まり）だけ縮める */
  slot?: number
}

/**
 * 前衛から外れる効果（自爆・退避）と、ターン終了時に起きる自分への不利な効果。
 * - death：即死（戦闘不能。控えがいれば、ターン終了時に空いた枠へ自動で出る）
 * - retreat：控えに退避（控えがいなければ何も起きない）
 * - stun：ターン終了時に行動不能になる（次のターンは宝具を撃てない。オベロンの「夢のおわり」）
 * - lossNp：ターン終了時に NP を失う（オベロンの「朝のひばり」の対象が 20% 失う）
 * timing：immediate = 宝具・スキルの直後、turnEnd = `turns` ターン目の終わり（使ったターンが 1）、
 * afterAttack = 使ったターンに攻撃（宝具）したらそのターンの終わり
 * targetTraits が空でないときは、対象がその特性を持つときだけ（蛇女房の「2 回目の使用時」）
 */
export interface LeaveEffect extends EffectGate {
  kind: 'leave'
  target: TargetKind
  mode: 'death' | 'retreat' | 'stun' | 'lossNp'
  /** lossNp で失う量（10000 = 100%） */
  value?: number
  timing: 'immediate' | 'turnEnd' | 'afterAttack' | 'afterNp'
  turns: number
  targetTraits: number[]
  /** 使うときに発動するかを選べる（水着リリス S3 の「宝具のあとに自分が即死」）。選ばなければ何も起きない */
  optional?: boolean
}

/**
 * 敵への即死（instantDeath / forceInstantDeath）。設定 allowInstantDeath が ON のときだけ働き、確殺のときだけ倒す。
 * 成功率 = rate（1000 = 100%）＋使用者の即死成功率アップ、通常の即死はさらに敵の deathRate（即死率）を掛ける。
 * 1000 以上なら確殺（敵の耐性は deathRate 以外は 0 とみなす）、未満なら効かない扱い。
 */
export interface KillEffect extends EffectGate {
  kind: 'kill'
  target: 'enemy' | 'enemyAll'
  rate: number
  /** forceInstantDeath（敵の即死率を無視する） */
  force: boolean
  targetTraits: number[]
}

/** 宝具・スキルで別の姿に変身する（UnitSpec.transform に変身後の姿を持つ）。to が元の騎の ID なら元に戻る */
export interface TransformEffect extends EffectGate {
  kind: 'transform'
  target: 'self'
  to?: number
}

/** 戦闘中の宝具の切り替え（カード色・全体/単体。UnitSpec.npForms から選ぶ） */
export interface NpChangeEffect extends EffectGate {
  kind: 'npChange'
  target: 'self'
  npId: number
  turn: number
}

/** 敵単体と同じクラスになる（カズラドロップ S3） */
export interface ClassChangeEffect extends EffectGate {
  kind: 'classChange'
  target: 'self'
  turn: number
}

/** HP 回復・最大 HP アップ・HP 減少（味方の HP が減るのは、クエスト計算で敵の行動を入れたときだけ） */
export interface HealEffect extends EffectGate {
  kind: 'heal'
  target: TargetKind
  /** HP の量（負は減少。無ければ「回復を受けた」扱いだけ） */
  value?: number
  /** value が最大 HP に対する割合（千分率） */
  per?: boolean
  /** 最大 HP アップ（turn ターン。-1 は永続） */
  maxUp?: boolean
  turn?: number
}

/** 敵のチャージを増減させる（チャージ減少） */
export interface ChargeEffect extends EffectGate {
  kind: 'charge'
  target: TargetKind
  value: number
  rate: number
}

/** 味方から、指定の特性を持つ状態を取り除く（青子の変身で解除される効果・魔弾の消費） */
export interface RemoveEffect extends EffectGate {
  kind: 'remove'
  target: TargetKind
  traits: number[]
  /** 取り除く数の上限（未指定は全部） */
  max?: number
}

/** スターを増やす（gainStar。次のターンの前に配られるので、今のターンの分に足す） */
export interface StarEffect extends EffectGate {
  kind: 'gainStar'
  target: TargetKind
  value: number
}

export type Effect = BuffEffect | GaugeEffect | DamageEffect | ShortenSkillEffect | LeaveEffect | KillEffect | StarEffect | TransformEffect | RemoveEffect | NpChangeEffect | ClassChangeEffect | HealEffect | ChargeEffect

export interface SkillSpec {
  /** 'svt' は所持サーヴァント、'mc' はマスター礼装 */
  owner: 'svt' | 'mc'
  slot: number // 0-based
  name: string
  /** 説明チップの文（画面に出すだけ） */
  tip?: string
  /** スキルのアイコン（Atlas の画像 URL） */
  icon?: string
  cooldown: number
  /** アペンド 5（スキル再装填）の対象：1 回だけ CT が短くなる */
  reload?: boolean
  /** 選択式のスキルの選択肢。needStars = その選択肢を選ぶのに使うスター */
  choices?: { label: string; needStars?: number; icons?: number[] }[]
  /** 指定が無いときに選ぶ番号 */
  defaultPick?: number
  /** 選択肢が、ランダムに決まる効果（出目など）のどれが出たか */
  random?: boolean
  /** スキルランクアップ後の内容（添字 0 = 1 段階目） */
  ranks?: Effect[][]
  /** ランクアップが使うたびに進み、1 周したら最初に戻る（紅閻魔） */
  rankLoop?: boolean
  /** ランクアップした状態で使っても、ランクアップの状態は減らない */
  rankKeep?: boolean
  /** 使うのに必要な NP ゲージ（10000 = 100%）。足りなければ発動しない */
  needGauge?: number
  /** 使うのに必要なスターの数（スターを計算するときだけ見る） */
  needStars?: number
  effects: Effect[]
  /** 計算に影響する効果を含むか（含まないスキルは探索で使わない） */
  relevant: boolean
  needsTarget: boolean
  /** 味方への効果の対象（all = 味方全体、one = 単体）。HP 回復など探索に使わない効果も含む（マスター好感度の「対象にされた」判定用） */
  allyTarget?: 'all' | 'one'
  /** オーダーチェンジ（前衛と控えの入れ替え）。礼装スキルのみ */
  orderChange?: boolean
}

export interface NpSpec {
  name: string
  /** 説明チップの文（画面に出すだけ） */
  tip?: string
  card: CardType
  hits: number[]
  /** 宝具の NP 獲得率（1 ヒットあたり, 1/100 %） */
  npGain: number
  /** OC 1〜5 ごとの効果リスト（index 0 = OC100%） */
  effectsByOc: Effect[][]
  damaging: boolean
  aoe: boolean
}

export interface UnitSpec {
  key: string
  svtId: number
  name: string
  face?: string
  className: string
  attribute: string
  traits: number[]
  atk: number
  /** 最大 HP（サーヴァント＋フォウ）。無ければ HP を追わない */
  hp?: number
  /** 攻撃を受けたときの NP 獲得量（1 ヒットあたり, 1/100 %） */
  defNpGain?: number
  /** 編成コスト（サポートは数えない） */
  cost: number
  isSupport: boolean
  /** この騎に付けてよい礼装の ID（概念礼装グループ）。未設定 = 所持礼装すべて */
  allowedCes?: number[]
  /** スター発生率（千分率）。不明なら 0 */
  starGen?: number
  cards: CardType[]
  cardHits: Record<CardType, number[]>
  /** 通常カードの NP 獲得率（arts 基準, 1/100 %） */
  cardNpGain: number
  np: NpSpec
  npLevel: number
  skills: SkillSpec[]
  /** 変身後の姿 */
  transform?: UnitSpec
  /** 戦闘中に切り替わる宝具（NP の ID ごと） */
  npForms?: Record<number, NpSpec>
  /** 既定の宝具の ID */
  npId?: number
  /** 全体攻撃になる通常カード（スーパー青子の Buster と Extra）。倍率は千分率 */
  aoeCards?: Partial<Record<CardType | 'extra', { damage: number; np: number; star: number }>>
  /** 〔魔弾〕を通常攻撃で消費して攻撃力を上げる */
  magicBullet?: boolean
  /** Extra Attack が全体攻撃になる状態のときの倍率（千分率）。single = 敵が 1 体なら等倍 */
  extraAll?: { damage: number; np: number; star: number; single?: boolean }
  /** 宝具が変化する状態（マシュの聖剣装填）の間に使う宝具 */
  altNp?: NpSpec
  /** 戦闘開始時に適用される常時効果（クラススキル・アペンド・クラススコア） */
  passives: Effect[]
  /** 宝具演出の秒数 */
  npSeconds: number
  hasCardFix: boolean
  /** Extra Attack の hit 配分 */
  exHits?: number[]
  /** ブレイブチェイン成立時に自分へ付く効果（魔力放出など。グランドボード由来） */
  braveEffects?: BuffEffect[]
  /** マスター好感度ゲージを持つ（スペース・エレシュキガル）。bond = 絆レベル（5 以上で開始時 +5） */
  bp?: { bond: number }
  /** サポートの礼装を指定している（礼装の効果・ATK は取り込み済み。探索は礼装を足さない。指定が「なし」でもこれを立てる） */
  fixedCe?: boolean
}

export interface CeSpec {
  key: string
  equipId: number
  name: string
  face?: string
  atk: number
  hp?: number
  /** 編成コスト（サポートの礼装は数えない） */
  cost: number
  mlb: boolean
  effects: Effect[]
  /** 計算に影響する効果を含むか */
  relevant: boolean
  /** 仮想礼装（実在しない。ATK と開始時 NP だけを持ち、ほかの効果は自由）の種類 */
  virtual?: 'atk' | 'np' | 'both'
}

export interface McSpec {
  key: string
  mcId: number
  name: string
  icon?: string
  level: number
  skills: SkillSpec[]
}

export interface EnemySpec {
  name: string
  className: string
  attribute: string
  traits: number[]
  /** 案山子の「全特性」（特性の名前を並べない） */
  allTraits?: boolean
  hp: number
  /** 即死率（1000 = 100%。Atlas の enemy.deathRate。不明なら省略＝即死は効かない扱い） */
  deathRate?: number
  /** NP 獲得補正（1000 = 1.0倍） */
  tdRate: number
  /** スター発生補正（千分率の加算。Atlas の serverMod.starRate） */
  starRate?: number
  face?: string
  /** 見た目用（手入力の敵には無い） */
  servant?: boolean
  /** 戦闘開始時から付いている防御系の常時効果（クラススキル等）。手入力の敵には無い */
  passives?: BuffEffect[]
  /** 以下は敵の行動に使う（手入力の敵や古いデータには無い） */
  atk?: number
  /** チャージの段数（この段数たまると宝具） */
  chargeTurn?: number
  /** こちらが攻撃を受けたときの NP 獲得の補正（千分率） */
  tdAttackRate?: number
  /** 敵のサーヴァント ID（通常攻撃のヒット数を調べる） */
  svtId?: number
  actions?: EnemySkillSpec[]
  np?: EnemyNpSpec
}

/**
 * 敵のスキル・宝具の効果。side は敵から見た対象：
 * self = その敵、party = 敵全体、one = こちらの 1 騎（選ぶ）、all = こちらの前衛全体
 */
export type EnemySide = 'self' | 'party' | 'one' | 'all'
export type EnemyEffect =
  | { kind: 'buff'; side: EnemySide; buffType: string; value: number; turn: number; count: number; cond: Condition; targetTraits: number[]; label?: string; grants?: number[] }
  | { kind: 'charge'; side: EnemySide; value: number }
  | { kind: 'hp'; side: EnemySide; value: number; per?: boolean }
  | { kind: 'np'; side: EnemySide; value: number }
  /** positive = 強化解除（こちら）／false = 弱体解除（敵自身） */
  | { kind: 'remove'; side: EnemySide; positive: boolean }
  | { kind: 'damage'; side: 'one' | 'all'; multiplier: number; pierce: boolean; superTrait?: number; superCorrection?: number }

export interface EnemySkillSpec {
  name: string
  icon?: string
  /** 説明チップの文 */
  tip?: string
  effects: EnemyEffect[]
}

export interface EnemyNpSpec {
  name: string
  tip?: string
  card: CardType
  hits: number[]
  effects: EnemyEffect[]
}

export interface QuestSpec {
  id?: number
  phase?: number
  /** 章・イベントの ID */
  warId?: number
  /** 難易度の表記（"90++" など） */
  level?: string
  name: string
  fieldTraits: number[]
  waves: EnemySpec[][]
  /** 一度に出現する敵の上限（クエスト計算のタブの設定。あれば fieldSizes より優先） */
  fieldLimit?: number
  /** wave ごとの、フィールドに同時に出る敵の数（省略は 3） */
  fieldSizes?: number[]
  /**
   * carry[w] が true の wave は、前の wave の敵をそのまま引き継ぐ「続きのターン」（最後の wave を複数ターンで倒す戦い用）。
   * 敵が全滅したらそこで戦闘終了（残りのターンは使わない）。
   */
  carry?: boolean[]
}

/** carry の続きのターンか */
export const isCarry = (q: Pick<QuestSpec, 'carry'>, w: number) => !!q.carry?.[w]
/** 複数ターンで 1 つの wave を戦う区間（続きのターンか、続きを持つ先頭）に含まれるか */
export const inGroup = (q: Pick<QuestSpec, 'carry'>, w: number) => isCarry(q, w) || isCarry(q, w + 1)
/** 区間の最後のターン（そのターンで倒せなければ失敗） */
export const groupEnd = (q: Pick<QuestSpec, 'carry'>, w: number) => {
  let e = w
  while (isCarry(q, e + 1)) e++
  return e
}
/** w を含む区間のターン数 */
export const groupSize = (q: Pick<QuestSpec, 'carry'>, w: number) => {
  let s = w
  while (isCarry(q, s)) s--
  return groupEnd(q, w) - s + 1
}

export interface Relations {
  classAttackRate: Record<string, number>
  classRelation: Record<string, Record<string, number>>
  attributeRelation: Record<string, Record<string, number>>
}

/** 通常カード 1 枚だけに付く強化（コマンドコード・カード強化）。攻撃のあいだだけ働く */
export interface CardBuff {
  buffType: string
  /** 千分率（NP 獲得・スター発生率・威力・クリティカル威力・固定ダメージなど） */
  value: number
  op: number[]
  self: number[]
}
export interface CardMod {
  buffs: CardBuff[]
  /** buffs のうちコマンドコードの分（カード強化は含まない） */
  coded?: CardBuff[]
  /** 防御無視 */
  pierce?: boolean
  /** 攻撃時に発動する効果（カードの前・後） */
  onAttack?: { before: Effect[]; after: Effect[] }
  /** 付くバフの欄に出す画像 */
  icon?: string
  /** 再使用までのターン数と、札を見分けるキー */
  cooldown?: number
  key?: string
}

export interface SimOptions {
  allowPunch: boolean
  allowCrit: boolean
  /** 撃破したヒット自体もオーバーキル扱いにするか（既定 false = 保守的） */
  overkillOnKillingHit: boolean
  /** 乱数（0.9〜1.1。省略は最低値 0.9） */
  randomRate?: number
  /** 宝具の前に通常カード 2 枚、後に Extra Attack を付けるブレイブチェインを使えるか（配られたカードは問わない前提） */
  allowBrave?: boolean
  /** 宝具の OC の最低段階（1〜5。ランキングの指定。ゲージや OC アップで上がる分は上に足される） */
  minOc?: number
  /** 宝具を撃たない wave を、通常カード 3 枚＋Extra Attack で倒すことを許すか（配られたカードは問わない前提） */
  allowCardWave?: boolean
  /** 敵への即死（確殺のときだけ）を使うか */
  allowInstantDeath?: boolean
  /** 控えのサポートもオーダーチェンジで前衛に出せるか（手動のクエスト計算用。探索は出さない） */
  allowSupportSwapIn?: boolean
  /** 控えの騎もスキルを使える（クエスト計算の拡張モード。ゲームには無い。対象は前衛のまま） */
  allowBenchSkills?: boolean
  /** スターを計算する（クリティカルはスターが 50 個以上あるターンだけ）。省略 = 計算しない（allowCrit ならスター 50 以上を前提） */
  allowStar?: boolean
  /**
   * 攻撃で出るスターの数え方（クエスト計算）。sure = 確定（hit ごとに切り捨て）、expected = 期待値（小数のまま）、max = 最大（hit ごとに切り上げ）。
   * 未指定（探索）は、攻撃 1 回・敵 1 体ごとに期待値を切り捨てる
   */
  starMode?: 'sure' | 'expected' | 'max'
}
