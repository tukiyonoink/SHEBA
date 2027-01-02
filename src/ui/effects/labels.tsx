// 効果の呼び名と、条件を短い言葉にする処理
import { skillIconUrl } from '../../data/assets'
import { keyIcon, type CardMode, SPECIAL_ALL, SPECIAL_BUFF, SPECIAL_NP, SUM_FILTER_ROWS, TARGET_LABEL } from '../../data/effectIndex'
import { DEFAULT_KINDS, pickText, SUM, type EffectCondition } from '../../data/effectSearch'
import { AssetImg } from '../shared/common'

/** 効果の短い呼び名（無いものは分類キーのまま） */
const SHORT_LABEL: Record<string, string> = {
  [SPECIAL_ALL]: '特攻アップ',
  バスター性能アップ: 'Bアップ',
  バスター耐性ダウン: 'B耐性ダウン',
  クイック性能アップ: 'Qアップ',
  クイック耐性ダウン: 'Q耐性ダウン',
  アーツ性能アップ: 'Aアップ',
  アーツ耐性ダウン: 'A耐性ダウン',
  EX性能アップ: 'EXアップ',
  攻撃力アップ: '攻撃アップ',
  防御力ダウン: '防御ダウン',
  宝具威力アップ: '宝具アップ',
  宝具威力アップブースト: '宝具ブースト',
  クリ威力アップ: 'クリアップ',
  毎ターンNP獲得: '毎TのNP',
  NP獲得量アップ: 'NP効率',
  被ダメNP獲得量アップ: '被ダメNP',
  毎ターンスター獲得: '毎Tの星',
  スター獲得: '星獲得',
  スター集中度アップ: '星集中',
  スター集中度ダウン: '星集中ダウン',
  スター発生率アップ: '星発生',
  スキルCT短縮: 'CT短縮',
  防御無視付与: '防御無視',
  防御無視攻撃: '無視宝具',
}
export const keyLabel = (key: string) =>
  SHORT_LABEL[key] ? SHORT_LABEL[key] : key.startsWith(SPECIAL_NP) ? `特攻宝具〔${key.slice(SPECIAL_NP.length)}〕` : key.startsWith(SPECIAL_BUFF) ? `特攻付与〔${key.slice(SPECIAL_BUFF.length)}〕` : key

/** 効果の選択肢の表示（アイコンがあれば付ける） */
export const keyChip = (key: string) => {
  const icon = keyIcon(key)
  return (
    <span className="key-chip">
      {icon !== undefined && <AssetImg src={skillIconUrl(icon)} alt="" width={18} height={18} loading="lazy" />}
      {keyLabel(key)}
    </span>
  )
}

/** 累計のカードの合計のしかた（値, 呼び名, 計算式） */
export const CARD_MODES: [CardMode, string, string][] = [
  ['main', '最大量の1色（とEX）', '(B or Q or A) + EX'],
  ['one', '色とEXの中から最大量', 'B or Q or A or EX'],
  ['all', '全色を合計', 'B + Q + A + EX'],
]

/** ボタンを出さない効果 */
export const HIDDEN_KEYS = ['防御無視攻撃']

export const KIND_LABEL = ['スキル', '宝具', 'クラススキル']
export const NP_CARD_LABEL = { buster: 'Buster', arts: 'Arts', quick: 'Quick' } as const
export const RANGE_LABEL = { all: '全体', one: '単体', support: '補助' } as const

/** 条件の効果の名前（「攻撃力」「累計（Bアップ・攻撃アップ）」など） */
export function effectText(c: EffectCondition): string {
  if (!c.catLabel) return '未選択'
  const keys = c.catLabel === SUM ? c.sumKeys : c.picked
  const names = keys.map((k) => (k === SPECIAL_ALL && c.specials.length ? `${keyLabel(k)}〔${c.specials.map((x) => x.slice(SPECIAL_BUFF.length)).join('・')}〕` : keyLabel(k)))
  const text = names.length > 3 ? `${names.slice(0, 3).join('・')} ほか${names.length - 3}` : names.join('・')
  const base = text ? `${c.catLabel}（${text}）` : c.catLabel
  return c.multiColor ? `${base}・複合色` : base
}

export const kindText = (kinds: number[]) => (kinds.length ? KIND_LABEL.filter((_, i) => kinds.includes(i)).join('・') : 'すべて')
export const targetText = (c: EffectCondition) => c.targets.map((t) => TARGET_LABEL[t]).join('・')
/** 効いている数値の範囲。累計の絞り込み用の効果は、数値の切り替えに関係なく効く */
export const numericText = (c: EffectCondition): string => {
  const selected = c.catLabel === SUM ? c.sumKeys : c.picked
  return Object.entries(c.amounts)
    .filter(([k, [min, max]]) => (min !== '' || max !== '') && (c.numeric || (c.catLabel === SUM && SUM_FILTER_ROWS.flat().includes(k) && selected.includes(k))))
    .map(([k, [min, max]]) => `${keyLabel(k)} ${min}〜${max}`)
    .join('、')
}
const isDefaultKinds = (kinds: number[]) => kinds.length === DEFAULT_KINDS.length && DEFAULT_KINDS.every((k) => kinds.includes(k))

/** 設定されている絞り込み（押すと外せる札にする） */
export function conditionTags(c: EffectCondition, patch: (p: Partial<EffectCondition>) => void): [string, () => void][] {
  const tags: [string, () => void][] = []
  if (!isDefaultKinds(c.kinds)) tags.push([kindText(c.kinds), () => patch({ kinds: DEFAULT_KINDS })])
  if (c.targets.length) tags.push([targetText(c), () => patch({ targets: [] })])
  if (c.turns.values.length) tags.push([`持続 ${pickText(c.turns, 'T')}`, () => patch({ turns: { ...c.turns, values: [] } })])
  if (c.cts.values.length) tags.push([`CT ${pickText(c.cts, '')}`, () => patch({ cts: { ...c.cts, values: [] } })])
  if (numericText(c)) tags.push([numericText(c), () => patch({ amounts: {} })])
  return tags
}
