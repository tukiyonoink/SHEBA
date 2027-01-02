// Atlas Academy API (https://api.atlasacademy.io) のうち、本ツールで使う部分だけの型定義。

export interface Trait {
  id: number
  name: string
  /** この特性を「持たない」ことが条件 */
  negative?: boolean
}

export type SVal = Record<string, number | number[] | undefined> & {
  Rate?: number
  Turn?: number
  Count?: number
  Value?: number
  Correction?: number
  Target?: number
}

export interface Buff {
  id: number
  name: string
  type: string
  ckSelfIndv: Trait[]
  ckOpIndv: Trait[]
  script?: Record<string, unknown>
  vals?: Trait[]
}

export interface NiceFunction {
  funcId: number
  funcType: string
  funcTargetType: string
  funcTargetTeam: string
  functvals: Trait[]
  funcquestTvals: Trait[]
  /** functvals の代わりの条件（内側は全部持つ、外側はどれか） */
  overWriteTvalsList?: Trait[][]
  buffs: Buff[]
  svals: SVal[]
  svals2?: SVal[]
  svals3?: SVal[]
  svals4?: SVal[]
  svals5?: SVal[]
  /** 数える・取り除く対象の特性（subState・gainNpIndividualSum など） */
  traitVals?: Trait[]
  /** この効果が呼ぶ別のスキルの効果（データ生成時に付ける。説明チップと、攻撃時・ターン終了時の発動に使う） */
  sub?: NiceFunction[]
}

export interface NiceSkill {
  id: number
  num: number
  name: string
  /** 効果の説明文（詳細表示用） */
  detail?: string
  priority: number
  condQuestId?: number
  condLimitCount?: number
  coolDown: number[]
  functions: NiceFunction[]
  icon?: string
  /** 使用条件など。NP_HIGHER = 使うのに必要な NP（%。スキルレベルごと） */
  script?: { NP_HIGHER?: number[]; STAR_HIGHER?: number[]; SelectAddInfo?: { btn?: { name?: string }[] }[] }
  /** 対象で内容が変わるスキル（パッションリップ S3 など）の分岐ごとの効果。データ生成時に付ける */
  branches?: SkillBranch[]
  /** スキルランクアップ後の効果（添字 0 = 1 段階目。データ生成時に付ける） */
  ranks?: NiceFunction[][]
  /** スキルが働くために、持っている騎に必要な特性（絆礼装の「〇〇装備時のみ」） */
  actIndividuality?: Trait[]
}

/** 対象が自分 / 自分以外 / 攻撃宝具の騎 / 補助宝具の騎のとき（always はいつも）だけ働く効果 */
export interface SkillBranch {
  when: 'self' | 'other' | 'attacker' | 'support' | 'always'
  functions: NiceFunction[]
}

export interface NiceNP {
  id: number
  num: number
  name: string
  card: string // "1" arts, "2" buster, "3" quick
  /** 効果の説明文（詳細表示用） */
  detail?: string
  priority: number
  npDistribution: number[]
  npGain: Record<string, number[]>
  functions: NiceFunction[]
  effectFlags?: string[]
}

export interface NiceServant {
  /** 通常カードの攻撃範囲（全体攻撃になるカードがあるときだけ使う）。キーは hitsDistribution と同じ */
  cardDetails?: Record<string, { attackType?: string; damageRate?: number; attackNpRate?: number; dropStarRate?: number; single?: boolean; overwriteRates?: { condType: string; condValue: number; damageRate?: number }[] }>
  /** 宝具などで変身した後の姿（データ生成時に付ける） */
  transform?: NiceServant
  /** 変身後の姿の顔画像 */
  face?: string
  id: number
  collectionNo: number
  name: string
  className: string
  rarity: number
  attribute: string
  traits: Trait[]
  cards: string[]
  hitsDistribution: Record<string, number[]>
  atkGrowth: number[]
  /** レベルごとの HP（Lv1 から。詳細表示用） */
  hpGrowth?: number[]
  lvMax: number
  /** スター発生率（千分率。101 = 10.1%） */
  starGen?: number
  /** スター集中度 */
  starAbsorb?: number
  /** 編成コスト */
  cost: number
  skills: NiceSkill[]
  classPassive: NiceSkill[]
  /** 追加パッシブ（イベント特攻など）。同梱データは、クエストの条件があって戦闘に関係するものだけ */
  extraPassive?: (NiceSkill & { extraPassive: { num: number; priority: number; condFriendshipRank?: number; eventId?: number }[] })[]
  appendPassive: { num: number; skill: NiceSkill }[]
  noblePhantasms: NiceNP[]
  extraAssets?: { faces?: { ascension?: Record<string, string>; costume?: Record<string, string> } }
}

export interface BasicServant {
  id: number
  collectionNo: number
  name: string
  className: string
  rarity: number
  face: string
  type: string
  classId?: number
  attribute?: string
  /** 以下はビルド時に同梱したデータにのみ含まれる（絞り込み用） */
  npCard?: 'arts' | 'buster' | 'quick'
  npTarget?: 'all' | 'one' | 'support'
  /** カード構成（例: "BAAAQ"） */
  deck?: string
  /** 普通の召喚（恒常・フレンドポイント）で出る（ストーリー限定・期間限定・配布は含まない） */
  pool?: boolean
  /** フレンドポイント召喚で出る（ストーリー限定は除く） */
  fp?: boolean
  /** 「巡霊の祝祭」の関連サーヴァント */
  junrei?: boolean
}

export interface NiceEquip {
  hpBase?: number
  hpMax?: number
  id: number
  collectionNo: number
  name: string
  rarity: number
  atkBase: number
  atkMax: number
  lvMax: number
  /** レベルごとの ATK（Lv1 から） */
  atkGrowth?: number[]
  /** 編成コスト */
  cost: number
  /** svtEquipFriendShip = 絆礼装 */
  flag?: string
  /** 絆礼装の持ち主のサーヴァント ID */
  bondEquipOwner?: number | null
  skills: NiceSkill[]
  extraAssets?: { faces?: { equip?: Record<string, string> } }
}

export interface NiceMysticCode {
  id: number
  name: string
  maxLv: number
  skills: NiceSkill[]
  extraAssets?: { item?: { male?: string; female?: string }; masterFace?: { male?: string; female?: string } }
}

export interface NiceClassBoard {
  id: number
  name: string
  icon?: string
  classes: { classId: number; className: string }[]
  squares: { id: number; skillType: string; targetSkill?: NiceSkill | null; upSkillLv?: number }[]
}

export interface QuestEnemy {
  deck: string
  deckId: number
  name: string
  hp: number
  /** 即死率（1000 = 100%） */
  deathRate?: number
  lv: number
  /** HP ゲージの枠の種類（'servant' はサーヴァントの敵） */
  roleType?: string
  svt: { id: number; name: string; className: string; attribute: string; face?: string }
  traits: Trait[]
  serverMod: { tdRate: number; tdAttackRate: number; starRate: number }
  /** 敵のクラススキル等（常時効果）。能動スキルは AI 次第で使われるので扱わない */
  classPassive?: { classPassive: NiceSkill[]; addPassive: NiceSkill[] }
  atk?: number
  chargeTurn?: number
  /** 能動スキル（敵の行動で使う） */
  skills?: { skill1?: NiceSkill; skill2?: NiceSkill; skill3?: NiceSkill; skillLv1?: number; skillLv2?: number; skillLv3?: number }
  noblePhantasm?: { noblePhantasmLv?: number; noblePhantasm?: { name: string; card: string; npDistribution?: number[]; functions: NiceFunction[] } }
}

export interface NiceQuestPhase {
  id: number
  name: string
  phase: number
  warLongName: string
  warId?: number
  consumeType?: string
  consume?: number
  consumeItem?: { item: { id: number; name: string; icon: string }; amount: number }[]
  bond?: number
  exp?: number
  /** 初回クリア報酬 */
  gifts?: { type: string; objectId: number; num: number }[]
  /** 集計されたドロップ（runs 回の周回で dropCount 個） */
  drops?: { type: string; objectId: number; num: number; dropExpected: number; runs: number }[]
  /** 難易度の表記（"90++" など） */
  recommendLv?: string
  spotName: string
  individuality: Trait[]
  /** このフェイズだけの特性（イベント礼装の「このクエストで威力アップ」の条件など） */
  phaseIndividuality?: Trait[]
  stages: { wave: number; enemyFieldPosCount?: number; enemies: QuestEnemy[] }[]
}

export interface BasicWar {
  id: number
  name: string
  longName: string
  eventId: number
  eventName: string
}

export interface NiceWarQuest {
  id: number
  name: string
  type: string
  afterClear: string
  phases: number[]
  phasesWithEnemies?: number[]
  /** 地点の画像 */
  image?: string
  spotName: string
  /** 推奨レベル（'90' '90++' '90★' など） */
  recommendLv?: string
}
