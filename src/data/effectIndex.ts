// 「検索」タブの効果の分類と、全サーヴァントのスキル・宝具から作る索引。
// データ生成スクリプト（node）からも読むので、型以外の依存は増やさない。
import type { NiceFunction, NiceServant, NiceSkill, NiceNP } from './atlasTypes'
import { SKILL_FORMS } from './skillForms.ts'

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
  /** 効果の説明文 */
  d: string
  /** 宝具のカード */
  c?: 'arts' | 'buster' | 'quick'
  /** スキル Lv10 の CT */
  ct?: number
  /** 効果：[分類キー, 対象, 持続ターン（0 = 永続・即時）] */
  e: [string, EffectTarget | '', number][]
}

const CARD = { arts: 4001, buster: 4002, quick: 4003 } as const

export interface EffectDef {
  key: string
  label: string
}
export interface EffectCategory {
  label: string
  effects: EffectDef[]
}

const defs = (list: string[]): EffectDef[] => list.map((x) => ({ key: x, label: x }))

/** 効果の一覧（キー = 表示名。特攻宝具・特攻付与は索引から作る） */
export const EFFECT_CATEGORIES: EffectCategory[] = [
  { label: 'NP系', effects: defs(['NPチャージ', '毎ターンNP獲得', 'NP獲得量アップ', '被ダメNP獲得量アップ']) },
  {
    label: '火力系',
    effects: defs(['攻撃力アップ', '防御力ダウン', 'クリ威力アップ', '宝具威力アップ', 'バスター性能アップ', 'クイック性能アップ', 'アーツ性能アップ', 'バスター耐性ダウン', 'クイック耐性ダウン', 'アーツ耐性ダウン', '宝具威力アップブースト']),
  },
  { label: 'スター系', effects: defs(['スター獲得', '毎ターンスター獲得', 'スター発生率アップ', 'スター集中度アップ', 'スター集中度ダウン']) },
  { label: '貫通/集中/無視', effects: defs(['無敵貫通', '必中', '防御無視付与', '防御無視攻撃']) },
  { label: '強化解除', effects: defs(['強化解除', '強化解除耐性アップ']) },
  { label: '強化成功率', effects: defs(['強化無効', '強化成功率ダウン', '被強化成功率アップ', '強化成功率アップ']) },
  { label: '固定ダメージ', effects: defs(['毒', '蝕毒', '呪い', '呪厄', 'やけど', '延焼', 'ダメージプラス']) },
  { label: '弱体対策', effects: defs(['弱体無効', '弱体耐性アップ', '弱体解除', '即死無効', '即死耐性アップ']) },
  { label: '特性/状況付与', effects: defs(['特性付与', 'フィールド']) },
  { label: '即死系', effects: defs(['即死耐性ダウン', '即死成功率アップ', '即死']) },
  { label: '封印', effects: defs(['宝具封印', 'スキル封印']) },
  { label: '妨害系', effects: defs(['弱体耐性ダウン', '弱体成功率アップ', 'チャージ減少', 'スタン', '魅了', '魅了耐性ダウン', '豚化', '帯電', '石化', '睡眠', '混乱', '拘束', '幻惑', '恐怖', 'チャージ増加無効']) },
  {
    label: '防御系',
    effects: defs(['無敵', '回避', '対粛正防御', '防御力アップ', '特防', '宝具攻撃耐性アップ', '被クリ発生耐性アップ', '攻撃力ダウン', '宝具威力ダウン', 'クリ発生率ダウン', 'クリ威力ダウン', 'ダメージカット']),
  },
  { label: 'HP回復', effects: defs(['HP回復', '毎ターンHP回復', '最大HP増加', 'ガッツ', 'HP吸収', 'HP回復量アップ', 'HP回復量ダウン']) },
  { label: 'その他', effects: defs(['ヒット数増加', 'ターゲット集中', 'スキルCT短縮', 'クラス相性変更', 'カード操作', 'OC増加']) },
]
export const SPECIAL_NP = '特攻宝具:'
export const SPECIAL_BUFF = '特攻付与:'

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
  if (type === 'instantDeath' || type === 'forceInstantDeath') return enemy ? ['即死'] : []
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

const NP_CARD: Record<string, 'arts' | 'buster' | 'quick'> = { '1': 'arts', '2': 'buster', '3': 'quick' }

/** 宝具：番号とカードの組ごとに強化後の 1 つ。同じ名前・カードはまとめる */
function latestNps(list: NiceNP[]): NiceNP[] {
  const by = new Map<string, NiceNP>()
  for (const np of [...list].sort((a, b) => a.priority - b.priority || a.id - b.id))
    if (NP_CARD[np.card] && !np.name.includes('？？？')) by.set(`${np.card}:${np.name}`, np)
  return [...by.values()]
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
      for (const f of x.functions) {
        // 敵が使うときだけの効果は除く（敵にかける妨害は、相手側の指定が enemy でも残す）
        if (f.funcTargetTeam === 'enemy' && !f.funcTargetType.startsWith('enemy')) continue
        const turn = f.svals[0]?.Turn
        for (const key of effectKeys(f, traitNames)) {
          const item: EffectRow['e'][number] = [key, targetOf(f), turn && turn > 0 ? turn : 0]
          if (!seen.has(item.join())) e.push(item)
          seen.add(item.join())
        }
      }
      if (e.length) rows.push({ s: s.id, k, n: x.name, d: x.detail ?? '', e, ...extra })
    }
    for (const sk of latest(s.skills, s.id)) add(0, sk, { ct: sk.coolDown[sk.coolDown.length - 1] })
    for (const np of latestNps(s.noblePhantasms)) add(1, np, { c: NP_CARD[np.card] })
    for (const sk of s.classPassive) add(2, sk, {})
  }
  return rows
}
