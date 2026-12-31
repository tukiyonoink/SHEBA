import { getServant } from '../../data/atlas'
import { formIndex, SKILL_FORMS } from '../../data/skillForms'
import { npVariants } from '../../engine/parse/skills'
import type { ServantEntry } from '../../state/store'
import { useAsync } from '../shared/common'

/**
 * 宝具タイプ変更のある宝具と、霊基でスキルが入れ替わるサーヴァントの霊基の選択。
 * 戦闘中の変化（スキルを使うと宝具のタイプが変わる、聖剣装填など）は扱わないので、どの姿・タイプで計算するかをここで決める。
 * 選択肢が無いサーヴァントでは何も出さない
 */
export function VariantSelect({ entry: e, onPatch }: { entry: ServantEntry; onPatch: (p: Partial<ServantEntry>) => void }) {
  const { data: svt } = useAsync(() => getServant(e.svtId), [e.svtId])
  if (!svt) return null
  const forms = SKILL_FORMS[e.svtId]
  // 段階で宝具が決まる騎は、姿だけを選ぶ
  const nps = forms?.[0].np ? null : npVariants(svt)
  if (!nps && !forms) return null
  const form = formIndex(e.svtId, e.skillIds)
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
      {forms && (
        <label title="霊基（姿）でスキルが入れ替わります。計算にはここで選んだ霊基のスキルを使います">
          霊基
          <select value={form} onChange={(ev) => onPatch({ skillIds: Number(ev.target.value) ? forms[Number(ev.target.value)].skills : undefined })}>
            {forms.map((f, i) => (
              <option key={f.label} value={i}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  )
}
