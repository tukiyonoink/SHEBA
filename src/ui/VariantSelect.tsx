import { getServant } from '../data/atlas'
import { npVariants, skillVariants } from '../engine/parse'
import type { ServantEntry } from '../store'
import { useAsync } from './common'

/**
 * 宝具タイプ変更・形態変化のあるサーヴァントの、使う宝具・スキルの選択。
 * 戦闘中の変化（スキルを使うと宝具のタイプが変わる、聖剣装填など）は扱わないので、どの姿・タイプで計算するかをここで決める。
 * 選択肢が無いサーヴァントでは何も出さない
 */
export function VariantSelect({ entry: e, onPatch }: { entry: ServantEntry; onPatch: (p: Partial<ServantEntry>) => void }) {
  const { data: svt } = useAsync(() => getServant(e.svtId), [e.svtId])
  if (!svt) return null
  const nps = npVariants(svt)
  const sks = skillVariants(svt)
  if (!nps && !sks.length) return null
  return (
    <div className="svt-card-row variant-row">
      {nps && (
        <label title="宝具のタイプ・形態（宝具タイプ変更や形態変化のあるサーヴァント）。計算にはここで選んだ宝具を使います">
          宝具
          <select
            value={e.npId ?? nps.defaultId}
            onChange={(ev) => onPatch({ npId: Number(ev.target.value) === nps.defaultId ? undefined : Number(ev.target.value) })}
          >
            {nps.options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {sks.map((v) => (
        <label key={v.num} title="形態変化などで入れ替わるスキル。計算にはここで選んだスキルを使います">
          スキル{v.num}
          <select
            value={e.skillIds?.[v.num] ?? v.defaultId}
            onChange={(ev) => {
              const id = Number(ev.target.value)
              const rest = { ...(e.skillIds ?? {}) }
              if (id === v.defaultId) delete rest[v.num]
              else rest[v.num] = id
              onPatch({ skillIds: Object.keys(rest).length ? rest : undefined })
            }}
          >
            {v.options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  )
}
