// 手動計算機：AppMedia の「宝具ダメージ計算ツール」と同じ項目を手で入れて、宝具ダメージを出す。
// 式は探索と同じ src/engine/formula.ts（32bit 浮動小数・hit ごとの切り捨て）。サーヴァントを選ぶと ATK・宝具倍率・カード・クラスを自動入力できる。
import { useEffect, useMemo, useState } from 'react'
import { getBasicServants, getRelations, getServant } from '../data/atlas'
import type { NiceServant } from '../data/atlasTypes'
import { calcManual } from '../manualCalc'
import type { ManualInput } from '../manualCalc'
import type { AttackCard } from '../engine/formula'
import { buildUnit } from '../engine/parse'
import { defaultServantLevel } from '../store'
import { CLASS_LABEL, CLASS_ORDER, Face, Section, useAsync } from './common'

/** 入力欄はすべて文字列で持つ（空欄 = 0） */
interface Calc extends ManualInput {
  svtId: number | null
  name: string
  face?: string
  auto: boolean
  level: string
  npLevel: number
  className: string
  hp: string
}

const EMPTY: Calc = {
  svtId: null, name: '', auto: true, level: '', npLevel: 5, atk: '', fou: '1000', ceAtk: '', rate: '', flat: '',
  className: '', card: 'buster', classAdv: '1', attrAdv: '1', atkUp: '', defDown: '', cardUp: '', cardDown: '',
  npUp: '', npDown: '', boost: false, special: '', specialRes: '', spNp: '100', power: '', hits: [100], hp: '',
}
const KEY = 'sheba:calc:v1'
const num = (s: string) => {
  const v = Number(s)
  return Number.isFinite(v) ? v : 0
}

function load(): Calc[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (Array.isArray(raw) && raw.length === 4) return raw.map((c) => ({ ...EMPTY, ...c }))
  } catch {
    /* 保存が壊れていたら初期値 */
  }
  return [0, 1, 2, 3].map(() => ({ ...EMPTY }))
}

const CLASS_ADV = [
  ['0.5', '不利 ×0.5'],
  ['1', '等倍 ×1'],
  ['1.2', '×1.2'],
  ['1.5', '×1.5'],
  ['2', '有利 ×2'],
]
const CE_ATK = [100, 1000, 2000, 2400]
const FOU = [1000, 2000, 3000, 4000]

export function CalcTab() {
  const [calcs, setCalcs] = useState<Calc[]>(load)
  const [idx, setIdx] = useState(0)
  const c = calcs[idx]
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(calcs)), [calcs])
  const set = (p: Partial<Calc>) => setCalcs((l) => l.map((x, i) => (i === idx ? { ...x, ...p } : x)))

  const { data: basics } = useAsync(getBasicServants, [])
  const { data: rel } = useAsync(getRelations, [])
  const [query, setQuery] = useState('')
  const found = useMemo(() => {
    const q = query.trim()
    if (!q || !basics) return []
    return basics.filter((b) => b.name.includes(q) || String(b.collectionNo) === q).sort((a, b) => b.rarity - a.rarity || a.collectionNo - b.collectionNo).slice(0, 8)
  }, [query, basics])

  // 自動入力：サーヴァント・Lv・宝具レベルから ATK・宝具倍率・カード・クラスを入れる
  const [svt, setSvt] = useState<NiceServant | null>(null)
  useEffect(() => {
    let live = true
    setSvt(null)
    if (c.svtId !== null) getServant(c.svtId).then((s) => live && setSvt(s)).catch(() => {})
    return () => {
      live = false
    }
  }, [c.svtId])
  const filled = (s: NiceServant, level: number, npLevel: number): Partial<Calc> => {
    const u = buildUnit('calc', s, { level, npLevel, skillLevels: [10, 10, 10], appendLevels: [], fouAtk: 0 }, false, [])
    const d = u.np.effectsByOc[0]?.find((e) => e.kind === 'damage')
    return {
      atk: String(u.atk),
      className: u.className,
      card: u.np.card,
      hits: u.np.hits,
      ...(d && d.kind === 'damage' ? { rate: String(d.multiplier / 10), ...(d.superCorrection ? { spNp: String(d.superCorrection / 10) } : { spNp: '100' }) } : {}),
    }
  }
  const pick = async (id: number, name: string, face: string, rarity: number) => {
    setQuery('')
    const lv = defaultServantLevel(rarity)
    set({ svtId: id, name, face, level: String(lv) })
    const s = await getServant(id)
    setSvt(s)
    if (c.auto) set({ svtId: id, name, face, level: String(lv), ...filled(s, lv, c.npLevel) })
  }
  const refill = (p: Partial<Calc>) => {
    const next = { ...c, ...p }
    set(c.auto && svt ? { ...p, ...filled(svt, Math.max(1, num(next.level) || 90), next.npLevel) } : p)
  }

  const classRate = c.className ? rel?.classAttackRate[c.className] ?? 1000 : 1000
  const r = (random: number) => calcManual(c, random, classRate)
  const lo = r(900)
  const mid = r(1000)
  const hi = r(1100)
  const hp = num(c.hp)

  const field = (label: string, key: keyof Calc, unit = '％', hint?: string) => (
    <label className="calc-field" title={hint}>
      <span>{label}</span>
      <input type="number" inputMode="decimal" value={c[key] as string} onChange={(e) => set({ [key]: e.target.value } as Partial<Calc>)} />
      <small>{unit}</small>
    </label>
  )

  return (
    <div>
      <nav className="tabs calc-tabs">
        {calcs.map((x, i) => (
          <button key={i} className={idx === i ? 'active' : ''} onClick={() => setIdx(i)}>
            タブ{i + 1}
            {x.name ? `：${x.name}` : ''}
          </button>
        ))}
      </nav>
      <Section
        title="宝具ダメージ計算"
        actions={
          <button onClick={() => set({ ...EMPTY, auto: c.auto })}>リセット</button>
        }
      >
        <p className="muted">
          AppMedia の宝具ダメージ計算ツールと同じ項目を手で入れる計算機です（式は探索と同じ）。バフ・デバフはすべて「％」で、デバフは減らす量を正の数で入れます。
        </p>
        <div className="calc-servant">
          {c.svtId !== null && (
            <span className="row">
              <Face src={c.face} size={40} /> <b>{c.name}</b>
            </span>
          )}
          <input type="search" placeholder="サーヴァント名・図鑑番号で検索" value={query} onChange={(e) => setQuery(e.target.value)} />
          <label>
            <input type="checkbox" checked={c.auto} onChange={(e) => set({ auto: e.target.checked })} />
            自動入力（ATK・宝具倍率・カード・クラス）
          </label>
        </div>
        {found.length > 0 && (
          <ul className="calc-found">
            {found.map((b) => (
              <li key={b.id}>
                <button onClick={() => pick(b.id, b.name, b.face, b.rarity)}>
                  <Face src={b.face} size={28} /> {b.name} <small className="muted">★{b.rarity}・{CLASS_LABEL[b.className] ?? b.className}</small>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="calc-result">
          <table className="result-table">
            <thead>
              <tr>
                <th>乱数</th>
                <th>ダメージ</th>
                {hp > 0 && <th>残り HP</th>}
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['0.9（最低）', lo],
                  ['1.0（平均）', mid],
                  ['1.1（最高）', hi],
                ] as const
              ).map(([l, v]) => (
                <tr key={l}>
                  <td>{l}</td>
                  <td>
                    <b>{v.total.toLocaleString()}</b>
                  </td>
                  {hp > 0 && <td>{v.total >= hp ? '倒せる' : (hp - v.total).toLocaleString()}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          {c.hits.length > 1 && <p className="muted">1 hit ごと（乱数 0.9）：{lo.hits.map((h) => h.toLocaleString()).join(' / ')}</p>}
          <p className="muted">
            宝具のダメージのみ（クリティカル・Extra Attack・チェインは含みません）。特攻宝具を使わないときは「特攻宝具」を 100 にしてください。
          </p>
        </div>
        <div className="calc-grid">
          <label className="calc-field">
            <span>Lv</span>
            <input type="number" value={c.level} placeholder="90" onChange={(e) => refill({ level: e.target.value })} />
          </label>
          <div className="calc-field">
            <span>宝具Lv</span>
            <span className="row">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} className={c.npLevel === n ? 'primary' : ''} onClick={() => refill({ npLevel: n })}>
                  {n}
                </button>
              ))}
            </span>
          </div>
          {field('ATK', 'atk', '')}
          <div className="calc-field">
            {field('＋ATK（フォウ）', 'fou', '')}
            <span className="row wrap">
              {FOU.map((v) => (
                <button key={v} onClick={() => set({ fou: String(v) })}>
                  +{v}
                </button>
              ))}
            </span>
          </div>
          <div className="calc-field">
            {field('礼装ATK', 'ceAtk', '')}
            <span className="row wrap">
              {CE_ATK.map((v) => (
                <button key={v} onClick={() => set({ ceAtk: String(v) })}>
                  +{v}
                </button>
              ))}
            </span>
          </div>
          {field('宝具倍率', 'rate')}
          {field('固定ダメ（与ダメージプラス）', 'flat', '')}
          <label className="calc-field">
            <span>カード色</span>
            <select value={c.card} onChange={(e) => set({ card: e.target.value as AttackCard })}>
              <option value="buster">Buster</option>
              <option value="arts">Arts</option>
              <option value="quick">Quick</option>
            </select>
          </label>
          <label className="calc-field">
            <span>自分のクラス（クラス補正）</span>
            <select value={c.className} onChange={(e) => set({ className: e.target.value })}>
              <option value="">補正なし（×1.0）</option>
              {CLASS_ORDER.map((k) => (
                <option key={k} value={k}>
                  {CLASS_LABEL[k]}（×{(rel?.classAttackRate[k] ?? 1000) / 1000}）
                </option>
              ))}
            </select>
          </label>
          <label className="calc-field">
            <span>クラス相性</span>
            <span className="row wrap">
              <select value={CLASS_ADV.some(([v]) => v === c.classAdv) ? c.classAdv : ''} onChange={(e) => e.target.value && set({ classAdv: e.target.value })}>
                {!CLASS_ADV.some(([v]) => v === c.classAdv) && <option value="">手入力</option>}
                {CLASS_ADV.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
              <input type="number" step="0.1" value={c.classAdv} onChange={(e) => set({ classAdv: e.target.value })} style={{ width: 70 }} />
            </span>
          </label>
          <label className="calc-field">
            <span>天地人相性</span>
            <select value={c.attrAdv} onChange={(e) => set({ attrAdv: e.target.value })}>
              <option value="0.9">0.9（不利）</option>
              <option value="1">1.0</option>
              <option value="1.1">1.1（有利）</option>
            </select>
          </label>
          {field('攻バフ', 'atkUp')}
          {field('防デバフ', 'defDown')}
          {field('色バフ', 'cardUp', '％', '自分のカード性能アップ。宝具のカード色に合わせて入れる')}
          {field('色デバフ', 'cardDown', '％', '敵のカード耐性ダウン')}
          {field('宝バフ', 'npUp')}
          {field('宝デバフ', 'npDown', '％', '敵の宝具防御ダウン')}
          <label className="calc-field" title="オベロン S3 など。宝具威力アップが 2 倍（上限 500%）になる">
            <span>宝ブースト</span>
            <select value={c.boost ? '1' : '0'} onChange={(e) => set({ boost: e.target.value === '1' })}>
              <option value="0">なし</option>
              <option value="1">あり</option>
            </select>
          </label>
          {field('特攻バフ', 'special', '％', '特攻付与（〇〇特攻）の効果')}
          {field('特殊耐性', 'specialRes', '％', '敵の特殊耐性（特攻付与を下げる）')}
          {field('特攻宝具', 'spNp', '％', '特攻宝具の倍率。150% なら 150（特攻なしは 100）')}
          {field('威力アップ', 'power', '％', '一部のクエストで付く特殊な威力アップ')}
          {field('敵 HP（任意）', 'hp', '')}
        </div>

      </Section>
    </div>
  )
}
