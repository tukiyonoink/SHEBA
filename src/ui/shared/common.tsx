import type { ImgHTMLAttributes } from 'react'
import { bundledAsset } from '../../data/assets'
import type { ReactNode } from 'react'

export function Face({ src, size = 36 }: { src?: string; size?: number }) {
  if (!src) return <span className="face placeholder" style={{ width: size, height: size }} />
  return <img className="face" src={src} width={size} height={size} loading="lazy" alt="" />
}

export function NumberInput({
  value,
  onChange,
  min,
  max,
  width = 56,
  title,
}: {
  value: number
  onChange: (v: number) => void
  min?: number
  max?: number
  width?: number
  title?: string
}) {
  return (
    <input
      type="number"
      title={title}
      value={value}
      min={min}
      max={max}
      style={{ width }}
      onChange={(e) => {
        const v = Number(e.target.value)
        if (Number.isNaN(v)) return
        onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v)))
      }}
    />
  )
}

export function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="section">
      <div className="section-head">
        <h2>{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  )
}

/** サイトに同梱した画像を出す。無いとき（開発中など）は元の URL を読む */
export function AssetImg({ src, ...props }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  return (
    <img
      {...props}
      src={bundledAsset(src)}
      onError={(e) => {
        if (e.currentTarget.getAttribute('src') !== src) e.currentTarget.src = src
      }}
    />
  )
}
