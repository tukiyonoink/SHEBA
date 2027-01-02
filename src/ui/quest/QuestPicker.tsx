import { useEffect, useState, type ReactNode } from 'react'
import { getEventWars, getFreeQuestWars, getGrandWars, getDropItems, getQuestInfo, getWarQuests, getWars } from '../../data/atlas'
import { isGrandWar, isOrdealCall, TRAINING_WAR_IDS } from '../../data/slim'
import type { NiceWarQuest } from '../../data/atlasTypes'
import { SCARECROW, SCARECROW_NAME } from '../../engine/scarecrow'
import { questByRef } from '../../state/prepare'
import type { BuffEffect, EnemySpec } from '../../engine/types'
import type { AppState } from '../../state/store'
import { ATTRIBUTE_LABEL, CLASS_LABEL, Face, NumberInput, Section, useAsync } from '../shared/common'
import { QuestDropdown } from './QuestDropdown'
import { QuestImage } from './QuestImage'
import { levelGroups, questKind, questTitle, withoutRetry, type ListedQuest } from './questList'

const QUEST_TYPE_LABEL: Record<string, string> = {
  free: 'フリー',
  main: 'メイン',
  event: 'イベント',
  friendship: '幕間',
  warBoard: 'ボード',
  heroballad: '英霊伝',
}

export function QuestPicker({ state, update, onPick }: { state: AppState; update: (fn: (s: AppState) => AppState) => void; onPick: () => void }) {
  const freeWars = useAsync(getFreeQuestWars, [])
  const eventWars = useAsync(getEventWars, [])
  const grandWars = useAsync(getGrandWars, [])
  /** クエストの一覧を開いている章 */
  const [warId, setWarId] = useState<number | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  /** 再挑戦用のクエストを隠す（開くたびに ON） */
  const [hideRetry, setHideRetry] = useState(true)
  const current = useAsync(
    () => (state.quest ? questByRef(state.quest) : Promise.resolve(null)),
    [state.quest?.questId, state.quest?.phase],
  )

  const setQuest = (questId: number, phase: number) => {
    update((s) => ({ ...s, quest: { questId, phase }, customWaves: null }))
    onPick()
  }
  const waves: EnemySpec[][] | undefined = state.customWaves ?? current.data?.waves
  const free = freeWars.data ?? []
  const events = (eventWars.data ?? []).filter((w) => !isGrandWar(w.name))
  const section = (title: string, wars: WarBannerInfo[], oneRow = false) =>
    wars.length > 0 && (
      <WarSection key={title} title={title} wars={wars} oneRow={oneRow} selected={warId} onSelect={setWarId}>
        {(war) => {
          const own = free.find((w) => w.id === war.id)
          return own && !isOrdealCall(war.id) ? (
            <QuestList state={state} setQuest={setQuest} quests={own.quests} hideRetry={hideRetry} />
          ) : (
            <WarQuestList warId={war.id} state={state} setQuest={setQuest} showLevel={events.some((w) => w.id === war.id)} hideRetry={hideRetry} />
          )
        }}
      </WarSection>
    )

  return (
    <div>
      <Section title="クエスト" actions={<button aria-expanded={settingsOpen} onClick={() => setSettingsOpen((o) => !o)}>クエスト選択設定</button>}>
        {settingsOpen && (
          <label className="quest-settings">
            <input type="checkbox" checked={hideRetry} onChange={(ev) => setHideRetry(ev.target.checked)} />
            再挑戦用のクエストを隠す（リコレクション・スーパーリコレクション・リプレイ）
          </label>
        )}
        {section('イベント', events, true)}
        {section('曜日クエスト', free.filter((w) => isTraining(w.id)))}
        {section('冠位戴冠戦', grandWars.data ?? [])}
        {PARTS.map(([name, test]) => section(name, free.filter((w) => test(w.id))))}
        <div className="war-part">
          <h3>案山子</h3>
          <div className="row wrap">
            {[SCARECROW.all, SCARECROW.plain].map((id) => (
              <button key={id} className={state.quest?.questId === id ? 'active' : ''} onClick={() => setQuest(id, 1)}>
                {SCARECROW_NAME[id]}
              </button>
            ))}
          </div>
        </div>
        {section('その他', free.filter((w) => !isTraining(w.id) && !PARTS.some(([, test]) => test(w.id))))}
      </Section>

      <OtherQuestPicker state={state} setQuest={setQuest} eventIds={events.map((w) => w.id)} hideRetry={hideRetry} />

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
    .map((t): [string, string, NiceWarQuest[]] => {
      const list = quests.filter((q) => q.type === t)
      // イベントのクエストは後ろ（新しく開くもの）から並べる
      return [t, QUEST_TYPE_LABEL[t] ?? t, t === 'event' ? list.reverse() : list]
    })
    .filter(([, , l]) => l.length)
}

/** 章 ID から部を判定する（画面に並べる順） */
const PARTS: [string, (id: number) => boolean][] = [
  ['パスト・カルデア', (id) => id >= 500 && id < 600],
  ['奏章「Ordeal Call」', isOrdealCall],
  ['第2部「Cosmos in the Lostbelt」', (id) => id >= 300 && id < 400],
  ['第1.5部「Epic of Remnant」', (id) => id >= 200 && id < 300],
  ['第1部「Observer on Timeless Temple」', (id) => id < 200],
]

const isTraining = (id: number) => id === TRAINING_WAR_IDS.training || id === TRAINING_WAR_IDS.embers

interface WarBannerInfo {
  id: number
  name: string
  banner?: string
}

/** 章のバナーの並び。選んだ章のクエストは、その並びのすぐ下に出す。oneRow は 1 行だけ出して残りを閉じる */
function WarSection({
  title,
  wars,
  oneRow,
  selected,
  onSelect,
  children,
}: {
  title: string
  wars: WarBannerInfo[]
  oneRow: boolean
  selected: number | null
  onSelect: (id: number | null) => void
  children: (war: WarBannerInfo) => ReactNode
}) {
  const [grid, setGrid] = useState<HTMLDivElement | null>(null)
  /** 1 行に入る数（画面の幅で変わる） */
  const [columns, setColumns] = useState(1)
  const [showAll, setShowAll] = useState(false)
  useEffect(() => {
    if (!grid || !oneRow) return
    const observer = new ResizeObserver(() => setColumns(Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(' ').length)))
    observer.observe(grid)
    return () => observer.disconnect()
  }, [grid, oneRow])
  const shown = oneRow && !showAll ? wars.slice(0, columns) : wars
  const open = wars.find((w) => w.id === selected)
  return (
    <div className="war-part">
      <h3>{title}</h3>
      <div className="war-grid" ref={setGrid}>
        {shown.map((w) => (
          <button key={w.id} className={`war ${w.id === selected ? 'active' : ''}`} title={w.name} onClick={() => onSelect(w.id === selected ? null : w.id)}>
            <WarBanner src={w.banner} name={w.name} />
          </button>
        ))}
      </div>
      {oneRow && wars.length > columns && (
        <button className="more-btn" onClick={() => setShowAll(!showAll)}>
          {showAll ? '閉じる' : `もっと見る（残り ${wars.length - columns} 件）`}
        </button>
      )}
      {open && (
        <>
          <h3 className="war-title">{open.name}</h3>
          {children(open)}
        </>
      )}
    </div>
  )
}

/** クエストの行：地点の画像・難易度（出すときだけ）・名前・報酬・進行度。cards は並べて全部出す（奏章） */
function QuestList({
  state,
  setQuest,
  quests,
  showLevel = false,
  hideRetry,
  faces = false,
  cards = false,
}: {
  state: AppState
  setQuest: (questId: number, phase: number) => void
  quests: ListedQuest[]
  showLevel?: boolean
  hideRetry: boolean
  /** 地点の画像の代わりに、一番 HP の高い敵を出す */
  faces?: boolean
  cards?: boolean
}) {
  const info = useAsync(getQuestInfo, [])
  const items = useAsync(getDropItems, [])
  const shown = hideRetry ? withoutRetry(quests, state.quest?.questId) : quests
  const image = (q: ListedQuest) => (faces ? info.data?.[q.id]?.face : q.image)
  /** 画像が 1 つも無い一覧（カルデアゲート・曜日クエストなど）は、画像の欄ごと出さない */
  const withImage = shown.some(image)
  return (
    <ul className={`quest-list ${cards ? 'cards' : ''}`}>
      {shown.map((q) => {
        const phases = q.phasesWithEnemies?.length ? q.phasesWithEnemies : q.phases
        const last = Math.max(...phases)
        const selected = state.quest?.questId === q.id
        const drops = info.data?.[q.id]?.drops ?? []
        return (
          <li key={q.id} className={selected ? 'selected' : ''}>
            <button className="quest-main" onClick={() => setQuest(q.id, last)}>
              {withImage && <QuestImage src={image(q)} />}
              {showLevel && q.recommendLv && <span className="quest-lv">Lv{q.recommendLv}</span>}
              <span className="quest-text">
                {questTitle(q, faces)}
                {drops.length > 0 && (
                  <span className="quest-drops">
                    {drops.map((id) => items.data?.[id] && <img key={id} src={items.data[id].icon} alt={items.data[id].name} title={items.data[id].name} loading="lazy" />)}
                  </span>
                )}
              </span>
            </button>
            {phases.length > 1 && (
              <span className="phases" title="進行度（既定は最後）">
                {phases.map((p) => (
                  <button key={p} className={selected && state.quest!.phase === p ? 'active' : ''} onClick={() => setQuest(q.id, p)}>
                    {p}
                  </button>
                ))}
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** 章・イベントのクエストを取ってきて出す。奏章は難易度で分け、ほかは種類ごと */
function WarQuestList({
  warId,
  state,
  setQuest,
  showLevel,
  hideRetry,
}: {
  warId: number
  state: AppState
  setQuest: (questId: number, phase: number) => void
  showLevel: boolean
  hideRetry: boolean
}) {
  const quests = useAsync(() => getWarQuests(warId), [warId])
  if (quests.loading) return <p className="muted">読み込み中…</p>
  if (quests.error) return <p className="error">{quests.error}</p>
  if (!quests.data?.length) return <p className="muted">クエストがありません。</p>
  const list = hideRetry ? withoutRetry(quests.data, state.quest?.questId) : quests.data
  if (isOrdealCall(warId)) return <OrdealQuestList quests={list} state={state} setQuest={setQuest} />
  return groupByType(list).map(([type, title, quests]) => (
    <div key={type}>
      <h3 className="quest-type">{title}</h3>
      <QuestList state={state} setQuest={setQuest} quests={quests} showLevel={showLevel} hideRetry={false} />
    </div>
  ))
}

/** 奏章：フリークエストは全部並べ、高難易度とオルガマリークエストは下の選択欄（1 行ずつ）から選ぶ */
function OrdealQuestList({ quests, state, setQuest }: { quests: NiceWarQuest[]; state: AppState; setQuest: (questId: number, phase: number) => void }) {
  const info = useAsync(getQuestInfo, [])
  // メイン・幕間は出さない
  const playable = quests.filter((q) => q.type === 'free' || q.type === 'event')
  const pick = (id: number) => {
    const q = playable.find((x) => x.id === id)!
    setQuest(id, Math.max(...(q.phasesWithEnemies?.length ? q.phasesWithEnemies : q.phases)))
  }
  return (
    <>
      {levelGroups(playable.filter((q) => questKind(q.name) === 'free')).map((g) => (
        <div key={g.title ?? ''}>
          {g.title && <h3 className="quest-type">{g.title}</h3>}
          <QuestList state={state} setQuest={setQuest} quests={g.quests} hideRetry={false} faces cards />
        </div>
      ))}
      {(
        [
          ['high', '高難易度'],
          ['olga', 'オルガマリークエスト'],
        ] as const
      ).map(([kind, title]) => {
        const groups = levelGroups(playable.filter((q) => questKind(q.name) === kind))
        if (!groups.length) return null
        return (
          <div key={kind} className="quest-pick-row">
            <span>{title}</span>
            <QuestDropdown
              label={title}
              value={state.quest?.questId}
              onChange={pick}
              groups={groups.map((g) => ({ title: g.title, quests: g.quests.map((q) => ({ id: q.id, label: questTitle(q, true), image: info.data?.[q.id]?.face })) }))}
            />
          </div>
        )
      })}
    </>
  )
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
          <label title="クエスト計算の敵の行動で使う（0 は攻撃しない）">
            ATK
            <NumberInput value={e.atk ?? 0} min={0} width={72} onChange={(v) => patch(i, { atk: v || undefined })} />
          </label>
          <label title="チャージの段数（0 はチャージなし）">
            チャージ
            <NumberInput value={e.chargeTurn ?? 0} min={0} max={10} width={44} onChange={(v) => patch(i, { chargeTurn: v || undefined })} />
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

/** 上の一覧に無い章（章を名前で選ぶ）や、ID の直接指定 */
function OtherQuestPicker({
  state,
  setQuest,
  eventIds,
  hideRetry,
}: {
  state: AppState
  setQuest: (questId: number, phase: number) => void
  eventIds: number[]
  hideRetry: boolean
}) {
  const wars = useAsync(getWars, [])
  const [warId, setWarId] = useState<number | null>(null)
  const [idText, setIdText] = useState('')

  const applyIdText = () => {
    // Atlas の URL（…/quest/94000000/3）や「94000000 3」形式を受け付ける
    const m = idText.match(/(\d{6,})\D+(\d+)/) ?? idText.match(/(\d{6,})/)
    if (!m) return
    setQuest(Number(m[1]), m[2] ? Number(m[2]) : 1)
  }

  return (
    <Section title="章の名前から選ぶ・ID 指定">
      <details>
        <summary className="muted">開く</summary>
        <div className="row wrap" style={{ marginTop: 8 }}>
          <select value={warId ?? ''} onChange={(e) => setWarId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">章・イベントを選択</option>
            {wars.data?.map((w) => (
              <option key={w.id} value={w.id}>
                {w.longName.replace(/\n/g, ' ')}
              </option>
            ))}
          </select>
        </div>
        {warId && <WarQuestList warId={warId} state={state} setQuest={setQuest} showLevel={eventIds.includes(warId)} hideRetry={hideRetry} />}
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
