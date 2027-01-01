import { useState } from 'react'
import { getEquips } from '../../data/atlas'
import { CePickerModal } from './CePickerModal'
import type { CePreset } from '../../state/store'
import { Face } from '../shared/common'
import { useAsync } from '../shared/hooks'

/**
 * サポートに持たせる概念礼装の指定（完凸・最大レベルとして扱う）。
 * 「おまかせ」（未設定。探索が選ぶ）・「なし」（0）・ポップアップで礼装を選ぶ、の 3 通り。
 */
export function SupportCePicker({
  ceId,
  favorites,
  onChange,
  presets = [],
  presetId,
  onPreset,
}: {
  ceId: number | undefined
  favorites: number[]
  onChange: (id: number | undefined) => void
  /** 概念礼装グループ（おまかせのとき、その中から探索が選ぶ） */
  presets?: CePreset[]
  presetId?: string
  onPreset?: (id: string | undefined) => void
}) {
  const { data } = useAsync(getEquips, [])
  const [open, setOpen] = useState(false)
  const current = ceId ? data?.find((e) => e.id === ceId) : undefined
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
        <button className={`mini ce-chip-btn ${ceId ? 'active' : ''}`} onClick={() => setOpen(true)}>
          {current ? (
            <>
              <Face src={current.face} size={28} />
              {current.name}
            </>
          ) : (
            '礼装を選ぶ…'
          )}
        </button>
        {ceId === undefined && onPreset && (
          <select value={presetId ?? ''} onChange={(e) => onPreset(e.target.value || undefined)} title="おまかせのとき、このグループの礼装の中から探索が選びます">
            <option value="">所持礼装すべてから</option>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                礼装グループ：{p.name}（{p.items.length}）
              </option>
            ))}
          </select>
        )}
      </div>
      {ceId === undefined && <small className="muted">おまかせ：礼装なし → 仮想礼装（ATK・開始時 NP だけ、効果は自由）→ {presetId ? 'グループ' : '所持'}の礼装、の順に探します。</small>}
      {open && (
        <CePickerModal
          current={ceId || undefined}
          favorites={favorites}
          onPick={(id) => {
            onChange(id)
            setOpen(false)
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  )
}
