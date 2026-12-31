import { useSyncExternalStore } from 'react'

/** 左に敵、右に詳細を並べられる幅（PC） */
const WIDE = '(min-width: 1280px)'

export function useWide(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const m = window.matchMedia(WIDE)
      m.addEventListener('change', onChange)
      return () => m.removeEventListener('change', onChange)
    },
    () => window.matchMedia(WIDE).matches,
  )
}
