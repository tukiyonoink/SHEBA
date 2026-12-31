import type { NiceServant } from '../../data/atlasTypes'
import { chosenNp } from '../../engine/parse/unit'
import { latestSkills } from '../../engine/parse/skills'
import { randomChoices } from '../../engine/parse/effects'
import type { ServantEntry } from '../../state/store'

/** ランダムに発生するスキル・宝具の効果を、どれにするか選ぶ（選ばなければ発動しない） */
export function RandomSelect({ entry: e, servant, onPatch }: { entry: ServantEntry; servant: NiceServant; onPatch: (p: Partial<ServantEntry>) => void }) {
  const np = chosenNp(servant, e.npId)
  const items = [
    ...latestSkills(servant.skills, servant.id, e.skillIds).map((s, i) => ({ id: s.id, title: `スキル${i + 1}`, name: s.name, functions: s.functions, level: e.skills[i] || 1 })),
    ...(np ? [{ id: np.id, title: '宝具', name: np.name, functions: np.functions, level: e.npLevel }] : []),
  ]
    .map((x) => ({ ...x, choices: randomChoices(x.functions, x.level) }))
    .filter((x) => x.choices.sets.length || x.choices.chance)
  if (!items.length) return null
  const set = (key: string, value: number) => {
    const random = { ...e.random }
    if (value) random[key] = value
    else delete random[key]
    onPatch({ random: Object.keys(random).length ? random : undefined })
  }
  return (
    <div className="random-select">
      <span className="field-label">ランダム効果</span>
      {items.map((x) => (
        <div key={x.id} className="svt-card-row">
          <span title={x.name}>{x.title}</span>
          {x.choices.sets.length > 0 && (
            <select aria-label={`${x.name} の効果`} value={e.random?.[`${x.id}`] ?? 0} onChange={(ev) => set(`${x.id}`, Number(ev.target.value))}>
              <option value={0}>発動しない</option>
              {x.choices.sets.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          )}
          {x.choices.chance && (
            <label>
              <input type="checkbox" checked={!!e.random?.[`${x.id}p`]} onChange={(ev) => set(`${x.id}p`, ev.target.checked ? 1 : 0)} />
              確率の効果を発動する
            </label>
          )}
        </div>
      ))}
    </div>
  )
}
