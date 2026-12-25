import { useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { BasicServant } from '../data/atlasTypes'
import { useKept } from './useKept'
import { ATTRIBUTE_LABEL, CLASS_LABEL, CLASS_ORDER, Face, useBasicServants } from './common'

/** クラスアイコン（Atlas の金枠アイコン）の ID */
export const CLASS_ICON_ID: Record<string, number> = {
  saber: 1,
  archer: 2,
  lancer: 3,
  rider: 4,
  caster: 5,
  assassin: 6,
  berserker: 7,
  shielder: 8,
  ruler: 9,
  alterEgo: 10,
  avenger: 11,
  moonCancer: 23,
  foreigner: 25,
  pretender: 28,
  beast: 33,
}

export function ClassIcon({ className, size = 28 }: { className: string; size?: number }) {
  const id = CLASS_ICON_ID[className]
  const label = CLASS_LABEL[className] ?? 'その他'
  if (!id) return <span className="class-text">{label}</span>
  return (
    <img
      className="class-icon"
      src={`https://static.atlasacademy.io/JP/ClassIcons/class3_${id}.png`}
      width={size}
      height={size}
      alt={label}
      title={label}
      loading="lazy"
    />
  )
}

const NP_CARD_LABEL = { buster: 'Buster', arts: 'Arts', quick: 'Quick' } as const
const NP_TARGET_LABEL = { all: '全体', one: '単体', support: '補助' } as const
const DECKS: [string, ReactNode][] = [
  ['BBBAQ', <span className="c-b">B3</span>],
  ['BAAAQ', <span className="c-a">A3</span>],
  ['BAQQQ', <span className="c-q">Q3</span>],
  ['BBAAQ', <><span className="c-b">B2</span><span className="c-a">A2</span></>],
  ['BBAQQ', <><span className="c-b">B2</span><span className="c-q">Q2</span></>],
  ['BAAQQ', <><span className="c-a">A2</span><span className="c-q">Q2</span></>],
]

/** 複数選択できる絞り込みボタン群（何も選ばなければ全件） */
export function FilterChips<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: [T, ReactNode][]
  value: T[]
  onChange: (v: T[]) => void
}) {
  return (
    <div className="chips">
      {options.map(([v, label]) => {
        const on = value.includes(v)
        return (
          <button
            key={String(v)}
            className={`chip ${on ? 'on' : ''}`}
            onClick={() => onChange(on ? value.filter((x) => x !== v) : [...value, v])}
          >
            {label}
          </button>
        )
      })}
    </div>
  )
}

const classKey = (s: BasicServant) => (CLASS_ORDER.includes(s.className) ? s.className : 'other')

/** 長押しとみなす時間（ミリ秒） */
const LONG_PRESS_MS = 450

/** レアリティごとに区切ったアイコン一覧。★4・★5 はクラスごとに行を分ける。クリックで onToggle、長押し（右クリック）で onDetail */
export function ServantGrid({
  selected,
  onToggle,
  onDetail,
  badges,
  onClear,
  pinned,
  pinnedTitle,
  focused,
  favorites,
  onFavorite,
  onSelectMany,
  split,
  keep,
}: {
  /** 渡すと、閉じて開き直しても絞り込みと検索語を残す（この名前ごと） */
  keep?: string
  /** 渡すと、この中のサーヴァント（所持）を上に、ほか（未所持）を下に分けて並べる */
  split?: Set<number>
  /** 登録済みのサーヴァント ID と登録数 */
  selected: Map<number, number>
  onToggle: (s: BasicServant, registered: boolean) => void
  /** 長押し・右クリックで呼ぶ（詳細入力を開く） */
  onDetail?: (s: BasicServant) => void
  /** アイコン左下に出す短い表示（宝具レベルなど） */
  badges?: Map<number, string>
  /** レアリティごとのクリア（表示中のサーヴァントの登録をまとめて解除） */
  onClear?: (ids: number[]) => void
  /** 一番上に別枠で並べるサーヴァント（図鑑番号）。下の一覧にも残す */
  pinned?: number[]
  pinnedTitle?: string
  /** 詳細を表示中のサーヴァント（枠を強調する） */
  focused?: number
  /** お気に入りのサーヴァント（サーヴァント ID）。一番上に別枠で並べる */
  favorites?: number[]
  /** お気に入りを付ける・外す（「お気に入りを編集」をオンにしてタップしたとき） */
  onFavorite?: (s: BasicServant) => void
  /** 一括登録（フレポ・巡霊の祝祭のボタン） */
  onSelectMany?: (list: BasicServant[]) => void
}) {
  const { data, error, loading } = useBasicServants()
  const [rarities, setRarities] = useKept<number[]>(keep && `${keep}:rarities`, [])
  const [classes, setClasses] = useKept<string[]>(keep && `${keep}:classes`, [])
  const [npCards, setNpCards] = useKept<string[]>(keep && `${keep}:npCards`, [])
  const [npTargets, setNpTargets] = useKept<string[]>(keep && `${keep}:npTargets`, [])
  const [decks, setDecks] = useKept<string[]>(keep && `${keep}:decks`, [])
  const [attrs, setAttrs] = useKept<string[]>(keep && `${keep}:attrs`, [])
  const [q, setQ] = useKept(keep && `${keep}:q`, '')
  const [onlySelected, setOnlySelected] = useKept(keep && `${keep}:onlySelected`, false)
  const [favEdit, setFavEdit] = useState(false)
  // 長押しの判定。発火したら直後の click を無視する
  const press = useRef<{ timer?: number; x: number; y: number; fired: boolean }>({ x: 0, y: 0, fired: false })
  const cancelPress = () => {
    window.clearTimeout(press.current.timer)
    press.current.timer = undefined
  }

  const groups = useMemo(() => {
    if (!data) return []
    const query = q.trim()
    const filtered = data
      .filter((s) => !rarities.length || rarities.includes(s.rarity))
      .filter((s) => !classes.length || classes.includes(classKey(s)))
      .filter((s) => !npCards.length || (s.npCard && npCards.includes(s.npCard)))
      .filter((s) => !npTargets.length || (s.npTarget && npTargets.includes(s.npTarget)))
      .filter((s) => !decks.length || (s.deck && decks.includes(s.deck)))
      .filter((s) => !attrs.length || (s.attribute && attrs.includes(s.attribute)))
      .filter((s) => !query || s.name.includes(query) || String(s.collectionNo) === query)
      .filter((s) => !onlySelected || selected.has(s.id))
      .sort((a, b) => a.collectionNo - b.collectionNo)
    const parts = split
      ? [
          { key: 'own', title: '所持サーヴァント', list: filtered.filter((s) => split.has(s.id)) },
          { key: 'other', title: '未所持サーヴァント', list: filtered.filter((s) => !split.has(s.id)) },
        ]
      : [{ key: 'all', title: '', list: filtered }]
    return parts.flatMap((p) => {
      const byRarity = new Map<number, BasicServant[]>()
      for (const s of p.list) byRarity.set(s.rarity, [...(byRarity.get(s.rarity) ?? []), s])
      // 区切りの見出しは、その区切りの最初のレアリティに付ける
      return [...byRarity.entries()].sort((a, b) => b[0] - a[0]).map(([rarity, list], i) => ({ key: `${p.key}-${rarity}`, title: i ? '' : p.title, rarity, list }))
    })
  }, [data, rarities, classes, npCards, npTargets, decks, attrs, q, onlySelected, selected, split])

  const pinnedList = useMemo(() => {
    if (!data || !pinned) return []
    const byNo = new Map(data.map((s) => [s.collectionNo, s]))
    return pinned.map((no) => byNo.get(no)).filter((s): s is BasicServant => !!s)
  }, [data, pinned])

  const favList = useMemo(() => {
    if (!data || !favorites?.length) return []
    const byId = new Map(data.map((s) => [s.id, s]))
    return favorites.map((id) => byId.get(id)).filter((s): s is BasicServant => !!s).sort((a, b) => b.rarity - a.rarity || a.collectionNo - b.collectionNo)
  }, [data, favorites])

  if (loading) return <p className="muted">サーヴァント一覧を読み込み中…</p>
  if (error) return <p className="error">読み込み失敗: {error}</p>

  const hasExtra = !!data?.some((s) => s.npCard)
  const filtersOn = rarities.length + classes.length + npCards.length + npTargets.length + decks.length + attrs.length > 0

  const tile = (s: BasicServant) => {
    const count = selected.get(s.id) ?? 0
    const badge = count ? badges?.get(s.id) : undefined
    return (
      <button
        key={s.id}
        className={`svt-tile ${count ? 'on' : ''} ${focused === s.id ? 'focus' : ''}`}
        title={`No.${s.collectionNo} ${s.name}（${CLASS_LABEL[s.className] ?? s.className}）${onDetail ? '\n長押し・右クリックで詳細' : ''}`}
        onPointerDown={(ev) => {
          if (!onDetail || ev.button !== 0) return
          cancelPress()
          press.current = {
            x: ev.clientX,
            y: ev.clientY,
            fired: false,
            timer: window.setTimeout(() => {
              press.current.fired = true
              press.current.timer = undefined
              onDetail(s)
            }, LONG_PRESS_MS),
          }
        }}
        onPointerMove={(ev) => {
          // スクロールなどで指が動いたら長押しをやめる
          if (press.current.timer && Math.hypot(ev.clientX - press.current.x, ev.clientY - press.current.y) > 10) cancelPress()
        }}
        onPointerUp={cancelPress}
        onPointerLeave={cancelPress}
        onPointerCancel={cancelPress}
        onContextMenu={(ev) => {
          if (!onDetail) return
          ev.preventDefault()
          // タッチの長押しでは contextmenu も来るので、すでに開いていれば何もしない
          if (press.current.fired || press.current.timer) {
            cancelPress()
            if (!press.current.fired) {
              press.current.fired = true
              onDetail(s)
            }
            return
          }
          press.current.fired = true
          onDetail(s)
        }}
        onClick={() => {
          if (press.current.fired) {
            press.current.fired = false
            return
          }
          if (favEdit && onFavorite) onFavorite(s)
          else onToggle(s, count > 0)
        }}
      >
        <Face src={s.face} size={52} />
        {favorites?.includes(s.id) && <span className="fav-mark">★</span>}
        {badge && <span className="np-badge">{badge}</span>}
        {count > 1 && <span className="count">×{count}</span>}
      </button>
    )
  }

  return (
    <div className="svt-grid-wrap">
      {favList.length > 0 && (
        <div className="rarity-group pinned-group fav-group">
          <h3>お気に入り</h3>
          <div className="svt-grid">{favList.map(tile)}</div>
        </div>
      )}
      {pinnedList.length > 0 && (
        <div className="rarity-group pinned-group">
          <h3>{pinnedTitle ?? 'よく使う'}</h3>
          <div className="svt-grid">{pinnedList.map(tile)}</div>
        </div>
      )}
      <table className="filter-table">
        <tbody>
          <tr>
            <th>レア</th>
            <td>
              <FilterChips options={[5, 4, 3, 2, 1, 0].map((r) => [r, `★${r}`])} value={rarities} onChange={setRarities} />
            </td>
          </tr>
          <tr>
            <th>クラス</th>
            <td>
              <FilterChips
                options={[...CLASS_ORDER.map((c): [string, ReactNode] => [c, <ClassIcon className={c} />]), ['other', 'その他']]}
                value={classes}
                onChange={setClasses}
              />
            </td>
          </tr>
          {hasExtra && (
            <>
              <tr>
                <th>宝具</th>
                <td>
                  <FilterChips
                    options={(['buster', 'arts', 'quick'] as const).map((c) => [c, <span className={`c-${c[0]}`}>{NP_CARD_LABEL[c]}</span>])}
                    value={npCards}
                    onChange={setNpCards}
                  />
                </td>
              </tr>
              <tr>
                <th>範囲</th>
                <td>
                  <FilterChips
                    options={(['all', 'one', 'support'] as const).map((c) => [c, NP_TARGET_LABEL[c]])}
                    value={npTargets}
                    onChange={setNpTargets}
                  />
                </td>
              </tr>
            </>
          )}
        </tbody>
      </table>
      <details className="more-filters">
        <summary>詳細な絞り込み</summary>
        <table className="filter-table">
          <tbody>
            {hasExtra && (
              <tr>
                <th>カード</th>
                <td>
                  <FilterChips options={DECKS} value={decks} onChange={setDecks} />
                </td>
              </tr>
            )}
            <tr>
              <th>属性</th>
              <td>
                <FilterChips options={Object.entries(ATTRIBUTE_LABEL)} value={attrs} onChange={setAttrs} />
              </td>
            </tr>
          </tbody>
        </table>
      </details>
      <div className="row wrap">
        <input placeholder="名前または図鑑番号で絞り込み" value={q} onChange={(e) => setQ(e.target.value)} />
        {onFavorite && (
          <label className="fav-edit" title="オンのあいだ、アイコンをタップすると登録ではなくお気に入り（★）の付け外しになります">
            <input type="checkbox" checked={favEdit} onChange={(e) => setFavEdit(e.target.checked)} />
            お気に入りを編集（★）
          </label>
        )}
        <label>
          <input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} />
          登録済みのみ
        </label>
        {filtersOn && (
          <button
            onClick={() => {
              setRarities([])
              setClasses([])
              setNpCards([])
              setNpTargets([])
              setDecks([])
              setAttrs([])
            }}
          >
            絞り込みを解除
          </button>
        )}
      </div>
      {groups.map(({ key, title, rarity, list }) => (
        <div key={key} className="rarity-group">
          {title && <h2 className="split-head">{title}</h2>}
          <h3>
            {rarity > 0 ? '★'.repeat(rarity) : '★0'}
            <small className="muted">
              {' '}
              {list.filter((s) => selected.has(s.id)).length} / {list.length}
            </small>
            {onSelectMany && onClear && (rarity <= 3 || rarity === 4) && (
              <BulkButton
                label={rarity === 4 ? '巡霊の祝祭' : 'フレポ'}
                title={rarity === 4 ? '「巡霊の祝祭」の関連サーヴァント（★4）を一括で登録・解除' : 'フレンドポイント召喚で出るサーヴァントを一括で登録・解除'}
                list={list.filter((s) => (rarity === 4 ? s.junrei : s.fp))}
                selected={selected}
                onSelectMany={onSelectMany}
                onClear={onClear}
              />
            )}
            {onClear && (
              <ClearButton
                ids={list.filter((s) => selected.has(s.id)).map((s) => s.id)}
                label={rarity > 0 ? `★${rarity}` : '★0'}
                onClear={onClear}
              />
            )}
          </h3>
          {rarity >= 4 ? (
            <div className="class-rows">
              {[...CLASS_ORDER, 'other']
                .map((c) => [c, list.filter((s) => classKey(s) === c)] as const)
                .filter(([, l]) => l.length)
                .map(([c, l]) => (
                  // クラスアイコンは左の列（サーヴァントはその右だけに並ぶ）
                  <div key={c} className="class-row picker-row">
                    <div className="class-cell">
                      <ClassIcon className={c} size={28} />
                    </div>
                    <div className="svt-grid">{l.map(tile)}</div>
                  </div>
                ))}
            </div>
          ) : (
            <div className="svt-grid">{list.map(tile)}</div>
          )}
        </div>
      ))}
      {groups.length === 0 && <p className="muted">該当するサーヴァントがいません。</p>}
    </div>
  )
}

/** レアリティ見出しの横に置くクリアボタン */
export function ClearButton({ ids, label, onClear }: { ids: number[]; label: string; onClear: (ids: number[]) => void }) {
  return (
    <button
      className="clear-btn"
      disabled={!ids.length}
      title={`表示中の${label}の登録をすべて解除`}
      onClick={() => {
        if (confirm(`${label} の登録（${ids.length} 件）をすべて解除しますか？`)) onClear(ids)
      }}
    >
      クリア
    </button>
  )
}

/** レアリティ見出しの横の一括ボタン（フレポ・巡霊の祝祭）。全員登録済みなら解除、そうでなければ未登録を一括登録する */
export function BulkButton({
  label,
  title,
  list,
  selected,
  onSelectMany,
  onClear,
}: {
  label: string
  title: string
  list: BasicServant[]
  selected: Map<number, number>
  onSelectMany: (list: BasicServant[]) => void
  onClear: (ids: number[]) => void
}) {
  if (!list.length) return null
  const missing = list.filter((s) => !selected.has(s.id))
  const all = missing.length === 0
  return (
    <button
      className={`bulk-btn ${all ? 'on' : ''}`}
      title={`${title}（${all ? 'すべて登録済み。タップで一括解除' : `未登録 ${missing.length} 騎。タップで一括登録`}）`}
      onClick={() => (all ? onClear(list.map((s) => s.id)) : onSelectMany(missing))}
    >
      {label} {list.length - missing.length}/{list.length} {all ? '解除' : '選択'}
    </button>
  )
}
