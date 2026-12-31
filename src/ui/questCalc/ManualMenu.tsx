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
  front,
  face,
  onSelect,
  onSet,
  onClose,
}: {
  at: ManualMenuAt
  turn: QcTurn
  no: number
  count: number
  enemies: EnemySpec[]
  byUid: Map<string, QcMember>
  /** 対象に選べる味方（前衛） */
  front: string[]
  /** 対象を変える */
  onSelect: (key: string) => void
  face: (uid: string, size?: number) => ReactNode
  onSet: (key: string, values: ManualValues | undefined) => void
  onClose: () => void
}) {
  return createPortal(
    <>
      <div className="qc-menu-back" onClick={() => onClose()} onContextMenu={(ev) => { ev.preventDefault(); onClose() }} />
      {(() => {
        const group = at.key === 'all' ? '味方全体' : at.key === 'foes' ? '敵全体' : undefined
        const foe = group || byUid.has(at.key) ? undefined : enemies[Number(at.key.slice(1))]
        const enemy = at.key === 'foes' || !!foe
        const targets = [
          { key: 'all', label: '味方全体', body: <>味方全体</> },
          ...front.map((uid) => ({ key: uid, label: byUid.get(uid)?.spec.name ?? '', body: face(uid, 30) })),
          { key: 'foes', label: '敵全体', body: <>敵全体</> },
          ...enemies.map((e, i) => ({ key: `e${i}`, label: e.name, body: <Face src={e.face} size={30} /> })),
        ]
        const values = turn.manual?.[at.key]
        return (
          <div className="qc-card-menu qc-manual-menu" role="dialog" aria-label="バフ・デバフを手動で追加" style={{ left: Math.max(4, Math.min(at.x, window.innerWidth - 260)), top: Math.max(4, Math.min(at.y, window.innerHeight - 480)) }}>
            <div className="qc-row qc-targets">
              {targets.map((t) => (
                <button key={t.key} className={`mini ${at.key === t.key ? 'active' : ''}`} aria-label={t.label} title={t.label} aria-pressed={at.key === t.key} onClick={() => onSelect(t.key)}>
                  {t.body}
                  {turn.manual?.[t.key] && <i>●</i>}
                </button>
              ))}
            </div>
            <div className="qc-row">
              <b>{group ?? (foe ? foe.name : byUid.get(at.key)?.spec.name)}</b>
              <button className="mini" onClick={() => onClose()}>閉じる</button>
            </div>
            <small className="muted">
              このターン（Wave {turn.wave + 1}
              {count > 1 && ` - ${no} ターン目`}）だけに付きます
            </small>
            <ManualBuffs key={at.key} items={enemy ? MANUAL_ENEMY : MANUAL_ALLY} values={values} onChange={(v) => onSet(at.key, v)} />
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
