// ランキング 1 タブ分：クエストと敵、味方の編成、宝具ダメージの順位。
import { useState } from 'react'
import { emptyServantFilter, type ServantFilter } from '../../data/effectSearch'
import type { AppState } from '../../state/store'
import { CardTypeControl, ClassControl, NpRangeControl, OwnedControl, RarityControl } from '../effects/parts'
import { loadGlobal, RATES } from '../questCalc/global'
import { QuestModal } from '../quest/QuestModal'
import { QuestSelect } from '../quest/QuestSelect'
import { Tips } from '../shared/Tips'
import { RankEnemies } from './RankEnemies'
import { RankList } from './RankList'
import { RankParty } from './RankParty'
import { BUILD_FOUS, BUILD_LEVELS, CLASS_SCORES, copyParty, DEFAULT_OC, HIT_CARDS, NP_CARDS, PARTY_COLORS, type PartyKey, type RankBuild, type RankTab } from './saved'
import { useRanking } from './useRanking'

const NP_LEVELS = [['np5', '★5'], ['np4', '★4'], ['npLow', '★3以下'], ['npJunrei', '巡霊の祝祭']] as const

export function RankingBoard({ saved, setSaved, state, update }: { saved: RankTab; setSaved: (fn: (s: RankTab) => RankTab) => void; state: AppState; update: (fn: (s: AppState) => AppState) => void }) {
  const [questPicking, setQuestPicking] = useState(false)
  const [global] = useState(loadGlobal)
  // クエストはタブごと（クエスト計算と同じ）
  const withQuest = (s: AppState, tab: RankTab): AppState => ({ ...s, quest: tab.questRef ?? null, customWaves: tab.customWaves ?? null })
  const view = withQuest(state, saved)
  const updateQuest = (fn: (s: AppState) => AppState) =>
    setSaved((tab) => {
      const next = fn(withQuest(state, tab))
      return { ...tab, questRef: next.quest, customWaves: next.customWaves, target: null }
    })
  const rate = saved.rate ?? global.rate
  const { questKey, quest, wave, target, base, parties, rows, progress, error } = useRanking(saved, view, rate)
  const enemies = quest?.waves[wave] ?? []
  const filter = saved.filter
  const patch = (p: Partial<ServantFilter>) => setSaved((s) => ({ ...s, filter: { ...s.filter, ...p } }))
  const patchBuild = (p: Partial<RankBuild>) => setSaved((s) => ({ ...s, build: { ...s.build, ...p } }))
  const colors: PartyKey[] = saved.mode === 'color' ? PARTY_COLORS.map(([c]) => c) : ['all']
  const keys: PartyKey[] = saved.split ? [...colors, ...colors.map((k) => `hit:${k}` as PartyKey)] : colors
  /** 初めて分けるときは、宝具の編成を写してクリ殴りの編成にする */
  const setSplit = (split: boolean) =>
    setSaved((s) => {
      if (!split) return { ...s, split }
      const copies = Object.fromEntries((['all', ...PARTY_COLORS.map(([c]) => c)] as const).flatMap((k) => (s.parties[`hit:${k}`] ? [] : [[`hit:${k}`, copyParty(s.parties[k]!, 'h-')]])))
      return { ...s, split, parties: { ...s.parties, ...copies } }
    })
  /** 敵の HP に反映している結果の騎 */
  const [selected, setSelected] = useState<number | null>(null)
  const questModal = questPicking && <QuestModal state={view} update={updateQuest} onClose={() => setQuestPicking(false)} />

  if (!questKey)
    return (
      <section className="section np-rank">
        <p className="muted">クエストを選ぶと、その敵への宝具ダメージの順位が出ます。</p>
        <button onClick={() => setQuestPicking(true)}>クエストを選ぶ</button>
        {questModal}
      </section>
    )

  return (
    <section className="section np-rank">
      <div className="rank-top">
        <div className="rank-quest">
          <QuestSelect update={updateQuest} quest={quest} phase={view.quest} onOpenModal={() => setQuestPicking(true)} />
        </div>
        <div className="rank-setup">
          <div className="row wrap">
            <span className="rank-radios" role="radiogroup" aria-label="編成の分け方">
              {([['color', '色ごとに編成'], ['common', '全色で共通']] as const).map(([v, l]) => (
                <label key={v}>
                  <input type="radio" name="rank-mode" checked={saved.mode === v} onChange={() => setSaved((s) => ({ ...s, mode: v }))} />
                  {l}
                </label>
              ))}
            </span>
          </div>
          <div className="row wrap">
            <span className="muted">宝具とクリ殴りの編成</span>
            <span className="rank-radios" role="radiogroup" aria-label="宝具とクリ殴りの編成">
              {([[false, '共通'], [true, '分ける']] as const).map(([v, l]) => (
                <label key={l}>
                  <input type="radio" name="rank-split" checked={saved.split === v} onChange={() => setSplit(v)} />
                  {l}
                </label>
              ))}
            </span>
          </div>
          <RankParty state={state} update={update} keys={keys} parties={saved.parties} setParties={(fn) => setSaved((s) => ({ ...s, parties: fn(s.parties) }))} data={base} built={parties} />
          {(
            [
              ['宝具', NP_CARDS, saved.npCards, (v: RankTab['npCards']) => ({ npCards: v })],
              ['OC', [[1, '100%'], [2, '200%'], [3, '300%'], [4, '400%'], [5, '500%']], saved.oc ?? DEFAULT_OC, (v: number) => ({ oc: v })],
              ['殴り', HIT_CARDS, saved.hitCards, (v: RankTab['hitCards']) => ({ hitCards: v })],
              ['クリ殴り', [[true, '確定クリティカル'], [false, '非クリティカル']], saved.crit, (v: boolean) => ({ crit: v })],
              ['クラススコア', CLASS_SCORES, saved.classScore, (v: RankTab['classScore']) => ({ classScore: v })],
            ] as const
          ).map(([name, choices, value, patch]) => (
            <div key={name} className="row wrap">
              <span className="muted rank-label">{name}</span>
              <span className="calc-seg qc-rate">
                {choices.map(([v, l]) => (
                  <button key={l} className={value === v ? 'on' : ''} aria-pressed={value === v} onClick={() => setSaved((s) => ({ ...s, ...(patch as (x: typeof v) => Partial<RankTab>)(v) }))}>
                    {l}
                  </button>
                ))}
              </span>
            </div>
          ))}
          <div className="row wrap">
            <span className="muted rank-label">乱数</span>
            <span className="calc-seg qc-rate">
              {RATES.map(([v, l]) => (
                <button key={v} className={rate === v ? 'on' : ''} onClick={() => setSaved((s) => ({ ...s, rate: v }))}>
                  {l}
                </button>
              ))}
            </span>
          </div>
          <div className="row wrap rank-nplv">
            <span className="muted">宝具レベル</span>
            {NP_LEVELS.map(([k, l]) => (
              <label key={k}>
                {l}
                <select value={saved.npLv[k]} onChange={(e) => setSaved((s) => ({ ...s, npLv: { ...s.npLv, [k]: Number(e.target.value) } }))}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <div className="row wrap rank-nplv">
            <span className="muted">育成</span>
            <label>
              Lv
              <select value={saved.build.level ?? 0} onChange={(e) => patchBuild({ level: Number(e.target.value) || null })}>
                <option value={0}>聖杯なし</option>
                {BUILD_LEVELS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label>
              スキル
              <select value={saved.build.skill} onChange={(e) => patchBuild({ skill: Number(e.target.value) })}>
                {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label>
              アペンド
              <select value={saved.build.append} onChange={(e) => patchBuild({ append: Number(e.target.value) })}>
                {Array.from({ length: 11 }, (_, n) => (
                  <option key={n} value={n}>
                    {n || 'なし'}
                  </option>
                ))}
              </select>
            </label>
            <label>
              フォウ
              <select value={saved.build.fou} onChange={(e) => patchBuild({ fou: Number(e.target.value) })}>
                {BUILD_FOUS.map((n) => (
                  <option key={n} value={n}>
                    +{n}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="row wrap rank-nplv">
            <label>
              <input type="checkbox" checked={saved.ownedBuild} onChange={(e) => setSaved((s) => ({ ...s, ownedBuild: e.target.checked }))} />
              所持は登録の育成（宝具レベルも）を使う
            </label>
          </div>
        </div>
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
              味方のスキル → マスタースキル → 対象の騎のスキルの順に 1 ターンで使い、宝具を撃ちます（単体対象のスキルは対象の騎に使います。NP が足りなくても撃てます。控えのスキルも使えます）。カードを切るときは、手持ちのカードと出す順をすべて試して、並び順で選んでいるダメージがいちばん大きいものを出します。宝具と殴りを両方選んでいるときは高いほうを載せます。即死は含みません。ランキングする騎は、指定した宝具レベルと育成で計算します（「所持は登録の育成を使う」を入れると、所持サーヴァントは登録の値）。クラススコアは味方にも同じ指定を使います。
            </small>
          </p>
        </details>
        {quest && (
          <div className="rank-enemy-bar">
            <RankEnemies waves={quest.waves} wave={wave} target={target} hits={rows?.find((r) => r.b.id === selected)?.hits} onTarget={(w, index) => setSaved((s) => ({ ...s, target: { wave: w, index } }))} />
          </div>
        )}
        {saved.npCards === 'none' && !saved.hitCards && <p className="muted">宝具か殴りを選んでください。</p>}
        {rows && <RankList key={`${questKey}:${wave}`} rows={rows} enemies={enemies} target={target} saved={saved} setSaved={setSaved} selected={selected} onSelect={setSelected} />}
      </div>
      {questModal}
      {global.tip !== 'off' && <Tips delay={global.tip === 'slow' ? 600 : 0} />}
    </section>
  )
}
