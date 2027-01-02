// 敵のチャージ：段数ぶんの丸。たまった分を塗る。
export function ChargeGauge({ charge, max }: { charge: number; max: number }) {
  return (
    <span className={`qc-charge ${charge >= max ? 'full' : ''}`} role="meter" aria-label="チャージ" aria-valuenow={charge} aria-valuemin={0} aria-valuemax={max}>
      {Array.from({ length: max }, (_, i) => (
        <i key={i} className={i < charge ? 'on' : ''} />
      ))}
    </span>
  )
}
