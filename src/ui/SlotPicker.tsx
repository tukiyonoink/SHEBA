// クエスト計算の編成で使う、サーヴァントを選ぶポップアップ。並びは所持サーヴァントの一覧と同じ（レアリティごと。★4・★5 はクラスごとに行を分ける）。
import { useEffect, useState } from 'react'
import type { BasicServant } from '../data/atlasTypes'
import { DEFAULT_ADD } from '../store'
import type { AddDefaults, ServantEntry } from '../store'
import { ClassIcon, FilterChips } from './ServantGrid'
import { CLASS_LABEL, CLASS_ORDER, Face, useBasicServants } from './common'

export type PickSource = 'free' | 'owned' | 'supports'
const SOURCES: [PickSource, string][] = [
  ['free', '自由に選ぶ'],
  ['owned', '所持サーヴァントから選ぶ'],
  ['supports', 'サポート候補から選ぶ'],
]

const classKey = (s: BasicServant) => (CLASS_ORDER.includes(s.className) ? s.className : 'other')

export function SlotPicker({
  owned,
  supports,
  onPick,
  onClose,
  defaults = DEFAULT_ADD,
  onDefaults,
}: {
  defaults?: AddDefaults
  /** 渡すと、選んだときの宝具レベルの既定を変えられる */
  onDefaults?: (d: AddDefaults) => void
  owned: ServantEntry[]
  supports: ServantEntry[]
  /** entry は登録から選んだときだけ */
  onPick: (b: BasicServant, source: PickSource, entry?: ServantEntry) => void
  onClose: () => void
}) {
  const { data, loading, error } = useBasicServants()
  const [source, setSource] = useState<PickSource>('free')
  const [rarities, setRarities] = useState<number[]>([])
  const [classes, setClasses] = useState<string[]>([])
  const [q, setQ] = useState('')
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])

  const byId = new Map((data ?? []).map((b) => [b.id, b]))
  const all: { key: string; b: BasicServant; entry?: ServantEntry }[] =
    source === 'free'
      ? (data ?? []).map((b) => ({ key: String(b.id), b }))
      : (source === 'owned' ? owned : supports).flatMap((entry) => {
          const b = byId.get(entry.svtId)
          return b ? [{ key: entry.uid, b, entry }] : []
        })
  const query = q.trim()
  const list = all
    .filter(({ b }) => !rarities.length || rarities.includes(b.rarity))
    .filter(({ b }) => !classes.length || classes.includes(classKey(b)))
    .filter(({ b }) => !query || b.name.includes(query) || String(b.collectionNo) === query)
    .sort((x, y) => x.b.collectionNo - y.b.collectionNo)
  const groups = [...new Set(list.map((x) => x.b.rarity))].sort((a, b) => b - a).map((r) => [r, list.filter((x) => x.b.rarity === r)] as const)

  const tile = ({ key, b, entry }: (typeof all)[number]) => (
    <button key={key} className="svt-tile on picker-tile" title={`No.${b.collectionNo} ${b.name}（${CLASS_LABEL[b.className] ?? b.className}）`} onClick={() => onPick(b, source, entry)}>
      <Face src={b.face} size={52} />
      {entry && <span className="np-badge">宝{entry.npLevel}</span>}
    </button>
  )

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="サーヴァントを選ぶ" onClick={(ev) => ev.stopPropagation()}>
        <div className="modal-head">
          <strong>サーヴァントを選ぶ</strong>
          <button onClick={onClose}>閉じる</button>
        </div>
        <div className="svt-grid-wrap">
          <div className="chips">
            {SOURCES.map(([k, l]) => (
              <button key={k} className={`chip ${source === k ? 'on' : ''}`} onClick={() => setSource(k)}>
                {l}
              </button>
            ))}
          </div>
          {source === 'free' && onDefaults && (
            <div className="row wrap add-defaults">
              <span className="muted">選んだときの宝具レベル</span>
              {(
                [
                  ['np5', '★5'],
                  ['np4', '★4'],
                  ['npJunrei', '巡霊の祝祭'],
                  ['npLow', '★3以下の恒常・フレポ'],
                ] as const
              ).map(([k, l]) => (
                <label key={k}>
                  {l}
                  <select value={defaults[k]} onChange={(ev) => onDefaults({ ...defaults, [k]: Number(ev.target.value) })}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}
          <div className="row wrap">
            <FilterChips options={[5, 4, 3, 2, 1, 0].map((r) => [r, `★${r}`])} value={rarities} onChange={setRarities} />
          </div>
          <div className="picker-classes">
            <FilterChips options={CLASS_ORDER.map((c) => [c, <ClassIcon className={c} />])} value={classes} onChange={setClasses} />
          </div>
          <div className="row wrap">
            <input placeholder="名前または図鑑番号で絞り込み" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {loading && <p className="muted">読み込み中…</p>}
          {error && <p className="error">読み込み失敗: {error}</p>}
          {groups.map(([r, items]) => (
            <div key={r} className="rarity-group">
              <h3>{r > 0 ? '★'.repeat(r) : '★0'}</h3>
              {r >= 4 ? (
                <div className="class-rows">
                  {[...CLASS_ORDER, 'other']
                    .map((c) => [c, items.filter((x) => classKey(x.b) === c)] as const)
                    .filter(([, l]) => l.length)
                    .map(([c, l]) => (
                      <div key={c} className="class-row">
                        <div className="svt-grid">
                          <div className="class-cell">
                            <ClassIcon className={c} size={28} />
                          </div>
                          {l.map(tile)}
                        </div>
                      </div>
                    ))}
                </div>
              ) : (
                <div className="svt-grid">{items.map(tile)}</div>
              )}
            </div>
          ))}
          {!loading && !groups.length && <p className="muted">該当するサーヴァントがいません。</p>}
        </div>
      </div>
    </div>
  )
}
