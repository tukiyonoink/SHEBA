import { Fragment } from 'react'
import { getServant } from '../../data/atlas'
import { npTable, npTip, skillTable, skillTip, type LevelRow } from '../../engine/describe'
import { latestSkills } from '../../engine/parse/skills'
import type { NiceNP, NiceServant, NiceSkill } from '../../data/atlasTypes'
import type { ServantEntry } from '../../state/store'
import { useAsync } from '../shared/hooks'
import { ATTRIBUTE_LABEL } from '../shared/constants'
import { servantTraitLabels } from '../shared/traitNames'

const CARD_LABEL: Record<string, { label: string; cls: string }> = {
  '1': { label: 'Arts', cls: 'arts' },
  '2': { label: 'Buster', cls: 'buster' },
  '3': { label: 'Quick', cls: 'quick' },
  arts: { label: 'Arts', cls: 'arts' },
  buster: { label: 'Buster', cls: 'buster' },
  quick: { label: 'Quick', cls: 'quick' },
}

/** 宝具は強化後（priority 最大）の、カードのあるものを選ぶ */
function latestNp(nps: NiceNP[]): NiceNP | undefined {
  return [...nps].filter((n) => CARD_LABEL[n.card]).sort((a, b) => b.priority - a.priority || b.id - a.id)[0]
}

const at = (arr: number[] | undefined, lv: number) => arr?.[Math.min(Math.max(lv, 1), arr.length) - 1]

/** 説明チップと同じ改行・値の文（1 行目の名前は除く） */
const body = (tip: string) => tip.split('\n').slice(1).join('\n')

/** レベルごとの効果量。今のレベルの列に色を付ける */
function LevelTable({ rows, current }: { rows: LevelRow[]; current?: number }) {
  if (!rows.length) return null
  // 値は 1 行に 5 つ（スキルは Lv1〜5 と Lv6〜10 の 2 行、宝具は 1 行）
  const on = (i: number) => (current === i + 1 ? 'on' : undefined)
  return (
    <table className="info-levels">
      <tbody>
        {rows.map((r, k) => (
          <Fragment key={k}>
            <tr>
              <th colSpan={5} className="info-levels-label">
                {r.label}
              </th>
            </tr>
            {Array.from({ length: Math.ceil(r.values.length / 5) }, (_, line) => (
              <tr key={line}>
                {r.values.slice(line * 5, line * 5 + 5).map((v, i) => (
                  <td key={i} className={on(line * 5 + i)} title={`Lv${line * 5 + i + 1}`}>
                    {v || '-'}
                  </td>
                ))}
              </tr>
            ))}
          </Fragment>
        ))}
      </tbody>
    </table>
  )
}

function Skill({ s, lv, table }: { s: NiceSkill; lv?: number; table?: boolean }) {
  const ct = lv && lv > 0 ? at(s.coolDown, lv) : undefined
  return (
    <li className="info-skill">
      {s.icon && <img className="field-icon" src={s.icon} alt="" loading="lazy" />}
      <div>
        <div className="info-line">
          <b>{s.name}</b>
          {lv !== undefined && <small className="muted">{lv === 0 ? ' 未開放' : ` Lv${lv}`}</small>}
          {ct !== undefined && <small className="muted"> ・CT {ct}</small>}
        </div>
        {s.detail && <div className="info-detail">{body(skillTip(s, lv ?? 1))}</div>}
        {table && <LevelTable rows={skillTable(s)} current={lv} />}
      </div>
    </li>
  )
}

/** サーヴァントの詳細（ステータス・スキル・宝具・パッシブ）。入力済みのレベルに合わせて表示する */
export function ServantInfo({ svtId, entry }: { svtId: number; entry?: ServantEntry }) {
  const { data: s, error, loading } = useAsync<NiceServant>(() => getServant(svtId), [svtId])
  if (loading && !s) return <p className="muted">詳細を読み込み中…</p>
  if (!s) return <p className="error">詳細を読み込めませんでした{error ? `（${error}）` : ''}。</p>
  const lv = entry?.level ?? s.lvMax
  const atk = at(s.atkGrowth, lv)
  const hp = at(s.hpGrowth, lv)
  const fou = entry?.fou ?? 0
  const np = latestNp(s.noblePhantasms)
  const npCard = np ? CARD_LABEL[np.card] : undefined
  const npGain = np?.npGain?.np?.[0]
  const skills = latestSkills(s.skills, s.id, entry?.skillIds)
  const appends = [...s.appendPassive].sort((a, b) => a.num - b.num)
  const hits: [string, number[] | undefined][] = [
    ['Quick', s.hitsDistribution['3']],
    ['Arts', s.hitsDistribution['1']],
    ['Buster', s.hitsDistribution['2']],
    ['Extra', s.hitsDistribution['4']],
    ['宝具', np?.npDistribution],
  ]
  const traits = servantTraitLabels(s.traits.map((t) => t.id))
  return (
    <details className="svt-info">
      <summary>詳細（ステータス・スキル・宝具）</summary>
      <div className="info-body">
        <div className="info-stats">
          <span>{ATTRIBUTE_LABEL[s.attribute] ?? s.attribute}属性</span>
          <span>コスト {s.cost}</span>
          <span className="info-deck">
            {s.cards.map((c, i) => (
              <i key={i} className={`card-chip ${CARD_LABEL[c]?.cls ?? ''}`} title={CARD_LABEL[c]?.label}>
                {(CARD_LABEL[c]?.label ?? c)[0]}
              </i>
            ))}
          </span>
        </div>
        <div className="info-stats">
          <span>
            Lv{lv}：ATK {atk?.toLocaleString() ?? '-'}
            {fou > 0 && ` (+${fou})`}
          </span>
          <span>HP {hp?.toLocaleString() ?? '-'}</span>
        </div>
        <div className="info-block">
          <h4>ヒット数</h4>
          <table className="info-hits">
            <tbody>
              <tr>
                {hits.map(([l]) => (
                  <th key={l}>{l}</th>
                ))}
              </tr>
              <tr>
                {hits.map(([l, h]) => (
                  <td key={l}>{h?.length ?? '-'}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <div className="info-stats">
          <span>スター発生率 {s.starGen !== undefined ? `${s.starGen / 10}%` : '-'}</span>
          <span>スター集中度 {s.starAbsorb ?? '-'}</span>
        </div>
        {traits.length > 0 && (
          <div className="info-block">
            <h4>特性</h4>
            <div className="info-detail">{traits.join('・')}</div>
          </div>
        )}
        {np && (
          <div className="info-block">
            <h4>宝具</h4>
            <div className="info-line">
              <b>{np.name}</b>
              {npCard && <i className={`card-chip ${npCard.cls}`}>{npCard.label[0]}</i>}
              {npGain !== undefined && <small className="muted"> ・NP獲得 {(npGain / 100).toFixed(2)}%</small>}
              {entry && <small className="muted"> ・宝具Lv{entry.npLevel}</small>}
            </div>
            {np.detail && <div className="info-detail">{body(npTip(np, entry?.npLevel ?? 1))}</div>}
            <LevelTable rows={npTable(np)} current={entry?.npLevel} />
          </div>
        )}
        <div className="info-block">
          <h4>スキル</h4>
          <ul>
            {skills.map((k, i) => (
              <Skill key={k.id} s={k} lv={entry?.skills[i]} table />
            ))}
          </ul>
        </div>
        {s.classPassive.length > 0 && (
          <div className="info-block">
            <h4>クラススキル</h4>
            <ul>
              {s.classPassive.filter((k) => k.name !== '？？？').map((k, i) => (
                <Skill key={`${k.id}-${i}`} s={k} />
              ))}
            </ul>
          </div>
        )}
        {appends.length > 0 && (
          <div className="info-block">
            <h4>アペンドスキル</h4>
            <ul>
              {appends.map((a, i) => (
                <Skill key={a.skill.id} s={a.skill} lv={entry?.appends[i]} />
              ))}
            </ul>
          </div>
        )}
      </div>
    </details>
  )
}
