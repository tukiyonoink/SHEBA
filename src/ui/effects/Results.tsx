// 検索結果の一覧（見出し・並び順・サーヴァントと当てはまったスキル・宝具）
import { ClassIcon } from '../servants/ServantGrid'
import { Face } from '../shared/common'
import { SUM } from '../../data/effectSearch'
import { KIND_LABEL, keyLabel, NP_CARD_LABEL } from './labels'
import type { EffectSearch } from './useEffectSearch'

export function SortSelect({ search }: { search: EffectSearch }) {
  const { order, setOrder, conditions } = search
  const value = order.by === 'rarity' ? 'rarity' : `amount:${order.condition}`
  return (
    <label>
      並び順
      <select
        value={value}
        onChange={(e) => {
          const [by, i] = e.target.value.split(':')
          setOrder({ by: by as 'amount' | 'rarity', condition: Number(i ?? 0) })
        }}
      >
        {conditions.map((c, i) => (
          <option key={c.id} value={`amount:${i}`}>
            効果量が多い順{conditions.length > 1 ? `（条件${i + 1}）` : ''}
          </option>
        ))}
        <option value="rarity">レア度順</option>
      </select>
    </label>
  )
}

export function ResultNote({ search }: { search: EffectSearch }) {
  const summing = search.conditions.some((c) => c.catLabel === SUM)
  return (
    <details className="fx-note">
      <summary className="muted">
        <small>数値の数え方</small>
      </summary>
      <p className="muted">
        <small>
          効果量の順は、当てはまる効果のうちいちばん大きい値で比べます（スキル Lv10、宝具 Lv1・OC1）。
          {search.conditions.length > 1 && '複数の条件は、すべてを満たすサーヴァントだけを出します（別々のスキルでもかまいません）。'}
          {summing &&
            '累計は、スキル・クラススキル・宝具の値の合計です（宝具が複数あるときは大きいほう）。持続ターンや条件は考えません。カードは色ごとに性能アップと耐性ダウンを足し、選んだ合計のしかたに従って数えます。OC・NP・星・CT・貫通は絞り込みだけで、累計に含めません。数値の範囲は、効果ごとの合計で比べます。'}
        </small>
      </p>
    </details>
  )
}

export function ResultEmpty({ search }: { search: EffectSearch }) {
  if (search.results.length || search.loading) return null
  return <p className="muted">{search.sumEmpty && !search.active ? '足し合わせる効果を選んでください。' : search.active ? '該当するサーヴァントがいません。' : '効果を選ぶと、ここにサーヴァントが出ます。'}</p>
}

export function ResultList({ search }: { search: EffectSearch }) {
  const { results, limit, owned, conditions } = search
  return (
    <>
      <table className="effect-result">
        <thead>
          <tr>
            <th>サーヴァント</th>
            <th>効果</th>
          </tr>
        </thead>
        <tbody>
          {results.slice(0, limit).map(({ b, rows, sums }) => (
            <tr key={b.id}>
              <td className="effect-svt">
                <Face src={b.face} size={52} />
                <div className="effect-name">
                  <ClassIcon className={b.className} size={18} />
                  {b.name}
                </div>
                <small className="muted">
                  ★{b.rarity}
                  {owned.has(b.id) ? '・所持' : ''}
                </small>
                {sums.map(({ index, sum }) => (
                  <div key={index} className="effect-total">
                    {sum.total.map((t) => (
                      <div key={t.unit}>
                        <small className="muted">
                          {conditions.length > 1 ? `条件${index + 1} ` : ''}累計
                        </small>{' '}
                        <strong>
                          {t.value}
                          {t.unit}
                        </strong>
                      </div>
                    ))}
                    {conditions[index].sumKeys.length > 1 && (
                      <ul>
                        {sum.parts.map((t) => (
                          <li key={t.key + t.unit}>
                            <small className="muted">
                              {keyLabel(t.key)} {t.value}
                              {t.unit}
                            </small>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </td>
              <td className="effect-cell">
                {rows.map(({ row: r, bold }, i) => (
                  <div key={i} className="effect-skill">
                    <strong>
                      【{r.c && <span className={`c-${r.c[0]}`}>{NP_CARD_LABEL[r.c]} </span>}
                      {r.n}】
                    </strong>
                    {r.ct !== undefined && <span>(CT{r.ct1 !== undefined && r.ct1 !== r.ct ? `${r.ct1}〜` : ''}{r.ct})</span>}
                    <small className="muted">{KIND_LABEL[r.k]}</small>
                    <div className="effect-text">
                      {r.d.split('\n').map((line, j) => (
                        <div key={j}>{bold[j] ? <strong>{line}</strong> : line}</div>
                      ))}
                    </div>
                  </div>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {results.length > limit && <button onClick={search.more}>さらに表示（残り {results.length - limit}）</button>}
    </>
  )
}
