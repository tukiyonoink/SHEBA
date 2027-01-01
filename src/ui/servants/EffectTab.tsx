// 検索タブ：系統を選ぶと、詳細絞り込みと、その効果を持つサーヴァント（数値つき）が下に出る。
import { useMemo, useState } from 'react'
import { skillIconUrl } from '../../data/assets'
import { getEffectIndex } from '../../data/atlas'
import { buffTotals, EFFECT_CATEGORIES, matchCategory, SPECIAL_BUFF, SPECIAL_NP, TARGET_LABEL, type EffectRow, type EffectTarget } from '../../data/effectIndex'
import type { AppState } from '../../state/store'
import { AssetImg, CLASS_ORDER, classKey, Face, Section, useAsync, useBasicServants } from '../shared/common'
import { ClassIcon, FilterChips } from './ServantGrid'

const keyLabel = (key: string) =>
  key.startsWith(SPECIAL_NP) ? `特攻宝具〔${key.slice(SPECIAL_NP.length)}〕` : key.startsWith(SPECIAL_BUFF) ? `特攻付与〔${key.slice(SPECIAL_BUFF.length)}〕` : key

const KIND_LABEL = ['スキル', '宝具', 'クラススキル']
const NP_CARD_LABEL = { buster: 'Buster', arts: 'Arts', quick: 'Quick' } as const
const RANGE_LABEL = { all: '全体', one: '単体', support: '補助' } as const
const PAGE = 60

export function EffectTab({ state }: { state: AppState }) {
  const index = useAsync(getEffectIndex, [])
  const { data: basics } = useBasicServants()
  const byId = useMemo(() => new Map((basics ?? []).map((b) => [b.id, b])), [basics])
  /** 選んでいる系統 */
  const [catLabel, setCatLabel] = useState<string | null>(null)
  /** 系統の中で絞る効果（選ばなければ全部） */
  const [picked, setPicked] = useState<string[]>([])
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
  /** 累計が多い順に並べる（既定はレア度順） */
  const [byTotal, setByTotal] = useState(false)

  const category = EFFECT_CATEGORIES.find((c) => c.label === catLabel)
  // 持つサーヴァントがいない系統は押せない（宝具だけの系統はアイコンが無いので、アイコンの有無では決めない）
  const present = useMemo(() => new Set(EFFECT_CATEGORIES.filter((c) => (index.data ?? []).some((r) => matchCategory(r, c).length)).map((c) => c.label)), [index.data])
  /** 選んでいる系統の中の効果（多い順） */
  const subKeys = useMemo(() => {
    if (!category) return []
    const count = new Map<string, number>()
    for (const r of index.data ?? []) for (const [k] of matchCategory(r, category)) count.set(k, (count.get(k) ?? 0) + 1)
    return [...count].sort((a, b) => b[1] - a[1]).map(([k]) => k)
  }, [index.data, category])

  const owned = useMemo(() => new Set(state.owned.map((e) => e.svtId)), [state.owned])
  const results = useMemo(() => {
    if (!category) return []
    const matched = new Map<number, { row: EffectRow; hit: EffectRow['e'] }[]>()
    for (const r of index.data ?? []) {
      if (kinds.length && !kinds.includes(r.k)) continue
      if (cts.length && !(r.ct !== undefined && cts.includes(r.ct))) continue
      const hit = matchCategory(r, category).filter(([k, t, turn]) => (!picked.length || picked.includes(k)) && (!targets.length || (t && targets.includes(t))) && (!turns.length || turns.includes(turn)))
      if (!hit.length) continue
      matched.set(r.s, [...(matched.get(r.s) ?? []), { row: r, hit }])
    }
    return [...matched]
      .flatMap(([id, m]) => {
        const b = byId.get(id)
        if (!b) return []
        if (rarities.length && !rarities.includes(b.rarity)) return []
        if (classes.length && !classes.includes(classKey(b.className))) return []
        if (cards.length && !(b.npCard && cards.includes(b.npCard))) return []
        if (ranges.length && !(b.npTarget && ranges.includes(b.npTarget))) return []
        if (ownedOnly && !owned.has(id)) return []
        const totals = buffTotals(m.map((x) => ({ k: x.row.k, e: x.hit }))).sort((x, y) => subKeys.indexOf(x.key) - subKeys.indexOf(y.key))
        return [{ b, rows: m.sort((x, y) => x.row.k - y.row.k), totals, score: totals.reduce((sum, t) => sum + t.value, 0) }]
      })
      .sort((x, y) => (byTotal ? y.score - x.score : 0) || y.b.rarity - x.b.rarity || y.b.collectionNo - x.b.collectionNo)
  }, [index.data, byId, category, picked, kinds, targets, turns, cts, rarities, classes, cards, ranges, ownedOnly, owned, byTotal, subKeys])

  const choose = (label: string) => {
    setLimit(PAGE)
    setPicked([])
    setCatLabel((c) => (c === label ? null : label))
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
      <Section title="効果で探す">
        {index.loading && <p className="muted">読み込み中…</p>}
        {index.error && <p className="error">読み込み失敗: {index.error}</p>}
        <div className="cat-grid">
          {EFFECT_CATEGORIES.map((c) => (
            <button key={c.label} className={`cat-btn ${catLabel === c.label ? 'on' : ''}`} aria-pressed={catLabel === c.label} disabled={!!index.data && !present.has(c.label)} onClick={() => choose(c.label)}>
              <AssetImg src={skillIconUrl(c.icon)} alt="" loading="lazy" />
              {c.label}
            </button>
          ))}
        </div>
      </Section>

      {category && (
        <>
          <Section
            title="詳細絞り込み"
            actions={
              <button className="mini" onClick={clearFilters}>
                絞り込みを解除
              </button>
            }
          >
            <table className="filter-table">
              <tbody>
                {subKeys.length > 1 && filterRow('効果', <FilterChips options={subKeys.map((k): [string, string] => [k, keyLabel(k)])} value={picked} onChange={setPicked} />)}
                {filterRow('スキル/宝具', <FilterChips options={KIND_LABEL.map((l, i) => [i, l])} value={kinds} onChange={setKinds} />)}
                {filterRow('対象範囲', <FilterChips options={Object.entries(TARGET_LABEL) as [EffectTarget, string][]} value={targets} onChange={setTargets} />)}
                {filterRow('持続', <FilterChips options={[6, 5, 3, 2, 1].map((n) => [n, `${n}T`])} value={turns} onChange={setTurns} />)}
                {filterRow('最小CT', <FilterChips options={[10, 8, 7, 6, 5, 4, 3, 1].map((n) => [n, String(n)])} value={cts} onChange={setCts} />)}
                {filterRow('レア度', <FilterChips options={[5, 4, 3, 2, 1, 0].map((r) => [r, `★${r}`])} value={rarities} onChange={setRarities} />)}
                {filterRow(
                  'クラス',
                  <FilterChips options={CLASS_ORDER.map((c): [string, React.ReactNode] => [c, <ClassIcon key={c} className={c} />])} value={classes} onChange={setClasses} />,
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

          <Section title={`${category.label}：サーヴァント（${results.length}）`}>
            {results.length === 0 && !index.loading && <p className="muted">該当するサーヴァントがいません。</p>}
            {results.some((r) => r.totals.length > 0) && (
              <>
                <label>
                  <input type="checkbox" checked={byTotal} onChange={(e) => setByTotal(e.target.checked)} />
                  累計が多い順に並べる
                </label>
                <p className="muted">
                  <small>累計は、絞り込みに合うスキル・クラススキル・宝具の値の合計です（スキル Lv10、宝具 Lv1・OC1。宝具が複数あるときは大きいほう）。持続ターンや条件は考えません。</small>
                </p>
              </>
            )}
            <table className="effect-result">
              <thead>
                <tr>
                  <th>サーヴァント</th>
                  <th>効果</th>
                </tr>
              </thead>
              <tbody>
                {results.slice(0, limit).map(({ b, rows, totals }) => (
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
                      {totals.length > 0 && (
                        <ul className="effect-total">
                          {totals.map((t) => (
                            <li key={t.key + t.unit}>
                              <small className="muted">累計</small> {keyLabel(t.key)}{' '}
                              <strong>
                                {t.value}
                                {t.unit}
                              </strong>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td>
                      {rows.map(({ row: r, hit }, i) => (
                        <div key={i} className="effect-skill">
                          <strong>
                            【{r.c && <span className={`c-${r.c[0]}`}>{NP_CARD_LABEL[r.c]} </span>}
                            {r.n}】
                          </strong>
                          <small className="muted">
                            {KIND_LABEL[r.k]}
                            {r.ct !== undefined ? `・CT${r.ct}` : ''}
                          </small>
                          <ul className="effect-values">
                            {hit
                              .filter(([, t, , v]) => t || v)
                              .map(([k, t, turn, v], j) => (
                                <li key={j}>
                                  {keyLabel(k)} {v}
                                  <small className="muted">
                                    {' '}
                                    {[t && TARGET_LABEL[t], turn ? `${turn}T` : ''].filter(Boolean).join('・')}
                                  </small>
                                </li>
                              ))}
                          </ul>
                          <div className="muted">{r.d}</div>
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
