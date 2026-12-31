import type { SkillUse } from '../../engine/battleTypes'
import type { Solution } from '../../search/types'
import { Face } from '../shared/common'

export const CARD_LABEL = { arts: 'Arts', buster: 'Buster', quick: 'Quick' } as const
export type Step = { actor: number | 'mc'; target?: number; swapIn?: number; slots: number[]} 
/** 同じ騎が同じ対象に続けて使うスキルを「S1,2,3 → 対象」にまとめる */
export function groupSkills(uses: SkillUse[]): Step[] {
  const steps: Step[] = []
  for (const u of uses) {
    const last = steps[steps.length - 1]
    if (last && last.actor === u.actor && last.target === u.target && last.swapIn === u.swapIn && u.swapIn === undefined) last.slots.push(u.slot)
    else steps.push({ actor: u.actor, target: u.target, swapIn: u.swapIn, slots: [u.slot] })
  }
  return steps
}
export function StepRow({ sol, st }: { sol: Solution; st: Step} ) {
  const p = sol.plan
  const names = st.slots.map((k) => st.actor === 'mc' ? (p.mc?.skills[k]?.name ?? '') : (p.units[st.actor as number].skills[k]?.name ?? '')
  )
  return (
    <div className="step" title={names.join(' / ')}>
      {st.actor === 'mc' ? <span className="step-mc">マスター</span> : <Face src={p.units[st.actor].face} size={32} />}
      <span className="step-skills">
        {st.swapIn !== undefined ? '入替' : `スキル${st.slots.map((k) => k + 1).join(',')}`}
      </span>
      {st.target !== undefined && (
        <>
          <span className="step-arrow">→</span>
          <Face src={p.units[st.target].face} size={32} />
        </>
      )}
      {st.swapIn !== undefined && (
        <>
          <span className="step-arrow">⇄</span>
          <Face src={p.units[st.swapIn].face} size={32} />
        </>
      )}
    </div>
  )
}
/** 立ち回り（右の枠に表示する） */
export function PlanView({ sol, note }: { sol: Solution; note?: string} ) {
  const p = sol.plan
  return (
    <div className="turns">
      {note && <p className="suggest-note">{note}</p>}
      {sol.virtualCe?.map((v) => (
        <p key={v.unit} className="suggest-note">
          {p.units[v.unit]?.name}：{v.label}
          {v.matches.length > 0 ? `　条件を満たす所持礼装：${v.matches.join('・')}` : '　条件を満たす所持礼装はありません'}
        </p>
      ))}
      {sol.ceAlt && sol.ceAlt.length > 0 && (
        <p className="suggest-note">
          礼装の余裕：
          {sol.ceAlt.map((a, i) => (
            <span key={i}>
              <br />
              {a}
            </span>
          ))}
        </p>
      )}
      {sol.sim.turns.map((t) => (
        <div key={t.turn} className="turn">
          <h4>
            {t.turn}wave
            <small className="muted"> NP: {t.gaugesBefore.map((g) => `${Math.floor(g / 100)}%`).join(' / ')}</small>
          </h4>
          {groupSkills(t.skills).map((st, i) => (
            <StepRow key={i} sol={sol} st={st} />
          ))}
          {t.nps.map((n, i) => {
            const u = p.units[n.actor]
            return (
              <div key={i} className="np">
                {n.cards && n.cards.length > 0 && (
                  <small className="muted">
                    ブレイブチェイン：
                    {n.cards
                      .filter((c) => c.slot !== 'extra')
                      .map((c) => `${CARD_LABEL[c.card as keyof typeof CARD_LABEL]} ${c.damage.toLocaleString()}`)
                      .join(' → ')}{' '}
                    → 宝具
                    {n.cards.filter((c) => c.slot === 'extra').map((c) => ` → Extra ${c.damage.toLocaleString()}`)}
                    <br />
                  </small>
                )}
                <div className="step">
                  <Face src={u.face} size={32} />
                  <b>宝具</b>
                  <small className="muted">
                    {u.np.name}（{CARD_LABEL[u.np.card]}）OC{n.oc * 100}%
                  </small>
                </div>
                <ul>
                  {n.targets.map((x, j) => (
                    <li key={j} className={x.killed ? '' : 'error'}>
                      {x.name}: {x.damage.toLocaleString()} / HP {x.hp.toLocaleString()}（
                      {x.killed ? `撃破・余裕 ${Math.floor((x.damage / x.hp - 1) * 100)}%` : '残り'}）
                    </li>
                  ))}
                </ul>
                <small className="muted">
                  NP リファンド {Math.floor(n.refund / 100)}% → 宝具後 {Math.floor(n.gaugeAfter / 100)}%
                </small>
              </div>
            )
          })}
          {t.cardTurn && (
            <div className="np">
              <div className="step">
                <Face src={p.units[t.cardTurn.actor].face} size={32} />
                <b>通常カード</b>
                <small className="muted">{p.units[t.cardTurn.actor].name}（宝具なし）</small>
              </div>
              <ul>
                {t.cardTurn.cards.map((c, j) => (
                  <li key={j}>
                    {c.card === 'extra' ? 'Extra Attack' : CARD_LABEL[c.card as keyof typeof CARD_LABEL]}
                    {c.crit ? '（クリティカル）' : ''}: {c.damage.toLocaleString()} / HP {c.hp.toLocaleString()}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {t.punches.map((pu, i) => (
            <div key={i} className="np">
              殴り: {p.units[pu.attacker].name} の {CARD_LABEL[pu.card]}
              {pu.crit ? '（クリティカル）' : ''} → {pu.enemy} {pu.damage.toLocaleString()} / 残り HP {pu.hp.toLocaleString()}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
