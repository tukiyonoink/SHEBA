// このターンだけのバフ・デバフを手で足すメニュー（右クリック・長押し）。
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { MANUAL_ALLY, MANUAL_ENEMY, type ManualValues, type QcMember, type QcTurn } from '../../calc/questCalc'
import type { EnemySpec } from '../../engine/types'
import { Face } from '../shared/common'
import { ManualBuffs } from './ManualBuffs'
import type { ManualMenuAt } from './useManualMenu'

export function ManualMenu({
  at,
  turn,
  no,
  count,
  enemies,
  byUid,
  face,
  onSet,
  onClose,
}: {
  at: ManualMenuAt
  turn: QcTurn
  no: number
  count: number
  enemies: EnemySpec[]
  byUid: Map<string, QcMember>
  face: (uid: string, size?: number) => ReactNode
  onSet: (key: string, values: ManualValues | undefined) => void
  onClose: () => void
}) {
  return createPortal(
    <>
      <div className="qc-menu-back" onClick={() => onClose()} onContextMenu={(ev) => { ev.preventDefault(); onClose() }} />
      {(() => {
        const foe = byUid.has(at.key) ? undefined : enemies[Number(at.key.slice(1))]
        const values = turn.manual?.[at.key]
        return (
          <div className="qc-card-menu qc-manual-menu" role="dialog" aria-label="バフ・デバフを手で追加" style={{ left: Math.max(4, Math.min(at.x, window.innerWidth - 260)), top: Math.max(4, Math.min(at.y, window.innerHeight - 480)) }}>
            <div className="qc-row">
              {foe ? <Face src={foe.face} size={32} /> : face(at.key, 32)}
              <b>{foe ? foe.name : byUid.get(at.key)?.spec.name}</b>
              <button className="mini" onClick={() => onClose()}>閉じる</button>
            </div>
            <small className="muted">
              このターン（Wave {turn.wave + 1}
              {count > 1 && ` - ${no} ターン目`}）だけに付きます
            </small>
            <ManualBuffs key={at.key} items={foe ? MANUAL_ENEMY : MANUAL_ALLY} values={values} onChange={(v) => onSet(at.key, v)} />
            <button
              className="mini danger"
              disabled={!values}
              onClick={() => {
                onSet(at.key, undefined)
                onClose()
              } }
            >
              クリア
            </button>
          </div>
        )
      })()}
    </>,
    document.body
  )
}
