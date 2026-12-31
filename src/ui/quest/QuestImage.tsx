import { useState } from 'react'

/** 地点の画像（奏章は一番 HP の高い敵）。無い・読めないときは、字下げだけそろえる */
export function QuestImage({ src }: { src?: string }) {
  const [failed, setFailed] = useState<string>()
  if (!src || failed === src) return <span className="quest-spot" />
  return <img className="quest-spot" src={src} alt="" loading="lazy" onError={() => setFailed(src)} />
}
