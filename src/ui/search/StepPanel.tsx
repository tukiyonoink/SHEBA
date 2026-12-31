// ステップ実行（デバッグ）：今止まっている区切りと、進むボタン。
import { STEP_PHASES, type StepInfo } from '../../search/steps'
import type { StepMode } from '../../search/worker'

export function StepPanel({ info, log, running, busy, onNext }: { info: StepInfo | null; log: StepInfo[]; running: boolean; busy: boolean; onNext: (mode: StepMode) => void }) {
  return (
    <div className="step-panel">
      <ol className="step-phases">
        {STEP_PHASES.map((name, i) => (
          <li key={name} className={info?.phase === i + 1 ? 'on' : info && info.phase > i + 1 ? 'done' : ''}>
            フェーズ {i + 1}：{name}
          </li>
        ))}
      </ol>
      <div className="row wrap">
        <button className="primary" onClick={() => onNext('step')} disabled={!running || busy}>
          次のステップ
        </button>
        <button onClick={() => onNext(10)} disabled={!running || busy}>
          10 ステップ進む
        </button>
        <button onClick={() => onNext(100)} disabled={!running || busy}>
          100 ステップ進む
        </button>
        <button onClick={() => onNext('phase')} disabled={!running || busy} title="次のフェーズの最初のステップまで進みます">
          次のフェーズへ
        </button>
        <button onClick={() => onNext('all')} disabled={!running || busy} title="最後のフェーズ（終了）まで一気に進めます（途中の区切りは飛ばします）">
          最後まで
        </button>
        {busy && <span className="muted">計算中…</span>}
      </div>
      {info ? (
        <div className="step-now">
          <b>
            フェーズ {info.phase} / {STEP_PHASES.length}：{info.phaseName}
          </b>
          <br />
          <b>
            ステップ {info.step}
            {info.stepTotal !== undefined ? ` / ${info.stepTotal}` : ''}
          </b>
          （このフェーズの中）・見つかった解 {info.found} 件
          <div>{info.title}</div>
          {info.lines.map((l, i) => (
            <div key={i} className="muted">
              {l}
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">最初のステップまで進めています…</p>
      )}
      {log.length > 1 && (
        <details>
          <summary>これまでのステップ（{log.length} 件。「進む」で飛ばしたものは含みません）</summary>
          <ul className="step-log">
            {[...log].reverse().map((x, i) => (
              <li key={i}>
                F{x.phase}-S{x.step}：{x.title}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
