import type { ImgHTMLAttributes } from 'react'
import { bundledAsset } from '../../data/assets'
import { useEffect, useState, type ReactNode } from 'react'
import { getBasicServants } from '../../data/atlas'

export const CLASS_LABEL: Record<string, string> = {
  saber: 'セイバー',
  archer: 'アーチャー',
  lancer: 'ランサー',
  rider: 'ライダー',
  caster: 'キャスター',
  assassin: 'アサシン',
  berserker: 'バーサーカー',
  shielder: 'シールダー',
  ruler: 'ルーラー',
  alterEgo: 'アルターエゴ',
  avenger: 'アヴェンジャー',
  moonCancer: 'ムーンキャンサー',
  foreigner: 'フォーリナー',
  pretender: 'プリテンダー',
  beast: 'ビースト',
}

/** クラスの表示順 */
export const CLASS_ORDER = [
  'saber',
  'archer',
  'lancer',
  'rider',
  'caster',
  'assassin',
  'berserker',
  'shielder',
  'ruler',
  'avenger',
  'alterEgo',
  'moonCancer',
  'foreigner',
  'pretender',
  'beast',
]

/** 一覧でのクラス分け。ビースト系の別クラス（beastEresh・unBeastOlgaMarie）はビーストに入れる */
export const classKey = (className: string) => (/beast/i.test(className) ? 'beast' : CLASS_ORDER.includes(className) ? className : 'other')

export const ATTRIBUTE_LABEL: Record<string, string> = {
  human: '人',
  sky: '天',
  earth: '地',
  star: '星',
  beast: '獣',
  void: '無',
}

/** 非同期データ読み込み用の小さなフック */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data?: T; error?: string; loading: boolean } {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true })
  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true }))
    fn()
      .then((data) => alive && setState({ data, loading: false }))
      .catch((e: unknown) => alive && setState({ error: e instanceof Error ? e.message : String(e), loading: false }))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return state
}

export function useBasicServants() {
  return useAsync(getBasicServants, [])
}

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
