import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { SkillUse } from '../engine/battle'
import { CRITERION_LABEL, bestPerCriterion, compareSolutions, paretoFront, planCost } from '../engine/search'
import { STEP_PHASES } from '../engine/search'
import type { NearMiss, SearchInput, SearchProgress, Solution, StepInfo, Suggestion } from '../engine/search'
import { DEBUG_SIZES, debugPresetLabel, debugPresetNote, debugPresetState, debugQuestLabel, debugServantNames } from '../debugPreset'
import { prepareSearch } from '../prepare'
import { PresetSelect } from './PresetBar'
import { useBasicServants } from './common'
import { clearSaved, loadLast, loadSaved, saveLast, saveSearch, searchSignature } from '../searchResume'
import type { LastSaved } from '../searchResume'
import type { StepMode, WorkerCommand, WorkerMessage } from '../search.worker'
import type { AppState } from '../store'
import type { TraceParty } from '../engine/trace'
import { isCarry } from '../engine/types'
import { Face, Section } from './common'
import { SearchTree } from './SearchTree'
import type { TraceUnit } from './SearchTree'

const CARD_LABEL = { arts: 'Arts', buster: 'Buster', quick: 'Quick' } as const

type Grouped = Solution & { altMcs: { name: string; icon?: string }[] }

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

const NEAR_FAIL: Record<string, string> = { gauge: 'NP が足りず', damage: '火力が足りず', cooldown: 'スキルの CT が足りず', invalid: '行動できず' }

export function SearchTab({ state, update }: { state: AppState; update: (fn: (s: AppState) => AppState) => void }) {
  const { data: basicList } = useBasicServants()
  const basicMap = useMemo(() => new Map((basicList ?? []).map((b) => [b.id, b])), [basicList])
  const [status, setStatus] = useState('')
  const [progress, setProgress] = useState<SearchProgress | null>(null)
  const [solutions, setSolutions] = useState<Solution[]>([])
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [nears, setNears] = useState<NearMiss['near'][]>([])
  const lastExhaustive = useRef(false)
  const lastPreset = useRef(false)
  const solutionsRef = useRef<Solution[]>([])
  const sortedRef = useRef<Solution[]>([])
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [shown, setShown] = useState(20)
  const [showAll, setShowAll] = useState(false)
  const [sort, setSort] = useState<Sort>(null)
  const [plan, setPlan] = useState<{ sol: Solution; note?: string } | null>(null)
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
  // 基本はパレート解（他のどの解にも勝たれていない解）。別枠で、項目ごとの最良を出す
  const front = useMemo(() => paretoFront(sorted, state.settings.criteria), [sorted, state.settings.criteria])
  const listed = showAll ? sorted : front
  const bests = useMemo(() => bestPerCriterion(sorted, state.settings.criteria), [sorted, state.settings.criteria])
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
    }
    setSuggestions([])
    lastExhaustive.current = exhaustive
    lastPreset.current = !!presetSize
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
      const workers = Array.from({ length: count }, () => new Worker(new URL('../search.worker.ts', import.meta.url), { type: 'module' }))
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
        <PresetSelect state={state} update={update} byId={basicMap} />
        <p className="muted">
          1 Wave 1 ターンずつ倒しきれる編成を探します。乱数は設定の値（既定は最低乱数）、オーバーキルは保守的に計算します。見つからないとき・もっと良い編成が少しの強化で出せるときは、提案も出します。
        </p>
        <p className="muted">
          <b>簡易探索</b>：設定の制限時間内に、有望な編成から順に調べます。<b>全件探索</b>
          ：制限時間・結果数の上限をなくし、候補の絞り込みもゆるめて、全部の編成を調べます（とても時間がかかります。途中で止めた場合は、そこまでの結果が残ります。再開はできません）。全員を最大まで育てた場合も調べ、必要な強化だけを「少しの強化の提案」に出します。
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
        {stepMode && (
          <div className="step-panel">
            <ol className="step-phases">
              {STEP_PHASES.map((name, i) => (
                <li key={name} className={stepInfo?.phase === i + 1 ? 'on' : stepInfo && stepInfo.phase > i + 1 ? 'done' : ''}>
                  フェーズ {i + 1}：{name}
                </li>
              ))}
            </ol>
            <div className="row wrap">
              <button className="primary" onClick={() => nextStep('step')} disabled={!running || stepBusy}>
                次のステップ
              </button>
              <button onClick={() => nextStep(10)} disabled={!running || stepBusy}>
                10 ステップ進む
              </button>
              <button onClick={() => nextStep(100)} disabled={!running || stepBusy}>
                100 ステップ進む
              </button>
              <button onClick={() => nextStep('phase')} disabled={!running || stepBusy} title="次のフェーズの最初のステップまで進みます">
                次のフェーズへ
              </button>
              <button onClick={() => nextStep('all')} disabled={!running || stepBusy} title="最後のフェーズ（終了）まで一気に進めます（途中の区切りは飛ばします）">
                最後まで
              </button>
              {stepBusy && <span className="muted">計算中…</span>}
            </div>
            {stepInfo ? (
              <div className="step-now">
                <b>
                  フェーズ {stepInfo.phase} / {STEP_PHASES.length}：{stepInfo.phaseName}
                </b>
                <br />
                <b>
                  ステップ {stepInfo.step}
                  {stepInfo.stepTotal !== undefined ? ` / ${stepInfo.stepTotal}` : ''}
                </b>
                （このフェーズの中）・見つかった解 {stepInfo.found} 件
                <div>{stepInfo.title}</div>
                {stepInfo.lines.map((l, i) => (
                  <div key={i} className="muted">
                    {l}
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">最初のステップまで進めています…</p>
            )}
            {stepLog.length > 1 && (
              <details>
                <summary>これまでのステップ（{stepLog.length} 件。「進む」で飛ばしたものは含みません）</summary>
                <ul className="step-log">
                  {[...stepLog].reverse().map((x, i) => (
                    <li key={i}>
                      F{x.phase}-S{x.step}：{x.title}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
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
      {!running && progress?.done && !lastPreset.current && (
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
        <div className="svt-split">
          <div className="svt-split-main">
            {sorted.length > 0 && (
              <Section title={showAll ? `結果（${sorted.length} 件）` : `結果（パレート ${front.length} 件／全 ${sorted.length} 件）`}>
                {sorted.length > front.length && (
                  <label className="muted">
                    <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> パレート以外の解も表示
                  </label>
                )}
                <ResultTable sort={sort} onSort={onSort}>
                  {listed.slice(0, shown).map((s, i) => (
                    <SolutionCard
                      key={s.signature}
                      sol={s}
                      rank={i + 1}
                      active={plan?.sol.signature === s.signature}
                      onPlan={() => setPlan((cur) => (cur?.sol.signature === s.signature ? null : { sol: s }))}
                    />
                  ))}
                </ResultTable>
                {shown < listed.length && <button onClick={() => setShown((n) => n + 20)}>さらに表示</button>}
              </Section>
            )}
            {sorted.length === 0 && nears.length > 0 && (
              <Section title="惜しい編成（解なし）">
                <p className="muted">
                  今の育成では解が見つかりませんでした。全スキルを使った最良の形で、どこまで届いたかの上位です。
                </p>
                {nears.every((n) => n.progress < 0.001) && (
                  <p className="muted">
                    どの編成も、全スキルを使っても 1 ターン目から届きませんでした
                    {progress?.cuts ? `（足切り：火力不足 ${progress.cuts.damage.toLocaleString()}・NP 不足 ${progress.cuts.supply.toLocaleString()}）` : ''}
                    。サーヴァント・礼装を増やすか、「追加探索」で育成を足した場合を試してください。
                  </p>
                )}
                <ul className="muted">
                  {nears.filter((n) => n.progress >= 0.001).map((n, i) => (
                    <li key={n.signature}>
                      #{i + 1}：{n.failTurn ? `T${n.failTurn} で` : ''}
                      {n.failKind ? (NEAR_FAIL[n.failKind] ?? n.failKind) : '届かず'}（進み {Math.round(n.progress * 100)}%）
                    </li>
                  ))}
                </ul>
                <ResultTable>
                  {nears.filter((n) => n.progress >= 0.001).map((n, i) => (
                    <SolutionCard
                      key={`near:${n.signature}`}
                      sol={{ ...n, altMcs: [] }}
                      rank={i + 1}
                      active={plan?.sol.signature === n.signature}
                      onPlan={() => setPlan((cur) => (cur?.sol.signature === n.signature ? null : { sol: n }))}
                    />
                  ))}
                </ResultTable>
              </Section>
            )}
            {sorted.length > 0 && (
              <Section title="項目ごとの最良（別枠）">
                <p className="muted">{bests.length === 1 ? 'どの項目でも、この解が最良です。' : bests.map((b, i) => `#${i + 1}：${b.criteria.map((c) => CRITERION_LABEL[c]).join('・')}`).join(' ／ ')}</p>
                <ResultTable>
                  {bests.map((b, i) => (
                    <SolutionCard
                      key={`best:${b.sol.signature}`}
                      sol={b.sol}
                      rank={i + 1}
                      active={plan?.sol.signature === b.sol.signature}
                      onPlan={() => setPlan((cur) => (cur?.sol.signature === b.sol.signature ? null : { sol: b.sol }))}
                    />
                  ))}
                </ResultTable>
              </Section>
            )}
            {rankedSuggestions.length > 0 && (
              <Section title={`少しの強化の提案（${rankedSuggestions.length} 件）`}>
                <p className="muted">
                  {sorted.length === 0
                    ? '今の設定では見つかりませんでしたが、次の変更で倒せる編成があります。'
                    : '次の変更で、見つかった編成より良い編成になります。'}
                </p>
                <ResultTable>
                  {rankedSuggestions.map((g, i) => {
                    const note = `${g.kind === 'found' ? '強化すると成功' : '強化するとより良く'}：${g.changes.join('、')}`
                    return (
                      <SolutionCard
                        key={g.signature}
                        sol={{ ...g.solution, altMcs: [] }}
                        rank={i + 1}
                        active={plan?.note === note && plan.sol.signature === g.solution.signature}
                        onPlan={() =>
                          setPlan((cur) => (cur?.sol.signature === g.solution.signature && cur.note === note ? null : { sol: g.solution, note }))
                        }
                      />
                    )
                  })}
                </ResultTable>
              </Section>
            )}
          </div>
          <aside className={`svt-detail plan-detail ${plan ? '' : 'folded'}`} aria-label="立ち回り">
            {plan && (
              <>
                <div className="row">
                  <b>立ち回り</b>
                  <button style={{ marginLeft: 'auto' }} onClick={() => setPlan(null)}>
                    閉じる
                  </button>
                </div>
                <PlanView sol={plan.sol} note={plan.note} />
              </>
            )}
          </aside>
        </div>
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

type Step = { actor: number | 'mc'; target?: number; swapIn?: number; slots: number[] }

/** 同じ騎が同じ対象に続けて使うスキルを「S1,2,3 → 対象」にまとめる */
function groupSkills(uses: SkillUse[]): Step[] {
  const steps: Step[] = []
  for (const u of uses) {
    const last = steps[steps.length - 1]
    if (last && last.actor === u.actor && last.target === u.target && last.swapIn === u.swapIn && u.swapIn === undefined) last.slots.push(u.slot)
    else steps.push({ actor: u.actor, target: u.target, swapIn: u.swapIn, slots: [u.slot] })
  }
  return steps
}

function StepRow({ sol, st }: { sol: Solution; st: Step }) {
  const p = sol.plan
  const names = st.slots.map((k) =>
    st.actor === 'mc' ? (p.mc?.skills[k]?.name ?? '') : (p.units[st.actor as number].skills[k]?.name ?? ''),
  )
  return (
    <div className="step" title={names.join(' / ')}>
      {st.actor === 'mc' ? <span className="step-mc">マスター</span> : <Face src={p.units[st.actor].face} size={32} />}
      <span className="step-skills">
        {st.swapIn !== undefined ? '入替' : `スキル${st.slots.map((k) => k + 1).join(',')}`}
      </span>
      {st.target !== undefined && (
        <>
          <span className="step-arrow">→</span>
          <Face src={p.units[st.target].face} size={32} />
        </>
      )}
      {st.swapIn !== undefined && (
        <>
          <span className="step-arrow">⇄</span>
          <Face src={p.units[st.swapIn].face} size={32} />
        </>
      )}
    </div>
  )
}

type SortKey = 'seconds' | 'cost' | 'orderChange' | 'skills' | 'turns' | 'npCount' | 'freeCe'
const COLUMNS: { key: SortKey; label: string; value: (s: Solution) => number; desc?: boolean }[] = [
  { key: 'seconds', label: '秒数', value: (s) => s.metrics.seconds },
  { key: 'cost', label: 'コスト', value: (s) => planCost(s.plan) },
  { key: 'orderChange', label: 'オダチェン回数', value: (s) => s.metrics.orderChange },
  { key: 'skills', label: 'スキル回数', value: (s) => s.metrics.skills },
  { key: 'turns', label: '必要ターン数', value: (s) => s.metrics.turns },
  { key: 'npCount', label: '宝具回数', value: (s) => s.metrics.npCount },
  { key: 'freeCe', label: '礼装自由枠数', value: (s) => s.metrics.freeCe, desc: true },
]
const FACE = 52

type Sort = { key: SortKey; reverse: boolean } | null

function ResultTable({ children, sort, onSort }: { children: ReactNode; sort?: Sort; onSort?: (k: SortKey) => void }) {
  return (
    <div className="result-scroll">
      <table className="result-table">
        <thead>
          <tr>
            <th>#</th>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <th key={n}>キャラ{n}</th>
            ))}
            <th>マスター礼装</th>
            {COLUMNS.map((c) => (
              <th key={c.key} className={onSort ? 'sortable' : ''} onClick={() => onSort?.(c.key)} title={onSort ? 'タップでこの順に並べ替え（もう一度で逆順）' : undefined}>
                {c.label}
                {sort?.key === c.key && (sort.reverse ? ' ▼' : ' ▲')}
              </th>
            ))}
          </tr>
        </thead>
        {children}
      </table>
    </div>
  )
}

/** 秒数などの表示用。浮動小数の誤差（57.900000000000006）を丸める */
const fmt = (n: number) => String(Math.round(n * 100) / 100)

function SolutionCard({ sol, rank, active, onPlan }: { sol: Grouped; rank: number; active: boolean; onPlan: () => void }) {
  const m = sol.metrics
  const p = sol.plan
  const slots = Array.from({ length: 6 }, (_, i) => p.units[i])
  const vals = [fmt(m.seconds), planCost(p), m.orderChange, m.skills, m.turns, m.npCount, m.freeCe]
  return (
    <tbody className={`solution ${active ? 'active' : ''}`} onClick={onPlan}>
      <tr>
        <td className="rank-cell">
          <span className="rank">#{rank}</span>
        </td>
        {slots.map((u, i) => (
          <td key={i} className="slot-cell">
            {u && (
              <div className="slot-face" title={`${u.name} / ${p.ces[i]?.name ?? '礼装自由'}`}>
                <Face src={u.face} size={FACE} />
                {u.isSupport && <span className="tag">サポ</span>}
                <div className="ce-wrap">
                  {p.ces[i]?.face ? (
                    <img className="ce-img" src={p.ces[i]!.face} alt="" loading="lazy" />
                  ) : (
                    <span className="ce-img ce-none" title={p.ces[i]?.name}>
                      {p.ces[i]?.virtual ? '仮想' : p.ces[i] ? '' : '自由'}
                    </span>
                  )}
                  {p.ces[i]?.mlb && <span className="ce-star">★</span>}
                </div>
              </div>
            )}
          </td>
        ))}
        <td className="mc-cell">
          <div className="mc-icons">
            {[p.mc, ...sol.altMcs].map((m, i) =>
              m ? (
                <span key={m.name} title={i > 0 ? `${m.name}（でも可）` : m.name} className={i > 0 ? 'alt' : ''}>
                  {m.icon ? <img className="mc-icon" src={m.icon} alt={m.name} width={36} height={36} loading="lazy" /> : <small>{m.name}</small>}
                </span>
              ) : (
                <small key="free">自由</small>
              ),
            )}
          </div>
        </td>
        {vals.map((v, i) => (
          <td key={i} className="num-cell">
            {v}
          </td>
        ))}
      </tr>
    </tbody>
  )
}


/** 立ち回り（右の枠に表示する） */
function PlanView({ sol, note }: { sol: Solution; note?: string }) {
  const p = sol.plan
  return (
        <div className="turns">
          {note && <p className="suggest-note">{note}</p>}
          {sol.virtualCe?.map((v) => (
            <p key={v.unit} className="suggest-note">
              {p.units[v.unit]?.name}：{v.label}
              {v.matches.length > 0 ? `　条件を満たす所持礼装：${v.matches.join('・')}` : '　条件を満たす所持礼装はありません'}
            </p>
          ))}
          {sol.ceAlt && sol.ceAlt.length > 0 && (
            <p className="suggest-note">
              礼装の余裕：
              {sol.ceAlt.map((a, i) => (
                <span key={i}>
                  <br />
                  {a}
                </span>
              ))}
            </p>
          )}
          {sol.sim.turns.map((t) => (
            <div key={t.turn} className="turn">
              <h4>
                {t.turn}wave
                <small className="muted"> NP: {t.gaugesBefore.map((g) => `${Math.floor(g / 100)}%`).join(' / ')}</small>
              </h4>
              {groupSkills(t.skills).map((st, i) => (
                <StepRow key={i} sol={sol} st={st} />
              ))}
              {t.nps.map((n, i) => {
                const u = p.units[n.actor]
                return (
                  <div key={i} className="np">
                    {n.cards && n.cards.length > 0 && (
                      <small className="muted">
                        ブレイブチェイン：
                        {n.cards
                          .filter((c) => c.slot !== 'extra')
                          .map((c) => `${CARD_LABEL[c.card as keyof typeof CARD_LABEL]} ${c.damage.toLocaleString()}`)
                          .join(' → ')}{' '}
                        → 宝具
                        {n.cards.filter((c) => c.slot === 'extra').map((c) => ` → Extra ${c.damage.toLocaleString()}`)}
                        <br />
                      </small>
                    )}
                    <div className="step">
                      <Face src={u.face} size={32} />
                      <b>宝具</b>
                      <small className="muted">
                        {u.np.name}（{CARD_LABEL[u.np.card]}）OC{n.oc * 100}%
                      </small>
                    </div>
                    <ul>
                      {n.targets.map((x, j) => (
                        <li key={j} className={x.killed ? '' : 'error'}>
                          {x.name}: {x.damage.toLocaleString()} / HP {x.hp.toLocaleString()}（
                          {x.killed ? `撃破・余裕 ${Math.floor((x.damage / x.hp - 1) * 100)}%` : '残り'}）
                        </li>
                      ))}
                    </ul>
                    <small className="muted">
                      NP リファンド {Math.floor(n.refund / 100)}% → 宝具後 {Math.floor(n.gaugeAfter / 100)}%
                    </small>
                  </div>
                )
              })}
              {t.cardTurn && (
                <div className="np">
                  <div className="step">
                    <Face src={p.units[t.cardTurn.actor].face} size={32} />
                    <b>通常カード</b>
                    <small className="muted">{p.units[t.cardTurn.actor].name}（宝具なし）</small>
                  </div>
                  <ul>
                    {t.cardTurn.cards.map((c, j) => (
                      <li key={j}>
                        {c.card === 'extra' ? 'Extra Attack' : CARD_LABEL[c.card as keyof typeof CARD_LABEL]}
                        {c.crit ? '（クリティカル）' : ''}: {c.damage.toLocaleString()} / HP {c.hp.toLocaleString()}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {t.punches.map((pu, i) => (
                <div key={i} className="np">
                  殴り: {p.units[pu.attacker].name} の {CARD_LABEL[pu.card]}
                  {pu.crit ? '（クリティカル）' : ''} → {pu.enemy} {pu.damage.toLocaleString()} / 残り HP {pu.hp.toLocaleString()}
                </div>
              ))}
            </div>
          ))}
        </div>
  )
}
