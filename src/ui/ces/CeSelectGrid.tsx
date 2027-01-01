// 礼装を選ぶ一覧（タップで登録・解除）。所持礼装の登録と、概念礼装グループの追加で使う。
import { useMemo, useState } from 'react'
import type { EquipSummary } from '../../data/atlas'
import { buildCe } from '../../engine/parse/ce'
import { isRelevantEffect } from '../../engine/parse/effects'
import { favoritesOf, toggleFavorite, type AppState } from '../../state/store'
import { Face } from '../shared/common'
import { ClearButton } from '../servants/ServantGrid'
import { CeFilterTable } from './ceGroups'
import { groupCes, tagsOf, type CeInfo, type Tag } from './ceList'

export function CeSelectGrid({
  equips,
  state,
  update,
  selected: registered,
  onToggle,
  onClear,
  owned,
}: {
  equips: EquipSummary[]
  state: AppState
  update: (fn: (s: AppState) => AppState) => void
  /** 登録済みの礼装 ID */
  selected: Set<number>
  onToggle: (id: number) => void
  onClear: (ids: number[]) => void
  /** 渡すと「所持礼装だけ表示」の切り替えが出る */
  owned?: Set<number>
}) {
  const [q, setQ] = useState('')
  const [usefulOnly, setUsefulOnly] = useState(true)
  const [onlySelected, setOnlySelected] = useState(false)
  const [onlyOwned, setOnlyOwned] = useState(false)
  const [favEdit, setFavEdit] = useState(false)
  const favIds = favoritesOf(state, 'ces')
  const [rarities, setRarities] = useState<number[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  // 絆礼装・イベント礼装の枠は数が多いので最初は閉じておき、開いたものだけ覚える
  const [opened, setOpened] = useState<Set<string>>(() => new Set())

  const infos = useMemo(
    () =>
      equips.map((e): CeInfo => {
        const spec = buildCe(e, true)
        return { equip: e, tags: tagsOf(spec.effects), useful: spec.effects.some(isRelevantEffect) }
      }),
    [equips],
  )
  const ownedSvts = useMemo(() => new Set(state.owned.map((e) => e.svtId)), [state.owned])

  const groups = useMemo(() => {
    const query = q.trim()
    const list = infos
      .filter((c) => !usefulOnly || c.useful || registered.has(c.equip.id))
      .filter((c) => !onlySelected || registered.has(c.equip.id))
      .filter((c) => !onlyOwned || owned?.has(c.equip.id))
      .filter((c) => !rarities.length || rarities.includes(c.equip.rarity))
      .filter((c) => !tags.length || tags.every((t) => c.tags.has(t)))
      .filter((c) => !query || c.equip.name.includes(query) || String(c.equip.collectionNo) === query)
      .sort((a, b) => a.equip.collectionNo - b.equip.collectionNo)
    return groupCes(list, favIds, ownedSvts)
  }, [infos, q, usefulOnly, onlySelected, onlyOwned, owned, rarities, tags, registered, ownedSvts, favIds])

  const toggleOpen = (key: string) =>
    setOpened((s) => {
      const n = new Set(s)
      if (!n.delete(key)) n.add(key)
      return n
    })

  return (
    <div className="svt-grid-wrap">
      <CeFilterTable rarities={rarities} onRarities={setRarities} tags={tags} onTags={setTags} />
      <div className="row wrap">
        <input placeholder="礼装名または図鑑番号で絞り込み" value={q} onChange={(e) => setQ(e.target.value)} />
        <label>
          <input type="checkbox" checked={usefulOnly} onChange={(e) => setUsefulOnly(e.target.checked)} />
          周回向けの効果のみ
        </label>
        <label>
          <input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} />
          登録済みのみ
        </label>
        {owned && (
          <label>
            <input type="checkbox" checked={onlyOwned} onChange={(e) => setOnlyOwned(e.target.checked)} />
            所持礼装だけ表示
          </label>
        )}
        <label title="オンのあいだ、アイコンをタップすると登録ではなくお気に入り（★）の付け外しになります">
          <input type="checkbox" checked={favEdit} onChange={(e) => setFavEdit(e.target.checked)} />
          お気に入りを編集（★）
        </label>
      </div>
      {groups.map(({ key, label, list, foldable, sub }) => {
        // 名前で探しているときは閉じた枠も開く
        const isClosed = foldable && !opened.has(key) && !q.trim()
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
              <small className="muted">
                {' '}
                {list.filter((c) => registered.has(c.equip.id)).length} / {list.length}
              </small>
              {key !== 'fav' && <ClearButton ids={list.filter((c) => registered.has(c.equip.id)).map((c) => c.equip.id)} label={label} onClear={onClear} />}
            </h3>
            {!isClosed && (
              <div className="svt-grid">
                {list.map((c) => (
                  <button
                    key={c.equip.id}
                    className={`svt-tile ${registered.has(c.equip.id) ? 'on' : ''}`}
                    title={`No.${c.equip.collectionNo} ${c.equip.name}`}
                    onClick={() => (favEdit ? update((s) => toggleFavorite(s, 'ces', c.equip.id)) : onToggle(c.equip.id))}
                  >
                    <Face src={c.equip.face} size={52} />
                    {favIds.includes(c.equip.id) && <span className="fav-mark">★</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        )
      })}
      {groups.length === 0 && <p className="muted">該当する礼装がありません。</p>}
    </div>
  )
}
