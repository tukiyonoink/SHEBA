import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { getEquips } from '../data/atlas'
import type { EquipSummary } from '../data/atlas'
import { buildCe, ceAtk, ceLevelCaps, isRelevantEffect } from '../engine/parse'
import type { Effect } from '../engine/types'
import { favoritesOf, toggleFavorite } from '../store'
import type { AppState, CeEntry } from '../store'
import { ceLevel, newDefaultCe, normalizeCes, withLevel, withLimit } from '../ceEntries'
import { LimitStars } from './LimitStars'
import { CeImportPanel } from './CeImportPanel'
import { CePresetPanel } from './CePresetPanel'
import { Face, NumberInput, Section, useAsync } from './common'
import { ClearButton, FilterChips } from './ServantGrid'

type Tag = 'startNp' | 'npDmg' | 'atk' | 'buster' | 'arts' | 'quick' | 'npGain' | 'crit' | 'power'

const TAG_LABEL: [Tag, ReactNode][] = [
  ['startNp', '開始時NP'],
  ['npDmg', '宝具威力'],
  ['atk', '攻撃力'],
  ['buster', <span className="c-b">Buster</span>],
  ['arts', <span className="c-a">Arts</span>],
  ['quick', <span className="c-q">Quick</span>],
  ['npGain', 'NP獲得量'],
  ['crit', 'クリティカル'],
  ['power', '特攻・威力'],
]

function tagsOf(effects: Effect[]): Set<Tag> {
  const tags = new Set<Tag>()
  for (const e of effects) {
    if (e.kind === 'gainNp') tags.add('startNp')
    if (e.kind !== 'buff') continue
    switch (e.buffType) {
      case 'upNpdamage':
        tags.add('npDmg')
        break
      case 'upAtk':
        tags.add('atk')
        break
      case 'upCommandall':
      case 'upCommandatk':
        if (e.cond.self.includes(4002)) tags.add('buster')
        if (e.cond.self.includes(4001)) tags.add('arts')
        if (e.cond.self.includes(4003)) tags.add('quick')
        break
      case 'upDropnp':
        tags.add('npGain')
        break
      case 'upCriticaldamage':
        tags.add('crit')
        break
      case 'upDamage':
      case 'upDamageIndividuality':
      case 'upDamageIndividualityActiveonly':
      case 'addDamage':
        tags.add('power')
        break
    }
  }
  return tags
}

const BOND = '絆礼装'

interface Group {
  key: string
  label: string
  list: CeInfo[]
  /** 開け閉めできる枠（最初は閉じている） */
  foldable: boolean
  /** レアリティの枠の中の小さな枠 */
  sub?: boolean
}

interface CeInfo {
  equip: EquipSummary
  tags: Set<Tag>
  useful: boolean
}

export function CeTab({ state, update }: { state: AppState; update: (fn: (s: AppState) => AppState) => void }) {
  const { data, error, loading } = useAsync(getEquips, [])
  const [q, setQ] = useState('')
  const [usefulOnly, setUsefulOnly] = useState(true)
  const [onlySelected, setOnlySelected] = useState(false)
  const [favEdit, setFavEdit] = useState(false)
  const favIds = favoritesOf(state, 'ces')
  const [rarities, setRarities] = useState<number[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  // 絆礼装・イベント礼装の枠は数が多いので最初は閉じておき、開いたものだけ覚える
  const [opened, setOpened] = useState<Set<string>>(() => new Set())

  const infos = useMemo(() => {
    const m = new Map<number, CeInfo>()
    for (const e of data ?? []) {
      const spec = buildCe(e, true)
      m.set(e.id, { equip: e, tags: tagsOf(spec.effects), useful: spec.effects.some(isRelevantEffect) })
    }
    return m
  }, [data])

  const equipMap = useMemo(() => new Map((data ?? []).map((e) => [e.id, e])), [data])
  const ownedSvts = useMemo(() => new Set(state.owned.map((e) => e.svtId)), [state.owned])
  const registered = useMemo(() => new Set(state.ces.map((c) => c.equipId)), [state.ces])

  const groups = useMemo(() => {
    const query = q.trim()
    const list = [...infos.values()]
      .filter((c) => !usefulOnly || c.useful || registered.has(c.equip.id))
      .filter((c) => !onlySelected || registered.has(c.equip.id))
      .filter((c) => !rarities.length || rarities.includes(c.equip.rarity))
      .filter((c) => !tags.length || tags.every((t) => c.tags.has(t)))
      .filter((c) => !query || c.equip.name.includes(query) || String(c.equip.collectionNo) === query)
      .sort((a, b) => a.equip.collectionNo - b.equip.collectionNo)
    const byRarity = new Map<number, { main: CeInfo[]; event: CeInfo[] }>()
    const bond: CeInfo[] = []
    for (const c of list) {
      if (c.equip.bond) {
        bond.push(c)
        continue
      }
      const g = byRarity.get(c.equip.rarity) ?? { main: [], event: [] }
      ;(c.equip.event ? g.event : g.main).push(c)
      byRarity.set(c.equip.rarity, g)
    }
    const out: Group[] = []
    // お気に入りは一番上に別枠で並べる（下のレアリティの枠にも残す）
    const favs = list.filter((c) => favIds.includes(c.equip.id))
    if (favs.length) out.push({ key: 'fav', label: 'お気に入り', list: favs, foldable: false })
    for (const [r, g] of [...byRarity.entries()].sort((a, b) => b[0] - a[0])) {
      const label = '★'.repeat(r)
      if (g.main.length) out.push({ key: `r${r}`, label, list: g.main, foldable: false })
      // イベント礼装はレアリティごとに小さな枠にまとめて閉じておく
      if (g.event.length) out.push({ key: `r${r}-event`, label: `${label} イベント礼装`, list: g.event, foldable: true, sub: true })
    }
    // 絆礼装は別枠でまとめ、所持サーヴァントのものを先に並べる（sort は安定なので、それ以外の順は保たれる）
    const owns = (c: CeInfo) => (c.equip.bondOwner !== undefined && ownedSvts.has(c.equip.bondOwner) ? 1 : 0)
    if (bond.length) out.push({ key: 'bond', label: BOND, list: [...bond].sort((a, b) => owns(b) - owns(a)), foldable: true })
    return out
  }, [infos, q, usefulOnly, onlySelected, rarities, tags, registered, ownedSvts, favIds])

  const toggleOpen = (key: string) =>
    setOpened((s) => {
      const n = new Set(s)
      if (!n.delete(key)) n.add(key)
      return n
    })

  const setCes = (fn: (l: CeEntry[]) => CeEntry[]) => update((s) => ({ ...s, ces: fn(s.ces) }))
  const clear = (ids: number[]) => setCes((l) => l.filter((c) => !ids.includes(c.equipId)))
  const toggle = (id: number) =>
    setCes((l) => {
      if (l.some((c) => c.equipId === id)) return l.filter((c) => c.equipId !== id)
      const e = equipMap.get(id)
      return e ? [...l, newDefaultCe(e)] : l
    })
  /** 凸・レベルが同じになった礼装をまとめる */
  const tidy = () => setCes((l) => normalizeCes(l, equipMap))
  const patchCe = (uid: string, p: Partial<CeEntry> | ((c: CeEntry) => CeEntry), merge = false) =>
    setCes((l) => {
      const n = l.map((x) => (x.uid === uid ? (typeof p === 'function' ? p(x) : { ...x, ...p }) : x))
      return merge ? normalizeCes(n, equipMap) : n
    })
  const kinds = new Set(state.ces.map((c) => c.equipId)).size
  const total = state.ces.reduce((s, c) => s + c.count, 0)

  return (
    <div>
      {data && (
        <Section title="スクショから取り込む">
          <p className="muted">
            ゲームの「霊基一覧」の概念礼装のスクショ（並び順・アイコンの大きさは何でも可）を選ぶと、礼装・レベル・限凸を読み取ります。複数枚まとめて選べます。
          </p>
          <CeImportPanel owned={state.ces} equips={equipMap} onApply={setCes} />
        </Section>
      )}
      <Section title="所持概念礼装">
        <p className="muted">
          アイコンをタップすると登録・解除できます（明るいアイコンが登録済み）。★4・★5 とイベント礼装は未凸の Lv20、それ以外の★1〜3 は限凸の Lv1
          で登録します。凸数は登録済みの一覧の星を左右にスワイプ（タップでも可）して変えます。いまの凸数の上限を超えるレベルを入れると凸数も上がります。未登録の枠は「自由枠」（ATK 0）として扱います。イベント礼装と絆礼装は枠を閉じてあります（見出しを押すと開きます）。絆礼装は所持サーヴァントのものを先に並べます。
        </p>
        {loading && <p className="muted">礼装データを読み込み中…</p>}
        {error && <p className="error">読み込み失敗: {error}</p>}
        {data && (
          <div className="svt-grid-wrap">
            <table className="filter-table">
              <tbody>
                <tr>
                  <th>レア</th>
                  <td>
                    <FilterChips options={[5, 4, 3, 2, 1].map((r) => [r, `★${r}`])} value={rarities} onChange={setRarities} />
                  </td>
                </tr>
                <tr>
                  <th>効果</th>
                  <td>
                    <FilterChips options={TAG_LABEL} value={tags} onChange={setTags} />
                  </td>
                </tr>
              </tbody>
            </table>
            <div className="row wrap">
              <input placeholder="礼装名または図鑑番号で絞り込み" value={q} onChange={(e) => setQ(e.target.value)} />
              <label>
                <input type="checkbox" checked={usefulOnly} onChange={(e) => setUsefulOnly(e.target.checked)} />
                周回向けの効果のみ
              </label>
              <label>
                <input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} />
                登録済みのみ
              </label>
              <label title="オンのあいだ、アイコンをタップすると登録ではなくお気に入り（★）の付け外しになります">
                <input type="checkbox" checked={favEdit} onChange={(e) => setFavEdit(e.target.checked)} />
                お気に入りを編集（★）
              </label>
            </div>
            {groups.map(({ key, label, list, foldable, sub }) => {
              // 名前で探しているときは閉じた枠も開く
              const isClosed = foldable && !opened.has(key) && !q.trim()
              return (
                <div key={key} className={`rarity-group ${key === 'bond' ? 'bond-group' : ''} ${sub ? 'sub-group' : ''} ${key === 'fav' ? 'fav-group' : ''}`}>
                  <h3>
                    {foldable ? (
                      <button className="group-toggle" aria-expanded={!isClosed} onClick={() => toggleOpen(key)}>
                        {isClosed ? '▶' : '▼'} {label}
                      </button>
                    ) : (
                      label
                    )}
                  <small className="muted">
                    {' '}
                    {list.filter((c) => registered.has(c.equip.id)).length} / {list.length}
                  </small>
                  {key !== 'fav' && (
                  <ClearButton
                    ids={list.filter((c) => registered.has(c.equip.id)).map((c) => c.equip.id)}
                    label={label}
                    onClear={clear}
                  />
                  )}
                </h3>
                  {!isClosed && (
                <div className="svt-grid">
                  {list.map((c) => (
                    <button
                      key={c.equip.id}
                      className={`svt-tile ${registered.has(c.equip.id) ? 'on' : ''}`}
                      title={`No.${c.equip.collectionNo} ${c.equip.name}`}
                      onClick={() => (favEdit ? update((s) => toggleFavorite(s, 'ces', c.equip.id)) : toggle(c.equip.id))}
                    >
                      <Face src={c.equip.face} size={52} />
                      {favIds.includes(c.equip.id) && <span className="fav-mark">★</span>}
                    </button>
                  ))}
                </div>
                  )}
                </div>
              )
            })}
            {groups.length === 0 && <p className="muted">該当する礼装がありません。</p>}
          </div>
        )}
      </Section>
      <CePresetPanel state={state} update={update} />
      <Section title={`登録済み（${kinds} 種類・${total} 枚）`}>
        {state.ces.length === 0 && <p className="muted">まだ登録がありません。</p>}
        {state.ces.length > 0 && (
          <p className="muted">
            礼装は凸数・レベルごとに 1 行で、凸数もレベルも同じものだけ枚数でまとめます。レベルの違う 1 枚を持っているときは「＋1 枚」で行を増やしてください。
          </p>
        )}
        <div className="svt-list">
          {[...state.ces]
            .sort((a, b) => {
              const ea = infos.get(a.equipId)?.equip
              const eb = infos.get(b.equipId)?.equip
              return (
                Number(favIds.includes(b.equipId)) - Number(favIds.includes(a.equipId)) ||
                (eb?.rarity ?? 0) - (ea?.rarity ?? 0) ||
                (eb?.collectionNo ?? 0) - (ea?.collectionNo ?? 0) ||
                b.limit - a.limit ||
                ceLevel(b, eb) - ceLevel(a, ea)
              )
            })
            .map((c) => {
              const e = infos.get(c.equipId)?.equip
              return (
                // レベルの入力中にまとめると行が消えてしまうので、入力欄から離れたときにまとめる
                <div key={c.uid} className="svt-row" onBlur={tidy}>
                  <div className="svt-name">
                    <Face src={e?.face} />
                    <div>
                      <div>{e?.name ?? c.equipId}</div>
                      {e && <small className="muted">★{e.rarity}</small>}
                    </div>
                  </div>
                  <div className="svt-fields">
                    {e && ceLevelCaps(e) && (
                      <LimitStars value={c.limit} onChange={(n) => patchCe(c.uid, (x) => withLimit(x, e, n), true)} />
                    )}
                    {e && (
                      <span className="field" title="礼装のレベル（ATK に影響します。効果量は限凸かどうかだけで決まります）">
                        Lv
                        <NumberInput
                          value={ceLevel(c, e)}
                          min={1}
                          max={e.lvMax ?? 100}
                          width={56}
                          // いまの凸数の上限を超えるレベルなら、必要な凸数まで上げる
                          onChange={(v) => patchCe(c.uid, (x) => withLevel(x, e, v))}
                        />
                        {e.lvMax && ceLevel(c, e) !== e.lvMax && (
                          <button className="mini" onClick={() => patchCe(c.uid, (x) => withLevel(x, e, e.lvMax!), true)}>
                            最大
                          </button>
                        )}
                        <small className="muted">ATK {ceAtk(e, c.mlb, c.level)}</small>
                      </span>
                    )}
                    <label>
                      枚数
                      <NumberInput value={c.count} min={1} max={99} width={48} onChange={(v) => patchCe(c.uid, { count: v })} />
                    </label>
                    <button
                      title="凸・レベルの違う 1 枚を追加します（既定の凸・レベルで追加するので、直してください）"
                      onClick={() => e && setCes((l) => normalizeCes([...l, newDefaultCe(e)], equipMap))}
                    >
                      ＋1 枚
                    </button>
                    <button className="danger" onClick={() => setCes((l) => l.filter((x) => x.uid !== c.uid))}>
                      削除
                    </button>
                  </div>
                </div>
              )
            })}
        </div>
      </Section>
    </div>
  )
}
