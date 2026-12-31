// スキル・宝具で付いたバフ・デバフの欄。
import type { ReactNode } from 'react'
import type { QcBuff } from '../../calc/questCalc'
import { buffValue } from '../../engine/describe'
import { FitLine } from './FitLine'

export const isDebuff = (b: QcBuff) => /^(down|sub)|donot|reduceHp/.test(b.type)

/** 同じスキル（宝具）で付いたものを 1 つの枠にまとめ、左にアイコン、右に効果を並べる（敵の枠は効果で色を分けない） */
export function BuffList({ list, enemy = false, face }: { list: QcBuff[]; enemy?: boolean; face: (uid: string, size?: number) => ReactNode }) {
  const groups = new Map<string, QcBuff[]>()
  for (const b of list) {
    const key = b.manual ? 'manual' : b.passive ? `${b.passive}:${b.actor}:${b.icon}` : `${b.actor}:${b.np ? 'np' : (b.slot ?? b.icon)}`
    groups.set(key, [...(groups.get(key) ?? []), b])
  }
  if (!groups.size) return null
  // 味方のクラススキル・アペンド・クラススコアは数が多いので、まとめて折りたたむ（敵のクラススキルは出したまま）
  const isLong = ([, [first]]: [string, QcBuff[]]) => first.passive === 'append' || first.passive === 'score' || (!enemy && first.passive === 'class')
  const long = [...groups].filter(isLong)
  const group = ([key, items]: [string, QcBuff[]]) => {
    const [first] = items
    const src = (
      <span className="qc-buff-src">
        {first.manual && <span className="qc-buff-np">手</span>}
        {first.passive === 'ce' && !first.icon && <span className="qc-buff-np">礼</span>}
        {first.passive === 'append' && <span className="qc-buff-np">ア</span>}
        {first.passive === 'score' && <span className="qc-buff-np">ス</span>}
        {first.passive === 'event' && <span className="qc-buff-np" title="イベント特攻">特</span>}
        {first.actor === 'mc' ? <span className="step-mc">マ</span> : first.actor && face(first.actor, 16)}
        {first.np ? <span className="qc-buff-np">宝</span> : first.icon && <img src={first.icon} alt="" width={16} height={16} />}
      </span>
    )
    const lines = (list: QcBuff[]) => (
      <span className={`qc-buff-list ${enemy ? 'foe' : ''}`}>
        {list.map((b, i) => {
          const left = [b.count && `${b.count}回`, b.turns && `${b.turns}T`].filter(Boolean).join('・')
          const body = (
            <>
              {b.label.replace('オーバーチャージ段階UP', 'OCアップ')} {buffValue(b.type, b.value)}
              {left && <small>（{left}）</small>}
            </>
          )
          return (
            <FitLine key={i} className={!enemy && isDebuff(b) ? 'down' : ''}>
              {body}
            </FitLine>
          )
        })}
      </span>
    )
    // 敵の枠は狭いので、1 つ目の効果だけ画像の右に置き、残りは下に幅いっぱいで並べる
    return (
      <span key={key} className="qc-buff-group">
        {enemy ? (
          <>
            <span className="qc-buff-first">
              {src}
              {lines(items.slice(0, 1))}
            </span>
            {items.length > 1 && lines(items.slice(1))}
          </>
        ) : (
          <>
            {src}
            {lines(items)}
          </>
        )}
      </span>
    )
  }
  return (
    <span className="qc-buffs">
      {[...groups].filter((g) => !isLong(g)).map(group)}
      {long.length > 0 && (
        <details className="qc-buff-more">
          <summary>その他</summary>
          {long.map(group)}
        </details>
      )}
    </span>
  )
}
