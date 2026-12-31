import { type ReactNode, useRef, useLayoutEffect } from 'react'

/** 1 行に収まらない文は、収まる大きさまで文字を小さくする */
export function FitLine({ className, children }: { className: string; children: ReactNode} ) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      // 文字の大きさ（高さ）はそろえ、1 行に収まらない行は横幅だけ詰める
      el.style.width = el.style.transform = ''
      let scale = 1
      // 丸めで少しはみ出すことがあるので、収まるまで繰り返す
      for (let i = 0; i < 4 && el.clientWidth > 0 && el.scrollWidth > el.clientWidth; i++) {
        scale *= (el.clientWidth / el.scrollWidth) * (i ? 0.99 : 1)
        el.style.width = `${100 / scale}%`
        el.style.transform = `scaleX(${scale})`
      }
    }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(el.parentElement!)
    return () => watch.disconnect()
  })
  return (
    <span ref={ref} className={className}>
      {children}
    </span>
  )
}
