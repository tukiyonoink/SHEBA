// デッキの札の右クリックメニュー：コマンドコードとカード強化。
import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { CardSetting } from '../../calc/cardMod'
import type { CommandCodeSummary } from '../../data/slim'
import type { CardType } from '../../engine/types'
import { NumberInput } from '../shared/common'
import { BOOSTS, CARD_NAME } from './saved'

/** メニューを開いた位置と、その札（騎の uid・色・何枚目） */
export interface CardMenuAt {
  x: number
  y: number
  uid: string
  card: CardType
  k: number
  filter: string
}

export function CardMenu({
  at,
  setting,
  codes,
  face,
  onSet,
  onFilter,
  onClose,
}: {
  at: CardMenuAt
  setting: CardSetting | undefined
  codes: CommandCodeSummary[]
  face: (uid: string, size?: number) => ReactNode
  /** 札の設定を変える（null で消す） */
  onSet: (uid: string, key: string, setting: CardSetting | null) => void
  onFilter: (filter: string) => void
  onClose: () => void
}) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    window.addEventListener('resize', onClose)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])
  const key = `${at.card}${at.k}`
  const st: CardSetting = setting ?? {}
  const put = (p: Partial<CardSetting>) => {
    const next: CardSetting = { ...st, ...p }
    for (const f of Object.keys(next) as (keyof CardSetting)[]) if (!next[f]) delete next[f]
    onSet(at.uid, key, Object.keys(next).length ? next : null)
  }
  const q = at.filter.trim()
  const list = codes.filter((c) => !q || c.name.includes(q) || c.detail.includes(q)).sort((a, b) => b.collectionNo - a.collectionNo)
  const chosen = codes.find((c) => c.id === st.code)
  return createPortal(
    <>
      <div className="qc-menu-back" onClick={() => onClose()} onContextMenu={(ev) => { ev.preventDefault(); onClose() }} />
      <div className="qc-card-menu" role="menu" style={{ left: Math.max(4, Math.min(at.x, window.innerWidth - 330)), top: Math.max(4, Math.min(at.y, window.innerHeight - 420)) }}>
        <div className="qc-row">
          {face(at.uid, 32)}
          <b>
            {CARD_NAME[at.card]} {at.k + 1} 枚目
          </b>
          <button className="mini" onClick={() => onClose()}>閉じる</button>
        </div>
        <b>コマンドコード</b>
        <input placeholder="名前・効果で絞り込み" value={at.filter} onChange={(ev) => onFilter(ev.target.value)} />
        <div className="qc-code-list" role="listbox" aria-label="コマンドコード">
          <button role="option" aria-selected={!st.code} className={st.code ? '' : 'on'} onClick={() => put({ code: undefined })}>
            なし
          </button>
          {list.map((c) => (
            <button key={c.id} role="option" aria-selected={st.code === c.id} className={st.code === c.id ? 'on' : ''} onClick={() => put({ code: c.id })}>
              {c.face && <img src={c.face} alt="" width={32} height={32} loading="lazy" />}
              <span>
                ★{c.rarity} {c.name}
                <small className="muted">{c.detail}</small>
              </span>
            </button>
          ))}
        </div>
        {chosen && <small className="muted">{chosen.detail}</small>}
        <b>カード強化</b>
        <div className="qc-boosts">
          {BOOSTS.map(([f, l]) => (
            <label key={f}>
              {l}
              <NumberInput value={st[f] ?? 0} min={0} max={500} width={60} title={l} onChange={(v) => put({ [f]: v })} />
              <small className="muted">（最大 +500・与ダメージ加算）</small>
            </label>
          ))}
        </div>
        <button className="mini danger" disabled={!Object.keys(st).length} onClick={() => onSet(at.uid, key, null)}>
          この札の設定をクリア
        </button>
      </div>
    </>,
    document.body,
  )
}
