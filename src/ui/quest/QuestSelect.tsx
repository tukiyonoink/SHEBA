// クエスト計算のクエストの枠：章のバナー（無ければクエスト名）を押すと選び直せる。難易度は選択欄で切り替え、下にフィールドを出す。
import { useState } from 'react'
import { getEventWars, getFreeQuestWars, getWarQuests } from '../../data/atlas'
import type { NiceWarQuest } from '../../data/atlasTypes'
import { TRAINING_WAR_IDS } from '../../data/slim'
import type { QuestSpec } from '../../engine/types'
import type { AppState, QuestRef } from '../../state/store'
import { useAsync } from '../shared/common'
import { fieldLabels } from '../shared/traitNames'

/** 難易度の並び順："90" < "90+" < "90++" < "90★" */
const levelOrder = (lv = '') => (parseInt(lv, 10) || 0) * 10 + (lv.match(/\+/g)?.length ?? 0) + (lv.includes('★') ? 5 : 0)

/**
 * 難易度の選択欄に並べるクエスト。同じ場所に難易度ちがいがあればその中、無ければ章・イベント全体。
 * 修練場・種火は、同じクラス・編成の中
 */
async function sameSeries(warId: number, questId: number) {
  const [all, free] = await Promise.all([getWarQuests(warId), getFreeQuestWars()])
  const current = all.find((q) => q.id === questId)
  if (!current) return []
  const training = free
    ?.filter((w) => w.id === TRAINING_WAR_IDS.training || w.id === TRAINING_WAR_IDS.embers)
    .map((w) => w.quests)
    .find((list) => list.some((q) => q.id === questId))
  let list: NiceWarQuest[]
  if (training) {
    const group = training.find((q) => q.id === questId)!.name.split(' ')[0]
    const ids = new Set(training.filter((q) => q.name.split(' ')[0] === group).map((q) => q.id))
    list = all.filter((q) => ids.has(q.id))
  } else {
    // メインや幕間のクエストは、フリー・イベントのクエストの中には混ぜない
    const kind = (t: string) => (t === 'event' ? 'free' : t)
    const same = all.filter((q) => q.recommendLv && kind(q.type) === kind(current.type))
    const spot = same.filter((q) => q.spotName === current.spotName)
    list = new Set(spot.map((q) => q.recommendLv)).size > 1 ? spot : same
  }
  return list.slice().sort((a, b) => levelOrder(a.recommendLv) - levelOrder(b.recommendLv))
}

export function QuestSelect({
  update,
  quest,
  phase,
  onOpenModal,
}: {
  update: (fn: (s: AppState) => AppState) => void
  quest: QuestSpec | null
  /** 選んでいるクエスト（手入力の敵のときは quest.id が無い） */
  phase: QuestRef | null
  onOpenModal: () => void
}) {
  const wars = useAsync(async () => {
    const [free, events] = await Promise.all([getFreeQuestWars(), getEventWars()])
    return [...(free ?? []), ...events]
  }, [])
  const series = useAsync(
    () => (quest?.warId && quest.id ? sameSeries(quest.warId, quest.id) : Promise.resolve([])),
    [quest?.warId, quest?.id],
  )
  const [failed, setFailed] = useState<string>()
  const banner = wars.data?.find((w) => w.id === quest?.warId)?.banner
  const field = quest ? fieldLabels(quest.fieldTraits) : []
  const options = series.data?.some((q) => q.id === quest?.id) ? series.data : []
  // 難易度だけで見分けがつかないときは、場所の名前を添える
  const unique = new Set(options.map((q) => q.recommendLv)).size === options.length
  const sameSpot = new Set(options.map((q) => q.spotName)).size === 1
  const short = (q: NiceWarQuest) => (unique ? q.recommendLv! : `${q.recommendLv}　${sameSpot ? q.name : q.spotName}`)
  // 同じ場所に同じ難易度が 2 つあるときは、クエスト名も添える
  const label = (q: NiceWarQuest) => (options.filter((x) => short(x) === short(q)).length > 1 ? `${short(q)}（${q.name}）` : short(q))

  const change = (questId: number) => {
    const next = options.find((q) => q.id === questId)!
    const phases = next.phasesWithEnemies?.length ? next.phasesWithEnemies : next.phases
    update((s) => ({ ...s, quest: { questId, phase: Math.max(...phases) }, customWaves: null }))
  }

  return (
    <div className="qc-quest">
      <div className="qc-quest-box">
        <button className="qc-quest-pick" title="クエストを変更" onClick={onOpenModal}>
          {banner && failed !== banner ? (
            <img className="qc-quest-banner" src={banner} alt={quest!.name} onError={() => setFailed(banner)} />
          ) : (
            <strong>{quest?.name ?? '読み込み中…'}</strong>
          )}
        </button>
        {quest?.level && phase?.questId === quest.id && (
          <label className="qc-quest-level">
            <span className="muted">難易度</span>
            {options.length > 0 ? (
              <select value={quest.id} onChange={(ev) => change(Number(ev.target.value))}>
                {options.map((q) => (
                  <option key={q.id} value={q.id}>
                    {label(q)}
                  </option>
                ))}
              </select>
            ) : (
              <strong>{quest.level}</strong>
            )}
          </label>
        )}
      </div>
      {field.length > 0 && <span className="qc-field">フィールド：{field.join('・')}</span>}
    </div>
  )
}
