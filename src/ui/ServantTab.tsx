import { useEffect, useMemo, useRef, useState } from 'react'
import type { BasicServant } from '../data/atlasTypes'
import type { AppState, ServantEntry } from '../store'
import { newServantEntry } from '../store'
import { CLASS_LABEL, Face, Section, useBasicServants } from './common'
import { ServantFields } from './ServantFields'
import { ImportPanel } from './ImportPanel'
import { ServantGrid } from './ServantGrid'

/** 画面下に数秒だけ出す通知（登録直後の「詳細を入力」、解除直後の「元に戻す」） */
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
  /** 詳細シートで開いているサーヴァント */
  const [detailId, setDetailId] = useState<number | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const toastKey = useRef(0)
  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), TOAST_MS)
    return () => window.clearTimeout(t)
  }, [toast])
  useEffect(() => {
    if (detailId === null) return
    const onKey = (ev: KeyboardEvent) => ev.key === 'Escape' && setDetailId(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [detailId])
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

  const toggle = (b: BasicServant, registered: boolean) => {
    if (registered) {
      const removed = list.filter((x) => x.svtId === b.id)
      setList((l) => l.filter((x) => x.svtId !== b.id))
      if (detailId === b.id) setDetailId(null)
      showToast({
        text: `${b.name} を解除しました`,
        action: '元に戻す',
        run: () => setList((l) => [...l.filter((x) => x.svtId !== b.id), ...removed]),
      })
    } else {
      setList((l) => [...l, newServantEntry(b.id, isSupport)])
      showToast({ text: `${b.name} を登録しました`, action: '詳細を入力', run: () => setDetailId(b.id) })
    }
  }
  const openDetail = (b: BasicServant) => {
    if (!selectedMap.has(b.id)) setList((l) => [...l, newServantEntry(b.id, isSupport)])
    setToast(null)
    setDetailId(b.id)
  }
  const fields = (e: ServantEntry) => (
    <ServantFields
      entry={e}
      rarity={byId.get(e.svtId)?.rarity}
      defaultNpSeconds={state.settings.defaultNpSeconds}
      onPatch={(p) => patch(e.uid, p)}
      onDelete={() => setList((l) => l.filter((x) => x.uid !== e.uid))}
    />
  )
  const detail = detailId === null ? undefined : byId.get(detailId)
  const detailEntries = list.filter((e) => e.svtId === detailId)

  return (
    <div>
      {!isSupport && (
        <Section title="スクショから取り込み">
          <p className="muted">
            ゲームの「サーヴァントスキル強化」画面（並び順は何でも可、アイコンの大きさも問いません）のスクショを選ぶと、サーヴァント・レベル・スキルレベルを読み取ります。複数枚まとめて選べます。宝具レベル・アペンドは読めないので、登録後に長押しで入力してください。
          </p>
          <ImportPanel owned={list} byId={byId} onApply={setList} />
        </Section>
      )}
      <Section title={isSupport ? 'サポート候補（フレンド）' : '所持サーヴァント'}>
        <ServantGrid
          selected={selectedMap}
          onToggle={toggle}
          onDetail={openDetail}
          badges={badges}
          onClear={(ids) => setList((l) => l.filter((x) => !ids.includes(x.svtId)))}
          pinned={isSupport ? COMMON_SUPPORTS : undefined}
          pinnedTitle="よく使うサポート"
        />
      </Section>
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
              <div className={`svt-row ${e.enabled ? '' : 'disabled'}`}>
                <div className="svt-name">
                  <Face src={b?.face} />
                  <div>
                    <div>{b?.name ?? e.svtId}</div>
                    <small className="muted">
                      {b ? `${CLASS_LABEL[b.className] ?? b.className} ★${b.rarity}` : ''}
                    </small>
                  </div>
                </div>
                {fields(e)}
              </div>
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
          <p className="muted">
            アイコンをタップすると登録・解除できます（明るいアイコンが登録済み）。長押し（PC は右クリック）でレベルや宝具レベルなどの詳細を入力できます。
          </p>
        </div>
      </Section>
      {detailId !== null && (
        <div className="sheet-backdrop" onClick={() => setDetailId(null)}>
          <div className="sheet" role="dialog" aria-label="サーヴァントの詳細" onClick={(ev) => ev.stopPropagation()}>
            <div className="sheet-head">
              <Face src={detail?.face} size={44} />
              <div className="sheet-title">
                <div>{detail?.name ?? detailId}</div>
                <small className="muted">
                  {detail ? `${CLASS_LABEL[detail.className] ?? detail.className} ★${detail.rarity}` : ''}
                </small>
              </div>
              <button className="primary" onClick={() => setDetailId(null)}>
                閉じる
              </button>
            </div>
            {detailEntries.length === 0 && <p className="muted">登録がありません。</p>}
            {detailEntries.map((e, i) => (
              <div key={e.uid} className="sheet-entry">
                {detailEntries.length > 1 && <h4>{i + 1} 騎目</h4>}
                {fields(e)}
              </div>
            ))}
            <div className="row">
              <button onClick={() => setList((l) => [...l, newServantEntry(detailId, isSupport)])}>同じサーヴァントをもう 1 騎追加</button>
            </div>
          </div>
        </div>
      )}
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
