import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { getEquips, type EquipSummary } from '../../data/atlas'
import { DEFAULT_ADD, type AddDefaults, type CeDefault, type CeEntry } from '../../state/store'
import { buildCe } from '../../engine/parse/ce'
import { isRelevantEffect } from '../../engine/parse/effects'
import { Face } from '../shared/common'
import { useAsync } from '../shared/hooks'
import { useKept } from '../shared/useKept'
import { CeFilterTable } from './ceGroups'
import { groupCes, tagsOf, type Tag } from './ceList'

/** 概念礼装を選ぶポップアップ。選ぶと閉じる（中身は CePickerBody） */
export function CePickerModal({ onClose, ...props }: Parameters<typeof CePickerBody>[0] & { onClose: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="概念礼装を選ぶ" onClick={(ev) => ev.stopPropagation()}>
        <div className="modal-head">
          <strong>概念礼装を選ぶ{props.owned || props.onDefaults ? '' : '（完凸・最大レベルとして計算）'}</strong>
          <button onClick={onClose}>閉じる</button>
        </div>
        <CePickerBody {...props} />
      </div>
    </div>
  )
}

/**
 * 概念礼装の一覧（礼装タブのチップと同じ画像の並び）。お気に入りの礼装は一番上に並べる。
 * 絞り込みは閉じても残す。
 */
export function CePickerBody({
  current,
  favorites,
  onPick,
  owned,
  onPickOwned,
  onNone,
  ownedSvts,
  defaults = DEFAULT_ADD,
  onDefaults,
  onPickVirtual,
  single,
  above,
}: {
  /** 絞り込みのボタンを 1 つだけ選ぶ */
  single?: boolean
  /** 絞り込みの表の上に置くもの */
  above?: ReactNode
  defaults?: AddDefaults
  /** 渡すと、選んだときの凸とレベルの既定を変えられる（渡さなければ完凸・最大レベル扱い） */
  onDefaults?: (d: AddDefaults) => void
  current?: number
  favorites: number[]
  onPick: (id: number) => void
  /** 渡すと「自由に選ぶ／所持礼装から選ぶ」の切り替えが出る */
  owned?: CeEntry[]
  onPickOwned?: (c: CeEntry) => void
  /** 渡すと「礼装なし」のボタンが出る */
  onNone?: () => void
  /** 所持サーヴァント（絆礼装はその持ち主のものを先に並べる） */
  ownedSvts?: Set<number>
  /** 渡すと、実在しない仮想礼装（NP のみ・ATK のみ・NP と ATK・自由）を一番上に出す */
  onPickVirtual?: (kind: 'np' | 'atk' | 'both' | 'free') => void
}) {
  const { data, loading, error } = useAsync(getEquips, [])
  const [q, setQ] = useKept('ce:q', '')
  const [rarities, setRarities] = useKept<number[]>('ce:rarities', [])
  const [usefulOnly, setUsefulOnly] = useKept('ce:useful', true)
  const [keptOwned, setFromOwned] = useKept('ce:owned', false)
  const fromOwned = keptOwned && !!owned
  const [tags, setTags] = useKept<Tag[]>('ce:tags', [])
  const usedRarities = single ? rarities.slice(0, 1) : rarities
  const usedTags = single ? tags.slice(0, 1) : tags
  // 礼装タブと同じく、イベント礼装・絆礼装の枠は閉じておく
  const [opened, setOpened] = useState<Set<string>>(() => new Set())

  const infos = useMemo(
    () =>
      (data ?? [])
        .map((e) => {
          const effects = buildCe(e, true).effects
          return { equip: e, tags: tagsOf(effects), useful: effects.some(isRelevantEffect) }
        })
        .sort((a, b) => a.equip.collectionNo - b.equip.collectionNo),
    [data],
  )

  const groups = useMemo(() => {
    const query = q.trim()
    // 所持礼装から選ぶときは、持っているものを全部出す（周回向けの絞り込みは掛けない）
    const ownedIds = new Set(owned?.map((c) => c.equipId))
    const list = infos
      .filter((c) => (fromOwned ? ownedIds.has(c.equip.id) : !usefulOnly || c.useful || c.equip.id === current || favorites.includes(c.equip.id)))
      .filter((c) => !usedRarities.length || usedRarities.includes(c.equip.rarity))
      .filter((c) => !usedTags.length || usedTags.every((t) => c.tags.has(t)))
      .filter((c) => !query || c.equip.name.includes(query) || String(c.equip.collectionNo) === query)
    return groupCes(list, favorites, ownedSvts ?? new Set())
  }, [infos, q, usedRarities, usedTags, usefulOnly, fromOwned, owned, favorites, current, ownedSvts])

  const toggleOpen = (key: string) =>
    setOpened((s) => {
      const n = new Set(s)
      if (!n.delete(key)) n.add(key)
      return n
    })

  const tile = (e: EquipSummary) => (
    <button key={e.id} className={`svt-tile ${current === e.id ? 'on' : ''}`} title={`No.${e.collectionNo} ${e.name}`} onClick={() => onPick(e.id)}>
      <Face src={e.face} size={52} />
      {favorites.includes(e.id) && <span className="fav-mark">★</span>}
    </button>
  )
  /** 所持礼装は、同じ礼装でも凸・レベルが違えば別に出す */
  const ownedTiles = (e: EquipSummary) =>
    owned
      ?.filter((c) => c.equipId === e.id)
      .map((c) => (
        <button key={c.uid} className="svt-tile on" title={e.name} onClick={() => onPickOwned?.(c)}>
          <Face src={e.face} size={52} />
          <span className="np-badge">
            {c.mlb ? '完凸' : `${c.limit}凸`}
            {c.level ? ` ${c.level}` : ''}
          </span>
        </button>
      ))

  return (
        <div className="svt-grid-wrap">
          {onPickVirtual && (
            <div className="chips ce-virtual">
              <span className="muted">仮想礼装</span>
              {(
                [
                  ['np', 'NPのみ'],
                  ['atk', 'ATKのみ'],
                  ['both', 'NPとATKのみ'],
                  ['free', '自由'],
                ] as const
              ).map(([k, l]) => (
                <button key={k} className="chip" onClick={() => onPickVirtual(k)}>
                  {l}
                </button>
              ))}
            </div>
          )}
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
          {!fromOwned && onDefaults && (
            <div className="row wrap add-defaults">
              <span className="muted">選んだときの状態</span>
              {(
                [
                  ['ceHigh', '★4・★5'],
                  ['ceLow', '★3以下の恒常・フレポ'],
                ] as const
              ).map(([k, l]) => {
                const c: CeDefault = defaults[k]
                const set = (p: Partial<CeDefault>) => onDefaults({ ...defaults, [k]: { ...c, ...p } })
                return (
                  <span key={k} className="row">
                    {l}
                    <select aria-label={`${l}の凸`} value={c.mlb ? '4' : '0'} onChange={(ev) => set({ mlb: ev.target.value === '4' })}>
                      <option value="0">未凸</option>
                      <option value="4">完凸</option>
                    </select>
                    <select aria-label={`${l}のレベル`} value={c.level} onChange={(ev) => set({ level: ev.target.value as CeDefault['level'] })}>
                      <option value="max">レベル最大</option>
                      <option value="min">レベル1</option>
                    </select>
                  </span>
                )
              })}
            </div>
          )}
          {above}
          <CeFilterTable single={single} rarities={usedRarities} onRarities={setRarities} tags={usedTags} onTags={setTags} />
          <div className="row wrap">
            <input placeholder="礼装名または図鑑番号で絞り込み" value={q} onChange={(e) => setQ(e.target.value)} />
            {!fromOwned && (
              <label>
                <input type="checkbox" checked={usefulOnly} onChange={(e) => setUsefulOnly(e.target.checked)} />
                周回向けの効果のみ
              </label>
            )}
          </div>
          {loading && <p className="muted">礼装データを読み込み中…</p>}
          {error && <p className="error">読み込み失敗: {error}</p>}
          {fromOwned && !owned?.length && <p className="muted">所持礼装が登録されていません。</p>}
          {groups.map(({ key, label, list, foldable, sub }) => {
            // 名前で探しているときと、所持礼装から選ぶときは閉じた枠も開く
            const isClosed = foldable && !opened.has(key) && !q.trim() && !fromOwned
            return (
              <div key={key} className={`rarity-group ${key === 'bond' ? 'bond-group' : ''} ${sub ? 'sub-group' : ''} ${key === 'fav' ? 'fav-group' : ''}`}>
                <h3>
                  {foldable ? (
                    <button className="group-toggle" aria-expanded={!isClosed} onClick={() => toggleOpen(key)}>
                      {isClosed ? '▶' : '▼'} {label}
                    </button>
                  ) : (
                    label
                  )}
                </h3>
                {!isClosed && <div className="svt-grid">{list.map((c) => (fromOwned ? ownedTiles(c.equip) : tile(c.equip)))}</div>}
              </div>
            )
          })}
        </div>
  )
}
