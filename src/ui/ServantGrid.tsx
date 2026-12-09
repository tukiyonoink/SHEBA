import { useMemo, useState } from 'react'
import type { BasicServant } from '../data/atlasTypes'
import { CLASS_LABEL, CLASS_ORDER, Face, useBasicServants } from './common'

/** レアリティごとに区切ったアイコン一覧。クリックで登録・解除する */
export function ServantGrid({
  selected,
  onToggle,
}: {
  /** 登録済みのサーヴァント ID と登録数 */
  selected: Map<number, number>
  onToggle: (s: BasicServant, registered: boolean) => void
}) {
  const { data, error, loading } = useBasicServants()
  const [cls, setCls] = useState('')
  const [q, setQ] = useState('')
  const [onlySelected, setOnlySelected] = useState(false)

  const groups = useMemo(() => {
    if (!data) return []
    const query = q.trim()
    const classRank = (c: string) => {
      const i = CLASS_ORDER.indexOf(c)
      return i < 0 ? CLASS_ORDER.length : i
    }
    const filtered = data
      .filter((s) => !cls || s.className === cls || (cls === 'other' && !CLASS_ORDER.slice(0, 7).includes(s.className)))
      .filter((s) => !query || s.name.includes(query) || String(s.collectionNo) === query)
      .filter((s) => !onlySelected || selected.has(s.id))
      .sort((a, b) => classRank(a.className) - classRank(b.className) || a.collectionNo - b.collectionNo)
    const byRarity = new Map<number, BasicServant[]>()
    for (const s of filtered) byRarity.set(s.rarity, [...(byRarity.get(s.rarity) ?? []), s])
    return [...byRarity.entries()].sort((a, b) => b[0] - a[0])
  }, [data, cls, q, onlySelected, selected])

  if (loading) return <p className="muted">サーヴァント一覧を読み込み中…</p>
  if (error) return <p className="error">読み込み失敗: {error}</p>

  return (
    <div className="svt-grid-wrap">
      <div className="class-filter">
        <button className={cls === '' ? 'active' : ''} onClick={() => setCls('')}>
          全て
        </button>
        {CLASS_ORDER.slice(0, 7).map((c) => (
          <button key={c} className={cls === c ? 'active' : ''} onClick={() => setCls(c)}>
            {CLASS_LABEL[c]}
          </button>
        ))}
        <button className={cls === 'other' ? 'active' : ''} onClick={() => setCls('other')}>
          エクストラ
        </button>
      </div>
      <div className="row wrap">
        <input placeholder="名前または図鑑番号で絞り込み" value={q} onChange={(e) => setQ(e.target.value)} />
        <label>
          <input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} />
          登録済みのみ
        </label>
      </div>
      {groups.map(([rarity, list]) => (
        <div key={rarity} className="rarity-group">
          <h3>
            {'★'.repeat(rarity) || '★0'}
            <small className="muted">
              {' '}
              {list.filter((s) => selected.has(s.id)).length} / {list.length}
            </small>
          </h3>
          <div className="svt-grid">
            {list.map((s) => {
              const count = selected.get(s.id) ?? 0
              return (
                <button
                  key={s.id}
                  className={`svt-tile ${count ? 'on' : ''}`}
                  title={`No.${s.collectionNo} ${s.name}（${CLASS_LABEL[s.className] ?? s.className}）`}
                  onClick={() => onToggle(s, count > 0)}
                >
                  <Face src={s.face} size={52} />
                  {count > 1 && <span className="count">×{count}</span>}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      {groups.length === 0 && <p className="muted">該当するサーヴァントがいません。</p>}
    </div>
  )
}
