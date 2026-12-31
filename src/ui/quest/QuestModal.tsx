// クエストを選ぶポップアップ（クエスト計算と探索で共通）。別のクエストを選ぶと閉じる。
import { useEffect, useState } from 'react'
import type { AppState } from '../../state/store'
import { Modal } from '../shared/Modal'
import { QuestPicker } from './QuestPicker'

export function QuestModal({ state, update, onClose }: { state: AppState; update: (fn: (s: AppState) => AppState) => void; onClose: () => void }) {
  const ref = state.quest ? `${state.quest.questId}:${state.quest.phase}` : ''
  /** 開いたときのクエスト */
  const [opened] = useState(ref)
  useEffect(() => {
    if (ref !== opened) onClose()
  }, [ref, opened, onClose])
  return (
    <Modal title="クエストを選ぶ" onClose={onClose} className="quest-modal">
      <QuestPicker state={state} update={update} startOpen />
    </Modal>
  )
}
