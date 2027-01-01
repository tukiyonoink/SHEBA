import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { getBasicServants } from '../../data/atlas'
import type { BasicServant } from '../../data/atlasTypes'
import { FilterChips } from './ServantGrid'
import { NpFilters } from './NpFilters'
import { NO_NP_FILTER, matchesNp } from './npFilter'
import { Face } from '../shared/common'
import { useAsync } from '../shared/hooks'
import { CLASS_LABEL, CLASS_ORDER, classKey } from '../shared/constants'

/** サーヴァントを 1 騎選ぶポップアップ（★・クラス・名前で絞り込み） */
export function ServantPicker({ onPick, onClose }: { onPick: (b: BasicServant) => void; onClose: () => void }) {
  const { data, loading } = useAsync(getBasicServants, [])
  const [q, setQ] = useState('')
  const [rarities, setRarities] = useState<number[]>([])
  const [classes, setClasses] = useState<string[]>([])
  const [np, setNp] = useState(NO_NP_FILTER)
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  const list = useMemo(() => {
    const query = q.trim()
    return (data ?? [])
      .filter((b) => !rarities.length || rarities.includes(b.rarity))
      .filter((b) => !classes.length || classes.includes(classKey(b.className)))
      .filter((b) => matchesNp(b, np))
      .filter((b) => !query || b.name.includes(query) || String(b.collectionNo) === query)
      .sort((a, b) => a.collectionNo - b.collectionNo)
      .slice(0, 300)
  }, [data, q, rarities, classes, np])
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="サーヴァントを選ぶ" onClick={(ev) => ev.stopPropagation()}>
        <div className="modal-head">
          <strong>サーヴァントを選ぶ</strong>
          <button onClick={onClose}>閉じる</button>
        </div>
        <div className="svt-grid-wrap">
          <div className="row wrap">
            <FilterChips options={[5, 4, 3, 2, 1, 0].map((r) => [r, `★${r}`])} value={rarities} onChange={setRarities} />
            <input autoFocus placeholder="名前または図鑑番号で絞り込み" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="row wrap">
            <FilterChips
              options={CLASS_ORDER.map((c): [string, ReactNode] => [c, CLASS_LABEL[c] ?? c])}
              value={classes}
              onChange={setClasses}
            />
          </div>
          <NpFilters value={np} onChange={setNp} />
          {loading && <p className="muted">読み込み中…</p>}
          <div className="svt-grid">
            {list.map((b) => (
              <button key={b.id} className="svt-tile" title={`No.${b.collectionNo} ${b.name}`} onClick={() => onPick(b)}>
                <Face src={b.face} size={52} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
