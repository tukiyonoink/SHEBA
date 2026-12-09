import { useState } from 'react'
import { getQuestPhase, getWarQuests, getWars } from '../data/atlas'
import { questFromPhase } from '../engine/quest'
import type { EnemySpec } from '../engine/types'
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

export function QuestTab({ state, update }: { state: AppState; update: (fn: (s: AppState) => AppState) => void }) {
  const wars = useAsync(getWars, [])
  const [warId, setWarId] = useState<number | null>(null)
  const [allTypes, setAllTypes] = useState(false)
  const quests = useAsync(() => (warId ? getWarQuests(warId) : Promise.resolve([])), [warId])
  const [idText, setIdText] = useState('')
  const current = useAsync(
    () => (state.quest ? getQuestPhase(state.quest.questId, state.quest.phase).then(questFromPhase) : Promise.resolve(null)),
    [state.quest?.questId, state.quest?.phase],
  )

  const setQuest = (questId: number, phase: number) => update((s) => ({ ...s, quest: { questId, phase }, customWaves: null }))

  const applyIdText = () => {
    // Atlas の URL（…/quest/94000000/3）や「94000000 3」形式を受け付ける
    const m = idText.match(/(\d{6,})\D+(\d+)/) ?? idText.match(/(\d{6,})/)
    if (!m) return
    setQuest(Number(m[1]), m[2] ? Number(m[2]) : 1)
  }

  const waves: EnemySpec[][] | undefined = state.customWaves ?? current.data?.waves

  return (
    <div>
      <Section title="クエストを選ぶ">
        <div className="row wrap">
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
        {quests.data && quests.data.length > 0 && (
          <ul className="quest-list">
            {quests.data
              .filter((q) => allTypes || q.type === 'free')
              .map((q) => {
                const phases = q.phasesWithEnemies?.length ? q.phasesWithEnemies : q.phases
                return (
                  <li key={q.id}>
                    <span>
                      {q.spotName} / {q.name} <small className="muted">{QUEST_TYPE_LABEL[q.type] ?? q.type}</small>
                    </span>
                    <span className="phases">
                      {phases.map((p) => (
                        <button
                          key={p}
                          className={state.quest?.questId === q.id && state.quest.phase === p ? 'active' : ''}
                          onClick={() => setQuest(q.id, p)}
                        >
                          {phases.length > 1 ? `${p}` : '選択'}
                        </button>
                      ))}
                    </span>
                  </li>
                )
              })}
          </ul>
        )}
        <div className="row wrap" style={{ marginTop: 8 }}>
          <input
            style={{ flex: 1, minWidth: 220 }}
            placeholder="クエスト ID / Atlas の URL（例: 93031007 3）"
            value={idText}
            onChange={(e) => setIdText(e.target.value)}
          />
          <button onClick={applyIdText}>読み込む</button>
        </div>
      </Section>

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
