// 検索タブ：系統を選ぶと、詳細絞り込みと、その効果を持つサーヴァント（数値つき）が下に出る。
// 「累計」を選ぶと、詳細絞り込みで選んだ効果の値を足し合わせた順に出る。
import { useMemo, useState } from 'react'
import { skillIconUrl } from '../../data/assets'
import { getEffectIndex } from '../../data/atlas'
import { amountValue, CARD_COLORS, matchesSelection, CATEGORY_GROUPS, EFFECT_CATEGORIES, isSumKey, keyIcon, largestAmount, matchCategory, MULTI_COLOR, SPECIAL_ALL, SPECIAL_BUFF, SPECIAL_NP, SUM_FILTER_ROWS, SUM_ROWS, sumEffects, TARGET_LABEL, VALUELESS_KEYS, type Bounds, type CardMode, type EffectRow, type EffectTarget } from '../../data/effectIndex'
import type { AppState } from '../../state/store'
import { AssetImg, CLASS_ORDER, classKey, Face, Section, useAsync, useBasicServants } from '../shared/common'
import { ClassIcon, FilterChips } from './ServantGrid'

/** 効果の短い呼び名（無いものは分類キーのまま） */
const SHORT_LABEL: Record<string, string> = {
  [SPECIAL_ALL]: '特攻アップ',
  バスター性能アップ: 'Bアップ',
  バスター耐性ダウン: 'B耐性ダウン',
  クイック性能アップ: 'Qアップ',
  クイック耐性ダウン: 'Q耐性ダウン',
  アーツ性能アップ: 'Aアップ',
  アーツ耐性ダウン: 'A耐性ダウン',
  EX性能アップ: 'EXアップ',
  攻撃力アップ: '攻撃アップ',
  防御力ダウン: '防御ダウン',
  宝具威力アップ: '宝具アップ',
  宝具威力アップブースト: '宝具ブースト',
  クリ威力アップ: 'クリアップ',
  毎ターンNP獲得: '毎TのNP',
  NP獲得量アップ: 'NP効率',
  被ダメNP獲得量アップ: '被ダメNP',
  毎ターンスター獲得: '毎Tの星',
  スター獲得: '星獲得',
  スター集中度アップ: '星集中',
  スター集中度ダウン: '星集中ダウン',
  スター発生率アップ: '星発生',
  スキルCT短縮: 'CT短縮',
  防御無視付与: '防御無視',
  防御無視攻撃: '無視宝具',
}
const keyLabel = (key: string) =>
  SHORT_LABEL[key] ? SHORT_LABEL[key] : key.startsWith(SPECIAL_NP) ? `特攻宝具〔${key.slice(SPECIAL_NP.length)}〕` : key.startsWith(SPECIAL_BUFF) ? `特攻付与〔${key.slice(SPECIAL_BUFF.length)}〕` : key

const KIND_LABEL = ['スキル', '宝具', 'クラススキル']
const NP_CARD_LABEL = { buster: 'Buster', arts: 'Arts', quick: 'Quick' } as const
const RANGE_LABEL = { all: '全体', one: '単体', support: '補助' } as const
/** 効果の選択肢の表示（アイコンがあれば付ける） */
const keyChip = (key: string) => {
  const icon = keyIcon(key)
  return (
    <span className="key-chip">
      {icon !== undefined && <AssetImg src={skillIconUrl(icon)} alt="" width={18} height={18} loading="lazy" />}
      {keyLabel(key)}
    </span>
  )
}
const PAGE = 60
/** 数値で絞る入力欄の値 [以上, 以下]（空は指定なし） */
type RangeText = Record<string, [string, string]>
const toBounds = (ranges: RangeText): Bounds =>
  Object.fromEntries(Object.entries(ranges).map(([k, [min, max]]) => [k, { min: min === '' ? undefined : Number(min), max: max === '' ? undefined : Number(max) }]))
/** 効果の選択肢。数値入力をするときは、右に以上・以下の欄を出す */
function EffectChips({ keys, value, onChange, ranges, onRange }: { keys: string[]; value: string[]; onChange: (v: string[]) => void; ranges: RangeText | null; onRange: (key: string, v: [string, string]) => void }) {
  return (
    <div className="chips">
      {keys.map((key) => {
        const on = value.includes(key)
        const range = ranges?.[key] ?? ['', '']
        return (
          <span key={key} className="effect-chip">
            <button type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== key) : [...value, key])}>
              {keyChip(key)}
            </button>
            {ranges && !VALUELESS_KEYS.includes(key) && (
              <span className="effect-range">
                {(['以上', '以下'] as const).map((side, i) => (
                  <label key={side}>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      aria-label={`${keyLabel(key)} ${side}`}
                      value={range[i]}
                      onChange={(ev) => {
                        onRange(key, i ? [range[0], ev.target.value] : [ev.target.value, range[1]])
                        // 数値を入れた効果は、選んだことにする
                        if (ev.target.value !== '' && !on) onChange([...value, key])
                      }}
                    />
                    {side}
                  </label>
                ))}
              </span>
            )}
          </span>
        )
      })}
    </div>
  )
}
/** 計算式の B・Q・A・EX に色を付ける。その色の効果を選んでいれば明るく、いなければ薄くする */
function Formula({ text, selected }: { text: string; selected: string[] }) {
  return (
    <small className="card-formula">
      {text.split(/(EX|B|Q|A)/).map((part, i) => {
        const color = CARD_COLORS.find((c) => c.label === part)
        if (!color) return part
        return (
          <span key={i} className={`formula-${part} ${color.keys.some((k) => selected.includes(k)) ? 'on' : ''}`}>
            {part}
          </span>
        )
      })}
    </small>
  )
}
const CARD_MODES: [CardMode, string, string][] = [
  ['main', '最大量の1色（とEX）', '(B or Q or A) + EX'],
  ['one', '色とEXの中から最大量', 'B or Q or A or EX'],
  ['all', '全色を合計', 'B + Q + A + EX'],
]
/** 初めに選んでおく「スキル/宝具」（スキルだけ） */
const DEFAULT_KINDS = [0]
/** 対象範囲の囲み */
const BUFF_TARGETS: EffectTarget[] = ['party', 'others', 'one']
const DEBUFF_TARGETS: EffectTarget[] = ['enemyAll', 'enemy']

/** 枠で囲んだ選択肢。枠（見出し）を押すと中身をまとめて選ぶ・外す */
function ChipBox({ title, all, value, onChange, extra, children }: { title: string; all: string[]; value: string[]; onChange: (v: string[]) => void; extra?: React.ReactNode; children: React.ReactNode }) {
  const on = all.every((k) => value.includes(k))
  const rest = value.filter((k) => !all.includes(k))
  const toggle = () => onChange(on ? rest : [...rest, ...all])
  return (
    <div
      className={`chip-box ${on ? 'on' : ''}`}
      onClick={(ev) => {
        // 中のボタンや内側の枠を押したときは、それぞれの動きだけにする
        const hit = (ev.target as Element).closest('button, input, label, .chip-box')
        if (hit === ev.currentTarget) toggle()
      }}
    >
      <div className="chip-box-head">
        <button type="button" className="chip-box-title" aria-pressed={on} onClick={toggle}>
          {title}
        </button>
        {extra}
      </div>
      {children}
    </div>
  )
}
/** 効果を足し合わせる「累計」の項目（系統と同じ表に並べる） */
const SUM = '累計'

export function EffectTab({ state }: { state: AppState }) {
  const index = useAsync(getEffectIndex, [])
  const { data: basics } = useBasicServants()
  const byId = useMemo(() => new Map((basics ?? []).map((b) => [b.id, b])), [basics])
  /** 選んでいる系統 */
  const [catLabel, setCatLabel] = useState<string | null>(null)
  /** 系統の中で絞る効果（選ばなければ全部） */
  const [picked, setPicked] = useState<string[]>([])
  const [kinds, setKinds] = useState<number[]>(DEFAULT_KINDS)
  const [targets, setTargets] = useState<EffectTarget[]>([])
  const [turns, setTurns] = useState<number[]>([])
  const [cts, setCts] = useState<number[]>([])
  const [rarities, setRarities] = useState<number[]>([])
  const [classes, setClasses] = useState<string[]>([])
  const [cards, setCards] = useState<string[]>([])
  const [ranges, setRanges] = useState<string[]>([])
  const [ownedOnly, setOwnedOnly] = useState(false)
  const [limit, setLimit] = useState(PAGE)
  /** 累計で足し合わせる効果（選んでいるときは系統の代わりにこれで探す） */
  const [sumKeys, setSumKeys] = useState<string[]>([])
  const [order, setOrder] = useState<'amount' | 'rarity'>('amount')
  /** 防御・回復系より下を開く */
  const [showMore, setShowMore] = useState(false)
  /** 累計の攻撃力・カードは、選んだ効果をすべて持つ騎に絞る（and）か、どれかでよい（or） */
  const [allOf, setAllOf] = useState<Record<string, boolean>>({})
  /** 効果を数値でも絞る */
  const [numeric, setNumeric] = useState(false)
  const [amounts, setAmounts] = useState<RangeText>({})
  /** 累計のカードの合計のしかた */
  const [cardMode, setCardMode] = useState<CardMode>('main')
  /** カードの中で、複合色バフだけに絞る */
  const [multiColor, setMultiColor] = useState(false)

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

  const summing = catLabel === SUM
  const active = summing || !!category

  const owned = useMemo(() => new Set(state.owned.map((e) => e.svtId)), [state.owned])
  const results = useMemo(() => {
    if (summing ? !sumKeys.length : !category) return []
    const bounds = numeric ? toBounds(amounts) : {}
    const filterKeys = SUM_FILTER_ROWS.flat()
    const matched = new Map<number, { row: EffectRow; hit: EffectRow['e'] }[]>()
    for (const r of index.data ?? []) {
      if (kinds.length && !kinds.includes(r.k)) continue
      if (cts.length && !(r.ct !== undefined && cts.includes(r.ct))) continue
      const own = summing ? r.e.filter((e) => isSumKey(e[0], sumKeys) && (filterKeys.includes(e[0]) || amountValue(e))) : matchCategory(r, multiColor && category!.label === MULTI_COLOR.label ? MULTI_COLOR : category!).filter(([k]) => !picked.length || picked.includes(k))
      const hit = own.filter(([, t, turn]) => (!targets.length || (t && targets.includes(t))) && (!turns.length || turns.includes(turn)))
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
        const own = m.map((x) => ({ k: x.row.k, e: x.hit }))
        const selection = summing
          ? { groups: SUM_ROWS.flatMap((row) => (row && (row[0] === '攻撃力' || row[0] === 'カード') ? [{ keys: row[1], all: !!allOf[row[0]] }] : [])), filterRows: SUM_FILTER_ROWS, bounds }
          : { filterRows: [subKeys], bounds }
        if (!matchesSelection(own, summing ? sumKeys : picked, selection)) return []
        // 区切り線より下は絞り込みだけで、累計には含めない
        const summed = sumKeys.filter((k) => !filterKeys.includes(k))
        const sum = summing && summed.length ? sumEffects(own, summed, cardMode) : null
        const score: [number, number] = sum
          ? [sum.total.find((t) => t.unit === '%')?.value ?? 0, sum.total.find((t) => t.unit !== '%')?.value ?? 0]
          : summing
            ? [0, 0]
            : largestAmount(m.flatMap((x) => x.hit))
        return [{ b, rows: m.sort((x, y) => x.row.k - y.row.k), sum, score }]
      })
      .sort((x, y) => (order === 'amount' ? y.score[0] - x.score[0] || y.score[1] - x.score[1] : 0) || y.b.rarity - x.b.rarity || y.b.collectionNo - x.b.collectionNo)
  }, [index.data, byId, summing, sumKeys, category, multiColor, cardMode, allOf, numeric, amounts, subKeys, picked, kinds, targets, turns, cts, rarities, classes, cards, ranges, ownedOnly, owned, order])

  const choose = (label: string) => {
    setLimit(PAGE)
    setPicked([])
    setMultiColor(false)
    setCatLabel((c) => (c === label ? null : label))
  }
  const chooseSum = (keys: string[]) => {
    setLimit(PAGE)
    setSumKeys(keys)
  }
  const clearFilters = () => {
    setKinds(DEFAULT_KINDS)
    for (const set of [setTurns, setCts, setRarities]) set([])
    setTargets([])
    setClasses([])
    setCards([])
    setRanges([])
    setOwnedOnly(false)
    setPicked([])
    setMultiColor(false)
    setSumKeys([])
    setAllOf({})
    setNumeric(false)
    setAmounts({})
  }
  const targetChips = (keys: EffectTarget[]) => (
    <FilterChips options={keys.map((k): [EffectTarget, string] => [k, TARGET_LABEL[k]])} value={targets.filter((t) => keys.includes(t))} onChange={(next) => setTargets([...targets.filter((t) => !keys.includes(t)), ...next])} />
  )
  const effectChips = (keys: string[], value: string[], onChange: (v: string[]) => void) => (
    <EffectChips keys={keys} value={value} onChange={onChange} ranges={numeric ? amounts : null} onRange={(key, v) => setAmounts((a) => ({ ...a, [key]: v }))} />
  )
  const sumChips = (keys: string[]) => effectChips(keys, sumKeys.filter((k) => keys.includes(k)), (next) => chooseSum([...sumKeys.filter((k) => !keys.includes(k)), ...next]))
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
        {CATEGORY_GROUPS.map(([group, labels], i) => (
          <div key={group}>
            {i === 1 && (
              <button className="cat-more" aria-expanded={showMore} onClick={() => setShowMore((v) => !v)}>
                {showMore ? '▼' : '▶'} その他
              </button>
            )}
            {(i === 0 || showMore) && (
              <>
            <h4 className="cat-group">{group}</h4>
            <div className="cat-grid">
              {labels.map((label) => {
                const c = EFFECT_CATEGORIES.find((x) => x.label === label)!
                return (
                  <button key={label} style={label === 'OC' ? { gridColumnStart: 1 } : undefined} className={`cat-btn ${catLabel === label ? 'on' : ''}`} aria-pressed={catLabel === label} disabled={!!index.data && !present.has(label)} onClick={() => choose(label)}>
                    {c.icons ? (
                      <span className="cat-icons">
                        {c.icons.map((n) => (
                          <AssetImg key={n} src={skillIconUrl(n)} alt="" loading="lazy" />
                        ))}
                      </span>
                    ) : (
                      <AssetImg src={skillIconUrl(c.icon)} alt="" loading="lazy" />
                    )}
                    {label}
                  </button>
                )
              })}
              {i === 0 && (
                <button className={`cat-btn ${summing ? 'on' : ''}`} aria-pressed={summing} onClick={() => choose(SUM)}>
                  <span className="cat-sum" aria-hidden="true">
                    Σ
                  </span>
                  {SUM}
                </button>
              )}
            </div>
              </>
            )}
          </div>
        ))}
      </Section>

      {active && (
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
                {summing &&
                  SUM_ROWS.map((row, i) =>
                    row && (row[0] === '攻撃力' || row[0] === 'カード') ? (
                      <tr key={row[0]}>
                        <td colSpan={2}>
                          <ChipBox
                            title={row[0]}
                            all={row[1]}
                            value={sumKeys}
                            onChange={chooseSum}
                            extra={
                              <span className="and-or">
                                {([false, true] as const).map((all) => (
                                  <button key={String(all)} type="button" className={`chip ${!!allOf[row[0]] === all ? 'on' : ''}`} aria-pressed={!!allOf[row[0]] === all} onClick={() => setAllOf((a) => ({ ...a, [row[0]]: all }))}>
                                    {all ? 'and' : 'or'}
                                  </button>
                                ))}
                              </span>
                            }
                          >
                            {sumChips(row[1])}
                            {row[0] === 'カード' && (
                              <div className="card-mode">
                                {CARD_MODES.map(([mode, label, formula]) => (
                                  <label key={mode}>
                                    <input type="radio" name="card-mode" checked={cardMode === mode} onChange={() => setCardMode(mode)} />
                                    {label}
                                    <Formula text={formula} selected={sumKeys} />
                                  </label>
                                ))}
                              </div>
                            )}
                          </ChipBox>
                        </td>
                      </tr>
                    ) : row ? (
                      <tr key={row[0]}>
                        {row[0] && <th>{row[0]}</th>}
                        <td colSpan={row[0] ? 1 : 2}>{sumChips(row[1])}</td>
                      </tr>
                    ) : (
                      <tr key={i}>
                        <td colSpan={2}>
                          <hr />
                        </td>
                      </tr>
                    ),
                  )}
                {summing && (
                  <tr>
                    <td colSpan={2}>
                      <hr />
                    </td>
                  </tr>
                )}
                {!summing && subKeys.length > 1 && filterRow('効果', effectChips(subKeys, picked, setPicked))}
                {!summing &&
                  category!.label === MULTI_COLOR.label &&
                  filterRow('複合色', <FilterChips options={[[1, '複合色バフだけ']]} value={multiColor ? [1] : []} onChange={(v) => setMultiColor(v.length > 0)} />)}
                {filterRow('スキル/宝具', <FilterChips options={KIND_LABEL.map((l, i) => [i, l])} value={kinds} onChange={setKinds} />)}
                {filterRow(
                  '対象範囲',
                  <div className="target-boxes">
                    <ChipBox title="サポート" all={[...BUFF_TARGETS, ...DEBUFF_TARGETS]} value={targets} onChange={(v) => setTargets(v as EffectTarget[])}>
                      <div className="target-boxes">
                        <ChipBox title="バフ" all={BUFF_TARGETS} value={targets} onChange={(v) => setTargets(v as EffectTarget[])}>
                          {targetChips(BUFF_TARGETS)}
                        </ChipBox>
                        <ChipBox title="デバフ" all={DEBUFF_TARGETS} value={targets} onChange={(v) => setTargets(v as EffectTarget[])}>
                          {targetChips(DEBUFF_TARGETS)}
                        </ChipBox>
                      </div>
                    </ChipBox>
                    {targetChips(['self'])}
                  </div>,
                )}
                {filterRow('持続', <FilterChips options={[6, 5, 3, 2, 1].map((n) => [n, `${n}T`])} value={turns} onChange={setTurns} />)}
                {filterRow('最小CT', <FilterChips options={[10, 8, 7, 6, 5, 4, 3, 1].map((n) => [n, String(n)])} value={cts} onChange={setCts} />)}
                {filterRow('レア度', <FilterChips options={[5, 4, 3, 2, 1, 0].map((r) => [r, `★${r}`])} value={rarities} onChange={setRarities} />)}
                {filterRow(
                  'クラス',
                  <div className="class-grid">
                    <FilterChips options={CLASS_ORDER.map((c): [string, React.ReactNode] => [c, <ClassIcon key={c} className={c} />])} value={classes} onChange={setClasses} />
                  </div>,
                )}
                {filterRow('タイプ', <FilterChips options={(['buster', 'quick', 'arts'] as const).map((c) => [c, <span key={c} className={`c-${c[0]}`}>{NP_CARD_LABEL[c]}</span>])} value={cards} onChange={setCards} />)}
                {filterRow('範囲', <FilterChips options={(['all', 'one', 'support'] as const).map((c) => [c, RANGE_LABEL[c]])} value={ranges} onChange={setRanges} />)}
              </tbody>
            </table>
            <label>
              <input type="checkbox" checked={ownedOnly} onChange={(e) => setOwnedOnly(e.target.checked)} />
              所持サーヴァントだけ
            </label>
            <div className="numeric-mode">
              {([false, true] as const).map((v) => (
                <label key={String(v)}>
                  <input type="radio" name="numeric-mode" checked={numeric === v} onChange={() => setNumeric(v)} />
                  {v ? '数値入力をする' : '数値入力をしない'}
                </label>
              ))}
            </div>
          </Section>

          <Section title={`${summing ? SUM : category!.label}：サーヴァント（${results.length}）`}>
            {results.length === 0 && !index.loading && <p className="muted">{summing && !sumKeys.length ? '詳細絞り込みで、足し合わせる効果を選んでください。' : '該当するサーヴァントがいません。'}</p>}
            <label>
              並び順{' '}
              <select value={order} onChange={(e) => setOrder(e.target.value as typeof order)}>
                <option value="amount">効果量が多い順</option>
                <option value="rarity">レア度順</option>
              </select>
            </label>
            <p className="muted">
              <small>
                {summing
                  ? '累計は、スキル・クラススキル・宝具の値の合計です（スキル Lv10、宝具 Lv1・OC1。宝具が複数あるときは大きいほう）。持続ターンや条件は考えません。カードは色ごとに性能アップと耐性ダウンを足し、上の選択に従って数えます。区切り線より下の効果は絞り込みだけで、累計に含めません。数値の範囲は、効果ごとの合計で比べます。'
                  : '効果量の順は、当てはまる効果のうちいちばん大きい値で比べます（スキル Lv10、宝具 Lv1・OC1）。'}
              </small>
            </p>
            <table className="effect-result">
              <thead>
                <tr>
                  <th>サーヴァント</th>
                  <th>効果</th>
                </tr>
              </thead>
              <tbody>
                {results.slice(0, limit).map(({ b, rows, sum }) => (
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
                      {sum && (
                        <div className="effect-total">
                          {sum.total.map((t) => (
                            <div key={t.unit}>
                              <small className="muted">累計</small>{' '}
                              <strong>
                                {t.value}
                                {t.unit}
                              </strong>
                            </div>
                          ))}
                          {sumKeys.length > 1 && (
                            <ul>
                              {sum.parts.map((t) => (
                                <li key={t.key + t.unit}>
                                  <small className="muted">
                                    {keyLabel(t.key)} {t.value}
                                    {t.unit}
                                  </small>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </td>
                    <td>
                      {rows.map(({ row: r, hit }, i) => (
                        <div key={i} className="effect-skill">
                          <strong>
                            【{r.c && <span className={`c-${r.c[0]}`}>{NP_CARD_LABEL[r.c]} </span>}
                            {r.n}】
                          </strong>
                          {r.ct !== undefined && <span>(CT{r.ct1 !== undefined && r.ct1 !== r.ct ? `${r.ct1}〜` : ''}{r.ct})</span>}
                          <small className="muted">{KIND_LABEL[r.k]}</small>
                          <div className="effect-text">
                            {r.d.split('\n').map((line, j) => (
                              <div key={j}>{r.b?.[j]?.some((k) => hit.some((h) => h[0] === k)) && !(summing && line.includes('【デメリット】')) ? <strong>{line}</strong> : line}</div>
                            ))}
                          </div>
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
