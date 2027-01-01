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

/** タブ 1 つぶんの検索（条件・サーヴァントの絞り込み・並び順） */
interface SearchState {
  id: number
  conditions: EffectCondition[]
  /** 案A・C で開いている条件 */
  current: number
  filter: ServantFilter
  order: Order
}
const newSearch = (id: number, defaultCat: string | null): SearchState => ({ id, conditions: [newCondition(1, defaultCat)], current: 0, filter: emptyServantFilter, order: { by: 'amount', condition: 0 } })

/** defaultCat = 新しい条件で初めに選んでおく系統 */
export function useEffectSearch(state: AppState, defaultCat: string | null = null) {
  const index = useAsync(getEffectIndex, [])
  const { data: basics } = useBasicServants()
  const [tabs, setTabs] = useState(() => ({ list: [newSearch(1, defaultCat)], idx: 0 }))
  const [limit, setLimit] = useState(PAGE)
  const tab = tabs.list[tabs.idx]
  const { conditions, filter, order, current } = tab
  /** 開いているタブを変える */
  const setTab = (fn: (t: SearchState) => SearchState) => setTabs((s) => ({ ...s, list: s.list.map((t, j) => (j === s.idx ? fn(t) : t)) }))
  const setConditions = (fn: (cs: EffectCondition[]) => EffectCondition[]) => setTab((t) => ({ ...t, conditions: fn(t.conditions) }))
  const setCurrent = (fn: number | ((c: number) => number)) => setTab((t) => ({ ...t, current: typeof fn === 'number' ? fn : fn(t.current) }))
  const setOrder = (next: Order) => setTab((t) => ({ ...t, order: next }))

  const selectTab = (idx: number) => {
    setLimit(PAGE)
    setTabs((s) => ({ ...s, idx }))
  }
  /** タブを足す。from があればそのタブを複製する */
  const addTab = (from?: number) => {
    setLimit(PAGE)
    setTabs((s) => {
      const id = Math.max(...s.list.map((t) => t.id)) + 1
      const added = from === undefined ? newSearch(id, defaultCat) : { ...s.list[from], id }
      return { list: [...s.list, added], idx: s.list.length }
    })
  }
  const removeTab = (i: number) => {
    setLimit(PAGE)
    setTabs((s) => {
      const list = s.list.filter((_, j) => j !== i)
      return { list, idx: Math.min(list.length - 1, s.idx > i ? s.idx - 1 : s.idx) }
    })
  }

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
    setTab((t) => ({ ...t, order: { ...t.order, condition: 0 } }))
    setLimit(PAGE)
  }
  const patchFilter = (p: Partial<ServantFilter>) => {
    setLimit(PAGE)
    setTab((t) => ({ ...t, filter: { ...t.filter, ...p } }))
  }
  /** i 番目の条件の絞り込みと、サーヴァントの絞り込みを初めに戻す */
  const clear = (i: number) => {
    setTab((t) => ({ ...t, conditions: t.conditions.map((c, j) => (j === i ? clearedCondition(c) : c)), filter: emptyServantFilter }))
    setLimit(PAGE)
  }
  /** すべての条件の絞り込みと、サーヴァントの絞り込みを初めに戻す */
  const clearAll = () => {
    setTab((t) => ({ ...t, conditions: t.conditions.map(clearedCondition), filter: emptyServantFilter }))
    setLimit(PAGE)
  }

  return {
    tabs: tabs.list,
    tab: tabs.idx,
    selectTab,
    addTab,
    removeTab,
    clearAll,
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
