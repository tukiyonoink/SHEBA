// 敵の表示（ゲームの画面に合わせる：クラスアイコン・名前・HP バー）。
import type { PointerEvent, ReactNode, RefObject } from 'react'
import type { QcTurnResult } from '../../calc/questCalc'
import type { EnemySpec } from '../../engine/types'
import { ClassIcon } from '../servants/ServantGrid'
import { CLASS_LABEL, Face } from '../shared/common'
import { traitLabels } from '../shared/traitNames'
import { BuffList } from './BuffList'
import { ChargeGauge } from './ChargeGauge'
import { FitLine } from './FitLine'

export function EnemyList({
  enemies,
  result: r,
  showBuffs,
  face,
  manualHandlers,
  press,
  onTarget,
}: {
  enemies: EnemySpec[]
  result: QcTurnResult
  showBuffs: boolean
  face: (uid: string, size?: number) => ReactNode
  manualHandlers: (key: string) => {
    onContextMenu: (ev: { preventDefault: () => void; clientX: number; clientY: number }) => void
    onPointerDown: (ev: PointerEvent<HTMLElement>) => void
    onPointerUp: () => void
    onPointerLeave: () => void
    onPointerCancel: () => void
  }
  /** 長押しでメニューを開いた直後のクリックは、ターゲット指定にしない */
  press: RefObject<{ fired: boolean }>
  onTarget: (index: number) => void
}) {
  return (
    <div className="qc-enemy-area">
      <div className="qc-enemies">
        {enemies.map((e, i) => {
          const s = r.enemies[i]
          const target = r.target === i
          const dead = s.hpAfter <= 0
          return (
            <button
              key={i}
              className={`qc-enemy ${target ? 'on' : ''} ${s.active ? '' : 'reserve'} ${dead ? 'down' : ''}`}
              aria-pressed={target}
              {...manualHandlers(`e${i}`)}
              onClick={() => !press.current.fired && onTarget(i)}
            >
              <span className="qc-enemy-mark">
                <ClassIcon className={e.className} size={26} />
                {e.servant && <span className="qc-servant">SERVANT</span>}
                {target && <span className="qc-target">TARGET</span>}
              </span>
              <span className="qc-enemy-body">
                <span className="qc-enemy-head">
                  <FitLine className="qc-name">{e.name}</FitLine>
                </span>
                <span className="qc-hp">
                  {/* 左の丸は枠の飾り。ゲージは内側のとがった形いっぱいに入り、減った端はまっすぐ */}
                  <span className="qc-knob" />
                  <span className="qc-bar">
                    <span className="qc-hpfill">
                      <i className="was" style={{ width: `${(s.hp / e.hp) * 100}%` }} />
                      <i className="now" style={{ width: `${(s.hpAfter / e.hp) * 100}%` }} />
                    </span>
                  </span>
                  {/* 現在 HP と最大 HP を 1 行で、バーの下線に重ねる */}
                  <FitLine className="qc-hpnum">
                    <b>{dead ? '撃破' : s.hpAfter.toLocaleString()}</b>
                    <small>/ {e.hp.toLocaleString()}</small>
                  </FitLine>
                </span>
                {!!e.chargeTurn && <ChargeGauge charge={dead ? 0 : s.charge} max={e.chargeTurn} />}
                <span className="qc-enemy-sub">
                  {!s.active && <small>控え</small>}
                  <Face src={e.face} size={96} />
                </span>
                <span className="qc-traits">
                  {(e.passives ?? []).flatMap((p) => p.relations ?? []).map((x) => (
                    <b key={`${x.atkClass}${x.defClass}`}>
                      {CLASS_LABEL[x.atkClass] ?? x.atkClass}相性×{x.rate / 1000}
                    </b>
                  ))}
                  {(e.allTraits ? ['全特性'] : traitLabels(e.traits)).map((t) => (
                    <span key={t}>{t}</span>
                  ))}
                </span>
              </span>
              <BuffList list={(r.enemyBuffs[i] ?? []).filter((b) => showBuffs || !b.passive)} enemy face={face} />
            </button>
          )
        })}
      </div>
    </div>
  )
}
