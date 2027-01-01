// クエスト計算のクエストの枠：章のバナー（無ければクエスト名）を押すと選び直せる。選択欄で近いクエスト（難易度ちがいなど）に切り替え、下にフィールドを出す。
import { useState } from 'react'
import { getEventWars, getFreeQuestWars, getGrandWars, getQuestInfo, getWarQuests } from '../../data/atlas'
import type { NiceWarQuest } from '../../data/atlasTypes'
import { isGrandWar, isOrdealCall, TRAINING_WAR_IDS } from '../../data/slim'
import type { QuestSpec } from '../../engine/types'
import type { AppState, QuestRef } from '../../state/store'
import { useAsync } from '../shared/common'
import { fieldLabels } from '../shared/traitNames'
import { QuestDetail } from './QuestDetail'
import { QuestDropdown } from './QuestDropdown'
import { levelOrder, levelGroups, questKind, questTitle, withoutRetry, type QuestGroup } from './questList'

/**
 * 選択欄に並べるクエスト（難易度の高い順）。奏章は章の全部の地点。
 * ほかは、同じ場所に難易度ちがいがあればその中、無ければ章・イベント全体。修練場・種火は、同じクラス・編成の中
 */
async function sameSeries(warId: number, questId: number): Promise<NiceWarQuest[]> {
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
    // フリー・高難易度・オルガマリーは混ぜない（選んでいるクエストの区分だけ）
    const same = withoutRetry(all.filter((q) => q.recommendLv && kind(q.type) === kind(current.type) && questKind(q.name) === questKind(current.name)), questId)
    const spot = same.filter((q) => q.spotName === current.spotName)
    list = !isOrdealCall(warId) && new Set(spot.map((q) => q.recommendLv)).size > 1 ? spot : same
  }
  // 奏章は、難易度ごとに分けて出す（levelGroups が並べる）
  return isOrdealCall(warId) ? list : list.slice().sort((a, b) => levelOrder(a.recommendLv) - levelOrder(b.recommendLv)).reverse()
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
    const [free, events, grand] = await Promise.all([getFreeQuestWars(), getEventWars(), getGrandWars()])
    return { events, all: [...(free ?? []), ...events, ...grand] }
  }, [])
  const series = useAsync(
    () => (quest?.warId && quest.id ? sameSeries(quest.warId, quest.id) : Promise.resolve([])),
    [quest?.warId, quest?.id],
  )
  const info = useAsync(getQuestInfo, [])
  const [failed, setFailed] = useState<string>()
  const banner = wars.data?.all.find((w) => w.id === quest?.warId)?.banner
  const field = quest ? fieldLabels(quest.fieldTraits) : []
  const options = series.data?.some((q) => q.id === quest?.id) ? series.data : []
  // 難易度の表記は推奨レベルなので、イベントと奏章だけに出す
  const showLevel = !!quest?.warId && (isOrdealCall(quest.warId) || !!wars.data?.events.some((w) => w.id === quest.warId && !isGrandWar(w.name)))
  const ordeal = !!quest?.warId && isOrdealCall(quest.warId)
  const groups = (ordeal ? levelGroups(options) : [{ quests: options } as QuestGroup<NiceWarQuest>]).map((g) => ({
    title: g.title,
    quests: g.quests.map((q) => ({
      id: q.id,
      label: `${showLevel && q.recommendLv ? `${q.recommendLv}　` : ''}${questTitle(q, ordeal)}`,
      image: ordeal ? info.data?.[q.id]?.face : q.image,
    })),
  }))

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
        {quest && phase?.questId === quest.id && (
          <div className="qc-quest-level">
            {options.length > 0 ? (
              <QuestDropdown groups={groups} value={quest.id!} onChange={change} />
            ) : (
              showLevel && <strong>{quest.level}</strong>
            )}
          </div>
        )}
      </div>
      {field.length > 0 && <span className="qc-field">フィールド：{field.join('・')}</span>}
      {quest?.id && quest.id > 0 && phase?.questId === quest.id && <QuestDetail questId={phase.questId} phase={phase.phase} />}
    </div>
  )
}
