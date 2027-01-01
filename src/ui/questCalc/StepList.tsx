// 手順：このターンで使うスキルと、出すカードを順に並べる。ドラッグで並べ替え、別のターンへも移せる。
import { ChoiceMark } from './ChoiceMark'
import { Fragment, type MouseEvent, type ReactNode } from 'react'
import { autoCritOn, SEAL_SLOT, type AutoCrit, type QcTurn, type QcTurnResult } from '../../calc/questCalc'
import type { CardType, SkillSpec, UnitSpec } from '../../engine/types'
import { tip, type CardInfo } from './cardInfo'
import { CommandSeal } from './CommandSeal'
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
  isSupport,
  mcIcon,
  autoCrit,
  wide,
  enemyCount,
  enemyArea,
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
  isSupport: (uid: string) => boolean
  mcIcon?: string
  autoCrit: AutoCrit
  /** PC：敵の欄を左の列に、手順を右の列に並べる（狭い画面は敵の下に手順） */
  wide: boolean
  enemyCount: number
  /** 敵の表示（攻撃の結果を、各敵の下の位置に出すため、手順と同じ枠に置く） */
  enemyArea: ReactNode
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
  const autoOn = autoCritOn(autoCrit, r.stars)
  /** ここから先のカードは出ない（敵がいない） */
  const stop = picked.findIndex((p) => p.attack?.skipped)
  /** 攻撃した敵の下に、ダメージ・スター・NP をカードの色の枠で出す（敵の欄と同じ並び）。全体攻撃は全員を 1 つの枠で囲む */
  const hits = (a: QcTurnResult['attacks'][number] | undefined, row: number, color: string, aoe: boolean) => {
    if (!a || a.skipped || !a.targets.length) return null
    const cells = (framed: boolean) =>
      Array.from({ length: enemyCount }, (_, k) => {
        const t = a.targets.find((x) => x.index === k)
        return (
          <span key={k} className={t && framed ? `qc-hitbox ${color}` : undefined}>
            {t && (
              <>
                <b>
                  {t.instant && <span className="qc-instant">即死</span>}
                  {t.damage.toLocaleString()}
                </b>
                <small>
                  {t.stars > 0 && <span>★{starText(t.stars)}</span>}
                  {t.np > 0 && <span>NP{Math.floor(t.np / 10) / 10}%</span>}
                </small>
              </>
            )}
          </span>
        )
      })
    return (
      <div className="qc-enemies qc-hits" style={{ gridRow: row }}>
        {aoe ? (
          <div className={`qc-hitbox aoe ${color}`} style={{ gridColumn: `1 / span ${Math.min(3, enemyCount)}` }}>
            <div className="qc-enemies" style={{ gridTemplateColumns: `repeat(${Math.min(3, enemyCount)}, minmax(0, 1fr))` }}>
              {cells(false)}
            </div>
          </div>
        ) : (
          cells(true)
        )}
      </div>
    )
  }
  /** 全滅させたときの一言 */
  const wiped = (a: QcTurnResult['attacks'][number] | undefined) => a?.cleared && <small className="qc-wipe">全エネミー撃破</small>
  // 行の位置（PC の 2 列の並びで使う）：見出し、スキル、敵の欄の残りの高さ、カードの順
  const cardRow = (i: number) => turn.skills.length + 3 + i + (stop >= 0 && i >= stop ? 1 : 0)
  const exRow = cardRow(picked.length) + (extra?.skipped && stop < 0 ? 1 : 0)
  const nextTurn = (row: number) => (
    <div className="qc-next" style={{ gridRow: row }}>
      次ターンへ
    </div>
  )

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
    <div className={`qc-seq qc-attack ${wide ? '' : 'stacked'}`} data-seq-turn={turn.id} style={{ gridTemplateRows: `repeat(${turn.skills.length + 1}, auto) 1fr` }}>
      <div className="qc-foes" style={{ gridRow: `1 / ${turn.skills.length + 3}` }}>
        {enemyArea}
      </div>
      <span className="qc-seq-head" style={{ gridRow: 1 }}>
        <small className="muted">手順</small>
        <button className="mini danger" disabled={!turn.skills.length && !turn.cards.length} onClick={() => onChange((t) => ({ ...t, skills: [], cards: [] }))}>
          手順をクリア
        </button>
      </span>
      {!turn.skills.length && !turn.cards.length && (
        <small className="muted qc-none" style={{ gridRow: 2 }}>
          スキルやカードを押すと、ここに並びます。
          <br />
          （ドラッグで並べ替え）
        </small>
      )}
      {turn.skills.map((s, i) => {
        const sk = skillOf(s.actor, s.slot)
        const optional = sk?.effects.some((e) => e.kind === 'leave' && e.optional)
        return (
          <Sortable key={`s${i}`} row={i + 2} item={sortSkills.item(i, `qc-step ${s.swapIn !== undefined ? 'swap' : ''} ${r.skillErrors[i] ? 'bad' : ''}`)} tip={sk?.tip}>
            <span className="qc-no">{i + 1}</span>
            {s.actor === 'mc' && s.slot === SEAL_SLOT ? (
              <span className="qc-seal" title="令呪">
                <CommandSeal left={3} size={28} />
              </span>
            ) : (
              <>
                {s.actor !== 'mc' ? face(s.actor, 28) : mcIcon ? <img className="step-mc-icon" src={mcIcon} alt="マスター礼装" width={28} height={28} /> : <span className="step-mc">マスター</span>}
                <span className="qc-skill-ico">
                  {sk?.icon && <img className="qc-step-skill" src={sk.icon} alt="" width={28} height={28} />}
                  <b>S{s.slot + 1}</b>
                  {s.actor !== 'mc' && isSupport(s.actor) && <span className="tag qc-skill-sp">サポ</span>}
                </span>
              </>
            )}
            <span className="qc-step-body">
            {/* オーダーチェンジは「下がる騎 ⇄ 出る騎」だけにして 1 行に収める */}
            {s.target !== undefined && <>{s.swapIn === undefined && '→'}{face(s.target, 28)}</>}
            {s.swapIn !== undefined && <>⇄{face(s.swapIn, 28)}</>}
            {sk?.choices && (
              <button className="qc-pick" aria-label={`${sk.name} の選択を変える`} data-tip={sk.choices[s.pick ?? sk.defaultPick ?? 0]?.label} onClick={() => onEditChoice(s.actor, s.slot, i)}>
                <ChoiceMark choice={sk.choices[s.pick ?? sk.defaultPick ?? 0]} />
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
            {r.skillErrors[i] && <small className="error">{r.skillErrors[i]}</small>}
            </span>
            <button className="mini qc-x" aria-label="このスキルを取り消す" onClick={() => onChange((t) => ({ ...t, skills: t.skills.filter((_, k) => k !== i) }))}>
              ×
            </button>
          </Sortable>
        )
      })}
      {picked.map((p, i) => {
        const np = p.c.card === 'np'
        const color = p.c.card === 'np' ? (specOf(p.c.actor)?.np.card ?? 'arts') : (r.cardAs[p.c.actor] ?? p.c.card)
        const setCard = (patch: Partial<QcTurn['cards'][number]>) => onChange((t) => ({ ...t, cards: t.cards.map((x, k) => (k === i ? { ...x, ...patch } : x)) }))
        return (
          <Fragment key={`c${i}`}>
            {i === stop && nextTurn(cardRow(i) - 1)}
            <Sortable row={cardRow(i)} item={sortCards.item(i, `qc-step card ${color} ${p.attack?.skipped ? 'dim' : ''} ${p.c.off ? 'off' : ''}`)} onContextMenu={(ev) => (np ? ev.preventDefault() : onCardMenu(ev, p.c.actor, p.c.card as CardType, ks[i]))} tip={tip(hitText(p.c.actor, p.c.card), np ? undefined : (settingTip(p.c.actor, p.c.card as CardType, ks[i]) ?? '右クリックでコマンドコード・カード強化'))}>
              <span className="qc-no">{turn.skills.length + i + 1}</span>
              {face(p.c.actor, 28)}
              <span className="qc-step-body qc-card-body">
                <b className="qc-card-name">
                  {np && <small>{npKind(specOf(p.c.actor))}</small>}
                  {np ? '宝具' : ''}
                  {CARD_NAME[color as 'arts']}
                </b>
                {np && p.attack?.oc ? (
                  <small className="qc-oc">
                    OC
                    <br />
                    {p.attack.oc * 100}%
                  </small>
                ) : null}
                {!np && codeMark(p.c.actor, p.c.card as CardType, ks[i], 24)}
                {!np && (
                  <label>
                    <input type="checkbox" checked={p.c.crit ?? autoOn} onChange={(ev) => setCard({ crit: ev.target.checked })} />
                    クリ
                  </label>
                )}
                {wiped(p.attack)}
                {p.error && <small className="error">{p.error}</small>}
              </span>
              <button className="qc-eye" aria-label="このカードの攻撃を無しにする" aria-pressed={!!p.c.off} onClick={() => setCard({ off: p.c.off ? undefined : true })}>
                <Eye off={!!p.c.off} />
              </button>
              <button className="mini qc-x" aria-label="このカードを外す" onClick={() => onChange((t) => ({ ...t, cards: t.cards.filter((_, k) => k !== i) }))}>
                ×
              </button>
            </Sortable>
            {hits(p.attack, cardRow(i), color, np && !!specOf(p.c.actor)?.np.aoe)}
          </Fragment>
        )
      })}
      {extra && (
        <>
          {extra.skipped && stop < 0 && nextTurn(exRow - 1)}
          <div className={`qc-step card ex ${extra.skipped ? 'dim' : ''}`} data-tip={hitText(extra.actor, 'extra')} style={{ gridRow: exRow }}>
            <span className="qc-no">{turn.skills.length + picked.length + 1}</span>
            {face(extra.actor, 28)}
            <span className="qc-step-body qc-card-body">
              <b className="qc-card-name">EX</b>
              {wiped(extra)}
            </span>
          </div>
          {hits(extra, exRow, 'ex', false)}
        </>
      )}
    </div>
  )
}

/** ドラッグで並べ替える行（row は PC の並びでの行の位置） */
function Sortable({ item, row, tip, onContextMenu, children }: { item: ReturnType<ReturnType<typeof useListDrag>['item']>; row: number; tip?: string; onContextMenu?: (ev: MouseEvent) => void; children: ReactNode }) {
  return (
    <div {...item} style={{ ...item.style, gridRow: row }} data-tip={tip} onContextMenu={onContextMenu}>
      {children}
    </div>
  )
}

/** 目のアイコン（off は斜線を重ねる） */
function Eye({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M4 21L20 3" strokeWidth="2.6" />}
    </svg>
  )
}
