// 「検索」タブの効果の分類と、全サーヴァントのスキル・宝具から作る索引。
// データ生成スクリプト（node）からも読むので、型以外の依存は増やさない。
import type { NiceFunction, NiceServant, NiceSkill, NiceNP } from './atlasTypes'
import { BUFF_ICON } from './assets.ts'
import { SKILL_FORMS } from './skillForms.ts'
import { amountOf, forPlayer, npRangeLines, shownFunctions, skillRangeLines } from '../engine/describe.ts'

/** 効果の対象（絞り込みの「対象範囲」） */
export type EffectTarget = 'party' | 'others' | 'one' | 'self' | 'enemyAll' | 'enemy'
export const TARGET_LABEL: Record<EffectTarget, string> = {
  party: '味方全体',
  others: '自身を除く味方全体',
  one: '味方単体',
  self: '自身',
  enemyAll: '敵全体',
  enemy: '敵単体',
}

export interface EffectRow {
  /** サーヴァント ID */
  s: number
  /** 0 = スキル、1 = 宝具、2 = クラススキル */
  k: 0 | 1 | 2
  /** 名前 */
  n: string
  /** 説明文を 1 効果 1 行にして、値の幅を書き足したもの */
  d: string
  /** d の行ごとの分類キー（検索している効果の行を太字にする） */
  b?: string[][]
  /** 宝具のカード */
  c?: 'arts' | 'buster' | 'quick'
  /** スキル Lv10 の CT */
  ct?: number
  /** スキル Lv1 の CT */
  ct1?: number
  /** スキルのアイコン */
  i?: string
  /** 効果：[分類キー, 対象, 持続ターン（0 = 永続・即時）, 数値（スキルは Lv10、宝具は Lv1〜5 や OC の並び）] */
  e: [string, EffectTarget | '', number, string][]
}

const CARD = { arts: 4001, buster: 4002, quick: 4003 } as const

/** 系統（検索タブの表の 1 マス）。keys に一致する効果を持つものを出す */
export interface EffectCategory {
  label: string
  /** スキルアイコンの番号 */
  icon: number
  /** 1 つの代わりに並べて出すアイコン */
  icons?: number[]
  keys: string[]
  /** 特攻のように名前がデータ次第のもの */
  prefixes?: string[]
  /** 色違いの性能アップを 2 つ以上持つものだけ */
  multiColor?: boolean
}
export const SPECIAL_NP = '特攻宝具:'
export const SPECIAL_BUFF = '特攻付与:'

const cat = (label: string, ...keys: string[]): Omit<EffectCategory, 'icon'> => ({ label, keys })
const COLOR_UP = ['バスター性能アップ', 'クイック性能アップ', 'アーツ性能アップ']

/** 系統の表（AppMedia の「効果別一覧ページ」の並び） */
/** 系統のアイコン（ゲームの汎用スキルアイコンの番号） */
/** カード耐性の系統には、B・A・Q の耐性ダウンを並べて出す */
const CARD_RESIST_ICONS = [BUFF_ICON + 541, BUFF_ICON + 540, BUFF_ICON + 539]
const CATEGORY_ICON: Record<string, number> = {
  '攻撃力': 300,
  'カード': 315,
  'カード耐性': BUFF_ICON + 541,
  '宝具': 302,
  'クリ威力': 303,
  '特攻': 301,
  '与ダメ上昇': 326,
  'スリップ': 510,
  'NP': 601,
  'OC': 313,
  'CT': 609,
  'Hit数増加': 323,
  'スター': 603,
  '貫通': 312,
  '防御力/ダメカ': 400,
  '無敵/回避/対粛正': 402,
  'ガッツ': 404,
  'タゲ集中': 700,
  'クリデバフ': 520,
  'HP回復': 600,
  '弱体解除': 608,
  '弱体無効/耐性': 411,
  '強化解除耐性': 416,
  '相性変更': 610,
  '強化解除': 512,
  '強化無効': 521,
  '弱体ダウン': 502,
  'スキル封印': 514,
  'チャー減/宝具封印': 513,
  '行動不能': 508,
  '精神異常': 509,
  '即死付与/成功率': 522,
  '即死無効/耐性': 409,
  '強化成功率': 417,
  'カード操作': 703,
  'フィールドセット': 706,
  'フィールド発動': 813,
  '特性付与': 110,
  '効果延長': 321,
  'マスター強化': 708,
  '自爆': 107,
  'デメリット': 515,
}

export const EFFECT_CATEGORIES: EffectCategory[] = ([
  cat('攻撃力', '攻撃力アップ', '防御力ダウン'),
  cat('カード', ...COLOR_UP, 'バスター耐性ダウン', 'アーツ耐性ダウン', 'クイック耐性ダウン', 'EX性能アップ'),
  cat('カード耐性', 'バスター耐性ダウン', 'アーツ耐性ダウン', 'クイック耐性ダウン'),
  cat('宝具', '宝具威力アップ', '宝具威力アップブースト'),
  cat('クリ威力', 'クリ威力アップ', 'クリ耐性ダウン'),
  { label: '特攻', keys: [], prefixes: [SPECIAL_NP, SPECIAL_BUFF] },
  cat('与ダメ上昇', 'ダメージプラス'),
  cat('スリップ', '毒', '蝕毒', '呪い', '呪厄', 'やけど', '延焼'),
  cat('NP', 'NPチャージ', '毎ターンNP獲得', 'NP獲得量アップ', '被ダメNP獲得量アップ'),
  cat('OC', 'OC増加'),
  cat('CT', 'スキルCT短縮'),
  cat('Hit数増加', 'ヒット数増加'),
  cat('スター', 'スター獲得', '毎ターンスター獲得', 'スター集中度アップ', 'スター集中度ダウン', 'スター発生率アップ'),
  cat('貫通', '必中', '無敵貫通', '防御無視付与', '防御無視攻撃', 'ダメカ貫通'),
  cat('防御力/ダメカ', '防御力アップ', '特防', 'ダメージカット', '宝具攻撃耐性アップ', '攻撃力ダウン', '宝具威力ダウン'),
  cat('無敵/回避/対粛正', '無敵', '回避', '対粛正防御'),
  cat('ガッツ', 'ガッツ'),
  cat('タゲ集中', 'ターゲット集中'),
  cat('クリデバフ', '被クリ発生耐性アップ', 'クリ発生率ダウン', 'クリ威力ダウン'),
  cat('HP回復', 'HP回復', '毎ターンHP回復', '最大HP増加', 'HP吸収', 'HP回復量アップ', 'HP回復量ダウン'),
  cat('弱体解除', '弱体解除'),
  cat('弱体無効/耐性', '弱体無効', '弱体耐性アップ'),
  cat('強化解除耐性', '強化解除耐性アップ'),
  cat('相性変更', 'クラス相性変更'),
  cat('強化解除', '強化解除'),
  cat('強化無効', '強化無効'),
  cat('弱体ダウン', '弱体耐性ダウン', '弱体成功率アップ', '魅了耐性ダウン'),
  cat('スキル封印', 'スキル封印'),
  cat('チャー減/宝具封印', 'チャージ減少', '宝具封印', 'チャージ増加無効'),
  cat('行動不能', 'スタン', '豚化', '石化', '睡眠', '拘束', '帯電'),
  cat('精神異常', '魅了', '混乱', '恐怖', '幻惑'),
  cat('即死付与/成功率', '即死', '即死成功率アップ', '即死耐性ダウン'),
  cat('即死無効/耐性', '即死無効', '即死耐性アップ'),
  cat('強化成功率', '強化成功率アップ', '強化成功率ダウン', '被強化成功率アップ'),
  cat('カード操作', 'カード操作'),
  cat('フィールドセット', 'フィールド'),
  cat('フィールド発動', 'フィールド発動'),
  cat('特性付与', '特性付与'),
  cat('効果延長', '効果延長'),
  cat('マスター強化', 'マスター強化'),
  cat('自爆', '自爆'),
  cat('デメリット', 'デメリット'),
] as Omit<EffectCategory, 'icon'>[]).map((c) => ({ ...c, icon: CATEGORY_ICON[c.label], ...(c.label === 'カード耐性' ? { icons: CARD_RESIST_ICONS } : {}) }))

/** 系統より細かいアイコンを持つ効果 */
const KEY_ICON: Record<string, number> = {
  '特攻': 301,
  '攻撃力ダウン': 503,
  '防御力ダウン': 504,
  'バスター耐性ダウン': BUFF_ICON + 541,
  'アーツ耐性ダウン': BUFF_ICON + 540,
  'クイック耐性ダウン': BUFF_ICON + 539,
  'クリ耐性ダウン': BUFF_ICON + 575,
  'クリ威力ダウン': 507,
  '毎ターンスター獲得': 605,
  '毎ターンHP回復': 606,
  '毎ターンNP獲得': 607,
  'EX性能アップ': 300,
  'バスター性能アップ': 306,
  'アーツ性能アップ': 305,
  'クイック性能アップ': 304,
  'NP獲得量アップ': 602,
  '被ダメNP獲得量アップ': 602,
  'スター集中度アップ': 311,
  'スター発生率アップ': 604,
  '防御無視付与': 334,
  '防御無視攻撃': 334,
  'ダメカ貫通': 334,
}
/** 効果を表すアイコンの番号 */
export const keyIcon = (key: string): number | undefined =>
  KEY_ICON[key] ?? EFFECT_CATEGORIES.find((c) => c.keys.includes(key) || c.prefixes?.some((p) => key.startsWith(p)))?.icon
/** 画面に直接出すアイコン（同梱する分） */
export const EFFECT_ICONS = [...new Set([...EFFECT_CATEGORIES.flatMap((c) => [c.icon, ...(c.icons ?? [])]), ...Object.values(KEY_ICON)])]

/** 複合色（1 つのスキル・宝具で 2 色以上の性能を上げるもの）だけに絞る系統 */
export const MULTI_COLOR: EffectCategory = { label: 'カード', icon: 315, keys: COLOR_UP, multiColor: true }

/** 効果の並びを表すアイコン。状態を消すだけの内部の効果は除く */
export function effectIcons(functions: NiceFunction[]): number[] {
  const icons = functions
    .filter((f) => forPlayer(f) && !(f.funcType === 'subState' && f.svals[0]?.ForceSubState))
    .flatMap((f) => effectKeys(f, new Map()).map(keyIcon))
  return [...new Set(icons.filter((x): x is number => x !== undefined))]
}

/** 系統の大分け（検索タブの見出し） */
export const CATEGORY_GROUPS: [string, string[]][] = [
  ['攻撃系', ['攻撃力', 'カード', '宝具', '特攻', 'クリ威力', 'OC', 'NP', 'スター', 'CT', '貫通']],
  ['防御・回復系', ['防御力/ダメカ', '無敵/回避/対粛正', 'ガッツ', 'タゲ集中', 'HP回復', 'クリデバフ']],
  ['耐性・解除系', ['弱体解除', '弱体無効/耐性', '強化解除耐性', '即死無効/耐性']],
  ['妨害系（敵への効果）', ['カード耐性', '強化解除', '強化無効', '弱体ダウン', 'スキル封印', 'チャー減/宝具封印', '行動不能', '精神異常', 'スリップ', '即死付与/成功率']],
  ['その他', ['与ダメ上昇', 'Hit数増加', '相性変更', '強化成功率', 'カード操作', 'フィールドセット', 'フィールド発動', '特性付与', '効果延長', 'マスター強化', '自爆', 'デメリット']],
]

export const EX_KEY = 'EX性能アップ'
/** 累計で「特攻付与」をまとめて足すキー */
export const SPECIAL_ALL = '特攻'
/** 累計のカードの色ごとの効果 */
export const CARD_COLORS: { label: 'B' | 'Q' | 'A' | 'EX'; keys: string[] }[] = [
  { label: 'B', keys: ['バスター性能アップ', 'バスター耐性ダウン'] },
  { label: 'Q', keys: ['クイック性能アップ', 'クイック耐性ダウン'] },
  { label: 'A', keys: ['アーツ性能アップ', 'アーツ耐性ダウン'] },
  { label: 'EX', keys: [EX_KEY] },
]
/** カードの合計のしかた：main = いちばん大きい色 + EX、one = 色と EX のうちいちばん大きいもの、all = すべて */
export type CardMode = 'main' | 'one' | 'all'
/** 累計で選べる効果の並び（行の見出し, キー）。見出しが空の行は見出しを出さず、null は区切り線 */
export const SUM_ROWS: ([string, string[]] | null)[] = [
  ['攻撃力', ['攻撃力アップ', '防御力ダウン']],
  ['カード', ['バスター性能アップ', 'バスター耐性ダウン', 'クイック性能アップ', 'クイック耐性ダウン', 'アーツ性能アップ', 'アーツ耐性ダウン', 'EX性能アップ']],
  ['', ['宝具威力アップ', SPECIAL_ALL, 'クリ威力アップ', 'クリ耐性ダウン']],
  null,
  ['OC', ['OC増加']],
  ['NP', ['NPチャージ', '毎ターンNP獲得', 'NP獲得量アップ', '被ダメNP獲得量アップ']],
  ['スター', ['スター獲得', '毎ターンスター獲得', 'スター集中度アップ', 'スター発生率アップ']],
  ['CT', ['スキルCT短縮']],
  ['貫通', ['必中', '無敵貫通', '防御無視付与', '防御無視攻撃', 'ダメカ貫通']],
]
/** 累計で選んだキーに当てはまる効果か */
export const isSumKey = (key: string, keys: string[]) => keys.includes(key) || (keys.includes(SPECIAL_ALL) && key.startsWith(SPECIAL_BUFF))
/** 値を持たない効果（累計では、持っているかだけを見る） */
export const VALUELESS_KEYS = ['必中', '無敵貫通', '防御無視付与', '防御無視攻撃', 'ダメカ貫通']

/** 系統に当てはまる効果（当てはまらなければ空） */
export function matchCategory(row: EffectRow, c: EffectCategory): EffectRow['e'] {
  const hit = row.e.filter(([k]) => c.keys.includes(k) || c.prefixes?.some((p) => k.startsWith(p)))
  return c.multiColor && new Set(hit.map(([k]) => k)).size < 2 ? [] : hit
}

/** バフの種類 → 分類（対象や名前で分けないもの） */
const BUFF_KEY: Record<string, string> = {
  regainNp: '毎ターンNP獲得',
  upDropnp: 'NP獲得量アップ',
  upDamagedropnp: '被ダメNP獲得量アップ',
  upAtk: '攻撃力アップ',
  downDefence: '防御力ダウン',
  upCriticaldamage: 'クリ威力アップ',
  upNpdamage: '宝具威力アップ',
  buffRate: '宝具威力アップブースト',
  regainStar: '毎ターンスター獲得',
  upCriticalpoint: 'スター発生率アップ',
  upStarweight: 'スター集中度アップ',
  downStarweight: 'スター集中度ダウン',
  pierceInvincible: '無敵貫通',
  breakAvoidance: '必中',
  pierceDefence: '防御無視付与',
  upToleranceSubstate: '強化解除耐性アップ',
  downGrantstate: '強化成功率ダウン',
  addDamage: 'ダメージプラス',
  avoidInstantdeath: '即死無効',
  upResistInstantdeath: '即死耐性アップ',
  addIndividuality: '特性付与',
  fieldIndividuality: 'フィールド',
  toFieldChangeField: 'フィールド',
  upNonresistInstantdeath: '即死耐性ダウン',
  upGrantInstantdeath: '即死成功率アップ',
  donotNoble: '宝具封印',
  donotSkill: 'スキル封印',
  invincible: '無敵',
  avoidance: '回避',
  specialInvincible: '対粛正防御',
  upDefenceNpdamage: '宝具攻撃耐性アップ',
  downCriticalRateDamageTaken: '被クリ発生耐性アップ',
  downAtk: '攻撃力ダウン',
  downNpdamage: '宝具威力ダウン',
  downCriticalrate: 'クリ発生率ダウン',
  downCriticaldamage: 'クリ威力ダウン',
  downDefenceCriticaldamage: 'クリ耐性ダウン',
  subSelfdamage: 'ダメージカット',
  regainHp: '毎ターンHP回復',
  addMaxhp: '最大HP増加',
  guts: 'ガッツ',
  gutsRatio: 'ガッツ',
  reactiveDamageGainHp: 'HP吸収',
  upGainHp: 'HP回復量アップ',
  downGainHp: 'HP回復量ダウン',
  multiattack: 'ヒット数増加',
  upHate: 'ターゲット集中',
  overwriteClassRelation: 'クラス相性変更',
  fixCommandcard: 'カード操作',
  changeCommandCardType: 'カード操作',
  upChagetd: 'OC増加',
  upCommandatk: 'EX性能アップ',
  pierceSubdamage: 'ダメカ貫通',
  masterSkillValueUp: 'マスター強化',
}
/** 名前で決まる状態異常（名前に含まれていればその分類） */
const AILMENTS = ['スタン', '魅了', '豚化', '帯電', '石化', '睡眠', '混乱', '拘束', '幻惑', '恐怖']

/** 特攻の特性名（バフ名に出てこないもの） */
const TRAIT_NAME: Record<number, string> = {
  135: 'ビースト',
  2007: 'アルトリア顔',
  2008: 'サーヴァント',
  2010: 'アーサー',
  2011: '天または地の力を持つサーヴァント',
  2012: '愛する者',
  2075: 'セイバークラスのサーヴァント',
  2467: '急所判明',
  2828: '王勇',
  2858: '七騎士のサーヴァント',
  3005: '弱体状態',
  3011: '毒',
  3012: '魅了',
  3015: 'やけど',
  3021: '回避状態',
  3025: 'スキル封印',
  3026: '呪い',
  3039: '即死耐性ダウン',
  3058: '防御力アップ',
  3087: '拘束',
  3103: '天の力・星の力',
  10039: '過去改竄',
  10047: '死の渇き',
  10051: 'ターゲット捕捉',
}

const cardOf = (ids: number[]) => (Object.entries(CARD) as [keyof typeof CARD, number][]).find(([, id]) => ids.includes(id))?.[0]
const CARD_JP = { arts: 'アーツ', buster: 'バスター', quick: 'クイック' }

function targetOf(f: NiceFunction): EffectTarget | '' {
  const t = f.funcTargetType
  if (t === 'self') return 'self'
  if (t === 'ptAll' || t === 'ptFull') return 'party'
  if (t.startsWith('ptOther')) return 'others'
  if (t.startsWith('ptOne')) return 'one'
  if (t.startsWith('enemyAll') || t === 'enemyFull') return 'enemyAll'
  if (t.startsWith('enemy')) return 'enemy'
  return ''
}

/** 1 つの効果の分類キー */
export function effectKeys(f: NiceFunction, traitNames: Map<number, string>): string[] {
  const enemy = f.funcTargetType.startsWith('enemy')
  const type = f.funcType
  if (type.startsWith('gainNp') || type === 'gainMultiplyNp') return ['NPチャージ']
  if (type === 'gainStar') return ['スター獲得']
  if (type === 'gainHpFromTargets') return ['HP吸収']
  if (type.startsWith('gainHp')) return ['HP回復']
  if (type === 'subState') return [enemy ? '強化解除' : '弱体解除']
  if (type === 'delayNpturn') return ['チャージ減少']
  if (type === 'shortenSkill') return enemy ? [] : ['スキルCT短縮']
  if (type === 'cardReset') return ['カード操作']
  if (type === 'extendBuffturn') return ['効果延長']
  if (type === 'extendUserEquipSkill' || type === 'addStateShortUserEquipSkillAvailable') return ['マスター強化']
  if (type === 'instantDeath' || type === 'forceInstantDeath') return enemy ? ['即死'] : f.funcTargetType === 'self' ? ['自爆'] : []
  if (type === 'addFieldChangeToField') return ['フィールド']
  if (type.startsWith('damageNp')) {
    const out = type === 'damageNpPierce' ? ['防御無視攻撃'] : []
    if (type.startsWith('damageNpIndividual') || type === 'damageNpStateIndividualFix') {
      const v = f.svals[0]
      // Sum は Target が「数える相手」（0 = 自分の状態の数。特攻ではない）で、特性は TargetList
      const sum = type === 'damageNpIndividualSum'
      if (!(sum && v?.Target === 0)) {
        const ids = [sum ? v?.TargetList : v?.Target].flat().filter((x): x is number => typeof x === 'number')
        const names = ids.map((id) => traitNames.get(id) ?? TRAIT_NAME[id]).filter((x): x is string => !!x)
        for (const n of names.length ? names : ids.length ? ['その他'] : []) out.push(SPECIAL_NP + n)
      }
    }
    return out
  }
  if (!type.startsWith('addState')) return []
  const b = f.buffs[0]
  if (!b) return []
  const name = b.name
  if (b.type === 'upCommandall' || b.type === 'downDefencecommandall') {
    // 性能アップは持ち主の札、耐性ダウンは攻撃してくる札で色が決まる
    const card = cardOf((b.type === 'upCommandall' ? b.ckSelfIndv : b.ckOpIndv).map((t) => t.id))
    if (b.type === 'upCommandall' && b.ckSelfIndv.some((t) => t.id === 4004)) return ['EX性能アップ']
    return card ? [`${CARD_JP[card]}${b.type === 'upCommandall' ? '性能アップ' : '耐性ダウン'}`] : []
  }
  if (b.type === 'upDamage' || b.type === 'upDamageIndividuality' || b.type === 'upDamageIndividualityActiveonly') {
    const m = /〔(.+?)〕/.exec(name)
    return [SPECIAL_BUFF + (m?.[1] ?? 'その他')]
  }
  if (b.type === 'upDefence') return [b.ckOpIndv.length ? '特防' : '防御力アップ']
  if (b.type === 'avoidState') return [name.includes('強化無効') ? '強化無効' : name.includes('チャージ増加') ? 'チャージ増加無効' : '弱体無効']
  if (b.type === 'upTolerance') return [name.includes('強化') ? '強化成功率ダウン' : '弱体耐性アップ']
  if (b.type === 'downTolerance') return [name.includes('強化') ? '被強化成功率アップ' : name.includes('魅了') ? '魅了耐性ダウン' : '弱体耐性ダウン']
  if (b.type === 'upGrantstate') return [name.includes('強化') ? '強化成功率アップ' : '弱体成功率アップ']
  if (b.type === 'reduceHp' || b.type === 'upFuncHpReduce') {
    const k = ['蝕毒', '呪厄', '延焼', '毒', '呪い', 'やけど'].find((x) => name.includes(x))
    return k ? [k] : []
  }
  if (b.type === 'downCriticalrate' && name.includes('幻惑')) return ['幻惑']
  if (b.type === 'delayFunction') return name.includes('帯電') ? ['帯電'] : []
  if (b.type === 'donotAct' || b.type === 'selfturnendFunction') {
    const k = AILMENTS.find((x) => name.includes(x))
    return k ? [k] : b.type === 'donotAct' ? ['スタン'] : []
  }
  return BUFF_KEY[b.type] ? [BUFF_KEY[b.type]] : []
}

/** 同じ番号のスキルのうち、強化後のもの（`engine/parse.ts` の latestSkills と同じ決め方） */
function latest(skills: NiceSkill[], svtId: number): NiceSkill[] {
  const byNum = new Map<number, NiceSkill>()
  for (const s of skills) {
    const cur = byNum.get(s.num)
    if (!cur || s.priority > cur.priority || (s.priority === cur.priority && s.id > cur.id)) byNum.set(s.num, s)
  }
  for (const [num, id] of Object.entries(SKILL_FORMS[svtId]?.[0].skills ?? {})) {
    const pick = skills.find((s) => s.id === id)
    if (pick) byNum.set(Number(num), pick)
  }
  return [...byNum.values()].sort((a, b) => a.num - b.num)
}

const FIELD_TEXT = /フィールド(において|にいる|の時|のとき)/
const DEMERIT_TEXT = '【デメリット】'
const SUICIDE_TEXT = /自身に即死効果|後に戦闘不能/

/** 値の無い効果など、説明の行に対応づけられなかった分を文から探す */
const KEY_TEXT: Record<string, RegExp> = {
  強化解除: /解除(?!耐性)/,
  弱体解除: /解除(?!耐性)/,
  被ダメNP獲得量アップ: /被ダメージ時のNP/,
  特性付与: /特性|〔[^〕]+〕.{0,8}付与/,
  フィールド: /フィールド/,
  カード操作: /カード(?!性能).*(配|引|固定|変更|変化)|コマンドカード|配り直/,
  クラス相性変更: /相性/,
  弱体無効: /弱体無効/,
  特防: /防御力/,
  HP回復: /HP.{0,8}回復/,
  毎ターンHP回復: /HP回復/,
  HP吸収: /HP.{0,8}吸収/,
  魅了耐性ダウン: /魅了耐性/,
  マスター強化: /マスター/,
  バスター耐性ダウン: /Buster攻撃耐性/,
  EX性能アップ: /Extra/i,
}

const NP_CARD: Record<string, 'arts' | 'buster' | 'quick'> = { '1': 'arts', '2': 'buster', '3': 'quick' }

/** 戦闘中に切り替えた後の宝具（索引には開始時のものを出す）。玉兎の〔月下〕 */
const LATER_NPS = new Set([2301198])

/** 宝具：番号とカードの組ごとに強化後の 1 つ。同じ名前・カードはまとめる */
function latestNps(list: NiceNP[]): NiceNP[] {
  const by = new Map<string, NiceNP>()
  for (const np of [...list].sort((a, b) => a.priority - b.priority || a.id - b.id))
    if (NP_CARD[np.card] && !np.name.includes('？？？') && !LATER_NPS.has(np.id)) by.set(`${np.card}:${np.name}`, np)
  return [...by.values()]
}

/** 効果の数値。スキルは Lv10、宝具は宝具 Lv1〜5（OC で変わるものは OC1〜5 も） */
function amount(f: NiceFunction, np: boolean): string {
  if (!np) return amountOf({ f, levels: [f.svals[Math.min(9, f.svals.length - 1)]] }, '')
  const byLevel = amountOf({ f, levels: f.svals.slice(0, 5) }, '')
  const byOc = amountOf({ f, levels: [f.svals, f.svals2, f.svals3, f.svals4, f.svals5].map((l) => (l ?? f.svals)[0]) }, '')
  if (!byOc.includes('/')) return byLevel
  return byLevel.includes('/') ? `${byLevel}（OC ${byOc}）` : `OC ${byOc}`
}

export function buildEffectIndex(servants: NiceServant[]): EffectRow[] {
  // 特性の名前は、特攻バフの名前（威力アップ〔魔性〕など）から集める
  const traitNames = new Map<number, string>()
  for (const s of servants)
    for (const skill of [...s.skills, ...s.noblePhantasms, ...s.classPassive])
      for (const f of skill.functions)
        for (const b of f.buffs) {
          const m = /〔(.+?)〕/.exec(b.name)
          if (m && b.type === 'upDamage' && b.ckOpIndv.length === 1 && !traitNames.has(b.ckOpIndv[0].id)) traitNames.set(b.ckOpIndv[0].id, m[1])
        }
  const rows: EffectRow[] = []
  for (const s of servants) {
    const add = (k: 0 | 1 | 2, x: NiceSkill | NiceNP, extra: Partial<EffectRow>) => {
      const seen = new Set<string>()
      const e: EffectRow['e'] = []
      // 対象で分かれる効果（branches）も含める
      for (const f of ['coolDown' in x ? shownFunctions(x) : x.functions, 'branches' in x ? (x.branches ?? []).flatMap((b) => b.functions) : []].flat()) {
        // 敵が使うときの効果は除く
        if (!forPlayer(f)) continue
        const turn = f.svals[0]?.Turn
        for (const key of effectKeys(f, traitNames)) {
          const item: EffectRow['e'][number] = [key, targetOf(f), turn && turn > 0 ? turn : 0, amount(f, k === 1)]
          if (!seen.has(item.join())) e.push(item)
          seen.add(item.join())
        }
      }
      // 説明文から分かるもの
      const detail = x.detail ?? ''
      if (FIELD_TEXT.test(detail)) e.push(['フィールド発動', '', 0, ''])
      if (detail.includes(DEMERIT_TEXT)) e.push(['デメリット', '', 0, ''])
      if (SUICIDE_TEXT.test(detail) && !e.some(([key]) => key === '自爆')) e.push(['自爆', 'self', 0, ''])
      const icon = 'icon' in x ? x.icon : undefined
      const lines = k === 1 ? npRangeLines(x as NiceNP) : skillRangeLines(x as NiceSkill)
      const text = lines.map((l) => l.text).join('\n')
      const b = lines.map((l) => [
        ...(l.f ? effectKeys(l.f, traitNames) : []),
        ...(FIELD_TEXT.test(l.text) ? ['フィールド発動'] : []),
        ...(l.text.includes(DEMERIT_TEXT) ? ['デメリット'] : []),
        ...(SUICIDE_TEXT.test(l.text) ? ['自爆'] : []),
      ])
      for (const [key] of e)
        if (KEY_TEXT[key] && !b.some((k) => k.includes(key))) lines.forEach((l, i) => KEY_TEXT[key].test(l.text) && b[i].push(key))
      if (e.length) rows.push({ s: s.id, k, n: x.name, d: text || detail, b, e, ...(icon ? { i: icon } : {}), ...extra })
    }
    for (const sk of latest(s.skills, s.id)) add(0, sk, { ct: sk.coolDown[sk.coolDown.length - 1], ct1: sk.coolDown[0] })
    for (const np of latestNps(s.noblePhantasms)) add(1, np, { c: NP_CARD[np.card] })
    for (const sk of s.classPassive) add(2, sk, {})
  }
  return rows
}

/** 合計や並べ替えに使う値（単位ごと） */
export interface Amount {
  value: number
  /** '%' '個' など。単位の無い値（ダメージプラスなど）は空 */
  unit: string
}

/** 効果の値（段階で変わるものは最初の値）。値の無いもの・確率だけのもの・特攻宝具（威力の倍率）・味方にかかるダウンは無し */
export function amountValue([key, target, , text]: EffectRow['e'][number]): Amount | null {
  // 味方にかかる「〜ダウン」と敵にかかる「〜アップ」はデメリットなので数えない
  const enemy = target.startsWith('enemy')
  if (key.startsWith(SPECIAL_NP) || (key.endsWith('ダウン') && target && !enemy) || (key.endsWith('アップ') && enemy)) return null
  const m = /^(?:OC )?(\d+(?:\.\d+)?)(?:\/[\d.]+)*(%|個|段階|ターン)?/.exec(text)
  return m ? { value: Number(m[1]), unit: m[2] ?? '' } : null
}

/** 並べ替え用：いちばん大きい効果量。割合（%）を先に比べ、同じならそのほかの値で比べる */
export function largestAmount(effects: EffectRow['e']): [number, number] {
  const max: [number, number] = [0, 0]
  for (const a of effects.map(amountValue)) {
    if (!a) continue
    const i = a.unit === '%' ? 0 : 1
    max[i] = Math.max(max[i], a.value)
  }
  return max
}

export interface BuffSum {
  /** 単位ごとの合計（割合が先） */
  total: Amount[]
  /** 効果ごとの内訳 */
  parts: (Amount & { key: string })[]
}

/**
 * 累計：選んだ効果の値を 1 騎ぶん足し合わせる。スキルとクラススキルは足し、宝具は複数あっても同時に使えないので大きいほうだけ。
 * スキルは Lv10、宝具は宝具 Lv1・OC1。持続ターンや条件は考えない
 */
export function sumEffects(rows: { k: EffectRow['k']; e: EffectRow['e'] }[], keys: string[], cardMode: CardMode = 'all'): BuffSum {
  const add = <T extends Amount>(to: Map<string, T>, id: string, a: T) => {
    const cur = to.get(id)
    to.set(id, cur ? { ...cur, value: Math.round((cur.value + a.value) * 100) / 100 } : { ...a })
  }
  const parts = new Map<string, Amount & { key: string }>()
  const npMax = new Map<string, Amount & { key: string }>()
  for (const row of rows) {
    const own = new Map<string, Amount & { key: string }>()
    for (const item of row.e) {
      const a = isSumKey(item[0], keys) ? amountValue(item) : null
      if (a) add(row.k === 1 ? own : parts, `${item[0]}\n${a.unit}`, { ...a, key: item[0] })
    }
    for (const [id, a] of own) if (!((npMax.get(id)?.value ?? -Infinity) >= a.value)) npMax.set(id, a)
  }
  for (const [id, a] of npMax) add(parts, id, a)
  // 「特攻」でまとめて選んだときは、相手の特性が違う特攻は足さず、いちばん大きいものだけにする
  if (keys.includes(SPECIAL_ALL)) {
    const special = [...parts].filter(([, a]) => a.key.startsWith(SPECIAL_BUFF) && !keys.includes(a.key)).sort(([, a], [, b]) => b.value - a.value)
    for (const [id] of special.slice(1)) parts.delete(id)
  }
  // カードは色ごと（性能アップ＋耐性ダウン）に足して、いちばん大きいものだけを残す。main では EX は別に足す
  if (cardMode !== 'all') {
    const colorOf = (key: string) => CARD_COLORS.find((c) => (cardMode === 'one' || c.label !== 'EX') && c.keys.includes(key))?.label
    const colors = new Map<string, number>()
    for (const a of parts.values()) {
      const c = colorOf(a.key)
      if (c) colors.set(c, (colors.get(c) ?? 0) + a.value)
    }
    const best = [...colors].sort((a, b) => b[1] - a[1])[0]?.[0]
    for (const [id, a] of parts) if (colorOf(a.key) && colorOf(a.key) !== best) parts.delete(id)
  }
  const total = new Map<string, Amount>()
  for (const { value, unit } of parts.values()) add(total, unit, { value, unit })
  return {
    total: [...total.values()].sort((a, b) => Number(b.unit === '%') - Number(a.unit === '%')),
    parts: [...parts.values()].sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key)),
  }
}

/** 累計の区切り線より下の行は、合計せずに絞り込みだけに使う */
export const SUM_FILTER_ROWS: string[][] = SUM_ROWS.slice(SUM_ROWS.indexOf(null) + 1).flatMap((r) => (r ? [r[1]] : []))

/** 数値で絞る範囲（どちらかだけでもよい） */
export type Bounds = Record<string, { min?: number; max?: number }>

/**
 * 選んだ効果の条件を 1 騎ぶんの行が満たすか。効果を持ち、範囲があれば合計（特攻は大きいもの）がその中、を「当てはまる」とする。
 * - filterRows の行：選んだものがあれば、どれか 1 つが当てはまる
 * - それ以外（累計）の効果：どれか 1 つが当てはまる。範囲を入れたものは必ず当てはまる
 * - groups（攻撃力・カード）：and なら選んだものすべて、or なら範囲を入れていてもどれか 1 つでよい
 */
export function matchesSelection(
  rows: { k: EffectRow['k']; e: EffectRow['e'] }[],
  selected: string[],
  { groups = [], filterRows = [], bounds = {} }: { groups?: { keys: string[]; all: boolean }[]; filterRows?: string[][]; bounds?: Bounds } = {},
): boolean {
  const has = (key: string) => {
    if (!rows.some((r) => r.e.some((item) => isSumKey(item[0], [key])))) return false
    const b = bounds[key]
    if (!b || (b.min === undefined && b.max === undefined)) return true
    const value = sumEffects(rows, [key]).total[0]?.value
    return value !== undefined && (b.min === undefined || value >= b.min) && (b.max === undefined || value <= b.max)
  }
  const chosen = (keys: string[]) => keys.filter((k) => selected.includes(k))
  const bounded = (key: string) => bounds[key]?.min !== undefined || bounds[key]?.max !== undefined
  const filterKeys = filterRows.flat()
  const summed = selected.filter((k) => !filterKeys.includes(k))
  if (summed.length && !summed.some(has)) return false
  for (const g of groups) {
    const own = chosen(g.keys)
    if (!own.length) continue
    if (g.all ? !own.every(has) : own.some(bounded) && !own.some(has)) return false
  }
  if (summed.some((k) => bounded(k) && !groups.some((g) => g.keys.includes(k)) && !has(k))) return false
  return filterRows.every((row) => !chosen(row).length || chosen(row).some(has))
}
