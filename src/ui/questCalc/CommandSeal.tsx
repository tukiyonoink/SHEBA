// 令呪の画像。1 枚に残り 3・2・1・0 画の絵が 2×2 で並んでいる。
const IMAGE = 'https://static.atlasacademy.io/JP/CommandSpell/cs_0001.png'

export function CommandSeal({ left, size = 30 }: { left: number; size?: number }) {
  const at = 3 - Math.min(3, Math.max(0, left))
  return <span className="qc-cs" aria-hidden="true" style={{ width: size, height: size, backgroundImage: `url(${IMAGE})`, backgroundPosition: `${(at % 2) * 100}% ${Math.floor(at / 2) * 100}%` }} />
}
