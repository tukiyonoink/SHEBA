// クエスト計算の左上（PC）のクエスト選択。選んだクエストは章のバナー（あれば）と名前で出し、選ぶときは同じ枠に一覧を開く。
import { useState } from 'react'
import { getEventWars, getFreeQuestWars } from '../../data/atlas'
import type { QuestSpec } from '../../engine/types'
import type { AppState } from '../../state/store'
import { useAsync } from '../shared/common'
import { fieldLabels } from '../shared/traitNames'
import { QuestPicker } from './QuestPicker'

/** クエストの章のバナー。無い・読めないときは何も出さない */
export function QuestBanner({ quest }: { quest: QuestSpec | null }) {
  const wars = useAsync(async () => {
    const [free, events] = await Promise.all([getFreeQuestWars(), getEventWars()])
    return { free: free ?? [], all: [...(free ?? []), ...events] }
  }, [])
  const [failed, setFailed] = useState<string>()
  if (!quest || !wars.data) return null
  // フリークエストは ID で、それ以外はクエスト名の先頭の章名で探す
  const war =
    wars.data.free.find((w) => w.quests.some((q) => q.id === quest.id)) ??
    wars.data.all.filter((w) => quest.name.startsWith(`${w.name} `)).sort((a, b) => b.name.length - a.name.length)[0]
  if (!war?.banner || failed === war.banner) return null
  return <img className="qc-quest-banner" src={war.banner} alt={war.name} onError={() => setFailed(war.banner)} />
}

export function QuestSelect({
  state,
  update,
  quest,
  selected,
  onOpenModal,
}: {
  state: AppState
  update: (fn: (s: AppState) => AppState) => void
  quest: QuestSpec | null
  selected: boolean
  /** 敵編成の確認・手入力は、ポップアップで */
  onOpenModal: () => void
}) {
  const [changing, setChanging] = useState(false)
  const picking = changing || !selected
  const field = quest ? fieldLabels(quest.fieldTraits) : []
  return (
    <div className={`qc-quest ${selected ? '' : 'empty'}`}>
      {selected && (
        <>
          <QuestBanner quest={quest} />
          <strong>{quest?.name ?? '読み込み中…'}</strong>
          {field.length > 0 && <span className="qc-field">フィールド：{field.join('・')}</span>}
        </>
      )}
      <div className="row wrap">
        {selected && (
          <button className="mini" onClick={() => setChanging((c) => !c)}>
            {changing ? '閉じる' : 'クエストを変更'}
          </button>
        )}
        <button className="mini" onClick={onOpenModal}>
          敵編成・手入力
        </button>
      </div>
      {picking && (
        <div className="qc-quest-list">
          <QuestPicker inline state={state} update={update} onPick={() => setChanging(false)} />
        </div>
      )}
    </div>
  )
}
