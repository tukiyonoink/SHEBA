// 手動計算機：AppMedia の「宝具ダメージ計算ツール」と同じ項目を手で入れて、宝具ダメージを出す。
// 式は探索と同じ src/engine/formula.ts（32bit 浮動小数・hit ごとの切り捨て）。サーヴァントを選ぶと ATK・宝具倍率・カード・クラスを自動入力できる。
import { useEffect, useMemo, useState } from 'react'
import { getBasicServants, getQuestPhase, getRelations, getServant } from '../data/atlas'
import type { BasicServant, NiceServant } from '../data/atlasTypes'
import { calcManual } from '../manualCalc'
import type { ManualInput } from '../manualCalc'
import type { AttackCard } from '../engine/formula'
import { buildUnit } from '../engine/parse'
import { defaultServantLevel } from '../store'
import type { AppState } from '../store'
import type { EnemySpec } from '../engine/types'
import { questFromPhase } from '../engine/quest'
import { appmediaSearchUrl } from './links'
import { DEBUG_QUEST, DEBUG_QUEST_LABEL, DEBUG_SERVANTS } from '../debugPreset'
import { FilterChips } from './ServantGrid'
import type { ReactNode } from 'react'
import { CLASS_LABEL, CLASS_ORDER, Face, useAsync } from './common'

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
  /** 自分の属性・宝具の特攻（自動入力用） */
  attribute: string
  superTrait: number | null
  superCorr: number
  /** クエストの敵（"wave-番号"。空 = 選ばない） */
  enemy: string
}

const EMPTY: Calc = {
  svtId: null, name: '', auto: true, level: '', npLevel: 5, atk: '', fou: '1000', ceAtk: '', rate: '', flat: '',
  className: '', card: 'buster', classAdv: '1', attrAdv: '1', atkUp: '', defDown: '', cardUp: '', cardDown: '',
  npUp: '', npDown: '', boost: false, special: '', specialRes: '', spNp: '100', power: '', hits: [100], hp: '',
  attribute: '', superTrait: null, superCorr: 1000, enemy: '',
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
  ['1.2', '有利 ×1.2'],
  ['1.5', '有利 ×1.5'],
  ['2', '有利 ×2'],
]

/** 簡易入力のボタン：押すと対応する欄に値を入れる（加算ではなく上書き） */
const QUICK: { title: string; items: { label: string; set: Partial<Calc> }[] }[] = [
  { title: 'フォウ', items: [1000, 2000, 3000].map((v) => ({ label: `+${v}`, set: { fou: String(v) } })) },
  { title: '礼装 ATK', items: [100, 1000, 2000, 2400].map((v) => ({ label: `+${v}`, set: { ceAtk: String(v) } })) },
  { title: '特攻バフ', items: [200, 50].map((v) => ({ label: `特攻 ${v}`, set: { special: String(v) } })) },
  { title: '攻バフ', items: [40, 30, 20].map((v) => ({ label: `攻 ${v}`, set: { atkUp: String(v) } })) },
  { title: '宝バフ', items: [30, 20].map((v) => ({ label: `宝 ${v}`, set: { npUp: String(v) } })) },
  { title: '色バフ', items: [50, 30, 20].map((v) => ({ label: `色 ${v}`, set: { cardUp: String(v) } })) },
  { title: 'そのほか', items: [{ label: 'グランド（ATK+1000）', set: { fou: '2000' } }, { label: '宝ブースト', set: { boost: true } }] },
]

/** 計算に使う敵（クエストまたは手入力の敵編成） */
function useEnemies(state: AppState) {
  const { data } = useAsync(async (): Promise<EnemySpec[][]> => {
    if (state.customWaves?.length) return state.customWaves
    if (!state.quest) return []
    return questFromPhase(await getQuestPhase(state.quest.questId, state.quest.phase)).waves
  }, [state.quest, state.customWaves])
  return data ?? []
}

function ServantPicker({ onPick, onClose }: { onPick: (b: BasicServant) => void; onClose: () => void }) {
  const { data, loading } = useAsync(getBasicServants, [])
  const [q, setQ] = useState('')
  const [rarities, setRarities] = useState<number[]>([])
  const [classes, setClasses] = useState<string[]>([])
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  const list = useMemo(() => {
    const query = q.trim()
    return (data ?? [])
      .filter((b) => !rarities.length || rarities.includes(b.rarity))
      .filter((b) => !classes.length || classes.includes(CLASS_ORDER.includes(b.className) ? b.className : 'other'))
      .filter((b) => !query || b.name.includes(query) || String(b.collectionNo) === query)
      .sort((a, b) => a.collectionNo - b.collectionNo)
      .slice(0, 300)
  }, [data, q, rarities, classes])
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="サーヴァントを選ぶ" onClick={(ev) => ev.stopPropagation()}>
        <div className="modal-head">
          <strong>サーヴァントを選ぶ</strong>
          <button onClick={onClose}>閉じる</button>
        </div>
        <div className="svt-grid-wrap">
          <div className="row wrap">
            <FilterChips options={[5, 4, 3, 2, 1, 0].map((r) => [r, `★${r}`])} value={rarities} onChange={setRarities} />
            <input autoFocus placeholder="名前または図鑑番号で絞り込み" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="row wrap">
            <FilterChips
              options={[...CLASS_ORDER.map((c): [string, ReactNode] => [c, CLASS_LABEL[c] ?? c]), ['other', 'その他']]}
              value={classes}
              onChange={setClasses}
            />
          </div>
          {loading && <p className="muted">読み込み中…</p>}
          <div className="svt-grid">
            {list.map((b) => (
              <button key={b.id} className="svt-tile" title={`No.${b.collectionNo} ${b.name}`} onClick={() => onPick(b)}>
                <Face src={b.face} size={52} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

export function CalcTab({ state }: { state: AppState }) {
  const [calcs, setCalcs] = useState<Calc[]>(load)
  const [idx, setIdx] = useState(0)
  const c = calcs[idx]
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(calcs)), [calcs])
  const set = (p: Partial<Calc>) => setCalcs((l) => l.map((x, i) => (i === idx ? { ...x, ...p } : x)))

  const { data: rel } = useAsync(getRelations, [])
  const stateWaves = useEnemies(state)
  const [debugWaves, setDebugWaves] = useState<EnemySpec[][] | null>(null)
  const waves = debugWaves ?? stateWaves
  const [picking, setPicking] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  const [lvOpen, setLvOpen] = useState(false)
  const [svt, setSvt] = useState<NiceServant | null>(null)
  useEffect(() => {
    let live = true
    setSvt(null)
    if (c.svtId !== null) getServant(c.svtId).then((s) => live && setSvt(s)).catch(() => {})
    return () => {
      live = false
    }
  }, [c.svtId])

  const enemyOf = (key: string, ws: EnemySpec[][] = waves): EnemySpec | undefined => {
    const [w, i] = key.split('-').map(Number)
    return ws[w]?.[i]
  }
  /** 敵を選んだときに入れる欄：クラス相性・天地人・特攻・敵 HP */
  const enemyFill = (cc: { className: string; attribute: string; superTrait: number | null; superCorr: number }, e: EnemySpec): Partial<Calc> => {
    const p: Partial<Calc> = { hp: String(e.hp) }
    if (rel) {
      if (cc.className) p.classAdv = String((rel.classRelation[cc.className]?.[e.className] ?? 1000) / 1000)
      if (cc.attribute) p.attrAdv = String((rel.attributeRelation[cc.attribute]?.[e.attribute] ?? 1000) / 1000)
    }
    if (cc.superTrait !== null) p.spNp = String(e.traits.includes(cc.superTrait) ? cc.superCorr / 10 : 100)
    return p
  }
  const pickEnemy = (key: string) => {
    const e = enemyOf(key)
    set({ enemy: key, ...(e && c.auto ? enemyFill(c, e) : e ? { hp: String(e.hp) } : {}) })
  }

  /** サーヴァント・Lv・宝具レベルから ATK・宝具倍率・カード・クラスを入れる */
  const filled = (s: NiceServant, level: number, npLevel: number, enemyKey = c.enemy, ws: EnemySpec[][] = waves): Partial<Calc> => {
    const u = buildUnit('calc', s, { level, npLevel, skillLevels: [10, 10, 10], appendLevels: [], fouAtk: 0 }, false, [])
    const d = u.np.effectsByOc[0]?.find((e) => e.kind === 'damage')
    const dd = d && d.kind === 'damage' ? d : null
    const p: Partial<Calc> = {
      atk: String(u.atk),
      className: u.className,
      attribute: u.attribute,
      card: u.np.card,
      hits: u.np.hits,
      superTrait: dd?.superTrait ?? null,
      superCorr: dd?.superCorrection ?? 1000,
      ...(dd ? { rate: String(dd.multiplier / 10), spNp: '100' } : {}),
    }
    const e = enemyOf(enemyKey, ws)
    if (e && enemyKey) Object.assign(p, enemyFill({ className: u.className, attribute: u.attribute, superTrait: p.superTrait ?? null, superCorr: p.superCorr ?? 1000 }, e))
    return p
  }
  const pick = async (b: BasicServant) => {
    setPicking(false)
    const lv = defaultServantLevel(b.rarity)
    set({ svtId: b.id, name: b.name, face: b.face, level: String(lv) })
    const s = await getServant(b.id)
    setSvt(s)
    if (c.auto) set({ svtId: b.id, name: b.name, face: b.face, level: String(lv), ...filled(s, lv, c.npLevel) })
  }
  /** デバッグ用：探索のデバッグプリセット（常夏即売会場・カーマ/リリス/ロウヒ）を、タブ 1〜3 に入れる */
  const [presetBusy, setPresetBusy] = useState(false)
  const loadDebug = async () => {
    setPresetBusy(true)
    try {
      const ws = questFromPhase(await getQuestPhase(DEBUG_QUEST.questId, DEBUG_QUEST.phase)).waves
      setDebugWaves(ws)
      const next = await Promise.all(
        DEBUG_SERVANTS.map(async (d, i) => {
          const s = await getServant(d.svtId)
          const b = (await getBasicServants()).find((x) => x.id === d.svtId)
          const base = { ...EMPTY, svtId: d.svtId, name: b?.name ?? d.name, face: b?.face, level: String(d.level), npLevel: d.npLevel, fou: String(d.fou), enemy: '0-0' }
          void i
          return { ...base, ...filled(s, d.level, d.npLevel, '0-0', ws) } as Calc
        }),
      )
      setCalcs((l) => l.map((x, i) => next[i] ?? x))
      setIdx(0)
    } finally {
      setPresetBusy(false)
    }
  }
  const refill = (p: Partial<Calc>) => {
    const next = { ...c, ...p }
    set(c.auto && svt ? { ...p, ...filled(svt, Math.max(1, num(next.level) || 90), next.npLevel) } : p)
  }

  const classRate = c.className ? rel?.classAttackRate[c.className] ?? 1000 : 1000
  const calcOf = (x: Calc, random: number) => calcManual(x, random, x.className ? rel?.classAttackRate[x.className] ?? 1000 : 1000)
  const lo = calcOf(c, 900)
  const hp = num(c.hp)
  void classRate

  // 宝具レベルごとの倍率（選んだサーヴァントから）
  const byLevel = useMemo(() => {
    if (!svt) return []
    const lv = Math.max(1, num(c.level) || 90)
    return [1, 2, 3, 4, 5].map((n) => {
      const f = filled(svt, lv, n)
      return { n, rate: f.rate ?? c.rate, spNp: c.spNp }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svt, c.level])

  const reset = (k: keyof Calc) => set({ [k]: EMPTY[k] } as Partial<Calc>)
  const val = (label: string, key: keyof Calc, unit = '％', hint?: string) => (
    <>
      <th title={hint}>{label}</th>
      <td>
        <span className="calc-cell">
          <button className="calc-reset" title="リセット" onClick={() => reset(key)}>
            ↺
          </button>
          <input type="number" inputMode="decimal" value={c[key] as string} onChange={(e) => set({ [key]: e.target.value } as Partial<Calc>)} />
          {unit && <small>{unit}</small>}
        </span>
      </td>
    </>
  )
  const seg = (items: [string, string][], v: string, on: (v: string) => void) => (
    <span className="calc-seg">
      {items.map(([k, l]) => (
        <button key={k} className={v === k ? 'on' : ''} onClick={() => on(k)}>
          {l}
        </button>
      ))}
    </span>
  )

  return (
    <div>
      <nav className="calc-tabbar">
        {calcs.map((x, i) => (
          <button key={i} className={idx === i ? 'on' : ''} onClick={() => setIdx(i)}>
            {x.face ? <Face src={x.face} size={20} /> : null} タブ{i + 1}
          </button>
        ))}
      </nav>
      <section className="section calc">
        <div className="calc-svt">
          <button className="calc-face" onClick={() => setPicking(true)} title="サーヴァントを選ぶ">
            {c.face ? <Face src={c.face} size={96} /> : <span className="calc-face-empty">タップして<br />サーヴァントを選ぶ</span>}
          </button>
          <div className="calc-svt-side">
            <b>{c.name || '未選択'}</b>
            <div className="row wrap">
              <span>自動入力</span>
              {seg([['0', 'なし'], ['1', 'あり']], c.auto ? '1' : '0', (v) => set({ auto: v === '1' }))}
            </div>
            <div className="row wrap">
              <button onClick={() => setPicking(true)}>選び直す</button>
              <button className="danger" onClick={() => set({ ...EMPTY, auto: c.auto })}>
                リセット
              </button>
            </div>
            <button onClick={loadDebug} disabled={presetBusy} title={`${DEBUG_QUEST_LABEL}・カーマ/リリス/ロウヒ をタブ 1〜3 に入れる`}>
              デバッグプリセット
            </button>
            {c.name && (
              <a href={appmediaSearchUrl(c.name)} target="_blank" rel="noreferrer">
                {c.name}の詳細はこちら
              </a>
            )}
          </div>
        </div>

        {waves.length > 0 && (
          <div className="calc-enemy">
            <span className="muted">敵（選んでいるクエスト）</span>
            <select value={c.enemy} onChange={(e) => pickEnemy(e.target.value)}>
              <option value="">選ばない</option>
              {waves.map((w, wi) =>
                w.map((e, ei) => (
                  <option key={`${wi}-${ei}`} value={`${wi}-${ei}`}>
                    {wi + 1}w：{e.name}（{CLASS_LABEL[e.className] ?? e.className}・HP {e.hp.toLocaleString()}）
                  </option>
                )),
              )}
            </select>
          </div>
        )}

        <table className="calc-table">
          <tbody>
            <tr>
              {val('ATK', 'atk', '')}
              <th>宝具Lv</th>
              <td>
                <select value={c.npLevel} onChange={(e) => refill({ npLevel: Number(e.target.value) })}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      Lv.{n}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
            <tr>
              {val('＋ATK（フォウ）', 'fou', '')}
              {val('宝具倍率', 'rate')}
            </tr>
            <tr>
              {val('礼装ATK', 'ceAtk', '')}
              {val('固定ダメ', 'flat', '')}
            </tr>
            <tr>
              <th>クラス相性</th>
              <td>
                <select value={CLASS_ADV.some(([v]) => v === c.classAdv) ? c.classAdv : ''} onChange={(e) => e.target.value && set({ classAdv: e.target.value })}>
                  {!CLASS_ADV.some(([v]) => v === c.classAdv) && <option value="">×{c.classAdv}</option>}
                  {CLASS_ADV.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </td>
              <th>天地人相性</th>
              <td>{seg([['0.9', '0.9'], ['1', '1.0'], ['1.1', '1.1']], c.attrAdv, (v) => set({ attrAdv: v }))}</td>
            </tr>
            <tr>
              <th>カード色</th>
              <td>
                {seg([['buster', 'B'], ['arts', 'A'], ['quick', 'Q']], c.card, (v) => set({ card: v as AttackCard }))}
              </td>
              <th>クラス補正</th>
              <td>
                <select value={c.className} onChange={(e) => set({ className: e.target.value })}>
                  <option value="">なし（×1.0）</option>
                  {CLASS_ORDER.map((k) => (
                    <option key={k} value={k}>
                      {CLASS_LABEL[k]}（×{(rel?.classAttackRate[k] ?? 1000) / 1000}）
                    </option>
                  ))}
                </select>
              </td>
            </tr>
            <tr>
              {val('攻バフ', 'atkUp')}
              {val('防デバフ', 'defDown')}
            </tr>
            <tr>
              {val('色バフ', 'cardUp', '％', '自分のカード性能アップ（宝具のカード色に合わせる）')}
              {val('色デバフ', 'cardDown', '％', '敵のカード耐性ダウン')}
            </tr>
            <tr>
              {val('宝バフ', 'npUp')}
              {val('宝デバフ', 'npDown', '％', '敵の宝具防御ダウン')}
            </tr>
            <tr>
              <th title="宝具威力アップが 2 倍（上限 500%）になる">宝ブースト</th>
              <td>{seg([['0', 'なし'], ['1', 'あり']], c.boost ? '1' : '0', (v) => set({ boost: v === '1' }))}</td>
              {val('特攻バフ', 'special', '％', '特攻付与（〇〇特攻）の効果')}
            </tr>
            <tr>
              {val('特殊耐性', 'specialRes', '％', '敵の特殊耐性（特攻付与を下げる）')}
              {val('特攻宝具', 'spNp', '％', '特攻宝具の倍率（特攻なしは 100）')}
            </tr>
            <tr>
              {val('威力アップ', 'power')}
              {val('敵 HP', 'hp', '')}
            </tr>
          </tbody>
        </table>

        <button className="calc-bar" onClick={() => setQuickOpen((v) => !v)}>
          {quickOpen ? '簡易入力を非表示する ▲' : 'タップで簡易入力を表示 ▼'}
        </button>
        {quickOpen && (
          <div className="calc-quick">
            {QUICK.map((g) => (
              <div key={g.title} className="row wrap">
                <small className="muted">{g.title}</small>
                {g.items.map((it) => (
                  <button key={it.label} onClick={() => set(it.set)}>
                    {it.label}
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}

        <h3 className="calc-h">計算結果</h3>
        <table className="result-table calc-result-table">
          <thead>
            <tr>
              <th>タブ</th>
              <th>最小</th>
              <th>平均</th>
              <th>最大</th>
            </tr>
          </thead>
          <tbody>
            {calcs.map((x, i) => {
              const a = calcOf(x, 900).total
              const b = calcOf(x, 1000).total
              const d = calcOf(x, 1100).total
              const used = x.svtId !== null || num(x.atk) > 0
              return (
                <tr key={i} className={i === idx ? 'sel' : ''} onClick={() => setIdx(i)}>
                  <td>
                    {x.face ? <Face src={x.face} size={24} /> : null} {i + 1}
                  </td>
                  <td>{used ? a.toLocaleString() : '-'}</td>
                  <td>
                    <b>{used ? b.toLocaleString() : '-'}</b>
                  </td>
                  <td>{used ? d.toLocaleString() : '-'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {hp > 0 && (
          <p className="muted">
            敵 HP {hp.toLocaleString()}：{lo.total >= hp ? '最小でも倒せます' : calcOf(c, 1100).total >= hp ? '乱数しだいで倒せます' : `最大でも ${(hp - calcOf(c, 1100).total).toLocaleString()} 足りません`}
          </p>
        )}
        {c.hits.length > 1 && <p className="muted">1 hit ごと（乱数 0.9）：{lo.hits.map((h) => h.toLocaleString()).join(' / ')}</p>}
        <p className="muted">宝具のダメージのみ（クリティカル・Extra Attack・チェインは含みません）。デバフは減らす量を正の数で入れます。</p>

        <button className="calc-bar" onClick={() => setLvOpen((v) => !v)}>
          各宝具レベルごとのダメージ {lvOpen ? '▲' : '▼'}
        </button>
        {lvOpen &&
          (byLevel.length ? (
            <table className="result-table calc-result-table">
              <thead>
                <tr>
                  <th>宝具Lv</th>
                  <th>倍率</th>
                  <th>最小</th>
                  <th>平均</th>
                  <th>最大</th>
                </tr>
              </thead>
              <tbody>
                {byLevel.map((l) => {
                  const x = { ...c, rate: l.rate }
                  return (
                    <tr key={l.n} className={l.n === c.npLevel ? 'sel' : ''}>
                      <td>Lv.{l.n}</td>
                      <td>{l.rate}%</td>
                      <td>{calcOf(x, 900).total.toLocaleString()}</td>
                      <td>
                        <b>{calcOf(x, 1000).total.toLocaleString()}</b>
                      </td>
                      <td>{calcOf(x, 1100).total.toLocaleString()}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          ) : (
            <p className="muted">サーヴァントを選ぶと、宝具レベルごとの倍率で計算します（他の項目は今の入力のまま）。</p>
          ))}
      </section>
      {picking && <ServantPicker onPick={pick} onClose={() => setPicking(false)} />}
    </div>
  )
}
