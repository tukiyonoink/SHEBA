// 検索タブ・プレイグラウンドの絞り込みと検索（画面に依存しない部分）。
// 条件（効果ごとの絞り込み）を複数持てて、サーヴァントはすべての条件を満たすものだけが出る。
import {
  amountValue,
  EFFECT_CATEGORIES,
  isSumKey,
  largestAmount,
  matchCategory,
  matchesSelection,
  MULTI_COLOR,
  SUM_FILTER_ROWS,
  SPECIAL_BUFF,
  SUM_ROWS,
  sumEffects,
  type Bounds,
  type BuffSum,
  type CardMode,
  type EffectRow,
  type EffectTarget,
} from './effectIndex.ts'

/** 効果を足し合わせる「累計」の項目（系統と同じ表に並べる） */
export const SUM = '累計'

/**
 * 持続・最小CT の選び方。atLeast = 選んだ値「以上」、atMost = 「以下」（values には当てはまる選択肢がすべて入る）、pick = 選んだ値だけ
 */
export type PickMode = 'atLeast' | 'atMost' | 'pick'
export interface NumPick {
  mode: PickMode
  values: number[]
}
export const emptyPick = (mode: PickMode): NumPick => ({ mode, values: [] })

/** 以上・以下の境目の値（選択のときは使わない） */
const edge = (mode: PickMode, values: number[]) => (mode === 'atMost' ? Math.max(...values) : Math.min(...values))
const within = (mode: PickMode, n: number, limit: number) => (mode === 'atMost' ? n <= limit : n >= limit)

/** 当てはまるか。以上・以下では選択肢に無い値（4T など）も、境目より先なら当てはまる */
export function matchPick(p: NumPick, value: number | undefined): boolean {
  if (!p.values.length) return true
  if (value === undefined) return false
  return p.mode === 'pick' ? p.values.includes(value) : within(p.mode, value, edge(p.mode, p.values))
}

/** 選択肢が選ばれた見た目か */
export const isPicked = (p: NumPick, n: number) => p.values.length > 0 && matchPick(p, n)

/** 選択肢を押した後。以上・以下では、いまの境目を押すと全部外し、それ以外は押した値からまとめて選ぶ */
export function togglePick(p: NumPick, n: number, options: number[]): NumPick {
  if (p.mode === 'pick') return { ...p, values: p.values.includes(n) ? p.values.filter((x) => x !== n) : [...p.values, n] }
  const clear = p.values.length > 0 && edge(p.mode, p.values) === n
  return { ...p, values: clear ? [] : options.filter((x) => within(p.mode, x, n)) }
}

/** 以上・以下・選択を切り替える。以上と以下の間では境目の値を引き継ぐ */
export function setPickMode(p: NumPick, mode: PickMode, options: number[]): NumPick {
  if (mode === 'pick' || !p.values.length) return { mode, values: p.values }
  const limit = edge(p.mode === 'pick' ? mode : p.mode, p.values)
  return { mode, values: options.filter((x) => within(mode, x, limit)) }
}

export const pickText = (p: NumPick, unit: string): string => {
  if (!p.values.length) return ''
  if (p.mode !== 'pick') return `${edge(p.mode, p.values)}${unit}${p.mode === 'atMost' ? '以下' : '以上'}`
  return [...p.values].sort((a, b) => a - b).map((n) => `${n}${unit}`).join('・')
}

export const TURN_OPTIONS = [6, 5, 3, 2, 1]
export const CT_OPTIONS = [10, 8, 7, 6, 5, 4, 3, 1]
/** 初めに選んでおく「スキル/宝具」（スキルだけ） */
export const DEFAULT_KINDS = [0]

/** 数値で絞る入力欄の値 [以上, 以下]（空は指定なし） */
export type RangeText = Record<string, [string, string]>
const toBounds = (ranges: RangeText): Bounds =>
  Object.fromEntries(Object.entries(ranges).map(([k, [min, max]]) => [k, { min: min === '' ? undefined : Number(min), max: max === '' ? undefined : Number(max) }]))

/** 効果 1 つぶんの条件 */
export interface EffectCondition {
  id: number
  /** 系統の名前か「累計」 */
  catLabel: string | null
  /** 系統の中で絞る効果（選ばなければ全部） */
  picked: string[]
  /** カードの中で、複合色バフだけに絞る */
  multiColor: boolean
  /** 累計で足し合わせる効果 */
  sumKeys: string[]
  /** 累計の「特攻アップ」で数える特性（特攻付与のキー。空はすべて） */
  specials: string[]
  /** 累計の攻撃力・カードは、選んだ効果をすべて持つ騎に絞る（and）か、どれかでよい（or） */
  allOf: Record<string, boolean>
  /** 累計のカードの合計のしかた */
  cardMode: CardMode
  kinds: number[]
  targets: EffectTarget[]
  turns: NumPick
  cts: NumPick
  /** 効果を数値でも絞る */
  numeric: boolean
  amounts: RangeText
}

export const newCondition = (id: number, catLabel: string | null = null): EffectCondition => ({
  id,
  catLabel,
  picked: [],
  multiColor: false,
  sumKeys: [],
  specials: [],
  allOf: {},
  cardMode: 'main',
  kinds: DEFAULT_KINDS,
  targets: [],
  turns: emptyPick('atLeast'),
  cts: emptyPick('atMost'),
  numeric: false,
  amounts: {},
})

/** 絞り込みだけを初めに戻す（系統は残す） */
export const clearedCondition = (c: EffectCondition): EffectCondition => ({ ...newCondition(c.id, c.catLabel), turns: emptyPick(c.turns.mode), cts: emptyPick(c.cts.mode) })

export const categoryOf = (c: EffectCondition) => EFFECT_CATEGORIES.find((x) => x.label === c.catLabel)
/** 検索に使う条件か（系統を選んでいるか、累計で効果を選んでいる） */
export const isActive = (c: EffectCondition) => !!categoryOf(c) || (c.catLabel === SUM && c.sumKeys.length > 0)

/** 系統の中の効果（持つ行が多い順） */
export function categoryKeys(index: EffectRow[], catLabel: string | null): string[] {
  const category = EFFECT_CATEGORIES.find((c) => c.label === catLabel)
  if (!category) return []
  const count = new Map<string, number>()
  for (const r of index) for (const [k] of matchCategory(r, category)) count.set(k, (count.get(k) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1]).map(([k]) => k)
}

/** サーヴァント単位の絞り込み（すべての条件に共通） */
export interface ServantFilter {
  rarities: number[]
  classes: string[]
  /** 宝具のカード */
  cards: string[]
  /** 宝具の範囲 */
  ranges: string[]
  ownedOnly: boolean
}
export const emptyServantFilter: ServantFilter = { rarities: [], classes: [], cards: [], ranges: [], ownedOnly: false }

export interface SearchServant {
  id: number
  rarity: number
  collectionNo: number
  /** 一覧でのクラス分け */
  classKey: string
  npCard?: string
  npTarget?: string
}

/** 一覧の 1 行ぶんのスキル・宝具 */
export interface HitRow {
  row: EffectRow
  /** 説明文の行ごとに、探している効果の行か */
  bold: boolean[]
}

export interface SearchHit<T> {
  b: T
  rows: HitRow[]
  /** 累計の条件ごとの合計（index は条件の番号） */
  sums: { index: number; sum: BuffSum }[]
  /** 条件ごとの並べ替えの値 */
  scores: [number, number][]
}

interface Matched {
  rows: { row: EffectRow; hit: EffectRow['e'] }[]
  sum: BuffSum | null
  score: [number, number]
}

/** スターはパーティで共有するので、データ上の対象が「自身」でも、味方を対象にした絞り込みに当てはめる */
const SHARED_KEYS = ['スター獲得', '毎ターンスター獲得']
const targetOk = (targets: EffectTarget[], key: string, target: EffectTarget | '') =>
  !targets.length || (!!target && targets.includes(target)) || (SHARED_KEYS.includes(key) && !target.startsWith('enemy') && targets.some((t) => !t.startsWith('enemy')))

/** 特攻の特性を選んでいれば、ほかの特性の特攻は数えない */
const specialOk = (c: EffectCondition, key: string) => !c.specials.length || !key.startsWith(SPECIAL_BUFF) || c.specials.includes(key)

/** 1 騎ぶんの行が条件を満たすなら、当てはまった行と合計を返す */
export function matchCondition(c: EffectCondition, rows: EffectRow[], subKeys: string[]): Matched | null {
  const summing = c.catLabel === SUM
  const category = categoryOf(c)
  const filterKeys = SUM_FILTER_ROWS.flat()
  const matched: Matched['rows'] = []
  for (const r of rows) {
    if (c.kinds.length && !c.kinds.includes(r.k)) continue
    if (!matchPick(c.cts, r.ct)) continue
    const own = summing
      ? r.e.filter((e) => isSumKey(e[0], c.sumKeys) && specialOk(c, e[0]) && (filterKeys.includes(e[0]) || amountValue(e)))
      : matchCategory(r, c.multiColor && category!.label === MULTI_COLOR.label ? MULTI_COLOR : category!).filter(([k]) => !c.picked.length || c.picked.includes(k))
    const hit = own.filter(([k, t, turn]) => targetOk(c.targets, k, t) && matchPick(c.turns, turn))
    if (hit.length) matched.push({ row: r, hit })
  }
  if (!matched.length) return null
  const own = matched.map((x) => ({ k: x.row.k, e: x.hit }))
  // 累計の絞り込み用の効果（OC・NP など）は数値を専用の画面で入れるので、数値の切り替えに関係なく効かせる
  const bounds = toBounds(c.numeric ? c.amounts : summing ? Object.fromEntries(Object.entries(c.amounts).filter(([k]) => filterKeys.includes(k))) : {})
  const selection = summing
    ? { groups: SUM_ROWS.flatMap((row) => (row && (row[0] === '攻撃力' || row[0] === 'カード') ? [{ keys: row[1], all: !!c.allOf[row[0]] }] : [])), filterRows: SUM_FILTER_ROWS, bounds }
    : { filterRows: [subKeys], bounds }
  if (!matchesSelection(own, summing ? c.sumKeys : c.picked, selection)) return null
  // 区切り線より下は絞り込みだけで、累計には含めない
  const summed = c.sumKeys.filter((k) => !filterKeys.includes(k))
  const sum = summing && summed.length ? sumEffects(own, summed, c.cardMode) : null
  const score: [number, number] = sum
    ? [sum.total.find((t) => t.unit === '%')?.value ?? 0, sum.total.find((t) => t.unit !== '%')?.value ?? 0]
    : summing
      ? [0, 0]
      : largestAmount(matched.flatMap((x) => x.hit))
  return { rows: matched, sum, score }
}

export interface Order {
  by: 'amount' | 'rarity'
  /** 効果量を比べる条件の番号（同じならほかの条件の順に比べる） */
  condition: number
}

export function searchServants<T extends SearchServant>(
  index: EffectRow[],
  basics: T[],
  conditions: EffectCondition[],
  filter: ServantFilter,
  owned: Set<number>,
  order: Order,
): SearchHit<T>[] {
  const active = conditions.map((c, i) => ({ c, i })).filter((x) => isActive(x.c))
  if (!active.length) return []
  const subKeys = new Map(active.map(({ c, i }) => [i, categoryKeys(index, c.catLabel)]))
  const byServant = new Map<number, EffectRow[]>()
  for (const r of index) {
    const list = byServant.get(r.s)
    if (list) list.push(r)
    else byServant.set(r.s, [r])
  }
  const { rarities, classes, cards, ranges, ownedOnly } = filter
  const out: SearchHit<T>[] = []
  for (const b of basics) {
    const rows = byServant.get(b.id)
    if (!rows) continue
    if (rarities.length && !rarities.includes(b.rarity)) continue
    if (classes.length && !classes.includes(b.classKey)) continue
    if (cards.length && !(b.npCard && cards.includes(b.npCard))) continue
    if (ranges.length && !(b.npTarget && ranges.includes(b.npTarget))) continue
    if (ownedOnly && !owned.has(b.id)) continue
    const matched: (Matched & { index: number; summing: boolean })[] = []
    for (const { c, i } of active) {
      const m = matchCondition(c, rows, subKeys.get(i)!)
      if (!m) break
      matched.push({ ...m, index: i, summing: c.catLabel === SUM })
    }
    if (matched.length < active.length) continue
    // 条件ごとに当てはまった行をまとめ、太字にする説明文の行を決める
    const merged = new Map<EffectRow, boolean[]>()
    for (const m of matched) {
      for (const { row, hit } of m.rows) {
        const bold = merged.get(row) ?? []
        row.d.split('\n').forEach((line, j) => {
          const on = !!row.b?.[j]?.some((k) => hit.some((h) => h[0] === k)) && !(m.summing && line.includes('【デメリット】'))
          bold[j] = bold[j] || on
        })
        merged.set(row, bold)
      }
    }
    const scores: [number, number][] = conditions.map(() => [0, 0])
    for (const m of matched) scores[m.index] = m.score
    out.push({
      b,
      rows: [...merged].map(([row, bold]) => ({ row, bold })).sort((x, y) => x.row.k - y.row.k),
      sums: matched.flatMap((m) => (m.sum ? [{ index: m.index, sum: m.sum }] : [])),
      scores,
    })
  }
  const keys = [order.condition, ...conditions.map((_, i) => i).filter((i) => i !== order.condition)].filter((i) => i < conditions.length)
  const byAmount = (x: SearchHit<T>, y: SearchHit<T>) => {
    for (const i of keys) {
      const d = y.scores[i][0] - x.scores[i][0] || y.scores[i][1] - x.scores[i][1]
      if (d) return d
    }
    return 0
  }
  return out.sort((x, y) => (order.by === 'amount' ? byAmount(x, y) : 0) || y.b.rarity - x.b.rarity || y.b.collectionNo - x.b.collectionNo)
}
