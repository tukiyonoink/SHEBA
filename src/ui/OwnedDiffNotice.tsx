// 「所持サーヴァントの登録と一部違います」の警告と、戻す・所持を更新・このまま保存の操作。
import type { OwnedDiff } from '../ownedDiff'

export function OwnedDiffNotice({
  name,
  diff,
  onReset,
  onUpdate,
  onKeep,
}: {
  name: string
  diff: OwnedDiff
  onReset: () => void
  onUpdate: () => void
  /** 渡さなければ「このまま保存」は出さない（保存済み） */
  onKeep?: () => void
}) {
  const list = diff.diffs.map((d) => d.text).join('、')
  return (
    <div className="owned-diff" role="status">
      <p className="error small">
        ⚠ {name}：所持サーヴァントの登録と一部違います（{list}）
      </p>
      <div className="row wrap">
        <button className="mini" onClick={onReset}>
          所持の値に戻す
        </button>
        <button className="mini" onClick={() => window.confirm(`${name} の所持サーヴァントの登録を更新します（${list}）。よろしいですか？`) && onUpdate()}>
          所持の登録を更新
        </button>
        {onKeep && (
          <button className="mini" onClick={onKeep}>
            この値のまま保存
          </button>
        )}
      </div>
    </div>
  )
}
