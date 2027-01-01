// ランキング 1 タブ分：クエストと敵、味方の編成、宝具ダメージの順位。
import { useState } from 'react'
import type { QcTurnResult } from '../../calc/questCalc'
import { emptyServantFilter, type ServantFilter } from '../../data/effectSearch'
import type { AppState } from '../../state/store'
import { CardTypeControl, ClassControl, NpRangeControl, OwnedControl, RarityControl } from '../effects/parts'
import { EnemyList } from '../questCalc/EnemyList'
import { loadGlobal, RATES } from '../questCalc/global'
import { QuestModal } from '../quest/QuestModal'
import { QuestSelect } from '../quest/QuestSelect'
import { Tips } from '../shared/Tips'
import { RankList } from './RankList'
import { RankParty } from './RankParty'
import type { RankTab } from './saved'
import { useRanking } from './useRanking'

const noHandlers = () => ({ onContextMenu: () => {}, onPointerDown: () => {}, onPointerUp: () => {}, onPointerLeave: () => {}, onPointerCancel: () => {} })
const noPress = { current: { fired: false } }

export function RankingBoard({ saved, setSaved, state, update }: { saved: RankTab; setSaved: (fn: (s: RankTab) => RankTab) => void; state: AppState; update: (fn: (s: AppState) => AppState) => void }) {
  const [questPicking, setQuestPicking] = useState(false)
  const [global] = useState(loadGlobal)
  // クエストはタブごと（クエスト計算と同じ）
  const withQuest = (s: AppState, tab: RankTab): AppState => ({ ...s, quest: tab.questRef ?? null, customWaves: tab.customWaves ?? null })
  const view = withQuest(state, saved)
  const updateQuest = (fn: (s: AppState) => AppState) =>
    setSaved((tab) => {
      const next = fn(withQuest(state, tab))
      return { ...tab, questRef: next.quest, customWaves: next.customWaves, wave: 0, target: 0 }
    })
  const rate = saved.rate ?? global.rate
  const { questKey, quest, wave, target, base, helpers, mcSkills, rows, progress, error } = useRanking(saved, view, rate)
  const enemies = quest?.waves[wave] ?? []
  const filter = saved.filter
  const patch = (p: Partial<ServantFilter>) => setSaved((s) => ({ ...s, filter: { ...s.filter, ...p } }))
  const front = (helpers ?? []).slice(0, 2).map((m) => ({ uid: m.uid, name: m.spec.name }))
  const questModal = questPicking && <QuestModal state={view} update={updateQuest} onClose={() => setQuestPicking(false)} />

  if (!questKey)
    return (
      <section className="section np-rank">
        <p className="muted">クエストを選ぶと、その敵への宝具ダメージの順位が出ます。</p>
        <button onClick={() => setQuestPicking(true)}>クエストを選ぶ</button>
        {questModal}
      </section>
    )

  // 敵の欄はクエスト計算の部品を使う（攻撃の前の HP を出す）
  const shown = { enemies: enemies.map((e) => ({ hp: e.hp, hpAfter: e.hp, active: true })), target, enemyBuffs: [] } as unknown as QcTurnResult

  return (
    <section className="section np-rank">
      <div className="rank-top">
        <div className="rank-quest">
          <QuestSelect update={updateQuest} quest={quest} phase={view.quest} onOpenModal={() => setQuestPicking(true)} />
          {quest && (
            <>
              <div className="row wrap">
                <span className="calc-seg qc-rate">
                  {quest.waves.map((_, i) => (
                    <button key={i} className={wave === i ? 'on' : ''} onClick={() => setSaved((s) => ({ ...s, wave: i, target: 0 }))}>
                      Wave {i + 1}
                    </button>
                  ))}
                </span>
                <span className="calc-seg qc-rate">
                  {RATES.map(([v, l]) => (
                    <button key={v} className={rate === v ? 'on' : ''} onClick={() => setSaved((s) => ({ ...s, rate: v }))}>
                      {l}
                    </button>
                  ))}
                </span>
              </div>
              <EnemyList enemies={enemies} result={shown} showBuffs face={() => null} manualHandlers={noHandlers} press={noPress} onTarget={(i) => setSaved((s) => ({ ...s, target: i }))} />
            </>
          )}
        </div>
        <RankParty state={state} update={update} saved={saved} setSaved={setSaved} data={base} helpers={helpers} mcSkills={mcSkills} />
      </div>
      {error && <p className="error">読み込み失敗: {error}</p>}
      <div className="fx-main rank-main">
        <div className="fx-svt-filters">
          <div className="fx-svt-row">
            <div role="group" aria-label="レア度">
              <RarityControl filter={filter} patch={patch} />
            </div>
            <div role="group" aria-label="宝具タイプ">
              <CardTypeControl filter={filter} patch={patch} />
            </div>
            <div role="group" aria-label="宝具の範囲">
              <NpRangeControl filter={filter} patch={patch} />
            </div>
          </div>
          <div className="fx-svt-row classes" role="group" aria-label="クラス">
            <ClassControl filter={filter} patch={patch} />
          </div>
        </div>
        <div className="fx-bar">
          <strong>{rows ? `${rows.length} 騎` : progress.total ? `読み込み中… ${progress.done} / ${progress.total} 騎` : '読み込み中…'}</strong>
          <OwnedControl filter={filter} patch={patch} />
          <div className="rank-self" role="group" aria-label="対象の騎が使うスキル">
            <small className="muted">対象の騎のスキル</small>
            {[0, 1, 2].map((slot) => {
              const on = !saved.selfOff.includes(slot)
              return (
                <label key={slot}>
                  <input
                    type="checkbox"
                    checked={on}
                    // 騎ごとに変えた分は、まとめて切り替えたら戻す
                    onChange={() => setSaved((s) => ({ ...s, self: {}, selfOff: on ? [...s.selfOff, slot] : s.selfOff.filter((x) => x !== slot) }))}
                  />
                  S{slot + 1}
                </label>
              )
            })}
          </div>
          <label>
            並び順
            <select value={saved.sort} onChange={(e) => setSaved((s) => ({ ...s, sort: e.target.value as RankTab['sort'] }))}>
              <option value="main">狙った敵へのダメージ</option>
              <option value="total">全部の敵の合計</option>
            </select>
          </label>
          <button type="button" className="mini" onClick={() => patch(emptyServantFilter)}>
            絞り込みを解除
          </button>
        </div>
        <details className="fx-note">
          <summary className="muted">
            <small>計算の前提</small>
          </summary>
          <p className="muted">
            <small>
              味方のスキル → マスタースキル → 対象の騎のスキルの順に 1 ターンで使い、宝具を撃ちます（NP が足りなくても撃てます。控えのスキルも使えます）。クリティカル・コマンドカード・即死は含みません。所持サーヴァントは登録した育成、ほかは追加するときの既定の値で計算します。
            </small>
          </p>
        </details>
        {rows && <RankList key={`${questKey}:${wave}`} rows={rows} enemies={enemies} target={target} saved={saved} setSaved={setSaved} front={front} />}
      </div>
      {questModal}
      {global.tip !== 'off' && <Tips delay={global.tip === 'slow' ? 600 : 0} />}
    </section>
  )
}
