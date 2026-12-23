import { useEffect, useState } from 'react'
import { getEventWars, getFreeQuestWars, getQuestPhase, getWarQuests, getWars } from '../data/atlas'
import type { FreeQuestWar } from '../data/atlas'
import { TRAINING_WAR_IDS } from '../data/slim'
import type { NiceWarQuest } from '../data/atlasTypes'
import { questFromPhase } from '../engine/quest'
import type { BuffEffect, EnemySpec } from '../engine/types'
import type { AppState } from '../store'
import { ATTRIBUTE_LABEL, CLASS_LABEL, Face, NumberInput, Section, useAsync } from './common'

const QUEST_TYPE_LABEL: Record<string, string> = {
  free: 'フリー',
  main: 'メイン',
  event: 'イベント',
  friendship: '幕間',
  warBoard: 'ボード',
  heroballad: '英霊伝',
}

export function QuestTab({ state, update, startOpen }: { state: AppState; update: (fn: (s: AppState) => AppState) => void; startOpen?: boolean }) {
  const freeWars = useAsync(getFreeQuestWars, [])
  const [freeWarId, setFreeWarId] = useState<number | null>(null)
  // フリークエストを選択済みなら章の一覧をたたむ
  const [collapsed, setCollapsed] = useState(!startOpen)
  // 選択中のクエストがあれば、その章を開いた状態で表示する
  useEffect(() => {
    if (freeWarId !== null || !state.quest || !freeWars.data) return
    const w = freeWars.data.find((x) => x.quests.some((q) => q.id === state.quest!.questId))
    if (w) setFreeWarId(w.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freeWars.data])
  const current = useAsync(
    () => (state.quest ? getQuestPhase(state.quest.questId, state.quest.phase).then(questFromPhase) : Promise.resolve(null)),
    [state.quest?.questId, state.quest?.phase],
  )

  const setQuest = (questId: number, phase: number) => update((s) => ({ ...s, quest: { questId, phase }, customWaves: null }))
  const waves: EnemySpec[][] | undefined = state.customWaves ?? current.data?.waves
  const selectedWar = freeWars.data?.find((w) => w.id === freeWarId)
  const chosenWar = state.quest ? freeWars.data?.find((w) => w.quests.some((q) => q.id === state.quest!.questId)) : undefined
  const chosenQuest = chosenWar?.quests.find((q) => q.id === state.quest!.questId)
  const folded = collapsed && !!chosenQuest

  return (
    <div>
      {freeWars.data && (
        <Section
          title="フリークエスト"
          actions={chosenQuest && !folded && <button onClick={() => setCollapsed(true)}>たたむ</button>}
        >
          {folded && chosenWar && chosenQuest && (
            <div className="quest-folded">
              <button className="war active" title={chosenWar.name} onClick={() => setCollapsed(false)}>
                <WarBanner src={chosenWar.banner} name={chosenWar.name} />
              </button>
              <div className="quest-folded-info">
                <div>
                  {chosenQuest.spotName} / {chosenQuest.name}
                  {chosenQuest.phases.length > 1 && <small className="muted">（進行度 {state.quest!.phase}）</small>}
                </div>
                <button
                  onClick={() => {
                    setFreeWarId(chosenWar.id)
                    setCollapsed(false)
                  }}
                >
                  クエストを変更
                </button>
              </div>
            </div>
          )}
          {!folded && groupWarsByPart(freeWars.data).map(([part, wars]) => (
            <div key={part} className="war-part">
              <h3>{part}</h3>
              <div className="war-grid">
                {wars.map((w) => (
                  <button
                    key={w.id}
                    className={`war ${w.id === freeWarId ? 'active' : ''}`}
                    title={w.name}
                    onClick={() => setFreeWarId(w.id === freeWarId ? null : w.id)}
                  >
                    <WarBanner src={w.banner} name={w.name} />
                  </button>
                ))}
              </div>
            </div>
          ))}
          {!folded && selectedWar && (
            <>
              <h3 className="war-title">{selectedWar.name}</h3>
              <ul className="quest-list">
                {selectedWar.quests.map((q) => {
                  const last = Math.max(...q.phases)
                  const selected = state.quest?.questId === q.id
                  return (
                    <li key={q.id} className={selected ? 'selected' : ''}>
                      <button
                        className="quest-main"
                        onClick={() => {
                          setQuest(q.id, last)
                          setCollapsed(true)
                        }}
                      >
                        {q.spotName} / {q.name}
                      </button>
                      {q.phases.length > 1 && (
                        <span className="phases" title="進行度（既定は最終の 3）">
                          {q.phases.map((p) => (
                            <button
                              key={p}
                              className={selected && state.quest!.phase === p ? 'active' : ''}
                              onClick={() => {
                                setQuest(q.id, p)
                                setCollapsed(true)
                              }}
                            >
                              {p}
                            </button>
                          ))}
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </Section>
      )}

      <OtherQuestPicker open={!freeWars.loading && !freeWars.data} state={state} setQuest={setQuest} />

      <Section
        title={state.customWaves ? '敵編成（手入力）' : '敵編成'}
        actions={
          <div className="row">
            {!state.customWaves && waves && (
              <button onClick={() => update((s) => ({ ...s, customWaves: waves.map((w) => w.map((e) => ({ ...e }))) }))}>
                手入力で編集
              </button>
            )}
            {!state.customWaves && !waves && (
              <button
                onClick={() =>
                  update((s) => ({
                    ...s,
                    customWaves: [[newEnemy()], [newEnemy()], [newEnemy()]],
                  }))
                }
              >
                手入力で作成
              </button>
            )}
            {state.customWaves && <button onClick={() => update((s) => ({ ...s, customWaves: null }))}>手入力をやめる</button>}
          </div>
        }
      >
        {current.loading && state.quest && !state.customWaves && <p className="muted">読み込み中…</p>}
        {current.error && <p className="error">{current.error}</p>}
        {current.data && !state.customWaves && <p>{current.data.name}</p>}
        {waves?.map((w, wi) => (
          <div key={wi} className="wave">
            <h3>
              Wave {wi + 1}
              {w.length > 3 && <small className="muted">（4 体目以降は撃破後に出現する扱い）</small>}
            </h3>
            {state.customWaves ? (
              <WaveEditor
                enemies={w}
                onChange={(enemies) =>
                  update((s) => ({ ...s, customWaves: s.customWaves!.map((x, i) => (i === wi ? enemies : x)) }))
                }
              />
            ) : (
              <div className="enemies">
                {w.map((e, i) => (
                  <div key={i} className="enemy">
                    <Face src={e.face} size={32} />
                    <div>
                      <div>{e.name}</div>
                      <small className="muted">
                        {CLASS_LABEL[e.className] ?? e.className} / {ATTRIBUTE_LABEL[e.attribute] ?? e.attribute} / HP{' '}
                        {e.hp.toLocaleString()}
                        {e.tdRate !== 1000 && ` / NP補正 ${e.tdRate / 10}%`}
                      </small>
                      {e.passives && e.passives.length > 0 && (
                        <small className="muted" style={{ display: 'block' }}>
                          常時効果: {e.passives.map(passiveLabel).join('、')}
                        </small>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        {state.customWaves && (
          <div className="row">
            <button onClick={() => update((s) => ({ ...s, customWaves: [...s.customWaves!, [newEnemy()]] }))}>Wave を追加</button>
            {state.customWaves.length > 1 && (
              <button onClick={() => update((s) => ({ ...s, customWaves: s.customWaves!.slice(0, -1) }))}>最後の Wave を削除</button>
            )}
          </div>
        )}
      </Section>
    </div>
  )
}

const PASSIVE_LABEL: Record<string, (v: number) => string> = {
  subSelfdamage: (v) => `ダメージカット ${v}`,
  addSelfdamage: (v) => `被ダメージ +${v}`,
  upDefence: (v) => `防御力 +${v / 10}%`,
  downDefence: (v) => `防御力 -${v / 10}%`,
  upDefencecommandall: (v) => `カード耐性 +${v / 10}%`,
  downDefencecommandall: (v) => `カード耐性 -${v / 10}%`,
  upDefenceCommanddamage: (v) => `カード耐性 +${v / 10}%`,
  downDefenceCommanddamage: (v) => `カード耐性 -${v / 10}%`,
  upDefenceCommandnp: (v) => `NP獲得カード耐性 +${v / 10}%`,
  downDefenceCommandnp: (v) => `NP獲得カード耐性 -${v / 10}%`,
  upSpecialdefence: (v) => `特殊耐性 ${v / 10}%`,
  downSpecialdefence: (v) => `特殊耐性 -${v / 10}%`,
  upDefenceNpdamage: (v) => `宝具威力耐性 +${v / 10}%`,
  downDefenceNpdamage: (v) => `宝具威力耐性 -${v / 10}%`,
}

function passiveLabel(p: BuffEffect): string {
  if (p.buffType === 'overwriteClassRelation') return 'クラス相性の上書き'
  return (PASSIVE_LABEL[p.buffType]?.(p.value) ?? p.buffType) + (p.cond.op.length || p.cond.self.length ? '（条件つき）' : '')
}

/** 一覧を種類ごとに分ける順（イベントのクエストがフリークエストにあたるので先に出す） */
const TYPE_ORDER = ['free', 'event', 'main']

function groupByType(quests: NiceWarQuest[]): [string, string, NiceWarQuest[]][] {
  const types = [...new Set([...TYPE_ORDER, ...quests.map((q) => q.type)])]
  return types
    .map((t): [string, string, NiceWarQuest[]] => [t, QUEST_TYPE_LABEL[t] ?? t, quests.filter((q) => q.type === t)])
    .filter(([, , l]) => l.length)
}

/** 章 ID から部を判定する */
const PARTS: [string, (id: number) => boolean][] = [
  ['第1部「Observer on Timeless Temple」', (id) => id < 200],
  ['第1.5部「Epic of Remnant」', (id) => id >= 200 && id < 300],
  ['第2部「Cosmos in the Lostbelt」', (id) => id >= 300 && id < 400],
  ['奏章「Ordeal Call」', (id) => id >= 400 && id < 500],
  ['修練場・種火', (id) => id === TRAINING_WAR_IDS.training || id === TRAINING_WAR_IDS.embers],
]

function groupWarsByPart(wars: FreeQuestWar[]): [string, FreeQuestWar[]][] {
  const out: [string, FreeQuestWar[]][] = PARTS.map(([name]) => [name, []])
  const other: FreeQuestWar[] = []
  for (const w of wars) {
    const i = PARTS.findIndex(([, test]) => test(w.id))
    if (i >= 0) out[i][1].push(w)
    else other.push(w)
  }
  if (other.length) out.push(['その他', other])
  return out.filter(([, l]) => l.length)
}

/** 章のバナー（画像が無い・読めない場合は章の名前を表示） */
function WarBanner({ src, name }: { src?: string; name: string }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) return <span className="war-name">{name}</span>
  return <img src={src} alt={name} loading="lazy" onError={() => setFailed(true)} />
}

function newEnemy(): EnemySpec {
  return { name: '敵', className: 'saber', attribute: 'earth', traits: [], hp: 30000, tdRate: 1000 }
}

const DEFAULT_TD_RATE: Record<string, number> = {
  saber: 1000,
  archer: 1000,
  lancer: 1000,
  rider: 1100,
  caster: 1200,
  assassin: 900,
  berserker: 800,
  ruler: 1000,
  avenger: 1000,
  alterEgo: 1000,
  moonCancer: 1200,
  foreigner: 1000,
  pretender: 1000,
  shielder: 1000,
}

function WaveEditor({ enemies, onChange }: { enemies: EnemySpec[]; onChange: (e: EnemySpec[]) => void }) {
  const patch = (i: number, p: Partial<EnemySpec>) => onChange(enemies.map((e, j) => (j === i ? { ...e, ...p } : e)))
  return (
    <div className="enemies">
      {enemies.map((e, i) => (
        <div key={i} className="enemy edit">
          <input value={e.name} style={{ width: 110 }} onChange={(ev) => patch(i, { name: ev.target.value })} />
          <select
            value={e.className}
            onChange={(ev) => patch(i, { className: ev.target.value, tdRate: DEFAULT_TD_RATE[ev.target.value] ?? 1000 })}
          >
            {Object.entries(CLASS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select value={e.attribute} onChange={(ev) => patch(i, { attribute: ev.target.value })}>
            {Object.entries(ATTRIBUTE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <label>
            HP
            <NumberInput value={e.hp} min={1} width={90} onChange={(v) => patch(i, { hp: v })} />
          </label>
          <label title="敵ごとの NP 獲得補正（‰）。クラスで自動設定されます。">
            NP補正
            <NumberInput value={e.tdRate} min={0} width={64} onChange={(v) => patch(i, { tdRate: v })} />
          </label>
          <button className="danger" onClick={() => onChange(enemies.filter((_, j) => j !== i))}>
            削除
          </button>
        </div>
      ))}
      <button onClick={() => onChange([...enemies, newEnemy()])}>敵を追加</button>
    </div>
  )
}

/** 最初に表示するイベントの数（残りは「もっと見る」で開く） */
const EVENT_WARS_SHOWN = 12

/** イベントなどフリークエスト以外のクエスト、または ID 直接指定 */
function OtherQuestPicker({
  open,
  state,
  setQuest,
}: {
  open: boolean
  state: AppState
  setQuest: (questId: number, phase: number) => void
}) {
  const [shown, setShown] = useState(false)
  const wars = useAsync(() => (shown || open ? getWars() : Promise.resolve([])), [shown, open])
  const eventWars = useAsync(() => (shown || open ? getEventWars() : Promise.resolve([])), [shown, open])
  const [showAll, setShowAll] = useState(false)
  const [warId, setWarId] = useState<number | null>(null)
  const [allTypes, setAllTypes] = useState(false)
  const quests = useAsync(() => (warId ? getWarQuests(warId) : Promise.resolve([])), [warId])
  const [idText, setIdText] = useState('')

  const applyIdText = () => {
    // Atlas の URL（…/quest/94000000/3）や「94000000 3」形式を受け付ける
    const m = idText.match(/(\d{6,})\D+(\d+)/) ?? idText.match(/(\d{6,})/)
    if (!m) return
    setQuest(Number(m[1]), m[2] ? Number(m[2]) : 1)
  }

  return (
    <Section title="その他のクエスト（イベント等）・ID 指定">
      <details open={open} onToggle={(e) => setShown((e.target as HTMLDetailsElement).open)}>
        <summary className="muted">開く</summary>
        {eventWars.data && eventWars.data.length > 0 && (
          <div className="war-part" style={{ marginTop: 8 }}>
            <h3>イベント（新しい順）</h3>
            <div className="war-grid">
              {(showAll ? eventWars.data : eventWars.data.slice(0, EVENT_WARS_SHOWN)).map((w) => (
                <button
                  key={w.id}
                  className={`war ${w.id === warId ? 'active' : ''}`}
                  title={w.name}
                  onClick={() => setWarId(w.id === warId ? null : w.id)}
                >
                  <WarBanner src={w.banner} name={w.name} />
                </button>
              ))}
            </div>
            {eventWars.data.length > EVENT_WARS_SHOWN && (
              <button className="more-btn" onClick={() => setShowAll(!showAll)}>
                {showAll ? '閉じる' : `もっと見る（残り ${eventWars.data.length - EVENT_WARS_SHOWN} 件）`}
              </button>
            )}
          </div>
        )}
        <div className="row wrap" style={{ marginTop: 8 }}>
          <select value={warId ?? ''} onChange={(e) => setWarId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">章・イベントを選択</option>
            {wars.data?.map((w) => (
              <option key={w.id} value={w.id}>
                {w.longName.replace(/\n/g, ' ')}
              </option>
            ))}
          </select>
          <label>
            <input type="checkbox" checked={allTypes} onChange={(e) => setAllTypes(e.target.checked)} />
            フリー以外も表示
          </label>
        </div>
        {quests.loading && warId && <p className="muted">読み込み中…</p>}
        {warId && quests.data && !quests.loading && !quests.data.some((q) => allTypes || q.type === 'free') && (
          <p className="muted">
            {quests.data.length ? 'フリークエストがありません（「フリー以外も表示」で他のクエストを表示）。' : 'クエストがありません。'}
          </p>
        )}
        {quests.data &&
          groupByType(quests.data.filter((q) => allTypes || q.type === 'free')).map(([type, label, list]) => (
            <div key={type}>
              {allTypes && <h3 className="quest-type">{label}</h3>}
              <ul className="quest-list">
                {list.map((q) => {
                  const phases = q.phasesWithEnemies?.length ? q.phasesWithEnemies : q.phases
                  const last = Math.max(...phases)
                  const selected = state.quest?.questId === q.id
                  return (
                    <li key={q.id} className={selected ? 'selected' : ''}>
                      <button className="quest-main" onClick={() => setQuest(q.id, last)}>
                        {q.recommendLv && <span className="quest-lv">Lv{q.recommendLv}</span>}
                        {q.spotName} / {q.name}
                      </button>
                      {phases.length > 1 && (
                        <span className="phases">
                          {phases.map((p) => (
                            <button
                              key={p}
                              className={selected && state.quest!.phase === p ? 'active' : ''}
                              onClick={() => setQuest(q.id, p)}
                            >
                              {p}
                            </button>
                          ))}
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        <div className="row wrap" style={{ marginTop: 8 }}>
          <input
            style={{ flex: 1, minWidth: 220 }}
            placeholder="クエスト ID / Atlas の URL（例: 93031007 3）"
            value={idText}
            onChange={(e) => setIdText(e.target.value)}
          />
          <button onClick={applyIdText}>読み込む</button>
        </div>
      </details>
    </Section>
  )
}
