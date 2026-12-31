// フィールドの特性と、クラス相性・天地人の相性図。今は画面に出していない（また使うかもしれないので残す）。
import classChart from '../../assets/affinity-class.webp'
import attributeChart from '../../assets/affinity-attribute.webp'

export function AffinityPanel({ field }: { field: string[] }) {
  return (
    <div className="qc-affinity">
      {field.length > 0 && (
        <p>
          <b>フィールド</b> {field.join('・')}
        </p>
      )}
      <div className="qc-aff-charts">
        <img src={classChart} width={710} height={403} alt="クラス相性の図" />
        <img className="attribute" src={attributeChart} width={480} height={249} alt="天地人と星・獣の相性図" />
      </div>
    </div>
  )
}
