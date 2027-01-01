// ランキングの敵：全ウェーブを並べる。特性と相性はカーソルを合わせると出る。押した敵を狙う。
import type { EnemySpec } from '../../engine/types'
import { ClassIcon } from '../servants/ServantGrid'
import { ATTRIBUTE_LABEL, CLASS_LABEL, Face } from '../shared/common'
import { traitLabels } from '../shared/traitNames'

const tipOf = (e: EnemySpec) =>
  [
    `${e.name}（${CLASS_LABEL[e.className] ?? e.className}・${ATTRIBUTE_LABEL[e.attribute] ?? e.attribute}）`,
    ...(e.passives ?? []).flatMap((p) => p.relations ?? []).map((x) => `${CLASS_LABEL[x.atkClass] ?? x.atkClass}相性×${x.rate / 1000}`),
    ...traitLabels(e.traits),
  ].join('\n')

export function RankEnemies({ waves, wave, target, onTarget }: { waves: EnemySpec[][]; wave: number; target: number; onTarget: (wave: number, index: number) => void }) {
  return (
    <div className="rank-waves">
      {waves.map((list, w) => (
        <div key={w} className="rank-wave">
          <small className="muted">Wave {w + 1}</small>
          <div className="rank-foes">
            {list.map((e, i) => {
              const on = w === wave && i === target
              return (
                <button key={i} type="button" className={`rank-foe ${on ? 'on' : ''}`} aria-pressed={on} data-tip={tipOf(e)} onClick={() => onTarget(w, i)}>
                  <Face src={e.face} size={32} />
                  <span>
                    <span className="rank-foe-name">
                      <ClassIcon className={e.className} size={14} />
                      {e.name}
                    </span>
                    <small>{e.hp.toLocaleString()}</small>
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
