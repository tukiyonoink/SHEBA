// クエスト計算の設定（全体設定と、このタブだけの設定）。
import type { getClassBoards } from '../../data/atlas'
import { openSquares, squareKey } from '../../state/classScore'
import type { AppState } from '../../state/store'
import { ClassScoreBoards } from '../master/ClassScore'
import { Modal } from '../shared/Modal'
import type { GlobalSettings } from './global'
import type { Saved } from './saved'

export function QuestCalcSettings({
  saved,
  setSaved,
  state,
  boards,
  global,
  setGlobal,
  onClose,
}: {
  global: GlobalSettings
  setGlobal: (p: Partial<GlobalSettings>) => void
  saved: Saved
  setSaved: (fn: (s: Saved) => Saved) => void
  state: AppState
  boards: Awaited<ReturnType<typeof getClassBoards>> | undefined
  onClose: () => void
}) {
  return (
    <Modal title="クエスト計算設定" onClose={onClose}>
      <h3 className="qc-setting-head">全体設定</h3>
      <label className="qc-check">
        <input type="checkbox" checked={global.showAoeTotal} onChange={(ev) => setGlobal({ showAoeTotal: ev.target.checked })} />
        全体宝具の全体ダメージも表示する
      </label>
      <label className="qc-check">
        <input type="checkbox" checked={global.hitTip} onChange={(ev) => setGlobal({ hitTip: ev.target.checked })} />
        カードの説明チップにヒット数を記載
      </label>
      <label className="qc-check">
        <input type="checkbox" checked={global.confirmTabDelete} onChange={(ev) => setGlobal({ confirmTabDelete: ev.target.checked })} />
        タブ削除時に警告を出す
      </label>
      <fieldset className="qc-radios">
        <legend>手順のクリ殴りのチェック</legend>
        {(
          [
            ['star', '星の数が 50 以上のとき、手順のクリ殴りに自動でチェックを入れる'],
            ['always', '自動でクリ殴りにチェックをつける'],
            ['off', 'オフ'],
          ] as const
        ).map(([v, l]) => (
          <label key={v} className="qc-check">
            <input type="radio" name="qc-auto-crit" checked={global.autoCrit === v} onChange={() => setGlobal({ autoCrit: v })} />
            {l}
          </label>
        ))}
      </fieldset>
      <h3 className="qc-setting-head">このタブの設定</h3>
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
