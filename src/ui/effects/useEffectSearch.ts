// 検索の状態と結果。検索タブとプレイグラウンドの各レイアウトはこれを共通で使う（置き方だけが違う）。
import { useMemo, useState } from 'react'
import { getEffectIndex } from '../../data/atlas'
import { EFFECT_CATEGORIES, matchCategory } from '../../data/effectIndex'
import {
  categoryKeys,
  clearedCondition,
  emptyServantFilter,
  isActive,
  newCondition,
  searchServants,
  SUM,
  type EffectCondition,
  type Order,
  type ServantFilter,
} from '../../data/effectSearch'
import type { AppState } from '../../state/store'
import { classKey, useAsync, useBasicServants } from '../shared/common'

export const PAGE = 60

/** defaultCat = 新しい条件で初めに選んでおく系統 */
export function useEffectSearch(state: AppState, defaultCat: string | null = null) {
  const index = useAsync(getEffectIndex, [])
  const { data: basics } = useBasicServants()
  const [conditions, setConditions] = useState<EffectCondition[]>(() => [newCondition(1, defaultCat)])
  const [current, setCurrent] = useState(0)
  const [filter, setFilter] = useState<ServantFilter>(emptyServantFilter)
  const [order, setOrder] = useState<Order>({ by: 'amount', condition: 0 })
  const [limit, setLimit] = useState(PAGE)

  const owned = useMemo(() => new Set(state.owned.map((e) => e.svtId)), [state.owned])
  const servants = useMemo(() => (basics ?? []).map((b) => ({ ...b, classKey: classKey(b.className) })), [basics])
  const results = useMemo(
    () => searchServants(index.data ?? [], servants, conditions, filter, owned, order),
    [index.data, servants, conditions, filter, owned, order],
  )
  // 持つサーヴァントがいない系統は押せない（宝具だけの系統はアイコンが無いので、アイコンの有無では決めない）
  const present = useMemo(() => new Set(EFFECT_CATEGORIES.filter((c) => (index.data ?? []).some((r) => matchCategory(r, c).length)).map((c) => c.label)), [index.data])
  const keysByCategory = useMemo(() => new Map(EFFECT_CATEGORIES.map((c) => [c.label, categoryKeys(index.data ?? [], c.label)])), [index.data])

  /** i 番目の条件を変える */
  const patch = (i: number, p: Partial<EffectCondition>) => {
    setLimit(PAGE)
    setConditions((cs) => cs.map((c, j) => (j === i ? { ...c, ...p } : c)))
  }
  const choose = (i: number, label: string) => {
    const cur = conditions[i]
    patch(i, { catLabel: cur.catLabel === label ? null : label, picked: [], multiColor: false })
  }
  const add = (from?: number) => {
    const id = Math.max(...conditions.map((c) => c.id)) + 1
    setConditions((cs) => [...cs, from === undefined ? newCondition(id, defaultCat) : { ...cs[from], id }])
    setCurrent(conditions.length)
    setLimit(PAGE)
  }
  const remove = (i: number) => {
    setConditions((cs) => (cs.length > 1 ? cs.filter((_, j) => j !== i) : [newCondition(cs[0].id, defaultCat)]))
    setCurrent((c) => Math.max(0, c > i || c >= conditions.length - 1 ? c - 1 : c))
    setOrder((o) => ({ ...o, condition: 0 }))
    setLimit(PAGE)
  }
  const patchFilter = (p: Partial<ServantFilter>) => {
    setLimit(PAGE)
    setFilter((f) => ({ ...f, ...p }))
  }
  /** i 番目の条件の絞り込みと、サーヴァントの絞り込みを初めに戻す */
  const clear = (i: number) => {
    setConditions((cs) => cs.map((c, j) => (j === i ? clearedCondition(c) : c)))
    setFilter(emptyServantFilter)
    setLimit(PAGE)
  }

  return {
    loading: index.loading,
    error: index.error,
    ready: !!index.data,
    conditions,
    current: Math.min(current, conditions.length - 1),
    setCurrent,
    patch,
    choose,
    add,
    remove,
    filter,
    patchFilter,
    clear,
    order,
    setOrder,
    limit,
    more: () => setLimit((n) => n + PAGE),
    present,
    subKeys: (c: EffectCondition) => (c.catLabel ? (keysByCategory.get(c.catLabel) ?? []) : []),
    owned,
    results,
    active: conditions.some(isActive),
    /** 累計を選んでいるのに、足し合わせる効果が無い条件がある */
    sumEmpty: conditions.some((c) => c.catLabel === SUM && !c.sumKeys.length),
  }
}

export type EffectSearch = ReturnType<typeof useEffectSearch>
