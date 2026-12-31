import { useEffect, useRef, useState, type PointerEvent } from 'react'

export interface ManualMenuAt {
  x: number
  y: number
  /** 騎の uid か `e敵の番号` */
  key: string
}

/** 味方・敵の右クリック（指は長押し）で開くメニューの状態と、開くための操作 */
export function useManualMenu() {
  const [manualMenu, setManualMenu] = useState<ManualMenuAt | null>(null)
  useEffect(() => {
    if (!manualMenu) return
    const close = (e: KeyboardEvent) => e.key === 'Escape' && setManualMenu(null)
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [manualMenu])
  const press = useRef<{ timer?: number; fired: boolean }>({ fired: false })
  const cancelPress = () => window.clearTimeout(press.current.timer)
  const manualHandlers = (key: string) => ({
    onContextMenu: (ev: { preventDefault: () => void; clientX: number; clientY: number }) => {
      ev.preventDefault()
      cancelPress()
      setManualMenu({ x: ev.clientX, y: ev.clientY, key })
    },
    // 右クリックの無い端末（iOS）は長押しで開く
    onPointerDown: (ev: PointerEvent<HTMLElement>) => {
      press.current.fired = false
      if (ev.pointerType !== 'touch') return
      const { clientX: x, clientY: y } = ev
      cancelPress()
      press.current.timer = window.setTimeout(() => {
        press.current.fired = true
        setManualMenu({ x, y, key })
      }, 500)
    },
    onPointerUp: cancelPress,
    onPointerLeave: cancelPress,
    onPointerCancel: cancelPress,
  })
  return { manualMenu, setManualMenu, manualHandlers, press }
}
