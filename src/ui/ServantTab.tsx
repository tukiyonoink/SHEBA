import { useMemo } from 'react'
import type { AppState, ServantEntry } from '../store'
import { newServantEntry } from '../store'
import { CLASS_LABEL, Face, NumberInput, Section, useBasicServants } from './common'
import { ServantGrid } from './ServantGrid'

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

  const setList = (fn: (l: ServantEntry[]) => ServantEntry[]) => update((s) => ({ ...s, [mode]: fn(s[mode]) }))
  const patch = (uid: string, p: Partial<ServantEntry>) => setList((l) => l.map((e) => (e.uid === uid ? { ...e, ...p } : e)))

  return (
    <div>
      <Section title={isSupport ? 'サポート候補（フレンド）' : '所持サーヴァント'}>
        <ServantGrid
          selected={selectedMap}
          onToggle={(b, registered) =>
            setList((l) => (registered ? l.filter((x) => x.svtId !== b.id) : [...l, newServantEntry(b.id, isSupport)]))
          }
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
                <div className="svt-fields">
                  <label>
                    使う
                    <input type="checkbox" checked={e.enabled} onChange={(ev) => patch(e.uid, { enabled: ev.target.checked })} />
                  </label>
                  <label>
                    Lv
                    <NumberInput value={e.level} min={1} max={120} onChange={(v) => patch(e.uid, { level: v })} />
                  </label>
                  <label>
                    宝具Lv
                    <NumberInput value={e.npLevel} min={1} max={5} width={44} onChange={(v) => patch(e.uid, { npLevel: v })} />
                  </label>
                  <label>
                    スキル
                    {e.skills.map((lv, i) => (
                      <NumberInput
                        key={i}
                        value={lv}
                        min={1}
                        max={10}
                        width={44}
                        title={`スキル${i + 1}`}
                        onChange={(v) => {
                          const skills = [...e.skills] as ServantEntry['skills']
                          skills[i] = v
                          patch(e.uid, { skills })
                        }}
                      />
                    ))}
                  </label>
                  <label title="アペンドスキル 1〜5 のレベル（0 = 未開放）。2 番目が開始時 NP チャージ。">
                    アペンド
                    {e.appends.map((lv, i) => (
                      <NumberInput
                        key={i}
                        value={lv}
                        min={0}
                        max={10}
                        width={44}
                        title={`アペンド${i + 1}`}
                        onChange={(v) => {
                          const appends = [...e.appends] as ServantEntry['appends']
                          appends[i] = v
                          patch(e.uid, { appends })
                        }}
                      />
                    ))}
                  </label>
                  <label>
                    ATKフォウ
                    <NumberInput value={e.fou} min={0} max={2000} width={64} onChange={(v) => patch(e.uid, { fou: v })} />
                  </label>
                  <label title="宝具演出の秒数。空欄なら設定の既定値を使います。">
                    宝具秒数
                    <input
                      type="number"
                      style={{ width: 56 }}
                      value={e.npSeconds ?? ''}
                      placeholder={String(state.settings.defaultNpSeconds)}
                      onChange={(ev) => patch(e.uid, { npSeconds: ev.target.value === '' ? undefined : Number(ev.target.value) })}
                    />
                  </label>
                  <button className="danger" onClick={() => setList((l) => l.filter((x) => x.uid !== e.uid))}>
                    削除
                  </button>
                </div>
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
          <p className="muted">アイコンをタップすると登録・解除できます（明るいアイコンが登録済み）。</p>
        </div>
      </Section>
    </div>
  )
}
