// 礼装の顔アイコンの一覧と、タップしたときの入力欄（凸・レベル・枚数）。所持礼装と概念礼装グループで共通。
import type { EquipSummary } from '../../data/atlas'
import { ceAtk, ceLevelCaps } from '../../engine/parse/ce'
import { ceLevel, newDefaultCe, normalizeCes, withLevel, withLimit } from '../../state/ceEntries'
import type { AppState, CeEntry } from '../../state/store'
import { Face, NumberInput } from '../shared/common'
import { LimitStars } from '../shared/LimitStars'

/** 礼装 1 種類を 1 アイコンにして並べる（お気に入り、レアリティ、図鑑番号の順） */
export function CeTiles({
  items,
  equips,
  favorites,
  unowned,
  onOpen,
}: {
  items: CeEntry[]
  equips: Map<number, EquipSummary>
  favorites: number[]
  /** この中に無い礼装には「所持外」を出す */
  unowned?: Set<number>
  onOpen: (equipId: number) => void
}) {
  const ids = [...new Set(items.map((c) => c.equipId))].sort((a, b) => {
    const x = equips.get(a)
    const y = equips.get(b)
    return Number(favorites.includes(b)) - Number(favorites.includes(a)) || (y?.rarity ?? 0) - (x?.rarity ?? 0) || (y?.collectionNo ?? 0) - (x?.collectionNo ?? 0)
  })
  return (
    <div className="svt-grid">
      {ids.map((id) => {
        const e = equips.get(id)
        const rows = items.filter((c) => c.equipId === id)
        const count = rows.reduce((s, c) => s + c.count, 0)
        return (
          <button key={id} className="svt-tile on picker-tile" title={e?.name ?? String(id)} onClick={() => onOpen(id)}>
            <Face src={e?.face} size={52} />
            {favorites.includes(id) && <span className="fav-mark">★</span>}
            {rows.some((c) => c.mlb) && <span className="np-badge">完凸</span>}
            {count > 1 && <span className="count">×{count}</span>}
            {unowned && !unowned.has(id) && <span className="member-mark">所持外</span>}
          </button>
        )
      })}
    </div>
  )
}

/** 1 種類の礼装の入力欄。凸・レベルの違うものは行を分ける */
export function CeRows({
  equipId,
  items,
  equips,
  addDefaults,
  setItems,
  removeLabel,
  merge,
}: {
  equipId: number
  items: CeEntry[]
  equips: Map<number, EquipSummary>
  addDefaults: AppState['addDefaults']
  setItems: (fn: (l: CeEntry[]) => CeEntry[]) => void
  removeLabel: string
  /** 凸・レベルが同じになった行を 1 つにまとめる */
  merge?: boolean
}) {
  const e = equips.get(equipId)
  const tidy = () => merge && setItems((l) => normalizeCes(l, equips))
  const patch = (uid: string, fn: (c: CeEntry) => CeEntry, now = false) =>
    setItems((l) => {
      const n = l.map((x) => (x.uid === uid ? fn(x) : x))
      return now && merge ? normalizeCes(n, equips) : n
    })
  return (
    <div className="svt-list">
      {items
        .filter((c) => c.equipId === equipId)
        .map((c) => (
          // レベルの入力中にまとめると行が消えてしまうので、入力欄から離れたときにまとめる
          <div key={c.uid} className="svt-row" onBlur={tidy}>
            <div className="svt-name">
              <Face src={e?.face} />
              <div>
                <div>{e?.name ?? c.equipId}</div>
                {e && <small className="muted">★{e.rarity}</small>}
              </div>
            </div>
            <div className="svt-fields">
              {e && ceLevelCaps(e) && <LimitStars value={c.limit} onChange={(n) => patch(c.uid, (x) => withLimit(x, e, n), true)} />}
              {e && (
                <span className="field" title="礼装のレベル（ATK に影響します。効果量は限凸かどうかだけで決まります）">
                  Lv
                  {/* いまの凸数の上限を超えるレベルなら、必要な凸数まで上げる */}
                  <NumberInput value={ceLevel(c, e)} min={1} max={e.lvMax ?? 100} width={56} onChange={(v) => patch(c.uid, (x) => withLevel(x, e, v))} />
                  {e.lvMax && ceLevel(c, e) !== e.lvMax && (
                    <button className="mini" onClick={() => patch(c.uid, (x) => withLevel(x, e, e.lvMax!), true)}>
                      最大
                    </button>
                  )}
                  <small className="muted">ATK {ceAtk(e, c.mlb, c.level)}</small>
                </span>
              )}
              <label>
                枚数
                <NumberInput value={c.count} min={1} max={99} width={48} onChange={(v) => patch(c.uid, (x) => ({ ...x, count: v }))} />
              </label>
              <button
                title="凸・レベルの違う 1 枚を追加します（既定の凸・レベルで追加するので、直してください）"
                onClick={() => e && setItems((l) => (merge ? normalizeCes([...l, newDefaultCe(e, addDefaults)], equips) : [...l, newDefaultCe(e, addDefaults)]))}
              >
                ＋1 枚
              </button>
              <button className="danger" onClick={() => setItems((l) => l.filter((x) => x.uid !== c.uid))}>
                {removeLabel}
              </button>
            </div>
          </div>
        ))}
    </div>
  )
}
