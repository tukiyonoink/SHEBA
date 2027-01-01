// スキルの使う・使わない（画像のボタン）と、対象・選択肢。
import type { SkillSel } from '../../calc/npRanking'
import type { SkillSpec } from '../../engine/types'
import { AssetImg } from '../shared/common'

export function SkillToggles({
  skills,
  sel,
  onChange,
  targets,
}: {
  skills: SkillSpec[]
  sel: SkillSel
  onChange: (sel: SkillSel) => void
  /** 単体対象のスキルの対象に選べる味方（ランキングする騎のほか） */
  targets?: { uid: string; name: string }[]
}) {
  const off = sel.off ?? []
  return (
    <div className="rank-skills">
      {skills.map((s, slot) => {
        if (!s || !s.relevant || s.orderChange) return null
        const on = !off.includes(slot)
        const label = `${s.name}を${on ? '使わない' : '使う'}`
        return (
          <span key={slot} className="rank-skill">
            <button
              type="button"
              className={`rank-skill-btn ${on ? 'on' : ''}`}
              aria-pressed={on}
              aria-label={label}
              data-tip={s.tip ?? s.name}
              onClick={() => onChange({ ...sel, off: on ? [...off, slot] : off.filter((x) => x !== slot) })}
            >
              {s.icon ? <AssetImg src={s.icon} alt="" width={28} height={28} loading="lazy" /> : s.name}
            </button>
            {on && s.choices && !s.random && (
              <select aria-label={`${s.name}の効果`} value={sel.pick?.[slot] ?? s.defaultPick ?? 0} onChange={(e) => onChange({ ...sel, pick: { ...sel.pick, [slot]: Number(e.target.value) } })}>
                {s.choices.map((c, k) => (
                  <option key={k} value={k}>
                    {c.label}
                  </option>
                ))}
              </select>
            )}
            {on && s.needsTarget && !!targets?.length && (
              <select aria-label={`${s.name}の対象`} value={sel.target?.[slot] ?? ''} onChange={(e) => onChange({ ...sel, target: { ...sel.target, [slot]: e.target.value } })}>
                <option value="">対象の騎</option>
                {targets.map((t) => (
                  <option key={t.uid} value={t.uid}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
          </span>
        )
      })}
    </div>
  )
}
