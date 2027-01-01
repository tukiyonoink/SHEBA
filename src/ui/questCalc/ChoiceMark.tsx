import { skillIconUrl } from '../../data/assets'
import { AssetImg } from '../shared/common'

/** 選んだ効果の印：アイコン。無いもの（スキップ・宝具の切り替え）は短い名前 */
export function ChoiceMark({ choice }: { choice?: { label: string; icons?: number[] } }) {
  if (!choice) return null
  if (!choice.icons?.length) return <>{choice.label.replace(/（.*）$/, '')}</>
  return (
    <span className="choice-mark" aria-label={choice.label}>
      {choice.icons.map((n) => (
        <AssetImg key={n} src={skillIconUrl(n)} alt="" width={18} height={18} />
      ))}
    </span>
  )
}
