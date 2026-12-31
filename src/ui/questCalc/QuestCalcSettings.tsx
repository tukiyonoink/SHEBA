// クエスト計算の設定（スキルの使い直し・表示・このタブだけのクラススコア）。
import type { getClassBoards } from '../../data/atlas'
import { openSquares, squareKey } from '../../state/classScore'
import type { AppState } from '../../state/store'
import { ClassScoreBoards } from '../master/ClassScore'
import { Modal } from '../shared/Modal'
import type { Saved } from './saved'

export function QuestCalcSettings({
  saved,
  setSaved,
  state,
  boards,
  onClose,
}: {
  saved: Saved
  setSaved: (fn: (s: Saved) => Saved) => void
  state: AppState
  boards: Awaited<ReturnType<typeof getClassBoards>> | undefined
  onClose: () => void
}) {
  return (
    <Modal title="クエスト計算設定" onClose={onClose}>
      <label className="qc-setting">
        <span>
          <b>ほかのターンで使ったスキルを押したとき</b>
          <select value={saved.reuse ?? 'move'} onChange={(ev) => setSaved((s) => ({ ...s, reuse: ev.target.value as Saved['reuse'] }))}>
            <option value="move">このターンで使う（前の使用は手順から自動で削除）</option>
            <option value="undo">前の使用を取り消す</option>
            <option value="undoSameWave">前の使用を取り消す（使ったWaveの枠でだけ）</option>
          </select>
          <small className="muted">後のターンで使う予定（薄い表示）のスキルを押したときも、「このターンで使う」なら CT が足りない方の使用を削除します。</small>
        </span>
      </label>
      <label className="qc-check">
        <input type="checkbox" checked={saved.showAoeTotal !== false} onChange={(ev) => setSaved((s) => ({ ...s, showAoeTotal: ev.target.checked }))} />
        全体宝具の全体ダメージも表示する
      </label>
      <label className="qc-check">
        <input type="checkbox" checked={saved.autoCrit !== false} onChange={(ev) => setSaved((s) => ({ ...s, autoCrit: ev.target.checked }))} />
        星の数が 50 以上（端数切捨て）のとき、手順のクリ殴りにチェックを入れる
      </label>
      <label className="qc-check">
        <input type="checkbox" checked={saved.hitTip !== false} onChange={(ev) => setSaved((s) => ({ ...s, hitTip: ev.target.checked }))} />
        カードの説明チップにヒット数を記載
      </label>
      <div className="qc-class-score">
        <b>クラススコア（このタブだけ追加）</b>
        <small className="muted">「クラススコア」タブで登録したマスは最初から反映されています。一時的に伸ばしたいマスを押してください。</small>
        {!!saved.classExtra?.length && (
          <button className="mini" onClick={() => setSaved((s) => ({ ...s, classExtra: undefined }))}>
            追加した {saved.classExtra.length} マスを戻す
          </button>
        )}
        {boards && (
          <ClassScoreBoards
            boards={boards}
            open={new Set([...openSquares(state, boards), ...(saved.classExtra ?? [])])}
            fixed={openSquares(state, boards)}
            onSet={(b, ids, on) => {
              const keys = ids.map((id) => squareKey(b.id, id))
              setSaved((s) => ({ ...s, classExtra: on ? [...new Set([...(s.classExtra ?? []), ...keys])] : (s.classExtra ?? []).filter((x) => !keys.includes(x)) }))
            } } />
        )}
      </div>
    </Modal>
  )
}
