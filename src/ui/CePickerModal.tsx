import { useEffect, useMemo, useState } from 'react'
import { getEquips } from '../data/atlas'
import type { EquipSummary } from '../data/atlas'
import { buildCe, isRelevantEffect } from '../engine/parse'
import { Face, useAsync } from './common'
import { FilterChips } from './ServantGrid'

/**
 * 概念礼装を選ぶポップアップ（礼装タブのチップと同じ画像の並び）。
 * お気に入りの礼装は一番上に並べる。選ぶと閉じる。
 */
export function CePickerModal({
  current,
  favorites,
  onPick,
  onClose,
}: {
  current?: number
  favorites: number[]
  onPick: (id: number) => void
  onClose: () => void
}) {
  const { data, loading, error } = useAsync(getEquips, [])
  const [q, setQ] = useState('')
  const [rarities, setRarities] = useState<number[]>([])
  const [usefulOnly, setUsefulOnly] = useState(true)

  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])

  const useful = useMemo(() => {
    const m = new Map<number, boolean>()
    for (const e of data ?? []) m.set(e.id, buildCe(e, true).effects.some(isRelevantEffect))
    return m
  }, [data])

  const { favList, groups } = useMemo(() => {
    const query = q.trim()
    const list = (data ?? [])
      .filter((e) => !usefulOnly || useful.get(e.id) || e.id === current || favorites.includes(e.id))
      .filter((e) => !rarities.length || rarities.includes(e.rarity))
      .filter((e) => !query || e.name.includes(query) || String(e.collectionNo) === query)
      .sort((a, b) => a.collectionNo - b.collectionNo)
    const byR = new Map<number, EquipSummary[]>()
    for (const e of list) {
      if (e.bond || favorites.includes(e.id)) continue
      byR.set(e.rarity, [...(byR.get(e.rarity) ?? []), e])
    }
    return {
      favList: list.filter((e) => favorites.includes(e.id)),
      groups: [...byR.entries()].sort((a, b) => b[0] - a[0]),
    }
  }, [data, q, rarities, usefulOnly, useful, favorites, current])

  const tile = (e: EquipSummary) => (
    <button key={e.id} className={`svt-tile ${current === e.id ? 'on' : ''}`} title={`No.${e.collectionNo} ${e.name}`} onClick={() => onPick(e.id)}>
      <Face src={e.face} size={52} />
      {favorites.includes(e.id) && <span className="fav-mark">★</span>}
    </button>
  )

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="概念礼装を選ぶ" onClick={(ev) => ev.stopPropagation()}>
        <div className="modal-head">
          <strong>概念礼装を選ぶ（完凸・最大レベルとして計算）</strong>
          <button onClick={onClose}>閉じる</button>
        </div>
        <div className="svt-grid-wrap">
          <div className="row wrap">
            <FilterChips options={[5, 4, 3, 2, 1].map((r) => [r, `★${r}`])} value={rarities} onChange={setRarities} />
            <input placeholder="礼装名または図鑑番号で絞り込み" value={q} onChange={(e) => setQ(e.target.value)} />
            <label>
              <input type="checkbox" checked={usefulOnly} onChange={(e) => setUsefulOnly(e.target.checked)} />
              周回向けの効果のみ
            </label>
          </div>
          {loading && <p className="muted">礼装データを読み込み中…</p>}
          {error && <p className="error">読み込み失敗: {error}</p>}
          {favList.length > 0 && (
            <div className="rarity-group fav-group">
              <h3>お気に入り</h3>
              <div className="svt-grid">{favList.map(tile)}</div>
            </div>
          )}
          {groups.map(([r, list]) => (
            <div key={r} className="rarity-group">
              <h3>{'★'.repeat(r)}</h3>
              <div className="svt-grid">{list.map(tile)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
