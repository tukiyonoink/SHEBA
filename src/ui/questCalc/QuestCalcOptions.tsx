// 編成の右に出す、表示と計算の切り替え。
import type { GlobalSettings } from './global'
import type { Saved } from './saved'

export function QuestCalcOptions({ saved, setSaved, global, setGlobal }: { saved: Saved; setSaved: (fn: (s: Saved) => Saved) => void; global: GlobalSettings; setGlobal: (p: Partial<GlobalSettings>) => void }) {
  return (
    <div className="qc-options">
      <label className="qc-ignore">
        <input type="checkbox" checked={saved.ignoreNp} onChange={(ev) => setSaved((s) => ({ ...s, ignoreNp: ev.target.checked }))} />
        NPを無視して宝具を打てるようにする
      </label>
      <label className="qc-ignore">
        <input type="checkbox" checked={global.showBuffs} onChange={(ev) => setGlobal({ showBuffs: ev.target.checked })} />
        バフを表示
      </label>
      <label className="qc-ignore" title="控えも含めた 6 騎のスキルを使える（ゲームには無い使い方）">
        <input type="checkbox" checked={!!saved.extended} onChange={(ev) => setSaved((s) => ({ ...s, extended: ev.target.checked }))} />
        拡張モード
      </label>
    </div>
  )
}
