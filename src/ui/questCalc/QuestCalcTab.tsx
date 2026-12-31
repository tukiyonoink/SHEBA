import { useState } from 'react'
import type { QcTurn } from '../../calc/questCalc'
import { planCost } from '../../search/plan'
import { slotEntries, slotsOf } from '../../state/presets'
import type { AppState } from '../../state/store'
import { QuestModal } from '../quest/QuestModal'
import { QuestBanner, QuestSelect } from '../quest/QuestSelect'
import { Tips } from '../shared/Tips'
import { fieldLabels } from '../shared/traitNames'
import { Party } from './Party'
import { QuestCalcOptions } from './QuestCalcOptions'
import { QuestCalcSettings } from './QuestCalcSettings'
import { bySlot, normalizeTurns, type Saved, type SavedMember } from './saved'
import { addSkill, findUse, moveStep, withCardSetting } from './turnEdits'
import { TurnView } from './TurnView'
import { useQuestCalc } from './useQuestCalc'
import { useWide } from './useWide'

export function QuestCalcTab({
  saved, setSaved, state, update,
}: {
  saved: Saved
  setSaved: (fn: (s: Saved) => Saved) => void
  state: AppState
  update: (fn: (s: AppState) => AppState) => void
}) {
  const [questPicking, setQuestPicking] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const { questKey, q, base, codeList, members, mc, turns, run, results, error } = useQuestCalc(saved, state)

  /** 追加したばかりのターン（開くアニメーションを出す） */
  const [added, setAdded] = useState<string | null>(null)
  const wide = useWide()
  /** PC で右に詳細を出す場所 */
  const [side, setSide] = useState<HTMLElement | null>(null)
  const setTurns = (fn: (t: QcTurn[]) => QcTurn[]) => setSaved((s) => ({ ...s, quest: questKey, turns: fn(turns) }))

  const questModal = questPicking && <QuestModal state={state} update={update} onClose={() => setQuestPicking(false)} />

  const questSelect = (
    <QuestSelect state={state} update={update} quest={q} selected={!!questKey} onOpenModal={() => setQuestPicking(true)} />
  )

  if (!questKey)
    return wide ? (
      <>
        <p className="muted">クエストを選ぶ（または敵編成を手入力する）と、ここで手順を組めます。</p>
        {questSelect}
        {questModal}
      </>
    ) : (
      <>
        <p className="muted">クエストを選ぶ（または敵編成を手入力する）と、ここで手順を組めます。</p>
        <button onClick={() => setQuestPicking(true)}>クエストを選ぶ</button>
        {questModal}
      </>
    )

  /** 編成の枠どおりに並べる。枠が空いている場所のサポートは残す */
  const loadParty = (id: string) => {
    const preset = state.svtPresets?.find((p) => p.id === id)
    if (!preset || !base.data) return
    const loaded = slotEntries(state, preset, base.data.basics)
    if (saved.members.some((m) => !m.support) && !window.confirm(`編成「${preset.name}」を読み込みます。今の編成と手順は置き換わります。よろしいですか？`)) return
    setSaved((s) => {
      const supports = s.members.filter((m) => m.support && !loaded.some((x) => x.slot === m.slot))
      // 登録している内容は写して使う（ここでの変更は登録に影響しない）
      const members = loaded.map(({ slot, entry }): SavedMember => ({ slot, entry: { ...entry, uid: `q-${entry.svtId}-${Math.random().toString(36).slice(2, 8)}` }, support: false, ce: null, fromParty: preset.id }))
      return { ...s, turns: [], members: bySlot([...members, ...supports]) }
    })
  }
  const sameWaveOnly = saved.reuse === 'undoSameWave'
  const moveUsed = (saved.reuse ?? 'move') === 'move'

  return (
    <section className={`section ${wide ? 'qc-wide' : ''} ${saved.extended ? 'qc-ext' : ''}`}>
      <div className="qc-main">
        <div className="qc-top">
          {wide && questSelect}
          <div className="qc-head">
            {!wide && (
              <div className="row wrap">
                <QuestBanner quest={q} />
                <strong>{q?.name ?? '読み込み中…'}</strong>
                {!!q && fieldLabels(q.fieldTraits).length > 0 && <span className="qc-field">フィールド：{fieldLabels(q.fieldTraits).join('・')}</span>}
                <button className="mini" onClick={() => setQuestPicking(true)}>
                  クエストを選ぶ
                </button>
              </div>
            )}
            <div className="row wrap">
              <span className="muted">乱数</span>
              <span className="calc-seg qc-rate">
                {[[0.9, '最低 0.9'], [1, '平均 1.0'], [1.1, '最大 1.1']].map(([v, l]) => (
                  <button key={v} className={saved.rate === v ? 'on' : ''} onClick={() => setSaved((s) => ({ ...s, rate: v as number }))}>
                    {l}
                  </button>
                ))}
              </span>
            </div>
            <div className="row wrap">
              <span className="muted">スター発生</span>
              <span className="calc-seg qc-rate">
                {([['sure', '確定'], ['expected', '期待値'], ['max', '最大']] as const).map(([v, l]) => (
                  <button key={v} className={(saved.starMode ?? 'expected') === v ? 'on' : ''} onClick={() => setSaved((s) => ({ ...s, starMode: v }))}>
                    {l}
                  </button>
                ))}
              </span>
            </div>
            <div className="row wrap">
              <button className="danger mini" onClick={() => setTurns((t) => normalizeTurns([], q?.waves.length ?? t.length))}>
                手順をすべてクリア
              </button>
              {!!state.svtPresets?.length && (
                <select aria-label="編成を読み込む" value="" onChange={(ev) => loadParty(ev.target.value)} disabled={!base.data}>
                  <option value="">編成を読み込む…</option>
                  {state.svtPresets.map((p) => {
                    const n = slotsOf(p).filter((x) => x !== null).length
                    return (
                      <option key={p.id} value={p.id} disabled={!n}>
                        {p.name}（{n ? `枠 ${n} 騎` : '枠が空'}）
                      </option>
                    )
                  })}
                </select>
              )}
              <button
                className="danger mini"
                disabled={!saved.members.length}
                onClick={() => window.confirm('編成と手順をすべて消しますか？') && setSaved((s) => ({ ...s, members: [], turns: [] }))}
              >
                編成をクリア
              </button>
              <button className="mini" onClick={() => setSettingsOpen(true)}>
                クエスト計算設定
              </button>
            </div>
            {error && <p className="error">読み込み失敗: {error}</p>}

            <Party state={state} update={update} saved={saved} setSaved={setSaved} data={base.data}
              cost={members && planCost({ units: members.map((m) => m.spec), ces: members.map((m) => m.ce) })}
              side={wide ? side : null}
              beside={<QuestCalcOptions saved={saved} setSaved={setSaved} />} />

            {!saved.members.length && <p className="muted">「＋」をタップしてサーヴァントを編成すると、手順を組めます。</p>}
          </div>
        </div>
        {q &&
          members &&
          results &&
          results.map((r, i) => (
            <TurnView
              key={turns[i].id}
              wide={wide}
              ignoreNp={saved.ignoreNp}
              extended={!!saved.extended}
              showBuffs={saved.showBuffs !== false}
              showAoeTotal={saved.showAoeTotal !== false}
              autoCrit={saved.autoCrit !== false}
              hitTip={saved.hitTip !== false}
              moveUsed={moveUsed}
              reservedAt={(actor, slot) => {
                if (saved.reserve === false) return null
                const later = turns.slice(i + 1).find((t) => t.skills.some((s) => s.actor === actor && s.slot === slot))
                return later ? later.wave + 1 : null
              } }
              onUse={(apply, actor, slot) => setTurns(() => addSkill(turns, i, apply, actor, slot, moveUsed ? run : null))}
              fresh={added === turns[i].id}
              onShown={() => setAdded(null)}
              quest={q}
              turn={turns[i]}
              no={turns.slice(0, i).filter((t) => t.wave === turns[i].wave).length + 1}
              count={turns.filter((t) => t.wave === turns[i].wave).length}
              result={r}
              members={members}
              saved={saved.members}
              mcSkills={mc?.skills ?? []}
              mcIcon={mc?.icon}
              onChange={(fn) => setTurns((list) => list.map((t, k) => (k === i ? fn(t) : t)))}
              onAdd={() => {
                const id = `t${Date.now().toString(36)}`
                setAdded(id)
                setTurns((list) => [...list.slice(0, i + 1), { id, wave: turns[i].wave, skills: [], cards: [], target: r.target }, ...list.slice(i + 1)])
              } }
              onRemove={() => setTurns((list) => list.filter((_, k) => k !== i))}
              canUndo={(actor, slot) => findUse(turns, i, actor, slot, sameWaveOnly) !== null}
              codes={codeList}
              onCardSetting={(uid, key, setting) => setSaved((sv) => withCardSetting(sv, uid, key, setting))}
              onMoveStep={(kind, index, toId) => setTurns((list) => moveStep(list, i, kind, index, toId))}
              onUndo={(actor, slot) => {
                const at = findUse(turns, i, actor, slot, sameWaveOnly)
                if (at) setTurns((list) => list.map((t, k) => (k === at.turn ? { ...t, skills: t.skills.filter((_, j) => j !== at.skill) } : t)))
              } } />
          ))}
        <p className="muted">
          配られるカードは考えず、前衛の宝具と持っているカードから自由に選びます。敵の攻撃やスキルはありません。スターの配られ方（誰のカードに集まるか）は考えません。
        </p>
      </div>
      {wide && <aside className="qc-side" ref={setSide} />}
      {questModal}
      {saved.tip !== 'off' && <Tips delay={saved.tip === 'slow' ? 600 : 0} />}
      {settingsOpen && <QuestCalcSettings saved={saved} setSaved={setSaved} state={state} boards={base.data?.boards} onClose={() => setSettingsOpen(false)} />}
    </section>
  )
}
