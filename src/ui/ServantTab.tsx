import { useEffect, useMemo, useRef, useState } from 'react'
import type { BasicServant } from '../data/atlasTypes'
import type { AppState, ServantEntry } from '../store'
import { favoritesOf, newServantEntry, toggleFavorite } from '../store'
import { Section, useBasicServants } from './common'
import { ServantFields } from './ServantFields'
import { ServantInfo } from './ServantInfo'
import { ImportPanel } from './ImportPanel'
import { ServantGrid } from './ServantGrid'
import { SupportCePicker } from './SupportCePicker'
import { defaultNpLevel } from '../seed'
import { PresetEditor } from './PresetBar'

/** 画面下に数秒だけ出す通知（解除直後の「元に戻す」） */
type Toast = { key: number; text: string; action: string; run: () => void }
const TOAST_MS = 5000

type Mode = 'owned' | 'supports'

/** サポートでよく使うサーヴァント（図鑑番号） */
const COMMON_SUPPORTS = [
  284, // アルトリア・キャスター
  316, // オベロン
  314, // 光のコヤンスカヤ
  215, // スカサハ＝スカディ
  357, // スカサハ＝スカディ（ルーラー）
  37, // 諸葛孔明〔エルメロイⅡ世〕
  150, // マーリン
]

export function ServantTab({
  state,
  update,
  mode,
}: {
  state: AppState
  update: (fn: (s: AppState) => AppState) => void
  mode: Mode
}) {
  const { data: basics } = useBasicServants()
  const byId = useMemo(() => new Map((basics ?? []).map((b) => [b.id, b])), [basics])
  const list = state[mode]
  const selectedMap = useMemo(() => {
    const m = new Map<number, number>()
    for (const e of list) m.set(e.svtId, (m.get(e.svtId) ?? 0) + 1)
    return m
  }, [list])
  // 登録済み一覧もレアリティ順（同じレアリティ内は図鑑番号順）に並べる
  const favs = favoritesOf(state, mode)
  const sortedList = useMemo(() => {
    const base =
      mode === 'supports' ? [...list] : [...list].sort((a, b) => {
        const ba = byId.get(a.svtId)
        const bb = byId.get(b.svtId)
        return (bb?.rarity ?? 0) - (ba?.rarity ?? 0) || (ba?.collectionNo ?? 0) - (bb?.collectionNo ?? 0)
      })
    // お気に入りを先頭に（それ以外の並びは保つ）
    return [...base.filter((e) => favs.includes(e.svtId)), ...base.filter((e) => !favs.includes(e.svtId))]
  }, [list, byId, mode, favs])
  const isSupport = mode === 'supports'
  /** 詳細パネルに出しているサーヴァント */
  const [focusId, setFocusId] = useState<number | null>(null)
  /** 詳細パネルをたたんでいるか（スマホで一覧のアイコン以外をタップするとたたむ） */
  const [folded, setFolded] = useState(false)
  /** サポート候補：選んだだけで、まだ登録していないサーヴァント（右の詳細で礼装などを決めて「登録」を押す） */
  const [draft, setDraft] = useState<ServantEntry | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const toastKey = useRef(0)
  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), TOAST_MS)
    return () => window.clearTimeout(t)
  }, [toast])
  const showToast = (t: Omit<Toast, 'key'>) => setToast({ ...t, key: ++toastKey.current })

  // 宝具レベルが 2 以上ならアイコンに表示する（同じサーヴァントが複数なら最大値）
  const badges = useMemo(() => {
    const m = new Map<number, string>()
    const max = new Map<number, number>()
    for (const e of list) max.set(e.svtId, Math.max(max.get(e.svtId) ?? 0, e.npLevel))
    for (const [id, np] of max) if (np > 1) m.set(id, `宝${np}`)
    return m
  }, [list])

  const setList = (fn: (l: ServantEntry[]) => ServantEntry[]) => update((s) => ({ ...s, [mode]: fn(s[mode]) }))
  const patch = (uid: string, p: Partial<ServantEntry>) => setList((l) => l.map((e) => (e.uid === uid ? { ...e, ...p } : e)))

  /** フレポ・巡霊の祝祭のボタン：まだ登録していないものをまとめて登録する */
  const selectMany = (bs: BasicServant[]) => {
    const have = new Set(list.map((e) => e.svtId))
    const add = bs.filter((b) => !have.has(b.id))
    if (!add.length) return
    const entries = add.map((b) => newServantEntry(b.id, isSupport, isSupport ? 1 : defaultNpLevel(b, state.addDefaults), b.rarity))
    setList((l) => [...entries, ...l])
    showToast({
      text: `${add.length} 騎を登録しました`,
      action: '元に戻す',
      run: () => {
        const ids = new Set(add.map((b) => b.id))
        setList((l) => l.filter((x) => !ids.has(x.svtId) || !entries.some((e) => e.uid === x.uid)))
      },
    })
  }
  const clearMany = (ids: number[]) => {
    const removed = list.filter((x) => ids.includes(x.svtId))
    setList((l) => l.filter((x) => !ids.includes(x.svtId)))
    if (focusId !== null && ids.includes(focusId)) setFocusId(null)
    if (removed.length)
      showToast({ text: `${removed.length} 件を解除しました`, action: '元に戻す', run: () => setList((l) => [...removed, ...l]) })
  }
  const favorite = (b: BasicServant) => update((s) => toggleFavorite(s, mode, b.id))

  const unregister = (b: BasicServant) => {
    const removed = list.filter((x) => x.svtId === b.id)
    setList((l) => l.filter((x) => x.svtId !== b.id))
    if (focusId === b.id) setFocusId(null)
    showToast({
      text: `${b.name} を解除しました`,
      action: '元に戻す',
      run: () => setList((l) => [...l.filter((x) => x.svtId !== b.id), ...removed]),
    })
  }
  /**
   * アイコンのタップ：未登録なら登録して詳細を出す。登録済みなら詳細を出し、詳細を出しているものをもう一度タップすると解除する
   */
  const tap = (b: BasicServant, registered: boolean) => {
    setToast(null)
    const wasFolded = folded
    setFolded(false)
    if (!registered && isSupport) {
      // サポート候補は、選ぶと右に出るだけ（登録は「登録」ボタン）。選んでいるものをもう一度タップすると選択を外す
      if (draft?.svtId === b.id && focusId === b.id && !wasFolded) {
        setDraft(null)
        setFocusId(null)
      } else {
        setDraft(newServantEntry(b.id, true, 1, b.rarity))
        setFocusId(b.id)
      }
    } else if (!registered) {
      setList((l) => [...l, newServantEntry(b.id, isSupport, isSupport ? 1 : defaultNpLevel(b, state.addDefaults), b.rarity)])
      setFocusId(b.id)
    } else if (!isSupport) {
      // 所持サーヴァントは、タップのたびに登録／解除を切り替える（入力は下の「登録済み」一覧で行う）
      unregister(b)
    } else if (focusId !== b.id) {
      setDraft(null)
      setFocusId(b.id)
    }
    // たたんでいたら、表示中のアイコンのタップは開くだけ
    else if (!wasFolded) unregister(b)
  }
  const ceRowOf = (e: ServantEntry, onPatch: (p: Partial<ServantEntry>) => void) => (
    <SupportCePicker
      ceId={e.ceId}
      favorites={favoritesOf(state, 'ces')}
      onChange={(ceId) => onPatch({ ceId, ...(ceId !== undefined ? { cePresetId: undefined } : {}) })}
      presets={state.cePresets ?? []}
      presetId={e.cePresetId}
      onPreset={(cePresetId) => onPatch({ cePresetId })}
    />
  )
  const fields = (e: ServantEntry, label?: string, edit?: { onPatch: (p: Partial<ServantEntry>) => void; onDelete: () => void }, showVariants = false) => (
    <ServantFields
      ceRow={ceRowOf(e, edit?.onPatch ?? ((p) => patch(e.uid, p)))}
      showVariants={showVariants}
      key={e.uid}
      entry={e}
      servant={byId.get(e.svtId)}
      label={label}
      defaultNpSeconds={state.settings.defaultNpSeconds}
      otherGrand={(() => {
        const g = list.find((x) => x.grand && x.uid !== e.uid)
        return g ? (byId.get(g.svtId)?.name ?? String(g.svtId)) : undefined
      })()}
      onPatch={edit?.onPatch ?? ((p) => patch(e.uid, p))}
      onDelete={edit?.onDelete ?? (() => {
        const b = byId.get(e.svtId)
        if (b && list.filter((x) => x.svtId === e.svtId).length === 1) unregister(b)
        else setList((l) => l.filter((x) => x.uid !== e.uid))
      })}
    />
  )
  const focus = focusId === null ? undefined : byId.get(focusId)
  const focusEntries = list.filter((e) => e.svtId === focusId)
  const focusDraft = draft && draft.svtId === focusId && focusEntries.length === 0 ? draft : null

  return (
    <div>
      {!isSupport && (
        <Section title="スクショから取り込み">
          <p className="muted">
            ゲームの「サーヴァントスキル強化」画面（並び順は何でも可、アイコンの大きさも問いません）のスクショを選ぶと、サーヴァント・レベル・スキルレベルを読み取ります。複数枚まとめて選べます。宝具レベル・アペンドは読めないので、登録後にアイコンをタップして入力してください。
          </p>
          <ImportPanel defaults={state.addDefaults} owned={list} byId={byId} onApply={setList} />
        </Section>
      )}
      {!isSupport && (
        <Section title="プリセット（探索に使う騎）">
          <PresetEditor state={state} update={update} byId={byId} />
        </Section>
      )}
      {/* PC は左に一覧・右に詳細、スマホは上に一覧・下に詳細（画面の下に貼り付く） */}
      <div className="svt-split">
        <div
          className="svt-split-main"
          onPointerDown={(ev) => {
            // スマホ（詳細が画面下に貼り付く幅）だけ。PC は右に常に出しておく
            if (!(ev.target as Element).closest('.svt-tile') && window.matchMedia('(max-width: 899px)').matches) setFolded(true)
          }}
        >
          <Section title={isSupport ? 'サポート候補（フレンド）' : '所持サーヴァント'}>
            <ServantGrid
              selected={selectedMap}
              onToggle={tap}
              focused={focusId ?? undefined}
              badges={badges}
              onClear={clearMany}
              onSelectMany={selectMany}
              favorites={favs}
              onFavorite={favorite}
              pinned={COMMON_SUPPORTS}
              pinnedTitle="よく使うサポート"
            />
            <p className="muted notes">
              {isSupport ? 'アイコンをタップすると右に詳細が出ます。礼装などを決めて「登録」を押すと登録されます（明るいアイコンが登録済み、枠が太いものが表示中）。登録済みのものを表示中にもう一度タップすると解除します。登録したものは、下の一覧の一番上に並びます。' : 'アイコンをタップするたびに、登録と解除が切り替わります（明るいアイコンが登録済み）。レベルやスキルなどの入力は、下の「登録済み」の一覧で行います。'}スマホでは、アイコン以外の場所をタップすると詳細をたたみます。
            </p>
          </Section>
        </div>
        {/* スマホでは、たたんでいるときと何も選んでいないときは出さない */}
        <aside className={`svt-detail ${folded || !focus || (focusEntries.length === 0 && !focusDraft) ? 'folded' : ''}`} aria-label="サーヴァントの詳細">
          {!focus && <p className="muted">アイコンをタップすると、ここにレベル・スキル・宝具などの入力欄が出ます。</p>}
          {focus && focusEntries.length === 0 && !focusDraft && <p className="muted">{focus.name} は登録されていません。</p>}
          {focus && (focusEntries.length > 0 || focusDraft) && (
            <div className="row">
              <button className={`fav-btn ${favs.includes(focus.id) ? 'on' : ''}`} title="お気に入り（一覧の一番上に並べます）" onClick={() => favorite(focus)}>
                {favs.includes(focus.id) ? '★ お気に入り' : '☆ お気に入り'}
              </button>
            </div>
          )}
          {focusDraft && (
            <>
              {fields(focusDraft, '（未登録）', { onPatch: (p) => setDraft({ ...focusDraft, ...p }), onDelete: () => setDraft(null) }, true)}
              <div className="row">
                <button
                  className="primary"
                  onClick={() => {
                    setList((l) => [focusDraft, ...l])
                    setDraft(null)
                  }}
                >
                  登録
                </button>
                <button
                  onClick={() => {
                    setDraft(null)
                    setFocusId(null)
                  }}
                >
                  選択を外す
                </button>
              </div>
            </>
          )}
          {focusEntries.map((e, i) => (
            <div key={e.uid}>
              {fields(e, focusEntries.length > 1 ? `${i + 1} 騎目` : undefined, undefined, true)}
            </div>
          ))}
          {focus && focusEntries.length > 0 && <ServantInfo key={focus.id} svtId={focus.id} entry={focusEntries[0]} />}
        </aside>
      </div>
      <Section title={`登録済み（${list.length}）`}>
        {list.length === 0 && <p className="muted">まだ登録がありません。</p>}
        <div className="svt-list">
          {sortedList.map((e, i) => {
            const b = byId.get(e.svtId)
            const prev = i > 0 ? byId.get(sortedList[i - 1].svtId) : undefined
            const header = b && (!prev || prev.rarity !== b.rarity) ? <h3 className="rarity-head">{'★'.repeat(b.rarity) || '★0'}</h3> : null
            return (
              <div key={e.uid} className="svt-entry">
                {header}
                {fields(e)}
                </div>
            )
          })}
        </div>
        <div className="notes">
          <p className="muted">
            {isSupport
              ? 'フレンドから借りる前提のサーヴァントです。編成には最大 1 騎まで入ります。フレンドの育成状況を想定して入力してください。'
              : '周回に使う可能性のあるサーヴァントを登録してください。登録数が多いほど探索に時間がかかります。'}
          </p>
          <p className="muted">スキル・アペンド・宝具の数字は、スマホでは上下にドラッグすると回せます（下に引くと大きく、最大の次は最小に戻ります）。PC では入力欄の △▽ や ↑↓ キーで変えられます。</p>
        </div>
      </Section>
      {toast && (
        <div key={toast.key} className="toast" role="status">
          <span>{toast.text}</span>
          <button
            onClick={() => {
              toast.run()
              setToast(null)
            }}
          >
            {toast.action}
          </button>
        </div>
      )}
    </div>
  )
}
