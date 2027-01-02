// 検索タブの状態と結果
import { useEffect, useMemo, useState } from 'react'
import { getEffectIndex } from '../../data/atlas'
import { EFFECT_CATEGORIES, matchCategory, SPECIAL_BUFF } from '../../data/effectIndex'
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
  filter: ServantFilter
  order: Order
}
const newSearch = (id: number): SearchState => ({ id, conditions: [newCondition(1, SUM)], filter: emptyServantFilter, order: { by: 'amount', condition: 0 } })

/** 解除するまで残すので、タブの中身は保存する（形を変えたらキーを上げる） */
const TABS_KEY = 'sheba:effects:tabs:v1'
function loadTabs(): { list: SearchState[]; idx: number } {
  try {
    const raw = JSON.parse(localStorage.getItem(TABS_KEY) ?? 'null') as ReturnType<typeof loadTabs> | null
    if (raw?.list.length) return { list: raw.list, idx: Math.min(Math.max(0, raw.idx), raw.list.length - 1) }
  } catch {
    /* 壊れていたら初期値 */
  }
  return { list: [newSearch(1)], idx: 0 }
}

/** 新しいタブ・条件は、初めに累計を選んでおく */
export function useEffectSearch(state: AppState) {
  const index = useAsync(getEffectIndex, [])
  const { data: basics } = useBasicServants()
  const [tabs, setTabs] = useState(loadTabs)
  useEffect(() => localStorage.setItem(TABS_KEY, JSON.stringify(tabs)), [tabs])
  const [limit, setLimit] = useState(PAGE)
  const tab = tabs.list[tabs.idx]
  const { conditions, filter, order } = tab
  /** 開いているタブを変える */
  const setTab = (fn: (t: SearchState) => SearchState) => setTabs((s) => ({ ...s, list: s.list.map((t, j) => (j === s.idx ? fn(t) : t)) }))
  const setConditions = (fn: (cs: EffectCondition[]) => EffectCondition[]) => setTab((t) => ({ ...t, conditions: fn(t.conditions) }))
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
      const added = from === undefined ? newSearch(id) : { ...s.list[from], id }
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
  const choose = (i: number, label: string) => patch(i, { catLabel: label, picked: [], multiColor: false })
  const add = () => {
    const id = Math.max(...conditions.map((c) => c.id)) + 1
    setConditions((cs) => [...cs, newCondition(id, SUM)])
    setLimit(PAGE)
  }
  /** 2 つ目からの条件を消す */
  const remove = (i: number) => {
    setTab((t) => ({ ...t, conditions: t.conditions.filter((_, j) => j !== i), order: { ...t.order, condition: 0 } }))
    setLimit(PAGE)
  }
  const patchFilter = (p: Partial<ServantFilter>) => {
    setLimit(PAGE)
    setTab((t) => ({ ...t, filter: { ...t.filter, ...p } }))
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
    patch,
    choose,
    add,
    remove,
    filter,
    patchFilter,
    order,
    setOrder,
    limit,
    more: () => setLimit((n) => n + PAGE),
    present,
    subKeys: (c: EffectCondition) => (c.catLabel ? (keysByCategory.get(c.catLabel) ?? []) : []),
    owned,
    results,
    /** 特攻付与の特性の選択肢（持つ行が多い順） */
    specials: (keysByCategory.get('特攻') ?? []).filter((k) => k.startsWith(SPECIAL_BUFF)),
    active: conditions.some(isActive),
    /** 累計を選んでいるのに、足し合わせる効果が無い条件がある */
    sumEmpty: conditions.some((c) => c.catLabel === SUM && !c.sumKeys.length),
  }
}

export type EffectSearch = ReturnType<typeof useEffectSearch>
