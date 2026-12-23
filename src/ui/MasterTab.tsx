import { getClassBoards, getMysticCodes } from '../data/atlas'
import type { AppState } from '../store'
import { NumberInput, Section, useAsync } from './common'
import { McSkills } from './McSkills'
import { CLASS_ICON_ID, ClassIcon } from './ServantGrid'

export function MasterTab({ state, update }: { state: AppState; update: (fn: (s: AppState) => AppState) => void }) {
  const mcs = useAsync(getMysticCodes, [])
  const boards = useAsync(getClassBoards, [])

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
      <Section title="クラススコア">
        <p className="muted">クラススコアにチェックを入れると、全マス解放済みとして扱います。「マスを選ぶ」で、解放していないマスを外せます。</p>
        {boards.loading && <p className="muted">読み込み中…</p>}
        {boards.error && <p className="error">{boards.error}</p>}
        <div className="grid-list">
          {boards.data
            ?.filter((b) => b.id < 10000)
            .map((b) => (
              <label key={b.id} className="grid-item">
                <span className="mc-label">
                  <input
                    type="checkbox"
                    checked={state.classBoards.includes(b.id)}
                    onChange={(e) =>
                      update((s) => ({
                        ...s,
                        classBoards: e.target.checked ? [...s.classBoards, b.id] : s.classBoards.filter((x) => x !== b.id),
                      }))
                    }
                  />
                  <span className="board-icons">
                    {b.classes
                      .filter((c) => CLASS_ICON_ID[c.className])
                      .map((c) => (
                        <ClassIcon key={c.className} className={c.className} size={b.classes.length > 1 ? 22 : 30} />
                      ))}
                  </span>
                  {b.name}
                </span>
                {state.classBoards.includes(b.id) && (
                  <details className="small">
                    <summary>
                      マスを選ぶ（{b.squares.filter((q) => !(state.classLocked ?? []).includes(q.id)).length}/{b.squares.length}）
                    </summary>
                    {b.squares.map((q) => {
                      const open = !(state.classLocked ?? []).includes(q.id)
                      return (
                        <label key={q.id} style={{ display: 'block' }}>
                          <input
                            type="checkbox"
                            checked={open}
                            onChange={(e) =>
                              update((s) => {
                                const rest = (s.classLocked ?? []).filter((x) => x !== q.id)
                                return { ...s, classLocked: e.target.checked ? rest : [...rest, q.id] }
                              })
                            }
                          />
                          {q.targetSkill.name}
                        </label>
                      )
                    })}
                  </details>
                )}
              </label>
            ))}
        </div>
      </Section>
    </div>
  )
}
