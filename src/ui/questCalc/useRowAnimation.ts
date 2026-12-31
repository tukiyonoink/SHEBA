import { useLayoutEffect, useRef } from 'react'

/** ターンの枠の開閉アニメーション：追加したばかり（fresh）なら高さ 0 から開き、削除は閉じてから消す */
export function useRowAnimation(fresh: boolean, onShown: () => void, onRemove: () => void) {
  const row = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = row.current
    if (!fresh || !el) return
    // 高さ 0 からゆっくり開いて、どこに増えたかを分かるようにする
    el.animate(
      [
        { height: '0px', opacity: 0, overflow: 'hidden' },
        { height: `${el.offsetHeight}px`, opacity: 1, overflow: 'hidden' },
      ],
      { duration: 600, easing: 'ease-out' }
    ).onfinish = () => el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    onShown()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh])
  const leaving = useRef(false)
  /** 高さ 0 まで閉じてから消す */
  const remove = () => {
    const el = row.current
    if (leaving.current) return
    if (!el) return onRemove()
    leaving.current = true
    el.animate(
      [
        { height: `${el.offsetHeight}px`, opacity: 1, overflow: 'hidden' },
        { height: '0px', opacity: 0, overflow: 'hidden' },
      ],
      { duration: 450, easing: 'ease-in', fill: 'forwards' }
    ).onfinish = onRemove
  }
  return { row, remove }
}
