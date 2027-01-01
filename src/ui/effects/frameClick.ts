import type { MouseEvent } from 'react'

/** 枠の中の空いた所を押したときも切り替える（中のボタンや入力欄は、それぞれの動きのまま） */
export const frameClick = (toggle: () => void) => (ev: MouseEvent) => {
  if ((ev.target as Element).closest('button, input, label')) return
  ev.stopPropagation()
  toggle()
}
