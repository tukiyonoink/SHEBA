// 手順：このターンで使うスキルと、出すカードを順に並べる。ドラッグで並べ替え、別のターンへも移せる。
import { Fragment, type MouseEvent, type ReactNode } from 'react'
import type { QcTurn, QcTurnResult } from '../../calc/questCalc'
import type { CardType, SkillSpec, UnitSpec } from '../../engine/types'
import { tip, type CardInfo } from './cardInfo'
import { moveItem, useListDrag } from './dnd'
import { npKind, starText } from './format'
import { CARD_NAME, effectiveKs } from './saved'

export function StepList({
  turn,
  result: r,
  info,
  specOf,
  skillOf,
  face,
  mcIcon,
  autoCrit,
  showAoeTotal,
  onChange,
  onMoveStep,
  onEditChoice,
  onCardMenu,
}: {
  turn: QcTurn
  result: QcTurnResult
  info: CardInfo
  specOf: (uid: string) => UnitSpec | undefined
  skillOf: (actor: string | 'mc', slot: number) => SkillSpec | undefined
  face: (uid: string, size?: number) => ReactNode
  mcIcon?: string
  autoCrit: boolean
  showAoeTotal: boolean
  onChange: (fn: (t: QcTurn) => QcTurn) => void
  /** 手順の行を別のターンへ移す（kind = スキル / カード、index = そのターンでの位置、toId = 移し先のターン） */
  onMoveStep: (kind: 'skills' | 'cards', index: number, toId: string) => void
  /** 選択式のスキルの効果を選び直す */
  onEditChoice: (actor: string | 'mc', slot: number, index: number) => void
  onCardMenu: (ev: MouseEvent, uid: string, card: CardType, k: number) => void
}) {
  const { codeMark, settingTip, hitText } = info
  const ks = effectiveKs(turn.cards)
  // 実行できたカードと r.attacks は順に対応する（実行できなかったカードは飛ばす）
  const picked = turn.cards.map((c, i) => ({
    c,
    error: r.cardErrors[i],
    attack: r.cardErrors[i] || r.skipped ? undefined : r.attacks[r.cardErrors.slice(0, i).filter((e) => !e).length],
  }))
  const extra = r.attacks.find((a) => a.card === 'extra')
  const autoOn = autoCrit && r.stars >= 50
  /** ここから先のカードは出ない（敵がいない） */
  const stop = picked.findIndex((p) => p.attack?.skipped)
  /** そのカードで出るスターと、全滅させたときの一言 */
  const outcome = (a: QcTurnResult['attacks'][number] | undefined, attacks: boolean) => a &&
    !a.skipped && (
      <>
        {attacks && <small className="qc-stars">★+{starText(a.stars)}</small>}
        {a.cleared && <small className="qc-wipe">全エネミー撃破</small>}
      </>
    )
  const nextTurn = <div className="qc-next">次ターンへ</div>
  const total = (a: QcTurnResult['attacks'][number]) => a.targets.reduce((s, t) => s + t.damage, 0).toLocaleString()
  /** 宝具は敵 1 体へのダメージ（全体宝具は狙っている敵）。全体宝具は合計も添える */
  const npDamage = (a: QcTurnResult['attacks'][number]) => {
    const one = a.targets.find((t) => t.index === r.target) ?? a.targets[0]
    if (!one) return null
    return (
      <span>
        {one.damage.toLocaleString()}
        {showAoeTotal && specOf(a.actor)?.np.aoe && <small className="muted">（合計 {total(a)}）</small>}
      </span>
    )
  }

  /** 離した位置にある別ターンの手順欄（data-seq-turn）を探す */
  const turnAt = (x: number, y: number) => {
    const el = document.elementsFromPoint(x, y).find((e) => e.closest('[data-seq-turn]'))?.closest('[data-seq-turn]')
    const id = el?.getAttribute('data-seq-turn')
    return id && id !== turn.id ? id : null
  }
  const outside = (kind: 'skills' | 'cards') => (from: number, x: number, y: number) => {
    const id = turnAt(x, y)
    if (!id) return false
    onMoveStep(kind, from, id)
    return true
  }
  const sortSkills = useListDrag((from, to) => onChange((t) => ({ ...t, skills: moveItem(t.skills, from, to) })), outside('skills'))
  const sortCards = useListDrag((from, to) => onChange((t) => ({ ...t, cards: moveItem(t.cards, from, to) })), outside('cards'))
  return (
    <div className="qc-seq" data-seq-turn={turn.id}>
      <span className="qc-seq-head">
        <small className="muted">手順</small>
        <button className="mini danger" disabled={!turn.skills.length && !turn.cards.length} onClick={() => onChange((t) => ({ ...t, skills: [], cards: [] }))}>
          手順をクリア
        </button>
      </span>
      {!turn.skills.length && !turn.cards.length && (
        <small className="muted qc-none">
          スキルやカードを押すと、ここに並びます。
          <br />
          （ドラッグで並べ替え）
        </small>
      )}
      {turn.skills.map((s, i) => {
        const sk = skillOf(s.actor, s.slot)
        const optional = sk?.effects.some((e) => e.kind === 'leave' && e.optional)
        return (
          <div key={`s${i}`} {...sortSkills.item(i, `qc-step ${s.swapIn !== undefined ? 'swap' : ''} ${r.skillErrors[i] ? 'bad' : ''}`)} data-tip={sk?.tip}>
            <span className="qc-no">{i + 1}</span>
            {s.actor !== 'mc' ? face(s.actor, 28) : mcIcon ? <img className="step-mc-icon" src={mcIcon} alt="マスター礼装" width={28} height={28} /> : <span className="step-mc">マスター</span>}
            {sk?.icon && <img className="qc-step-skill" src={sk.icon} alt="" width={28} height={28} />}
            {!sk?.icon && `S${s.slot + 1}`}
            {/* オーダーチェンジは「下がる騎 ⇄ 出る騎」だけにして 1 行に収める */}
            {s.target !== undefined && <>{s.swapIn === undefined && '→'}{face(s.target, 28)}</>}
            {s.swapIn !== undefined && <>⇄{face(s.swapIn, 28)}</>}
            {sk?.choices && (
              <button className="qc-pick" aria-label={`${sk.name} の選択を変える`} onClick={() => onEditChoice(s.actor, s.slot, i)}>
                {sk.choices[s.pick ?? sk.defaultPick ?? 0]?.label}
              </button>
            )}
            {optional && (
              <label>
                <input
                  type="checkbox"
                  checked={!!s.choose}
                  onChange={(ev) => onChange((t) => ({ ...t, skills: t.skills.map((x, k) => (k === i ? { ...x, choose: ev.target.checked } : x)) }))} />
                任意効果
              </label>
            )}
            <button className="mini" aria-label="このスキルを取り消す" onClick={() => onChange((t) => ({ ...t, skills: t.skills.filter((_, k) => k !== i) }))}>
              ×
            </button>
            {r.skillErrors[i] && <small className="error">{r.skillErrors[i]}</small>}
          </div>
        )
      })}
      {picked.map((p, i) => {
        const color = p.c.card === 'np' ? (specOf(p.c.actor)?.np.card ?? 'arts') : (r.cardAs[p.c.actor] ?? p.c.card)
        return (
          <Fragment key={`c${i}`}>
            {i === stop && nextTurn}
            <div {...sortCards.item(i, `qc-step card ${color} ${p.attack?.skipped ? 'dim' : ''}`)} onContextMenu={(ev) => (p.c.card === 'np' ? ev.preventDefault() : onCardMenu(ev, p.c.actor, p.c.card as CardType, ks[i]))} data-tip={tip(hitText(p.c.actor, p.c.card), p.c.card === 'np' ? undefined : (settingTip(p.c.actor, p.c.card as CardType, ks[i]) ?? '右クリックでコマンドコード・カード強化'))}>
              <span className="qc-no">{turn.skills.length + i + 1}</span>
              {face(p.c.actor, 28)}
              <b>
                {p.c.card === 'np' && <small className="qc-np-kind">{npKind(specOf(p.c.actor))}</small>}
                {p.c.card === 'np' ? '宝具' : ''}
                {CARD_NAME[color as 'arts']}
                {p.attack?.oc ? ` OC${p.attack.oc * 100}%` : ''}
              </b>
              {p.attack && !p.attack.skipped && (p.c.card === 'np' ? npDamage(p.attack) : <span>{total(p.attack)}</span>)}
              {outcome(p.attack, p.c.card !== 'np' || !!specOf(p.c.actor)?.np.damaging)}
              {p.c.card !== 'np' && codeMark(p.c.actor, p.c.card as CardType, ks[i], 24)}
              {p.c.card !== 'np' && (
                <label>
                  <input
                    type="checkbox"
                    checked={p.c.crit ?? autoOn}
                    onChange={(ev) => onChange((t) => ({ ...t, cards: t.cards.map((x, k) => (k === i ? { ...x, crit: ev.target.checked } : x)) }))} />
                  クリ
                </label>
              )}
              <button className="mini" aria-label="このカードを外す" onClick={() => onChange((t) => ({ ...t, cards: t.cards.filter((_, k) => k !== i) }))}>
                ×
              </button>
              {p.error && <small className="error">{p.error}</small>}
            </div>
          </Fragment>
        )
      })}
      {extra && (
        <>
          {extra.skipped && stop < 0 && nextTurn}
          <div className={`qc-step card ex ${extra.skipped ? 'dim' : ''}`} data-tip={hitText(extra.actor, 'extra')}>
            <span className="qc-no">{turn.skills.length + picked.length + 1}</span>
            {face(extra.actor, 28)}
            <b>EX</b>
            {!extra.skipped && <span>{total(extra)}</span>}
            {outcome(extra, true)}
          </div>
        </>
      )}
    </div>
  )
}
