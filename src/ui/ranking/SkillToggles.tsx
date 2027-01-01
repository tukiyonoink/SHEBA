// スキルの使う・使わない（画像のボタンを 3 つ横に並べる）と、選択肢。
import type { SkillSel } from '../../calc/npRanking'
import type { SkillSpec } from '../../engine/types'
import { AssetImg } from '../shared/common'

export function SkillToggles({ skills, sel, onChange }: { skills: SkillSpec[]; sel: SkillSel; onChange: (sel: SkillSel) => void }) {
  const off = sel.off ?? []
  const shown = [0, 1, 2].map((slot) => {
    const s = skills[slot]
    return s && s.relevant && !s.orderChange ? s : null
  })
  /** ダメージに関係しないスキルも、画像は出す（押せない） */
  const plain = (slot: number) => {
    const s = skills[slot]
    return s?.icon ? (
      <span key={slot} className="rank-skill-none" data-tip={s.tip ?? s.name}>
        <AssetImg src={s.icon} alt={s.name} width={28} height={28} loading="lazy" />
      </span>
    ) : (
      <span key={slot} />
    )
  }
  return (
    <div className="rank-skills">
      {shown.map((s, slot) => {
        if (!s) return plain(slot)
        const on = !off.includes(slot)
        const label = `${s.name}を${on ? '使わない' : '使う'}`
        return (
          <button
            key={slot}
            type="button"
            className={`rank-skill-btn ${on ? 'on' : ''}`}
            aria-pressed={on}
            aria-label={label}
            data-tip={s.tip ?? s.name}
            onClick={() => onChange({ ...sel, off: on ? [...off, slot] : off.filter((x) => x !== slot) })}
          >
            {s.icon ? <AssetImg src={s.icon} alt="" width={28} height={28} loading="lazy" /> : s.name}
          </button>
        )
      })}
      {shown.map((s, slot) =>
        s && !off.includes(slot) && s.choices && !s.random ? (
          <select key={`c${slot}`} className="rank-choice" aria-label={`${s.name}の効果`} value={sel.pick?.[slot] ?? s.defaultPick ?? 0} onChange={(e) => onChange({ ...sel, pick: { ...sel.pick, [slot]: Number(e.target.value) } })}>
            {s.choices.map((c, k) => (
              <option key={k} value={k}>
                {c.label}
              </option>
            ))}
          </select>
        ) : null,
      )}
    </div>
  )
}
