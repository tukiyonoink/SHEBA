// 礼装の凸数（0〜4）を、ゲームと同じ 4 つの星で表示・入力する。
// 星の上を左右にスワイプ（ドラッグ）すると、指のある星までが点く（いちばん左の星より左なら 0）。
// タップは、その星までを点ける。点いている一番右の星をタップするとすべて消える。
import { useRef } from 'react'
import starOff from '../../assets/star-off.png'
import starOn from '../../assets/star-on.png'

export function LimitStars({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const ref = useRef<HTMLSpanElement>(null)
  const drag = useRef<{ id: number; x: number; moved: boolean } | null>(null)

  /** 指の位置の星（1〜4）。いちばん左の星より左なら 0 */
  const starAt = (clientX: number): number => {
    const stars = ref.current?.querySelectorAll<HTMLElement>('.limit-star')
    if (!stars?.length) return value
    let n = 0
    stars.forEach((s, i) => {
      if (clientX >= s.getBoundingClientRect().left) n = i + 1
    })
    return n
  }
  const set = (v: number) => {
    if (v !== value) onChange(v)
  }

  return (
    <span
      ref={ref}
      className="limit-stars"
      role="slider"
      aria-label="凸数"
      aria-valuemin={0}
      aria-valuemax={4}
      aria-valuenow={value}
      aria-valuetext={value === 4 ? '限凸' : `${value}凸`}
      title={`凸数（${value === 4 ? '限凸' : `${value}凸`}）。星の上を左右にスワイプして変えます`}
      tabIndex={0}
      onPointerDown={(ev) => {
        if (ev.button !== 0) return
        ev.currentTarget.setPointerCapture(ev.pointerId)
        drag.current = { id: ev.pointerId, x: ev.clientX, moved: false }
      }}
      onPointerMove={(ev) => {
        const d = drag.current
        if (!d || d.id !== ev.pointerId) return
        if (!d.moved && Math.abs(ev.clientX - d.x) < 6) return
        d.moved = true
        set(starAt(ev.clientX))
      }}
      onPointerUp={(ev) => {
        const d = drag.current
        drag.current = null
        if (!d || d.moved) return
        // タップ：その星まで点ける。点いている一番右の星ならすべて消す
        const n = starAt(ev.clientX)
        set(n === value ? 0 : n)
      }}
      onPointerCancel={() => {
        drag.current = null
      }}
      onKeyDown={(ev) => {
        const step = ev.key === 'ArrowRight' || ev.key === 'ArrowUp' ? 1 : ev.key === 'ArrowLeft' || ev.key === 'ArrowDown' ? -1 : 0
        if (!step) return
        ev.preventDefault()
        set(Math.min(4, Math.max(0, value + step)))
      }}
    >
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={`limit-star ${i <= value ? 'lit' : ''}`}>
          <img src={i <= value ? starOn : starOff} alt="" draggable={false} />
        </span>
      ))}
      <small className="limit-text">{value === 4 ? '限凸' : `${value}凸`}</small>
    </span>
  )
}
