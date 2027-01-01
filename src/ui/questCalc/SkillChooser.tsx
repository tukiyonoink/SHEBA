// スキルの対象・効果の選択。騎の画像の上に重ねて出し、外を押すとやめる。
import { ChoiceMark } from './ChoiceMark'
import { useEffect, useRef, type ReactNode } from 'react'
import type { QcMember, QcSkill } from '../../calc/questCalc'
import type { SkillSpec } from '../../engine/types'

export interface Choosing {
  actor: string | 'mc'
  slot: number
  orderChange: boolean
  /** 選択式のスキル：まず効果を選ぶ */
  choice?: boolean
  /** 選んだ効果（対象を選ぶ前） */
  pick?: number
  /** 手順の何番目の選択を変えるか（新しく使うときは無し） */
  edit?: number
  /** 交代で下がった騎のスキル（交代より前に入れる） */
  before?: boolean
  /** オーダーチェンジで下げる前衛と、出す控え */
  out?: string
  sub?: string
}

export function SkillChooser({
  choosing,
  skill,
  front,
  subs,
  targets,
  face,
  onChange,
  onChoice,
  onTarget,
  onUse,
  onClose,
}: {
  choosing: Choosing
  skill: SkillSpec | undefined
  front: string[]
  subs: QcMember[]
  /** 単体対象の候補（交代で下がった騎のスキルは、交代する前の前衛） */
  targets: string[]
  face: (uid: string, size?: number) => ReactNode
  onChange: (c: Choosing) => void
  onChoice: (pick: number) => void
  onTarget: (uid: string) => void
  onUse: (s: Omit<QcSkill, 'enemy'>) => void
  onClose: () => void
}) {
  const chooser = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const down = (e: globalThis.PointerEvent) => !chooser.current?.contains(e.target as Node) && onClose()
    document.addEventListener('pointerdown', down, true)
    return () => document.removeEventListener('pointerdown', down, true)
  }, [onClose])
  return (
    <div className="qc-choose" ref={chooser}>
      <div className="qc-row">
        <small>
          {skill?.name}：{choosing.choice ? (skill?.random ? '出た効果を選ぶ' : '効果を選ぶ') : choosing.orderChange ? '交代する前衛と控えを 1 騎ずつ選ぶ' : '対象を選ぶ'}
        </small>
        <button className="mini" onClick={onClose}>
          やめる
        </button>
      </div>
      {choosing.choice ? (
        <div className="qc-row">
          {skill?.choices?.map((c, k) => (
            <button key={k} onClick={() => onChoice(k)}>
              {!!c.icons?.length && <ChoiceMark choice={c} />} {c.label}
            </button>
          ))}
        </div>
      ) : choosing.orderChange ? (
        <>
          <div className="qc-swap">
            <div>
              <small className="muted">前衛</small>
              <div className="qc-row">
                {front.map((uid) => (
                  <button key={uid} className={choosing.out === uid ? 'on' : ''} aria-pressed={choosing.out === uid} onClick={() => onChange({ ...choosing, out: uid })}>
                    {face(uid, 40)}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <small className="muted">控え</small>
              <div className="qc-row">
                {subs.map((m) => (
                  <button
                    key={m.uid}
                    className={choosing.sub === m.uid ? 'on' : ''}
                    aria-pressed={choosing.sub === m.uid}
                    data-tip={m.spec.name}
                    onClick={() => onChange({ ...choosing, sub: m.uid })}
                  >
                    {face(m.uid, 40)}
                  </button>
                ))}
                {!subs.length && <small className="muted">控えがいません</small>}
              </div>
            </div>
          </div>
          <button
            disabled={!choosing.out || !choosing.sub}
            onClick={() => onUse({ actor: choosing.actor, slot: choosing.slot, target: choosing.out, swapIn: choosing.sub })}
          >
            交代する
          </button>
        </>
      ) : (
        <div className="qc-row">
          {targets.map((uid) => (
            <button key={uid} onClick={() => onTarget(uid)}>
              {face(uid, 40)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
