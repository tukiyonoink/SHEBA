import { useState } from 'react'
import { getEquips } from '../data/atlas'
import { CePickerModal } from './CePickerModal'
import { Face, useAsync } from './common'

/**
 * サポートに持たせる概念礼装の指定（完凸・最大レベルとして扱う）。
 * 「おまかせ」（未設定。探索が選ぶ）・「なし」（0）・ポップアップで礼装を選ぶ、の 3 通り。
 */
export function SupportCePicker({
  ceId,
  favorites,
  onChange,
}: {
  ceId: number | undefined
  favorites: number[]
  onChange: (id: number | undefined) => void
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
      </div>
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
