import type { NiceSkill } from '../../data/atlasTypes'

/** マスター礼装の各スキルの効果。level を渡すと、そのレベルの CT も出す */
export function McSkills({ skills, level }: { skills: NiceSkill[]; level?: number }) {
  return (
    <ul className="mc-skills">
      {[...skills]
        .sort((a, b) => a.num - b.num)
        .map((s) => {
          const ct = level ? s.coolDown[Math.min(Math.max(level, 1), s.coolDown.length) - 1] : undefined
          return (
            <li key={s.id}>
              {s.icon && <img src={s.icon} alt="" width={24} height={24} loading="lazy" />}
              <span>
                <b>{s.name}</b>
                {ct !== undefined && <small className="muted"> CT {ct}</small>}
                {s.detail && <span className="info-detail">{s.detail}</span>}
              </span>
            </li>
          )
        })}
    </ul>
  )
}
