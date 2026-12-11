import { useEffect, useMemo, useRef, useState } from 'react'
import type { BasicServant } from '../data/atlasTypes'
import type { AppState, ServantEntry } from '../store'
import { newServantEntry } from '../store'
import { Section, useBasicServants } from './common'
import { ServantFields } from './ServantFields'
import { ServantInfo } from './ServantInfo'
import { ImportPanel } from './ImportPanel'
import { ServantGrid } from './ServantGrid'
import { defaultNpLevel } from '../seed'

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
  62, // 玉藻の前
  373, // ククルカン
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
  const sortedList = useMemo(
    () =>
      [...list].sort((a, b) => {
        const ba = byId.get(a.svtId)
        const bb = byId.get(b.svtId)
        return (bb?.rarity ?? 0) - (ba?.rarity ?? 0) || (ba?.collectionNo ?? 0) - (bb?.collectionNo ?? 0)
      }),
    [list, byId],
  )
  const isSupport = mode === 'supports'
  /** 詳細パネルに出しているサーヴァント */
  const [focusId, setFocusId] = useState<number | null>(null)
  /** 詳細パネルをたたんでいるか（スマホで一覧のアイコン以外をタップするとたたむ） */
  const [folded, setFolded] = useState(false)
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
    if (!registered) {
      setList((l) => [...l, newServantEntry(b.id, isSupport, isSupport ? 1 : defaultNpLevel(b), b.rarity)])
      setFocusId(b.id)
    } else if (focusId !== b.id) setFocusId(b.id)
    // たたんでいたら、表示中のアイコンのタップは開くだけ
    else if (!wasFolded) unregister(b)
  }
  const fields = (e: ServantEntry, label?: string) => (
    <ServantFields
      key={e.uid}
      entry={e}
      servant={byId.get(e.svtId)}
      label={label}
      defaultNpSeconds={state.settings.defaultNpSeconds}
      otherGrand={(() => {
        const g = list.find((x) => x.grand && x.uid !== e.uid)
        return g ? (byId.get(g.svtId)?.name ?? String(g.svtId)) : undefined
      })()}
      onPatch={(p) => patch(e.uid, p)}
      onDelete={() => {
        const b = byId.get(e.svtId)
        if (b && list.filter((x) => x.svtId === e.svtId).length === 1) unregister(b)
        else setList((l) => l.filter((x) => x.uid !== e.uid))
      }}
    />
  )
  const focus = focusId === null ? undefined : byId.get(focusId)
  const focusEntries = list.filter((e) => e.svtId === focusId)

  return (
    <div>
      {!isSupport && (
        <Section title="スクショから取り込み">
          <p className="muted">
            ゲームの「サーヴァントスキル強化」画面（並び順は何でも可、アイコンの大きさも問いません）のスクショを選ぶと、サーヴァント・レベル・スキルレベルを読み取ります。複数枚まとめて選べます。宝具レベル・アペンドは読めないので、登録後にアイコンをタップして入力してください。
          </p>
          <ImportPanel owned={list} byId={byId} onApply={setList} />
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
              onClear={(ids) => setList((l) => l.filter((x) => !ids.includes(x.svtId)))}
              pinned={isSupport ? COMMON_SUPPORTS : undefined}
              pinnedTitle="よく使うサポート"
            />
            <p className="muted notes">
              アイコンをタップすると登録して詳細を表示します（明るいアイコンが登録済み、枠が太いものが表示中）。表示中のアイコンをもう一度タップすると解除します。スマホでは、アイコン以外の場所をタップすると詳細をたたみます。
            </p>
          </Section>
        </div>
        {/* スマホでは、たたんでいるときと何も選んでいないときは出さない */}
        <aside className={`svt-detail ${folded || !focus || focusEntries.length === 0 ? 'folded' : ''}`} aria-label="サーヴァントの詳細">
          {!focus && <p className="muted">アイコンをタップすると、ここにレベル・スキル・宝具などの入力欄が出ます。</p>}
          {focus && focusEntries.length === 0 && <p className="muted">{focus.name} は登録されていません。</p>}
          {focusEntries.map((e, i) => fields(e, focusEntries.length > 1 ? `${i + 1} 騎目` : undefined))}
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
