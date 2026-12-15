import { useMemo, useState } from 'react'
import { getEquips } from '../data/atlas'
import { Face, useAsync } from './common'

/**
 * サポートに持たせる概念礼装の指定（完凸・最大レベルとして扱う）。
 * 「探索におまかせ」（未設定）・「なし」（0）・名前で検索して選ぶ、の 3 通り。
 */
export function SupportCePicker({ ceId, onChange }: { ceId: number | undefined; onChange: (id: number | undefined) => void }) {
  const { data } = useAsync(getEquips, [])
  const [q, setQ] = useState('')
  const byId = useMemo(() => new Map((data ?? []).map((e) => [e.id, e])), [data])
  const current = ceId ? byId.get(ceId) : undefined
  const hits = useMemo(() => {
    const t = q.trim()
    if (!t || !data) return []
    return data
      .filter((e) => e.name.includes(t) || String(e.collectionNo) === t)
      .sort((a, b) => b.rarity - a.rarity || a.collectionNo - b.collectionNo)
      .slice(0, 24)
  }, [q, data])
  return (
    <div className="support-ce">
      <div className="row wrap">
        <strong>概念礼装</strong>
        <button className={`mini ${ceId === undefined ? 'active' : ''}`} title="探索が、所持礼装の中から最適なものを選びます" onClick={() => onChange(undefined)}>
          おまかせ
        </button>
        <button className={`mini ${ceId === 0 ? 'active' : ''}`} onClick={() => onChange(0)}>
          なし
        </button>
        {current && (
          <span className="field">
            <Face src={current.face} size={28} />
            {current.name}
          </span>
        )}
      </div>
      <input placeholder="礼装の名前または図鑑番号で検索（完凸 Lv最大で計算します）" value={q} onChange={(e) => setQ(e.target.value)} />
      {hits.length > 0 && (
        <div className="svt-grid">
          {hits.map((e) => (
            <button
              key={e.id}
              className={`svt-tile ${ceId === e.id ? 'selected' : ''}`}
              title={e.name}
              onClick={() => {
                onChange(e.id)
                setQ('')
              }}
            >
              <Face src={e.face} size={52} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
