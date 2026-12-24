// 検索タブ：効果を選ぶと、その効果を持つサーヴァントを一覧にする。
import { useMemo, useState } from 'react'
import { getEffectIndex } from '../data/atlas'
import { EFFECT_CATEGORIES, SPECIAL_BUFF, SPECIAL_NP, TARGET_LABEL } from '../data/effectIndex'
import type { EffectCategory, EffectRow, EffectTarget } from '../data/effectIndex'
import type { AppState } from '../store'
import { CLASS_ORDER, Face, Section, useAsync, useBasicServants } from './common'
import { ClassIcon, FilterChips } from './ServantGrid'

const KIND_LABEL = ['スキル', '宝具', 'クラススキル']
const NP_CARD_LABEL = { buster: 'Buster', arts: 'Arts', quick: 'Quick' } as const
const RANGE_LABEL = { all: '全体', one: '単体', support: '補助' } as const
const PAGE = 60

export function EffectTab({ state }: { state: AppState }) {
  const index = useAsync(getEffectIndex, [])
  const { data: basics } = useBasicServants()
  const byId = useMemo(() => new Map((basics ?? []).map((b) => [b.id, b])), [basics])
  const [picked, setPicked] = useState<string[]>([])
  const [and, setAnd] = useState(true)
  const [kinds, setKinds] = useState<number[]>([])
  const [targets, setTargets] = useState<EffectTarget[]>([])
  const [turns, setTurns] = useState<number[]>([])
  const [cts, setCts] = useState<number[]>([])
  const [rarities, setRarities] = useState<number[]>([])
  const [classes, setClasses] = useState<string[]>([])
  const [cards, setCards] = useState<string[]>([])
  const [ranges, setRanges] = useState<string[]>([])
  const [ownedOnly, setOwnedOnly] = useState(false)
  const [limit, setLimit] = useState(PAGE)

  // 特攻は、データに出てくるものだけを並べる
  const categories = useMemo((): EffectCategory[] => {
    const special = (prefix: string, label: string): EffectCategory => {
      const count = new Map<string, number>()
      for (const r of index.data ?? []) for (const [k] of r.e) if (k.startsWith(prefix)) count.set(k, (count.get(k) ?? 0) + 1)
      const effects = [...count].sort((a, b) => b[1] - a[1]).map(([key]) => ({ key, label: key.slice(prefix.length) }))
      return { label, effects }
    }
    // 持つサーヴァントがいない効果は出さない
    const present = new Set((index.data ?? []).flatMap((r) => r.e.map(([k]) => k)))
    const fixed = EFFECT_CATEGORIES.map((c) => ({ ...c, effects: c.effects.filter((e) => present.has(e.key)) })).filter((c) => c.effects.length)
    return [...fixed, special(SPECIAL_NP, '特攻宝具'), special(SPECIAL_BUFF, '特攻付与')]
  }, [index.data])
  const labelOf = useMemo(() => new Map(categories.flatMap((c) => c.effects.map((e) => [e.key, c.label.startsWith('特攻') ? `${c.label}〔${e.label}〕` : e.label]))), [categories])

  const owned = useMemo(() => new Set(state.owned.map((e) => e.svtId)), [state.owned])
  const results = useMemo(() => {
    if (!picked.length) return []
    const matched = new Map<number, { rows: EffectRow[]; keys: Set<string> }>()
    for (const r of index.data ?? []) {
      if (kinds.length && !kinds.includes(r.k)) continue
      if (cts.length && !(r.ct !== undefined && cts.includes(r.ct))) continue
      const hit = r.e.filter(([k, t, turn]) => picked.includes(k) && (!targets.length || (t && targets.includes(t))) && (!turns.length || turns.includes(turn)))
      if (!hit.length) continue
      const m = matched.get(r.s) ?? { rows: [], keys: new Set<string>() }
      m.rows.push(r)
      for (const [k] of hit) m.keys.add(k)
      matched.set(r.s, m)
    }
    return [...matched]
      .flatMap(([id, m]) => {
        const b = byId.get(id)
        if (!b || (and && m.keys.size < picked.length)) return []
        if (rarities.length && !rarities.includes(b.rarity)) return []
        if (classes.length && !classes.includes(CLASS_ORDER.includes(b.className) ? b.className : 'other')) return []
        if (cards.length && !(b.npCard && cards.includes(b.npCard))) return []
        if (ranges.length && !(b.npTarget && ranges.includes(b.npTarget))) return []
        if (ownedOnly && !owned.has(id)) return []
        return [{ b, rows: m.rows.sort((x, y) => x.k - y.k) }]
      })
      .sort((x, y) => y.b.rarity - x.b.rarity || y.b.collectionNo - x.b.collectionNo)
  }, [index.data, byId, picked, and, kinds, targets, turns, cts, rarities, classes, cards, ranges, ownedOnly, owned])

  const toggle = (key: string) => {
    setLimit(PAGE)
    setPicked((p) => (p.includes(key) ? p.filter((x) => x !== key) : [...p, key]))
  }
  const clearFilters = () => {
    for (const set of [setKinds, setTurns, setCts, setRarities]) set([])
    setTargets([])
    setClasses([])
    setCards([])
    setRanges([])
    setOwnedOnly(false)
  }
  const filterRow = (label: string, chips: React.ReactNode) => (
    <tr>
      <th>{label}</th>
      <td>{chips}</td>
    </tr>
  )

  return (
    <div className="effect-tab">
      <Section title="スキル・宝具の効果で探す">
        {index.loading && <p className="muted">読み込み中…</p>}
        {index.error && <p className="error">読み込み失敗: {index.error}</p>}
        <div className="row wrap">
          <span className="calc-seg">
            <button className={and ? 'on' : ''} onClick={() => setAnd(true)}>
              AND
            </button>
            <button className={and ? '' : 'on'} onClick={() => setAnd(false)}>
              OR
            </button>
          </span>
          <span className="muted small">{and ? '選んだ効果をすべて持つ' : '選んだ効果のどれかを持つ'}</span>
          {picked.length > 0 && (
            <button className="mini" onClick={() => setPicked([])}>
              選択を解除（{picked.length}）
            </button>
          )}
        </div>
        {categories.map((c) => {
          const buttons = (
            <div className="effect-grid">
              {c.effects.map((e) => (
                <button key={e.key} className={`effect-btn ${picked.includes(e.key) ? 'on' : ''}`} aria-pressed={picked.includes(e.key)} onClick={() => toggle(e.key)}>
                  {e.label}
                </button>
              ))}
            </div>
          )
          // 特攻は数が多いので閉じておく
          return c.label.startsWith('特攻') ? (
            <details key={c.label} className="effect-group">
              <summary className="effect-head">{c.label}</summary>
              {buttons}
            </details>
          ) : (
            <div key={c.label} className="effect-group">
              <h3 className="effect-head">{c.label}</h3>
              {buttons}
            </div>
          )
        })}
      </Section>

      {picked.length > 0 && (
        <>
          <Section
            title="詳細絞り込み"
            actions={
              <button className="mini" onClick={clearFilters}>
                絞り込みを解除
              </button>
            }
          >
            <p className="small">{picked.map((k) => labelOf.get(k) ?? k).join(and ? ' かつ ' : ' または ')}</p>
            <table className="filter-table">
              <tbody>
                {filterRow('スキル/宝具', <FilterChips options={KIND_LABEL.map((l, i) => [i, l])} value={kinds} onChange={setKinds} />)}
                {filterRow('対象範囲', <FilterChips options={Object.entries(TARGET_LABEL) as [EffectTarget, string][]} value={targets} onChange={setTargets} />)}
                {filterRow('持続', <FilterChips options={[6, 5, 3, 2, 1].map((n) => [n, `${n}T`])} value={turns} onChange={setTurns} />)}
                {filterRow('最小CT', <FilterChips options={[10, 8, 7, 6, 5, 4, 3, 1].map((n) => [n, String(n)])} value={cts} onChange={setCts} />)}
                {filterRow('レア度', <FilterChips options={[5, 4, 3, 2, 1, 0].map((r) => [r, `★${r}`])} value={rarities} onChange={setRarities} />)}
                {filterRow(
                  'クラス',
                  <FilterChips options={[...CLASS_ORDER.map((c): [string, React.ReactNode] => [c, <ClassIcon key={c} className={c} />]), ['other', 'その他']]} value={classes} onChange={setClasses} />,
                )}
                {filterRow('タイプ', <FilterChips options={(['buster', 'quick', 'arts'] as const).map((c) => [c, <span key={c} className={`c-${c[0]}`}>{NP_CARD_LABEL[c]}</span>])} value={cards} onChange={setCards} />)}
                {filterRow('範囲', <FilterChips options={(['all', 'one', 'support'] as const).map((c) => [c, RANGE_LABEL[c]])} value={ranges} onChange={setRanges} />)}
              </tbody>
            </table>
            <label>
              <input type="checkbox" checked={ownedOnly} onChange={(e) => setOwnedOnly(e.target.checked)} />
              所持サーヴァントだけ
            </label>
          </Section>

          <Section title={`サーヴァント（${results.length}）`}>
            {results.length === 0 && !index.loading && <p className="muted">該当するサーヴァントがいません。</p>}
            <table className="effect-result">
              <thead>
                <tr>
                  <th>サーヴァント</th>
                  <th>効果</th>
                </tr>
              </thead>
              <tbody>
                {results.slice(0, limit).map(({ b, rows }) => (
                  <tr key={b.id}>
                    <td className="effect-svt">
                      <Face src={b.face} size={52} />
                      <div>
                        <ClassIcon className={b.className} size={18} />
                        {b.name}
                      </div>
                      <small className="muted">
                        ★{b.rarity}
                        {owned.has(b.id) ? '・所持' : ''}
                      </small>
                    </td>
                    <td>
                      {rows.map((r, i) => (
                        <div key={i} className="effect-skill">
                          <strong>
                            【{r.c && <span className={`c-${r.c[0]}`}>{NP_CARD_LABEL[r.c]} </span>}
                            {r.n}】
                          </strong>
                          <small className="muted">
                            {KIND_LABEL[r.k]}
                            {r.ct !== undefined ? `・CT${r.ct}` : ''}
                          </small>
                          <div>{r.d}</div>
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {results.length > limit && <button onClick={() => setLimit((n) => n + PAGE)}>さらに表示（残り {results.length - limit}）</button>}
          </Section>
        </>
      )}
    </div>
  )
}
