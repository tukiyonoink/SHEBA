// 敵のターンの枠：敵を残して同じ Wave を続けるとき、ターンとターンの間に出す。敵の行動は手で選ぶ。
import type { ReactNode } from 'react'
import type { QcEnemyAction, QcMember, QcTurn, QcTurnResult } from '../../calc/questCalc'
import type { CardType, EnemySpec } from '../../engine/types'
import { Face } from '../shared/common'
import { ChargeGauge } from './ChargeGauge'
import { FitLine } from './FitLine'
import { CARD_NAME } from './saved'

const CARDS: CardType[] = ['buster', 'arts', 'quick']

export function EnemyTurn({
  enemies,
  turn,
  result,
  members,
  face,
  onChange,
}: {
  enemies: EnemySpec[]
  turn: QcTurn
  result: QcTurnResult
  members: QcMember[]
  face: (uid: string, size?: number) => ReactNode
  onChange: (fn: (t: QcTurn) => QcTurn) => void
}) {
  const phase = result.enemyTurn!
  const actions = turn.enemyActions ?? []
  const setActions = (fn: (a: QcEnemyAction[]) => QcEnemyAction[]) =>
    onChange((t) => {
      const next = fn(t.enemyActions ?? [])
      return { ...t, enemyActions: next.length ? next : undefined }
    })
  const add = (a: QcEnemyAction) => setActions((list) => [...list, a])
  const patch = (k: number, p: Partial<QcEnemyAction>) => setActions((list) => list.map((a, i) => (i === k ? { ...a, ...p } : a)))
  const nameOf = (uid: string) => members.find((m) => m.uid === uid)?.spec.name ?? ''

  /** こちらの 1 騎を選ぶ行動か */
  const needsTarget = (a: QcEnemyAction) => {
    const e = enemies[a.enemy]
    if (a.kind === 'attack') return true
    const effects = a.kind === 'np' ? e?.np?.effects : e?.actions?.[a.skill ?? 0]?.effects
    return !!effects?.some((x) => 'side' in x && x.side === 'one')
  }
  const labelOf = (a: QcEnemyAction) => {
    const e = enemies[a.enemy]
    if (a.kind === 'attack') return <span className={`qc-foe-card ${a.card}`}>通常 {CARD_NAME[a.card ?? 'buster']}</span>
    if (a.kind === 'np') return <span data-tip={e?.np?.tip}>宝具「{e?.np?.name}」</span>
    const sk = e?.actions?.[a.skill ?? 0]
    return (
      <span className="qc-foe-skill" data-tip={sk?.tip}>
        {sk?.icon && <img src={sk.icon} alt="" width={20} height={20} />}
        {sk?.name}
      </span>
    )
  }

  return (
    <div className="qc-foeturn" role="group" aria-label="敵の行動">
      <h4>
        敵の行動
        <small className="muted">
          {actions.length} 回
          {!actions.length && '（下のボタンで足す）'}
        </small>
        {actions.length > 0 && (
          <button className="mini danger" onClick={() => setActions(() => [])}>
            行動をクリア
          </button>
        )}
      </h4>
      <div className="qc-foeturn-enemies">
        {phase.enemies.map(({ index, charge }) => {
          const e = enemies[index]
          const used = actions.some((a) => a.enemy === index && a.kind === 'np')
          const ready = !!e.chargeTurn && (charge >= e.chargeTurn || phase.ready.includes(index))
          return (
            <div key={index} className="qc-foeturn-enemy">
              <Face src={e.face} size={32} />
              <div>
                <span className="qc-foeturn-name">
                  <FitLine className="qc-foeturn-label">{e.name}</FitLine>
                  {!!e.chargeTurn && <ChargeGauge charge={charge} max={e.chargeTurn} />}
                </span>
                <span className="qc-foeturn-buttons">
                  {e.atk ? (
                    CARDS.map((c) => (
                      <button key={c} className={`mini qc-foe-card ${c}`} aria-label={`${e.name}の通常攻撃 ${CARD_NAME[c]}`} onClick={() => add({ enemy: index, kind: 'attack', card: c })}>
                        {CARD_NAME[c]}
                      </button>
                    ))
                  ) : (
                    <small className="muted">攻撃力が未設定</small>
                  )}
                  {e.actions?.map((sk, k) => (
                    <button key={k} className="mini qc-foe-skill" aria-label={`${e.name}のスキル ${sk.name}`} data-tip={sk.tip} onClick={() => add({ enemy: index, kind: 'skill', skill: k })}>
                      {sk.icon ? <img src={sk.icon} alt="" width={22} height={22} /> : `S${k + 1}`}
                    </button>
                  ))}
                  {e.np && (
                    <button className={`mini qc-foe-np ${ready && !used ? 'ready' : ''}`} data-tip={e.np.tip ?? e.np.name} disabled={used || (!!e.chargeTurn && !ready)} onClick={() => add({ enemy: index, kind: 'np' })}>
                      宝具
                    </button>
                  )}
                </span>
              </div>
            </div>
          )
        })}
      </div>
      {actions.length > 0 && (
        <ol className="qc-foeturn-list">
          {actions.map((a, k) => {
            const r = phase.actions[k]
            const e = enemies[a.enemy]
            return (
              <li key={k} className={r?.error ? 'bad' : ''}>
                <span className="qc-no">{k + 1}</span>
                <Face src={e?.face} size={24} />
                {labelOf(a)}
                {needsTarget(a) && (
                  <span className="qc-foe-targets" role="radiogroup" aria-label="対象">
                    {phase.front.map((uid) => {
                      // 対象を指定していなければ、実際に当たった騎（ターゲット集中か先頭）
                      const on = (a.target ?? r?.hits[0]?.uid ?? phase.front[0]) === uid
                      return (
                        <button key={uid} role="radio" aria-checked={on} aria-label={nameOf(uid)} className={on ? 'on' : ''} onClick={() => patch(k, { target: uid })}>
                          {face(uid, 24)}
                        </button>
                      )
                    })}
                  </span>
                )}
                {a.kind === 'attack' && (
                  <label>
                    <input type="checkbox" checked={!!a.crit} onChange={(ev) => patch(k, { crit: ev.target.checked || undefined })} />
                    クリ
                  </label>
                )}
                <button className="mini qc-x" aria-label="この行動を取り消す" onClick={() => setActions((list) => list.filter((_, i) => i !== k))}>
                  ×
                </button>
                <span className="qc-foe-result">
                  {r?.error && <small className="error">{r.error}</small>}
                  {r?.hits.map((h, i) => (
                    <span key={i}>
                      {face(h.uid, 18)}
                      <b>{h.damage.toLocaleString()}</b>
                      <small>
                        {h.note && <em>{h.note}</em>}
                        {h.maxHp > 0 && ` HP ${h.hp.toLocaleString()}`}
                        {h.np > 0 && ` NP+${Math.floor(h.np / 10) / 10}%`}
                      </small>
                    </span>
                  ))}
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
