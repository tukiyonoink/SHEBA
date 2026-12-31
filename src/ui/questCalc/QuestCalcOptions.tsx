// 編成の右に出す、表示と計算の切り替え。
import type { Saved } from './saved'

export function QuestCalcOptions({ saved, setSaved }: { saved: Saved; setSaved: (fn: (s: Saved) => Saved) => void }) {
  return (
    <div className="qc-options">
      <label className="qc-ignore">
        <input type="checkbox" checked={saved.ignoreNp} onChange={(ev) => setSaved((s) => ({ ...s, ignoreNp: ev.target.checked }))} />
        NPを無視して宝具を打てるようにする
      </label>
      <label className="qc-ignore">
        <input type="checkbox" checked={saved.showBuffs !== false} onChange={(ev) => setSaved((s) => ({ ...s, showBuffs: ev.target.checked }))} />
        バフを表示
      </label>
      <label className="qc-ignore">
        <input type="checkbox" checked={saved.reserve !== false} onChange={(ev) => setSaved((s) => ({ ...s, reserve: ev.target.checked }))} />
        スキル使用予約
      </label>
      <label className="qc-ignore" title="控えも含めた 6 騎のスキルを使える（ゲームには無い使い方）">
        <input type="checkbox" checked={!!saved.extended} onChange={(ev) => setSaved((s) => ({ ...s, extended: ev.target.checked }))} />
        拡張モード
      </label>
      <label className="qc-ignore">
        説明の表示
        <select value={saved.tip ?? 'now'} onChange={(ev) => setSaved((s) => ({ ...s, tip: ev.target.value as Saved['tip'] }))}>
          <option value="now">即</option>
          <option value="slow">少し遅れて</option>
          <option value="off">なし</option>
        </select>
      </label>
    </div>
  )
}
