import { useMemo, useRef, useState } from 'react'
import type { SkillUse } from '../engine/battle'
import { compareSolutions, planCost } from '../engine/search'
import type { SearchProgress, Solution, Suggestion } from '../engine/search'
import { prepareSearch } from '../prepare'
import type { WorkerMessage } from '../search.worker'
import type { AppState } from '../store'
import { CLASS_LABEL, Face, Section } from './common'

const CARD_LABEL = { arts: 'Arts', buster: 'Buster', quick: 'Quick' } as const

type Grouped = Solution & { altMcs: string[] }

const usesKey = (s: Solution) =>
  s.plan.skillUses
    .map((u) => `${u.turn}:${u.actor}:${u.slot}:${u.target ?? ''}:${u.swapIn ?? ''}`)
    .sort()
    .join(',')

/** 並列に動かす Worker の数。0 なら端末に合わせて決める（パソコンは論理スレッド数 − 4、スマホは最大 3） */
function workerCount(setting: number | undefined): number {
  if (setting && setting > 0) return Math.min(setting, 32)
  const hc = navigator.hardwareConcurrency || 4
  const phone = window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 600
  return phone ? Math.max(1, Math.min(3, hc - 1)) : Math.max(1, Math.min(hc - 4, 16))
}

export function SearchTab({ state }: { state: AppState }) {
  const [status, setStatus] = useState('')
  const [progress, setProgress] = useState<SearchProgress | null>(null)
  const [solutions, setSolutions] = useState<Solution[]>([])
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [shown, setShown] = useState(20)
  const workersRef = useRef<Worker[]>([])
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
        const name = s.plan.mc.name
        if (name !== g.plan.mc?.name && !g.altMcs.includes(name)) g.altMcs.push(name)
      }
    }
    return [...groups.values()]
  }, [solutions, state.settings.criteria])

  // 提案：変更の少ない順 → 良い順
  const rankedSuggestions = useMemo(
    () =>
      [...suggestions]
        .sort((a, b) => a.changes.length - b.changes.length || compareSolutions(a.solution.metrics, b.solution.metrics, state.settings.criteria))
        .slice(0, 10),
    [suggestions, state.settings.criteria],
  )

  const start = async (exhaustive: boolean) => {
    setError('')
    setSolutions([])
    setSuggestions([])
    setProgress(null)
    setShown(20)
    setRunning(true)
    try {
      const prepared = await prepareSearch(state, setStatus)
      const input = { ...prepared, settings: { ...prepared.settings, exhaustive } }
      if (input.owned.length + input.supports.length === 0) throw new Error('サーヴァントが登録されていません')
      stopWorkers()
      const count = workerCount(state.settings.workers)
      const workers = Array.from({ length: count }, () => new Worker(new URL('../search.worker.ts', import.meta.url), { type: 'module' }))
      workersRef.current = workers
      const found: Solution[] = []
      const seen = new Set<string>()
      const sugg: Suggestion[] = []
      const seenSugg = new Set<string>()
      const progresses: (SearchProgress | undefined)[] = Array(count).fill(undefined)
      let flushTimer: number | undefined
      const flush = () => {
        flushTimer = undefined
        setSolutions([...found])
        setSuggestions([...sugg])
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
          },
        }
      }
      workers.forEach((worker, index) => {
        worker.onmessage = (ev: MessageEvent<WorkerMessage>) => {
          const m = ev.data
          if (m.type === 'solution') {
            // 別の Worker が同じ編成を見つけることがあるので、同じプランは 1 つにする
            if (seen.has(m.solution.signature)) return
            seen.add(m.solution.signature)
            found.push(m.solution)
            flushTimer ??= window.setTimeout(flush, 300)
          } else if (m.type === 'suggestion') {
            if (seenSugg.has(m.suggestion.signature)) return
            seenSugg.add(m.suggestion.signature)
            sugg.push(m.suggestion)
            flushTimer ??= window.setTimeout(flush, 300)
          } else if (m.type === 'progress') {
            progresses[index] = m.progress
            const agg = aggregate()
            setProgress(agg)
            if (agg.done) {
              flush()
              setRunning(false)
              setStatus(`${exhaustive ? '全件探索' : '探索'}完了（${(agg.elapsedMs / 1000).toFixed(1)} 秒・${count} 並列）`)
              stopWorkers()
            }
          } else if (m.type === 'error') {
            setError(m.message)
            setRunning(false)
            stopWorkers()
          }
        }
        worker.postMessage({ ...input, shard: { index, count } })
      })
      setStatus(`${exhaustive ? '全件探索' : '簡易探索'}中…（${count} 並列）`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setRunning(false)
      setStatus('')
    }
  }

  const stop = () => {
    stopWorkers()
    setRunning(false)
    setStatus('中断しました')
  }

  return (
    <div>
      <Section title="編成を探す">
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
          {running && <button onClick={stop}>中断</button>}
          <span className="muted">{status}</span>
        </div>
        {progress && (
          <p className="muted">
            {progress.phase === 'orderChange' ? 'オーダーチェンジ編成を探索中・ ' : progress.phase === 'suggest' ? '少しの強化の提案を探索中・ ' : ''}
            編成チェック {progress.checkedParties.toLocaleString()} / {progress.totalParties.toLocaleString()}・ 候補{' '}
            {progress.candidates.toLocaleString()}・ 見つかった編成 {progress.found}
            {progress.cuts && (
              <>
                <br />
                足切り（落とした組）：コスト {progress.cuts.cost.toLocaleString()}・ 火力不足 {progress.cuts.damage.toLocaleString()}・ NP
                不足 {progress.cuts.supply.toLocaleString()}
              </>
            )}
          </p>
        )}
        {error && <p className="error">{error}</p>}
      </Section>
      {sorted.length > 0 && (
        <Section title={`結果（${sorted.length} 件）`}>
          {sorted.slice(0, shown).map((s, i) => (
            <SolutionCard key={s.signature} sol={s} rank={i + 1} />
          ))}
          {shown < sorted.length && <button onClick={() => setShown((n) => n + 20)}>さらに表示</button>}
        </Section>
      )}
      {rankedSuggestions.length > 0 && (
        <Section title={`少しの強化の提案（${rankedSuggestions.length} 件）`}>
          <p className="muted">
            {sorted.length === 0
              ? '今の設定では見つかりませんでしたが、次の変更で倒せる編成があります。'
              : '次の変更で、見つかった編成より良い編成になります。'}
          </p>
          {rankedSuggestions.map((g, i) => (
            <div key={g.signature}>
              <p>
                <b>{g.kind === 'found' ? '強化すると成功' : '強化するとより良く'}：</b>
                {g.changes.join('、')}
              </p>
              <SolutionCard sol={{ ...g.solution, altMcs: [] }} rank={i + 1} />
            </div>
          ))}
        </Section>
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

function skillLabel(sol: Solution, u: SkillUse): string {
  const p = sol.plan
  if (u.swapIn !== undefined && u.target !== undefined)
    return `[マスター] ${p.mc?.skills[u.slot]?.name ?? 'オーダーチェンジ'}: ${p.units[u.target].name}（前衛）⇄ ${p.units[u.swapIn].name}（控え）`
  const name =
    u.actor === 'mc'
      ? `[マスター] ${p.mc?.skills[u.slot]?.name ?? ''}`
      : `${p.units[u.actor].name}${p.units[u.actor].isSupport ? '(サポ)' : ''} S${u.slot + 1}「${p.units[u.actor].skills[u.slot]?.name ?? ''}」`
  const target = u.target !== undefined ? ` → ${p.units[u.target].name}` : ''
  return name + target
}

function SolutionCard({ sol, rank }: { sol: Grouped; rank: number }) {
  const [open, setOpen] = useState(rank <= 3)
  const m = sol.metrics
  const p = sol.plan
  const oc = p.skillUses.find((u) => u.swapIn !== undefined)
  return (
    <div className="solution">
      <div className="solution-head" onClick={() => setOpen((o) => !o)}>
        <span className="rank">#{rank}</span>
        <div className="party">
          {p.units.map((u, i) => (
            <div key={u.key} className="member">
              <Face src={u.face} size={40} />
              <div>
                <div>
                  {u.name}
                  {u.isSupport && <span className="tag">サポート</span>}
                  {oc && i === oc.swapIn && <span className="tag">控え（{oc.turn} ターン目に入れ替え）</span>}
                </div>
                <small className="muted">
                  {CLASS_LABEL[u.className] ?? u.className} / 礼装: {p.ces[i]?.name ?? '自由'}
                  {p.ces[i] && !p.ces[i]!.mlb && '（未凸）'}
                </small>
              </div>
            </div>
          ))}
        </div>
        <div className="metrics">
          <span>約 {m.seconds} 秒</span>
          <span title="サポートとその礼装を除く。自由枠の礼装は含まない">コスト {planCost(p)}</span>
          {m.orderChange > 0 && <span>オーダーチェンジ {m.orderChange} 回</span>}
          <span>スキル {m.skills} 回</span>
          {m.turns > 1 && <span>{m.turns} ターン</span>}
          <span>宝具 {m.npCount} 回</span>
          {m.punches > 0 && <span>殴り {m.punches} 回</span>}
          <span>礼装自由枠 {m.freeCe}</span>
          <span>
            マスター礼装: {p.mc?.name ?? '自由'}
            {sol.altMcs.length > 0 && `（${sol.altMcs.join('・')} でも可）`}
          </span>
        </div>
      </div>
      {open && (
        <div className="turns">
          {sol.sim.turns.map((t) => (
            <div key={t.turn} className="turn">
              <h4>
                {t.turn} ターン目
                <small className="muted"> NP: {t.gaugesBefore.map((g) => `${Math.floor(g / 100)}%`).join(' / ')}</small>
              </h4>
              {t.skills.length > 0 && (
                <ul>
                  {t.skills.map((u, i) => (
                    <li key={i}>{skillLabel(sol, u)}</li>
                  ))}
                </ul>
              )}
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
                    宝具: {u.name}「{u.np.name}」({CARD_LABEL[u.np.card]}) OC{n.oc * 100}%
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
              {t.punches.map((pu, i) => (
                <div key={i} className="np">
                  殴り: {p.units[pu.attacker].name} の {CARD_LABEL[pu.card]}
                  {pu.crit ? '（クリティカル）' : ''} → {pu.enemy} {pu.damage.toLocaleString()} / 残り HP {pu.hp.toLocaleString()}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
