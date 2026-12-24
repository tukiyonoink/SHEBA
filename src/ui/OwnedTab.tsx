// 所持サーヴァントタブ：スクショ取り込み・所持の登録（「＋」のポップアップ）・編成。
import { useMemo, useState } from 'react'
import type { BasicServant } from '../data/atlasTypes'
import type { AppState, ServantEntry } from '../store'
import { favoritesOf, newServantEntry, toggleFavorite } from '../store'
import { defaultNpLevel } from '../seed'
import { Face, Section, useBasicServants } from './common'
import { ImportPanel } from './ImportPanel'
import { Modal } from './Modal'
import { PartyPanel } from './PartyPanel'
import { ServantFields } from './ServantFields'
import { ServantGrid } from './ServantGrid'
import { ServantInfo } from './ServantInfo'
import { SupportCePicker } from './SupportCePicker'
import { useToast } from './Toast'

export function OwnedTab({ state, update }: { state: AppState; update: (fn: (s: AppState) => AppState) => void }) {
  const { data: basics } = useBasicServants()
  const byId = useMemo(() => new Map((basics ?? []).map((b) => [b.id, b])), [basics])
  const list = state.owned
  const favs = favoritesOf(state, 'owned')
  const [adding, setAdding] = useState(false)
  /** 詳細を開いているサーヴァント */
  const [focusId, setFocusId] = useState<number | null>(null)
  const toast = useToast()

  const selected = useMemo(() => {
    const m = new Map<number, number>()
    for (const e of list) m.set(e.svtId, (m.get(e.svtId) ?? 0) + 1)
    return m
  }, [list])
  // 宝具レベルが 2 以上ならアイコンに表示する（同じサーヴァントが複数なら最大値）
  const npMax = useMemo(() => {
    const m = new Map<number, number>()
    for (const e of list) m.set(e.svtId, Math.max(m.get(e.svtId) ?? 0, e.npLevel))
    return m
  }, [list])
  const badges = new Map([...npMax].filter(([, np]) => np > 1).map(([id, np]) => [id, `宝${np}`]))
  // お気に入り、続けてレアリティ順（同じレアリティ内は図鑑番号順）
  const groups = useMemo(() => {
    const ids = [...selected.keys()].sort((a, b) => {
      const x = byId.get(a)
      const y = byId.get(b)
      return (y?.rarity ?? 0) - (x?.rarity ?? 0) || (x?.collectionNo ?? 0) - (y?.collectionNo ?? 0)
    })
    const out: { label: string; ids: number[] }[] = [{ label: 'お気に入り', ids: ids.filter((id) => favs.includes(id)) }]
    for (const id of ids.filter((id) => !favs.includes(id))) {
      const label = '★'.repeat(byId.get(id)?.rarity ?? 0) || '★0'
      const g = out.find((x) => x.label === label)
      if (g) g.ids.push(id)
      else out.push({ label, ids: [id] })
    }
    return out.filter((g) => g.ids.length)
  }, [selected, byId, favs])

  const setList = (fn: (l: ServantEntry[]) => ServantEntry[]) => update((s) => ({ ...s, owned: fn(s.owned) }))
  const patch = (uid: string, p: Partial<ServantEntry>) => setList((l) => l.map((e) => (e.uid === uid ? { ...e, ...p } : e)))
  const entryOf = (b: BasicServant) => newServantEntry(b.id, false, defaultNpLevel(b, state.addDefaults), b.rarity)
  const unregister = (ids: number[], text: string) => {
    const removed = list.filter((x) => ids.includes(x.svtId))
    if (!removed.length) return
    setList((l) => l.filter((x) => !ids.includes(x.svtId)))
    toast.show({ text, action: '元に戻す', run: () => setList((l) => [...l.filter((x) => !ids.includes(x.svtId)), ...removed]) })
  }
  const registerMany = (bs: BasicServant[]) => {
    const entries = bs.filter((b) => !selected.has(b.id)).map(entryOf)
    if (!entries.length) return
    setList((l) => [...entries, ...l])
    const uids = new Set(entries.map((e) => e.uid))
    toast.show({ text: `${entries.length} 騎を登録しました`, action: '元に戻す', run: () => setList((l) => l.filter((x) => !uids.has(x.uid))) })
  }
  const favorite = (id: number) => update((s) => toggleFavorite(s, 'owned', id))

  const focus = focusId === null ? undefined : byId.get(focusId)
  const focusEntries = list.filter((e) => e.svtId === focusId)

  return (
    <div>
      <Section title="スクショから取り込み">
        <p className="muted">
          ゲームの「サーヴァントスキル強化」画面（並び順は何でも可、アイコンの大きさも問いません）のスクショを選ぶと、サーヴァント・レベル・スキルレベルを読み取ります。複数枚まとめて選べます。宝具レベル・アペンドは読めないので、登録後にアイコンをタップして入力してください。
        </p>
        <ImportPanel defaults={state.addDefaults} owned={list} byId={byId} onApply={setList} />
      </Section>

      <Section
        title={`所持サーヴァント（${selected.size}）`}
        actions={
          <button className="add-btn" aria-label="所持サーヴァントを登録" title="所持サーヴァントを登録" onClick={() => setAdding(true)}>
            ＋
          </button>
        }
      >
        {list.length === 0 && <p className="muted">「＋」を押して、持っているサーヴァントを登録してください。</p>}
        {groups.map((g) => (
          <div key={g.label} className="rarity-group">
            <h3>{g.label}</h3>
            <div className="svt-grid">
              {g.ids.map((id) => (
                <button key={id} className="svt-tile on picker-tile" title={byId.get(id)?.name ?? String(id)} onClick={() => setFocusId(id)}>
                  <Face src={byId.get(id)?.face} size={52} />
                  {badges.has(id) && <span className="np-badge">{badges.get(id)}</span>}
                </button>
              ))}
            </div>
          </div>
        ))}
        {list.length > 0 && <p className="muted small">アイコンをタップすると、レベル・スキル・宝具などの入力と登録の解除ができます。</p>}
      </Section>

      <PartyPanel state={state} update={update} byId={byId} />

      {adding && (
        <Modal title="所持サーヴァントを登録（タップで登録・解除）" onClose={() => setAdding(false)}>
          <ServantGrid
            selected={selected}
            badges={badges}
            onToggle={(b, registered) => (registered ? unregister([b.id], `${b.name} を解除しました`) : setList((l) => [...l, entryOf(b)]))}
            onClear={(ids) => unregister(ids, `${ids.length} 件を解除しました`)}
            onSelectMany={registerMany}
            favorites={favs}
            onFavorite={(b) => favorite(b.id)}
          />
          {toast.view}
        </Modal>
      )}

      {focus && focusEntries.length > 0 && (
        <Modal title={focus.name} onClose={() => setFocusId(null)}>
          <div className="row">
            <button className={`fav-btn ${favs.includes(focus.id) ? 'on' : ''}`} title="お気に入り（一覧の一番上に並べます）" onClick={() => favorite(focus.id)}>
              {favs.includes(focus.id) ? '★ お気に入り' : '☆ お気に入り'}
            </button>
          </div>
          {focusEntries.map((e, i) => (
            <ServantFields
              key={e.uid}
              entry={e}
              servant={focus}
              label={focusEntries.length > 1 ? `${i + 1} 騎目` : undefined}
              showVariants
              defaultNpSeconds={state.settings.defaultNpSeconds}
              otherGrand={(() => {
                const g = list.find((x) => x.grand && x.uid !== e.uid)
                return g ? (byId.get(g.svtId)?.name ?? String(g.svtId)) : undefined
              })()}
              onPatch={(p) => patch(e.uid, p)}
              onDelete={() => {
                if (focusEntries.length > 1) return setList((l) => l.filter((x) => x.uid !== e.uid))
                unregister([focus.id], `${focus.name} を解除しました`)
                setFocusId(null)
              }}
              ceRow={
                <SupportCePicker
                  ceId={e.ceId}
                  favorites={favoritesOf(state, 'ces')}
                  onChange={(ceId) => patch(e.uid, { ceId, ...(ceId !== undefined ? { cePresetId: undefined } : {}) })}
                  presets={state.cePresets ?? []}
                  presetId={e.cePresetId}
                  onPreset={(cePresetId) => patch(e.uid, { cePresetId })}
                />
              }
            />
          ))}
          <ServantInfo key={focus.id} svtId={focus.id} entry={focusEntries[0]} />
        </Modal>
      )}
      {!adding && toast.view}
    </div>
  )
}
