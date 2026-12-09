import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { getBasicServants } from '../data/atlas'
import type { BasicServant } from '../data/atlasTypes'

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

export const ATTRIBUTE_LABEL: Record<string, string> = {
  human: '人',
  sky: '天',
  earth: '地',
  star: '星',
  beast: '獣',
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

export function ServantPicker({ onPick, label = '追加' }: { onPick: (s: BasicServant) => void; label?: string }) {
  const { data, error, loading } = useBasicServants()
  const [q, setQ] = useState('')
  const [cls, setCls] = useState('')
  const results = useMemo(() => {
    if (!data) return []
    const query = q.trim()
    if (!query && !cls) return []
    return data
      .filter((s) => (!cls || s.className === cls) && (!query || s.name.includes(query) || String(s.collectionNo) === query))
      .slice(0, 40)
  }, [data, q, cls])
  if (loading) return <p className="muted">サーヴァント一覧を読み込み中…</p>
  if (error) return <p className="error">読み込み失敗: {error}</p>
  return (
    <div className="picker">
      <div className="row">
        <input placeholder="名前または図鑑番号で検索" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={cls} onChange={(e) => setCls(e.target.value)}>
          <option value="">全クラス</option>
          {Object.entries(CLASS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {results.length > 0 && (
        <ul className="pick-list">
          {results.map((s) => (
            <li key={s.id}>
              <button className="pick" onClick={() => onPick(s)}>
                <Face src={s.face} size={32} />
                <span>
                  No.{s.collectionNo} {s.name}
                  <small className="muted">
                    {' '}
                    {CLASS_LABEL[s.className] ?? s.className} ★{s.rarity}
                  </small>
                </span>
                <span className="pick-label">{label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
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
