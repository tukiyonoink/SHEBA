import { getMysticCodes } from '../../data/atlas'
import type { AppState } from '../../state/store'
import { NumberInput, Section } from '../shared/common'
import { useAsync } from '../shared/hooks'
import { McSkills } from './McSkills'

export function MasterTab({ state, update }: { state: AppState; update: (fn: (s: AppState) => AppState) => void }) {
  const mcs = useAsync(getMysticCodes, [])

  return (
    <div>
      <Section title="マスター礼装">
        <p className="muted">所持しているマスター礼装にチェックを入れ、レベルを入力してください（最初はすべてレベル 1 で登録してあります）。</p>
        {mcs.loading && <p className="muted">読み込み中…</p>}
        {mcs.error && <p className="error">{mcs.error}</p>}
        <div className="grid-list">
          {mcs.data?.map((m) => {
            const entry = state.mcs.find((x) => x.mcId === m.id)
            return (
              <div key={m.id} className="grid-item">
                <label className="mc-label">
                  <input
                    type="checkbox"
                    checked={!!entry}
                    onChange={(e) =>
                      update((s) => ({
                        ...s,
                        mcs: e.target.checked ? [...s.mcs, { mcId: m.id, level: 1 }] : s.mcs.filter((x) => x.mcId !== m.id),
                      }))
                    }
                  />
                  {m.icon && <img className="mc-icon" src={m.icon} alt="" width={44} height={44} loading="lazy" />}
                  {m.name}
                </label>
                {entry && (
                  <label className="small">
                    Lv
                    <NumberInput
                      value={entry.level}
                      min={1}
                      max={10}
                      width={60}
                      onChange={(v) => update((s) => ({ ...s, mcs: s.mcs.map((x) => (x.mcId === m.id ? { ...x, level: v } : x)) }))}
                    />
                  </label>
                )}
                <McSkills skills={m.skills} level={entry?.level} />
              </div>
            )
          })}
        </div>
      </Section>
    </div>
  )
}
