// クエストを選ぶポップアップ（クエスト計算と探索で共通）。クエストを選ぶと閉じる。
import type { AppState } from '../../state/store'
import { Modal } from '../shared/Modal'
import { QuestPicker } from './QuestPicker'

export function QuestModal({ state, update, onClose }: { state: AppState; update: (fn: (s: AppState) => AppState) => void; onClose: () => void }) {
  return (
    <Modal title="クエストを選ぶ" onClose={onClose} className="quest-modal">
      <QuestPicker state={state} update={update} onPick={onClose} />
    </Modal>
  )
}
