import { useEffect, useMemo, useState } from 'react'
import { getEquips } from '../data/atlas'
import type { EquipSummary } from '../data/atlas'
import type { CeEntry } from '../store'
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
  owned,
  onPickOwned,
  onNone,
}: {
  current?: number
  favorites: number[]
  onPick: (id: number) => void
  /** 渡すと「自由に選ぶ／所持礼装から選ぶ」の切り替えが出る */
  owned?: CeEntry[]
  onPickOwned?: (c: CeEntry) => void
  /** 渡すと「礼装なし」のボタンが出る */
  onNone?: () => void
  onClose: () => void
}) {
  const { data, loading, error } = useAsync(getEquips, [])
  const [q, setQ] = useState('')
  const [rarities, setRarities] = useState<number[]>([])
  const [usefulOnly, setUsefulOnly] = useState(true)
  const [fromOwned, setFromOwned] = useState(false)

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
          <strong>概念礼装を選ぶ{fromOwned ? '' : '（完凸・最大レベルとして計算）'}</strong>
          <button onClick={onClose}>閉じる</button>
        </div>
        <div className="svt-grid-wrap">
          {(owned || onNone) && (
            <div className="chips">
              {owned && (
                <>
                  <button className={`chip ${fromOwned ? '' : 'on'}`} onClick={() => setFromOwned(false)}>
                    自由に選ぶ
                  </button>
                  <button className={`chip ${fromOwned ? 'on' : ''}`} onClick={() => setFromOwned(true)}>
                    所持礼装から選ぶ
                  </button>
                </>
              )}
              {onNone && (
                <button className="chip" onClick={onNone}>
                  礼装なし
                </button>
              )}
            </div>
          )}
          {fromOwned && (
            <div className="svt-grid">
              {owned?.map((c) => {
                const e = data?.find((x) => x.id === c.equipId)
                return (
                  <button key={c.uid} className="svt-tile on" title={e?.name} onClick={() => onPickOwned?.(c)}>
                    <Face src={e?.face} size={52} />
                    <span className="np-badge">
                      {c.mlb ? '完凸' : `${c.limit}凸`}
                      {c.level ? ` ${c.level}` : ''}
                    </span>
                  </button>
                )
              })}
              {!owned?.length && <p className="muted">所持礼装が登録されていません。</p>}
            </div>
          )}
          {!fromOwned && <div className="row wrap">
            <FilterChips options={[5, 4, 3, 2, 1].map((r) => [r, `★${r}`])} value={rarities} onChange={setRarities} />
            <input placeholder="礼装名または図鑑番号で絞り込み" value={q} onChange={(e) => setQ(e.target.value)} />
            <label>
              <input type="checkbox" checked={usefulOnly} onChange={(e) => setUsefulOnly(e.target.checked)} />
              周回向けの効果のみ
            </label>
          </div>}
          {loading && <p className="muted">礼装データを読み込み中…</p>}
          {error && <p className="error">読み込み失敗: {error}</p>}
          {!fromOwned && favList.length > 0 && (
            <div className="rarity-group fav-group">
              <h3>お気に入り</h3>
              <div className="svt-grid">{favList.map(tile)}</div>
            </div>
          )}
          {!fromOwned && groups.map(([r, list]) => (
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
