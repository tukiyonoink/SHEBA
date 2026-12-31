// 騎ごとのデッキ：宝具と 5 枚の札。押すと手順に入り、もう一度押すと取り消す。
import type { MouseEvent } from 'react'
import type { QcCard, QcTurn, QcTurnResult } from '../../calc/questCalc'
import type { CardType, UnitSpec } from '../../engine/types'
import { tip, type CardInfo } from './cardInfo'
import { CARD_NAME, effectiveKs } from './saved'

export function CardDeck({
  uid,
  unit: u,
  turn,
  result: r,
  ignoreNp,
  info,
  onChange,
  onCardMenu,
}: {
  uid: string
  unit: UnitSpec
  turn: QcTurn
  result: QcTurnResult
  ignoreNp: boolean
  info: CardInfo
  onChange: (fn: (t: QcTurn) => QcTurn) => void
  onCardMenu: (ev: MouseEvent, uid: string, card: CardType, k: number) => void
}) {
  const { hasSetting, codeOf, settingTip, hitText } = info
  const ks = effectiveKs(turn.cards)
  const removeCard = (i: number) => onChange((t) => ({ ...t, cards: t.cards.filter((_, k) => k !== i) }))
  const addCard = (c: QcCard) => onChange((t) => (t.cards.length >= 3 ? t : { ...t, cards: [...t.cards, c] }))
  const full = turn.cards.length >= 3 || r.skipped || r.stunned.includes(uid)
  const used = (card: QcCard['card']) => turn.cards.filter((c) => c.actor === uid && c.card === card).length
  // 使った札の番号。番号の無い手順（以前の保存分）は、空いている番号を前から使う
  const taken = (card: QcCard['card']) => {
    const own = turn.cards.filter((c) => c.actor === uid && c.card === card)
    const set = new Set(own.flatMap((c) => (c.k === undefined ? [] : [c.k])))
    for (let k = 0; set.size < own.length; k++) set.add(k)
    return set
  }
  const deck = (['buster', 'arts', 'quick'] as const).flatMap((card) => Array.from({ length: u.cards.filter((x) => x === card).length }, (_, k) => ({ card, k })))
  return (
    <span className="qc-deck">
      <button
        className={`qc-card np ${u.np.card} ${used('np') ? 'used' : ''}`}
        aria-label={`宝具${CARD_NAME[u.np.card]}`}
        data-tip={tip(u.np.tip, hitText(uid, 'np'))}
        aria-pressed={used('np') > 0}
        disabled={!used('np') && (full || (!ignoreNp && r.gauges[uid] < 10000))}
        onClick={() => (used('np') ? removeCard(turn.cards.findIndex((c) => c.actor === uid && c.card === 'np')) : addCard({ actor: uid, card: 'np' }))}
        onContextMenu={(ev) => ev.preventDefault()}
      >
        宝
      </button>
      {deck.map(({ card, k }) => (
        <button
          key={`${card}${k}`}
          className={`qc-card ${r.cardAs[uid] ?? card} ${taken(card).has(k) ? 'used' : ''} ${hasSetting(uid, card, k) ? 'has-code' : ''}`}
          data-tip={tip(hitText(uid, card), settingTip(uid, card, k))}
          aria-pressed={taken(card).has(k)}
          disabled={!taken(card).has(k) && full}
          onClick={() => (taken(card).has(k) ? removeCard(turn.cards.findIndex((c, i) => c.actor === uid && c.card === card && ks[i] === k)) : addCard({ actor: uid, card, k }))}
          onContextMenu={(ev) => onCardMenu(ev, uid, card, k)}
        >
          {CARD_NAME[r.cardAs[uid] ?? card]}
          {codeOf(uid, card, k)?.face && <img className="qc-code-mini" src={codeOf(uid, card, k)!.face} alt="" />}
        </button>
      ))}
    </span>
  )
}
