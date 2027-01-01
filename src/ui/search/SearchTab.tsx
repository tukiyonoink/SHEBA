import { useEffect, useMemo, useRef, useState } from 'react'
import { isCarry } from '../../engine/types'
import { DEBUG_SIZES, debugPresetLabel, debugPresetNote, debugPresetState, debugQuestLabel, debugServantNames } from '../../search/debugPreset'
import { compareSolutions } from '../../search/metrics'
import { clearSaved, loadLast, loadSaved, saveLast, saveSearch, searchSignature, type LastSaved } from '../../search/resume'
import type { StepInfo } from '../../search/steps'
import type { TraceParty } from '../../search/trace'
import type { NearMiss, SearchInput, SearchProgress, Solution, Suggestion } from '../../search/types'
import type { StepMode, WorkerCommand, WorkerMessage } from '../../search/worker'
import { loadQuest, prepareSearch } from '../../state/prepare'
import type { AppState } from '../../state/store'
import { QuestModal } from '../quest/QuestModal'
import { PartySelect } from '../servants/PartyPanel'
import { Section } from '../shared/common'
import { useAsync, useBasicServants } from '../shared/hooks'
import { COLUMNS, type Grouped, type Sort, type SortKey } from './columns'
import { SearchResults } from './SearchResults'
import { SearchTree, type TraceUnit } from './SearchTree'
import { StepPanel } from './StepPanel'

const usesKey = (s: Solution) =>
  s.plan.skillUses
    .map((u) => `${u.turn}:${u.actor}:${u.slot}:${u.target ?? ''}:${u.swapIn ?? ''}:${u.choose ? 'c' : ''}`)
    .sort()
    .join(',')

/** 並列に動かす Worker の数。0 なら端末に合わせて決める（パソコンは論理スレッド数 − 4、スマホは最大 3） */
function workerCount(setting: number | undefined): number {
  if (setting && setting > 0) return Math.min(setting, 32)
  const hc = navigator.hardwareConcurrency || 4
  const phone = window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 600
  return phone ? Math.max(1, Math.min(3, hc - 1)) : Math.max(1, Math.min(hc - 4, 16))
}

export function SearchTab({ state, update }: { state: AppState; update: (fn: (s: AppState) => AppState) => void }) {
  const { data: basicList } = useBasicServants()
  const basicMap = useMemo(() => new Map((basicList ?? []).map((b) => [b.id, b])), [basicList])
  const quest = useAsync(() => loadQuest(state), [state.quest, state.customWaves])
  const [questPicking, setQuestPicking] = useState(false)
  const [status, setStatus] = useState('')
  const [progress, setProgress] = useState<SearchProgress | null>(null)
  const [solutions, setSolutions] = useState<Solution[]>([])
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [nears, setNears] = useState<NearMiss['near'][]>([])
  const lastExhaustive = useRef(false)
  const [lastPreset, setLastPreset] = useState(false)
  const solutionsRef = useRef<Solution[]>([])
  const sortedRef = useRef<Solution[]>([])
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [shown, setShown] = useState(20)
  const [showAll, setShowAll] = useState(false)
  /** 探索をやり直すたびに増やす（結果欄の開いている立ち回りなどを閉じる） */
  const [runNo, setRunNo] = useState(0)
  const [sort, setSort] = useState<Sort>(null)
  const workersRef = useRef<Worker[]>([])
  const stopRef = useRef<(() => void) | null>(null)
  // 探索木（デバッグ）：記録は Worker から少しずつ届くので ref に溜め、画面は版の番号で更新する
  const [trace, setTrace] = useState(false)
  const [presetSize, setPresetSize] = useState<number>(3)
  // ステップ実行（デバッグ）：止まっている区切りと、これまでの区切りの記録。stepBusy は「進む」を送って次の区切りを待っている間
  const [stepInfo, setStepInfo] = useState<StepInfo | null>(null)
  const [stepLog, setStepLog] = useState<StepInfo[]>([])
  const [stepBusy, setStepBusy] = useState(false)
  const [stepMode, setStepMode] = useState(false)
  const [traceView, setTraceView] = useState<{ parties: TraceParty[]; overflow: number; version: number } | null>(null)
  const [traceUnits, setTraceUnits] = useState<TraceUnit[]>([])
  // 通算の経過ターン（1 始まり）→ ウェーブ（1 始まり）。最後の Wave を複数ターンで戦うときは、続きのターンが同じウェーブになる
  const [traceWaves, setTraceWaves] = useState<number[]>([])
  const traceParties = useRef<TraceParty[]>([])
  const traceOverflow = useRef<number[]>([])
  const stopWorkers = () => {
    for (const w of workersRef.current) w.terminate()
    workersRef.current = []
  }

  // 同じ編成・礼装・宝具担当の結果はまとめ、最良のものだけ表示する（他に使えるマスター礼装は併記）
  const sorted = useMemo(() => {
    const all = [...solutions].sort((a, b) => compareSolutions(a.metrics, b.metrics, state.settings.criteria))
    const groups = new Map<string, Grouped>()
    for (const s of all) {
      const key = `${s.plan.units.map((u, i) => `${u.key}|${s.plan.ces[i]?.key ?? '-'}`).join(',')}#${s.plan.npOrder.map((o) => o.join('.')).join('/')}`
      const g = groups.get(key)
      if (!g) groups.set(key, { ...s, altMcs: [] })
      else if (s.plan.mc && g.plan.mc && usesKey(s) === usesKey(g)) {
        const { name, icon } = s.plan.mc
        if (name !== g.plan.mc?.name && !g.altMcs.some((a) => a.name === name)) g.altMcs.push({ name, icon })
      }
    }
    const list = [...groups.values()]
    if (sort) {
      const col = COLUMNS.find((c) => c.key === sort.key)!
      const dir = (col.desc ? -1 : 1) * (sort.reverse ? -1 : 1)
      list.sort((a, b) => dir * (col.value(a) - col.value(b)))
    }
    return list
  }, [solutions, state.settings.criteria, sort])
  useEffect(() => {
    solutionsRef.current = solutions
    sortedRef.current = sorted
  }, [solutions, sorted])
  const onSort = (key: SortKey) => setSort((cur) => (cur?.key === key ? (cur.reverse ? null : { key, reverse: true }) : { key, reverse: false }))

  // 提案：変更の少ない順 → 良い順
  const rankedSuggestions = useMemo(
    () =>
      [...suggestions]
        .sort((a, b) => a.changes.length - b.changes.length || compareSolutions(a.solution.metrics, b.solution.metrics, state.settings.criteria))
        .slice(0, 10),
    [suggestions, state.settings.criteria],
  )

  const [lastSaved, setLastSaved] = useState<LastSaved | undefined>()
  useEffect(() => {
    void loadLast().then(setLastSaved)
  }, [])

  const start = async (exhaustive: boolean, presetSize?: number, extra = false, resume = false, step = false, v2 = false) => {
    setError('')
    setStepInfo(null)
    setStepLog([])
    setStepBusy(step)
    setStepMode(step)
    if (!extra) {
      setSolutions([])
      setNears([])
      setRunNo((n) => n + 1)
    }
    setSuggestions([])
    lastExhaustive.current = exhaustive
    setLastPreset(!!presetSize)
    traceParties.current = []
    traceOverflow.current = []
    setTraceView(null)
    setProgress(null)
    setShown(20)
    setRunning(true)
    try {
      // デバッグ用プリセット：ステージとサーヴァントを固定し、探索木は必ず記録する
      const prepared = await prepareSearch(presetSize ? debugPresetState(state, presetSize) : state, setStatus)
      const input: SearchInput = {
        ...prepared,
        settings: { ...prepared.settings, exhaustive, ...(v2 ? { exhaustiveV2: true } : {}), trace: trace || !!presetSize, ...(step ? { stepMode: true } : {}), ...(extra ? { extraOnly: true, autoExtra: false } : {}) },
        ...(extra && sortedRef.current[0] ? { knownBest: sortedRef.current[0].metrics } : {}),
      }
      if (input.owned.length + input.supports.length === 0) throw new Error('サーヴァントが登録されていません')
      {
        let w = 0
        setTraceWaves(input.quest.waves.map((_, i) => (isCarry(input.quest, i) ? w : ++w)))
      }
      setTraceUnits([...input.owned, ...input.supports].map((u) => ({ key: u.key, name: u.name, face: u.face, support: u.isSupport })))
      stopWorkers()
      const count = step ? 1 : workerCount(state.settings.workers)
      const workers = Array.from({ length: count }, () => new Worker(new URL('../../search/worker.ts', import.meta.url), { type: 'module' }))
      workersRef.current = workers
      // 全件探索の再開：入力が同じ（署名が一致）なら、調べ終えた編成を飛ばし、見つかっていた解を引き継ぐ
      const resumable = exhaustive && !extra && !presetSize
      const sig = resumable ? searchSignature(input) : ''
      const saved = resumable && resume ? await loadSaved(sig) : undefined
      if (resume && resumable && !saved) setStatus('保存された探索の途中経過が、今の入力と合わないので最初から探します')
      const doneKeys = new Set<string>(saved?.done ?? [])
      const baseElapsed = saved?.elapsedMs ?? 0
      const found: Solution[] = extra ? [...solutionsRef.current] : saved ? [...saved.solutions] : []
      let lastSave = 0
      const persist = (force: boolean) => {
        if (!resumable) return
        if (!force && Date.now() - lastSave < 3000) return
        lastSave = Date.now()
        const info = { signature: sig, done: [...doneKeys], solutions: [...found], elapsedMs: baseElapsed + (progresses.reduce((m, p) => Math.max(m, p?.elapsedMs ?? 0), 0)), savedAt: Date.now() }
        void saveSearch(info)
        void saveLast({ signature: sig, doneCount: doneKeys.size, found: found.length, savedAt: info.savedAt })
        setLastSaved({ signature: sig, doneCount: doneKeys.size, found: found.length, savedAt: info.savedAt })
      }
      stopRef.current = () => persist(true)
      const seen = new Set<string>(found.map((x) => x.signature))
      if (saved) setSolutions([...found])
      const nearList: NearMiss['near'][] = []
      const sugg: Suggestion[] = []
      const seenSugg = new Set<string>()
      const progresses: (SearchProgress | undefined)[] = Array(count).fill(undefined)
      let flushTimer: number | undefined
      const flush = () => {
        flushTimer = undefined
        setSolutions([...found])
        setSuggestions([...sugg])
        if (nearList.length) setNears([...nearList].sort((x, y) => y.progress - x.progress).slice(0, 5))
        if (traceParties.current.length) setTraceView((cur) => ({ parties: traceParties.current, overflow: traceOverflow.current.reduce((n, v) => n + (v ?? 0), 0), version: (cur?.version ?? 0) + 1 }))
      }
      const aggregate = (): SearchProgress => {
        const ps = progresses.filter((p): p is SearchProgress => !!p)
        return {
          phase: ps.some((p) => p.phase === 'orderChange') ? 'orderChange' : 'party',
          checkedParties: ps.reduce((n, p) => n + p.checkedParties, 0),
          totalParties: ps.reduce((n, p) => n + p.totalParties, 0),
          candidates: ps.reduce((n, p) => n + p.candidates, 0),
          found: found.length,
          elapsedMs: Math.max(0, ...ps.map((p) => p.elapsedMs)),
          done: ps.length === count && ps.every((p) => p.done),
          cuts: {
            cost: ps.reduce((n, p) => n + (p.cuts?.cost ?? 0), 0),
            damage: ps.reduce((n, p) => n + (p.cuts?.damage ?? 0), 0),
            supply: ps.reduce((n, p) => n + (p.cuts?.supply ?? 0), 0),
            db: ps.reduce((n, p) => n + (p.cuts?.db ?? 0), 0),
            attacker: ps.reduce((n, p) => n + (p.cuts?.attacker ?? 0), 0),
            assign: ps.reduce((n, p) => n + (p.cuts?.assign ?? 0), 0),
          },
        }
      }
      workers.forEach((worker, index) => {
        worker.onmessage = (ev: MessageEvent<WorkerMessage>) => {
          const m = ev.data
          if (m.type === 'checkpoint') {
            doneKeys.add(m.key)
            persist(false)
          } else if (m.type === 'solution') {
            // 別の Worker が同じ編成を見つけることがあるので、同じプランは 1 つにする
            if (seen.has(m.solution.signature)) return
            seen.add(m.solution.signature)
            found.push(m.solution)
            flushTimer ??= window.setTimeout(flush, 300)
          } else if (m.type === 'near') {
            if (!nearList.some((x) => x.signature === m.near.signature)) nearList.push(m.near)
            flushTimer ??= window.setTimeout(flush, 300)
          } else if (m.type === 'suggestion') {
            if (seenSugg.has(m.suggestion.signature)) return
            seenSugg.add(m.suggestion.signature)
            sugg.push(m.suggestion)
            flushTimer ??= window.setTimeout(flush, 300)
          } else if (m.type === 'trace') {
            // Worker ごとに番号が重ならないよう、編成の番号に Worker の番号を足す
            for (const p of m.batch.parties) {
              p.id += index * 10_000_000
              traceParties.current.push(p)
            }
            traceOverflow.current[index] = m.batch.overflow
            flushTimer ??= window.setTimeout(flush, 500)
          } else if (m.type === 'progress') {
            progresses[index] = m.progress
            const agg = aggregate()
            setProgress(agg)
            if (agg.done) {
              flush()
              setRunning(false)
              setStepBusy(false)
              const cut = progresses.some((p) => p?.timedOut)
              if (resumable) {
                if (cut) persist(true)
                else {
                  void clearSaved(sig)
                  void saveLast(null)
                  setLastSaved(undefined)
                }
              }
              setStatus(`${extra ? '追加探索' : v2 ? '全件探索 v2' : exhaustive ? '全件探索' : '探索'}${cut ? '：時間切れ（未完了）' : '完了'}（${(agg.elapsedMs / 1000).toFixed(1)} 秒・${count} 並列）`)
              stopWorkers()
            }
          } else if (m.type === 'step') {
            setStepInfo(m.step)
            setStepLog((log) => [...log.slice(-199), m.step])
            setStepBusy(false)
            flush()
          } else if (m.type === 'error') {
            setError(m.message)
            setRunning(false)
            stopWorkers()
          }
        }
        worker.postMessage({ ...input, shard: { index, count }, ...(saved ? { resume: { done: [...doneKeys] } } : {}) })
      })
      setStatus(step ? 'ステップ実行中…' : `${extra ? '追加探索' : v2 ? '全件探索 v2' : exhaustive ? '全件探索' : '簡易探索'}中…（${count} 並列）`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setRunning(false)
      setStatus('')
    }
  }

  const nextStep = (mode: StepMode) => {
    const w = workersRef.current[0]
    if (!w || stepBusy) return
    setStepBusy(true)
    w.postMessage({ cmd: 'next', mode } satisfies WorkerCommand)
  }

  const stop = () => {
    stopRef.current?.()
    stopWorkers()
    setRunning(false)
    setStatus('中断しました')
  }

  return (
    <div>
      <Section title="編成を探す">
        <div className="row wrap">
          <span className="muted">クエスト</span>
          <strong>{state.quest || state.customWaves?.length ? (quest.loading ? '読み込み中…' : (quest.data?.name ?? '読み込めませんでした')) : '未選択'}</strong>
          <button onClick={() => setQuestPicking(true)} disabled={running}>
            クエストを選ぶ
          </button>
        </div>
        {questPicking && <QuestModal state={state} update={update} onClose={() => setQuestPicking(false)} />}
        <PartySelect state={state} update={update} byId={basicMap} />
        <p className="muted">
          1 Wave 1 ターンずつ倒しきれる編成を探します。乱数は設定の値（既定は最低乱数）、オーバーキルは保守的に計算します。見つからないとき・もっと良い編成が少しの強化で出せるときは、提案も出します。
        </p>
        <p className="muted">
          <b>簡易探索</b>：設定の制限時間内に、有望な編成から順に調べます。<b>全件探索</b>
          ：制限時間・結果数の上限をなくし、候補の絞り込みもゆるめて、全部の編成を調べます（とても時間がかかります。途中で止めた場合は、そこまでの結果が残り、「全件探索を再開」で続きから調べられます）。全員を最大まで育てた場合も調べ、必要な強化だけを「少しの強化の提案」に出します。
        </p>
        <div className="row">
          <button className="primary" onClick={() => start(false)} disabled={running} title="制限時間内に、有望な編成から順に調べます">
            簡易探索
          </button>
          <button onClick={() => start(true)} disabled={running} title="時間をかけて、条件に合う編成を取りこぼさずに調べます">
            全件探索
          </button>
          <button onClick={() => start(true, undefined, false, false, false, true)} disabled={running} title="仕様書（search-logic-v2）に沿った別の全件探索です。使うサーヴァントを宝具威力・カード威力の上位に絞り、3〜6 騎の組み合わせをすべて作って、足切り → 前衛と控えの並び → 突破担当 → 手順の順に調べます">
            全件探索 v2
          </button>
          {!running && lastSaved && (
            <button onClick={() => start(true, undefined, false, true)} title="前回の全件探索の途中経過（調べ終えた編成と見つかった解）から続けます。入力が変わっていたときは最初からになります">
              全件探索を再開（{lastSaved.doneCount} 件済み・解 {lastSaved.found} 件）
            </button>
          )}
          {running && <button onClick={stop}>中断</button>}
          <label className="muted" title="探索で調べた編成と、ビームサーチの手の木を記録します。メモリを使うので、普段は OFF にします">
            <input type="checkbox" checked={trace} disabled={running} onChange={(e) => setTrace(e.target.checked)} />
            探索木を記録（デバッグ）
          </label>
          <span className="muted">{status}</span>
        </div>
        <div className="row wrap preset-row">
          <b>デバッグ用プリセット</b>
          <label>
            編成
            <select value={presetSize} disabled={running} onChange={(e) => setPresetSize(Number(e.target.value))}>
              {DEBUG_SIZES.map((n) => (
                <option key={n} value={n}>
                  {debugPresetLabel(n)}
                </option>
              ))}
            </select>
          </label>
          <button onClick={() => start(false, presetSize)} disabled={running} title="固定のステージ・サーヴァントで簡易探索します（探索木を記録）">
            簡易探索
          </button>
          <button onClick={() => start(true, presetSize)} disabled={running} title="固定のステージ・サーヴァントで全件探索します（探索木を記録）">
            全件探索
          </button>
          <button onClick={() => start(false, presetSize, false, false, true)} disabled={running} title="簡易探索の設定で、ボタンを押すたびに 1 ステップずつ進めます（制限時間なし・1 つの Worker）">
            ステップ実行（簡易）
          </button>
          <button onClick={() => start(true, presetSize, false, false, true)} disabled={running} title="全件探索の設定で、ボタンを押すたびに 1 ステップずつ進めます（制限時間なし・1 つの Worker）">
            ステップ実行（全件）
          </button>
        </div>
        {stepMode && <StepPanel info={stepInfo} log={stepLog} running={running} busy={stepBusy} onNext={nextStep} />}
        <p className="muted">
          ステージ：{debugQuestLabel(presetSize)}。サーヴァント（固定）：{debugServantNames(presetSize).join('、')}。{debugPresetNote(presetSize)}
        </p>
        {progress && (
          <p className="muted">
            {progress.phase === 'orderChange' ? 'オーダーチェンジ編成を探索中・ ' : progress.phase === 'suggest' ? '少しの強化の提案を探索中・ ' : ''}
            編成チェック {progress.checkedParties.toLocaleString()} / {progress.totalParties.toLocaleString()}・ 候補{' '}
            {progress.candidates.toLocaleString()}・ 見つかった編成 {progress.found}
            {progress.cuts && (
              <>
                <br />
                足切り（落とした組）：コスト {progress.cuts.cost.toLocaleString()}・ {progress.cuts.attacker !== undefined ? `攻撃役の不在 ${progress.cuts.attacker.toLocaleString()}・ ` : ''}火力不足 {progress.cuts.damage.toLocaleString()}・ NP
                不足 {progress.cuts.supply.toLocaleString()}{progress.cuts.assign ? `・突破担当を割り当てられない ${progress.cuts.assign.toLocaleString()}` : ''}{progress.cuts.db ? `・宝具火力 DB ${progress.cuts.db.toLocaleString()}` : ''}
              </>
            )}
          </p>
        )}
        {error && <p className="error">{error}</p>}
      </Section>
      {traceView && (
        <Section title="探索木（デバッグ）">
          <SearchTree parties={traceView.parties} units={traceUnits} overflow={traceView.overflow} version={traceView.version} turnWaves={traceWaves} />
        </Section>
      )}
      {!running && progress?.done && !lastPreset && (
        <Section title="追加探索">
          <div className="row">
            <button onClick={() => start(lastExhaustive.current, undefined, true)} title="今の育成のままでは足りない分を、宝具 Lv・スキル Lv・フォウ・アペンド・レベルを上げた場合として探し、必要な強化だけを出します">
              追加探索
            </button>
            <span className="muted">
              {sorted.length ? '育成を足して、見つかった解より良い編成を探します。' : '育成を足せば解ける編成を探します。'}
              結果は「少しの強化の提案」に出ます。
            </span>
          </div>
        </Section>
      )}
      {(sorted.length > 0 || rankedSuggestions.length > 0 || nears.length > 0) && (
        <SearchResults
          key={runNo}
          solutions={sorted}
          suggestions={rankedSuggestions}
          nears={nears}
          cuts={progress?.cuts}
          criteria={state.settings.criteria}
          sort={sort}
          onSort={onSort}
          shown={shown}
          onMore={() => setShown((n) => n + 20)}
          showAll={showAll}
          onShowAll={setShowAll}
        />
      )}
      {!running && progress?.done && sorted.length === 0 && (
        <Section title="結果">
          <p>
            条件を満たす編成が見つかりませんでした。サーヴァント・礼装の追加、殴りの許容、1 Wave あたりの宝具数の増加などを試してください。
          </p>
        </Section>
      )}
    </div>
  )
}

