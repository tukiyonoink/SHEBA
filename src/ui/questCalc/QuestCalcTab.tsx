import { Fragment, useState } from 'react'
import type { QcTurn } from '../../calc/questCalc'
import { planCost } from '../../search/plan'
import { slotEntries, slotsOf } from '../../state/presets'
import type { AppState } from '../../state/store'
import { QuestModal } from '../quest/QuestModal'
import { QuestSelect } from '../quest/QuestSelect'
import { Face } from '../shared/common'
import { Tips } from '../shared/Tips'
import { EnemyTurn } from './EnemyTurn'
import { RATES, STAR_MODES, type GlobalSettings } from './global'
import { Party } from './Party'
import { QuestCalcOptions } from './QuestCalcOptions'
import { QuestCalcSettings } from './QuestCalcSettings'
import { bySlot, MAX_MEMBERS, normalizeTurns, supportsOf, type Saved, type SavedMember } from './saved'
import { addSkill, findUse, moveStep, withCardSetting } from './turnEdits'
import { TurnView } from './TurnView'
import { useQuestCalc } from './useQuestCalc'
import { useWide } from './useWide'

export function QuestCalcTab({
  saved, setSaved, global, setGlobal, state, update,
}: {
  global: GlobalSettings
  setGlobal: (p: Partial<GlobalSettings>) => void
  saved: Saved
  setSaved: (fn: (s: Saved) => Saved) => void
  state: AppState
  update: (fn: (s: AppState) => AppState) => void
}) {
  const [questPicking, setQuestPicking] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // クエストはタブごと。クエストを扱う部品には、このタブのクエストを入れた状態を渡し、変更もタブに書き戻す
  const withQuest = (s: AppState, tab: Saved): AppState => ({ ...s, quest: tab.questRef ?? null, customWaves: tab.customWaves ?? null })
  const view = withQuest(state, saved)
  const updateQuest = (fn: (s: AppState) => AppState) =>
    setSaved((tab) => {
      const next = fn(withQuest(state, tab))
      return { ...tab, questRef: next.quest, customWaves: next.customWaves }
    })
  const { questKey, q, base, codeList, members, mc, turns, run, results, error } = useQuestCalc({ ...saved, rate: saved.rate ?? global.rate, starMode: saved.starMode ?? global.starMode }, view, global.autoCrit)

  /** 追加したばかりのターン（開くアニメーションを出す） */
  const [added, setAdded] = useState<string | null>(null)
  const wide = useWide()
  /** PC で右に詳細を出す場所 */
  const [side, setSide] = useState<HTMLElement | null>(null)
  const setTurns = (fn: (t: QcTurn[]) => QcTurn[]) => setSaved((s) => ({ ...s, quest: questKey, turns: fn(turns) }))

  const questModal = questPicking && <QuestModal state={view} update={updateQuest} onClose={() => setQuestPicking(false)} />

  const questSelect = <QuestSelect update={updateQuest} quest={q} phase={view.quest} onOpenModal={() => setQuestPicking(true)} />

  if (!questKey)
    return (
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
    if (saved.members.some((m) => !supportsOf(saved).includes(m.slot)) && !window.confirm(`編成「${preset.name}」を読み込みます。今の編成と手順は置き換わります。よろしいですか？`)) return
    setSaved((s) => {
      const flagged = supportsOf(s)
      const free = [...Array(MAX_MEMBERS).keys()].filter((i) => !loaded.some((x) => x.slot === i))
      // サポートの枠に自分の騎が入るときは、空いている枠へ移す
      const kept = s.members.filter((m) => flagged.includes(m.slot))
      const open = free.filter((i) => !kept.some((m) => m.slot === i))
      const helpers = kept.flatMap((m) => {
        const slot = free.includes(m.slot) ? m.slot : open.shift()
        return slot === undefined ? [] : [{ ...m, slot }]
      })
      const supports = [...new Set([...helpers.map((m) => m.slot), ...flagged.filter((i) => open.includes(i))])]
      // 登録している内容は写して使う（ここでの変更は登録に影響しない）
      const members = loaded.map(({ slot, entry }): SavedMember => ({ slot, entry: { ...entry, uid: `q-${entry.svtId}-${Math.random().toString(36).slice(2, 8)}` }, ce: null, fromParty: preset.id }))
      return { ...s, turns: [], supports: supports.length ? supports : open.slice(0, 1), members: bySlot([...members, ...helpers]) }
    })
  }

  return (
    <section className={`section ${wide ? 'qc-wide' : ''} ${saved.extended ? 'qc-ext' : ''}`}>
      <div className="qc-main">
        <div className="qc-top">
          {wide && questSelect}
          <div className="qc-head">
            {!wide && questSelect}
            <div className="row wrap">
              <span className="muted">乱数</span>
              <span className="calc-seg qc-rate">
                {RATES.map(([v, l]) => (
                  <button key={v} className={(saved.rate ?? global.rate) === v ? 'on' : ''} onClick={() => setSaved((s) => ({ ...s, rate: v }))}>
                    {l}
                  </button>
                ))}
              </span>
            </div>
            <div className="row wrap">
              <span className="muted">スター発生率</span>
              <span className="calc-seg qc-rate">
                {STAR_MODES.map(([v, l]) => (
                  <button key={v} className={(saved.starMode ?? global.starMode) === v ? 'on' : ''} onClick={() => setSaved((s) => ({ ...s, starMode: v }))}>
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

            <Party alwaysBulk={global.alwaysBulk} state={state} update={update} saved={saved} setSaved={setSaved} data={base.data}
              cost={members && planCost({ units: members.map((m) => m.spec), ces: members.map((m) => m.ce) })}
              side={wide ? side : null}
              beside={<QuestCalcOptions saved={saved} setSaved={setSaved} global={global} setGlobal={setGlobal} />} />

            {!saved.members.length && <p className="muted">「＋」をタップしてサーヴァントを編成すると、手順を組めます。</p>}
          </div>
        </div>
        {q &&
          members &&
          results &&
          results.map((r, i) => (
            <Fragment key={turns[i].id}>
            <TurnView
              wide={wide}
              ignoreNp={saved.ignoreNp}
              extended={!!saved.extended}
              showBuffs={global.showBuffs}
              autoCrit={global.autoCrit}
              hitTip={global.hitTip}
              reservedAt={(actor, slot) => {
                const later = turns.slice(i + 1).find((t) => t.skills.some((s) => s.actor === actor && s.slot === slot))
                return later ? later.wave + 1 : null
              } }
              onUse={(apply, actor, slot) => setTurns(() => addSkill(turns, i, apply, actor, slot, run))}
              fresh={added === turns[i].id}
              onShown={() => setAdded(null)}
              quest={q}
              turn={turns[i]}
              no={turns.slice(0, i).filter((t) => t.wave === turns[i].wave).length + 1}
              count={turns.filter((t) => t.wave === turns[i].wave).length}
              result={r}
              members={members}
              saved={saved.members}
              supports={supportsOf(saved)}
              mcSkills={mc?.skills ?? []}
              mcIcon={mc?.icon}
              onChange={(fn) => setTurns((list) => list.map((t, k) => (k === i ? fn(t) : t)))}
              onAdd={() => {
                const id = `t${Date.now().toString(36)}`
                setAdded(id)
                setTurns((list) => [...list.slice(0, i + 1), { id, wave: turns[i].wave, skills: [], cards: [], target: r.target }, ...list.slice(i + 1)])
              } }
              onRemove={() => setTurns((list) => list.filter((_, k) => k !== i))}
              canUndo={(actor, slot) => findUse(turns, i, actor, slot) !== null}
              codes={codeList}
              onCardSetting={(uid, key, setting) => setSaved((sv) => withCardSetting(sv, uid, key, setting))}
              onMoveStep={(kind, index, toId) => setTurns((list) => moveStep(list, i, kind, index, toId))}
              onUndo={(actor, slot) => {
                const at = findUse(turns, i, actor, slot)
                if (at) setTurns((list) => list.map((t, k) => (k === at.turn ? { ...t, skills: t.skills.filter((_, j) => j !== at.skill) } : t)))
              } } />
            {r.enemyTurn && (
              <EnemyTurn
                enemies={q.waves[turns[i].wave]}
                turn={turns[i]}
                result={r}
                members={members}
                face={(uid, size = 28) => <Face src={(r.specs[uid] ?? members.find((m) => m.uid === uid)?.spec)?.face} size={size} />}
                onChange={(fn) => setTurns((list) => list.map((t, k) => (k === i ? fn(t) : t)))}
              />
            )}
            </Fragment>
          ))}
        <p className="muted">
          配られるカードは考えず、前衛の宝具と持っているカードから自由に選びます。敵の行動は、ターンの間の枠で手で選びます（敵の攻撃の乱数は、与ダメージの設定と逆の端）。スターの配られ方（誰のカードに集まるか）は考えません。
        </p>
      </div>
      {wide && <aside className="qc-side" ref={setSide} />}
      {questModal}
      {global.tip !== 'off' && <Tips delay={global.tip === 'slow' ? 600 : 0} />}
      {settingsOpen && <QuestCalcSettings saved={saved} setSaved={setSaved} state={state} boards={base.data?.boards} global={global} setGlobal={setGlobal} onClose={() => setSettingsOpen(false)} />}
    </section>
  )
}
