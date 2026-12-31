import type { MysticCodeSummary } from '../../data/slim'
import { McSkills } from '../master/McSkills'
import { Modal } from '../shared/Modal'
import type { Saved } from './saved'

/** クエスト計算で使うマスター礼装とレベルを選ぶ */
export function McPickerModal({
  mcs,
  selected,
  defaultLevel,
  onSelect,
  onClose,
}: {
  mcs: MysticCodeSummary[]
  selected: Saved['mc']
  /** 登録してあるレベル */
  defaultLevel: (mcId: number) => number
  onSelect: (mc: Saved['mc']) => void
  onClose: () => void
}) {
  const choose = (mc: Saved['mc']) => {
    onSelect(mc)
    onClose()
  }
  return (
    <Modal title="マスター礼装を選ぶ" onClose={onClose}>
      {selected && (
        <label className="qc-row">
          レベル
          <select value={selected.level} onChange={(ev) => onSelect({ ...selected, level: Number(ev.target.value) })}>
            {Array.from({ length: 10 }, (_, i) => (
              <option key={i} value={i + 1}>
                Lv{i + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="qc-mc-list">
        <button onClick={() => choose(null)}>なし</button>
        {mcs.map((m) => (
          <button key={m.id} className={selected?.mcId === m.id ? 'on' : ''} onClick={() => choose({ mcId: m.id, level: selected?.level ?? defaultLevel(m.id) })}>
            <span className="qc-mc-name">
              {m.icon && <img src={m.icon} alt="" width={36} height={36} loading="lazy" />}
              <b>{m.name}</b>
            </span>
            <McSkills skills={m.skills} level={selected?.level ?? defaultLevel(m.id)} />
          </button>
        ))}
      </div>
    </Modal>
  )
}
