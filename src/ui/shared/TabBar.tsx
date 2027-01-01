// クエスト計算・手動計算のタブの並び：タブ・追加（＋）・その他（▽ = 複製）。削除の × はタブに重ねたときに右端に出す
import { useEffect, useState, type ReactNode } from 'react'

export function TabBar({
  labels,
  idx,
  onSelect,
  onAdd,
  onDuplicate,
  onRemove,
  leading,
}: {
  labels: ReactNode[]
  idx: number
  onSelect: (i: number) => void
  onAdd: () => void
  onDuplicate: () => void
  /** 無ければ削除ボタンを出さない（タブが 1 つのとき） */
  onRemove?: (i: number) => void
  /** 見出しの左に置くもの（見出しとは別に押せる） */
  leading?: (i: number) => ReactNode
}) {
  const [menu, setMenu] = useState(false)
  useEffect(() => {
    if (!menu) return
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false)
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [menu])
  return (
    <div className="calc-tabrow">
      <div className="calc-tabwrap">
        <nav className="calc-tabbar">
          {labels.map((label, i) => (
            <span key={i} className={`calc-tab ${idx === i ? 'on' : ''}`}>
              {leading?.(i)}
              <button className={idx === i ? 'on' : ''} onClick={() => onSelect(i)}>
                {label}
              </button>
              {onRemove && (
                <button className="calc-tab-del" aria-label={`タブ${i + 1}を削除`} title="このタブを削除" onClick={() => onRemove(i)}>
                  ×
                </button>
              )}
            </span>
          ))}
          <button className="calc-tab-add" aria-label="タブを追加" title="タブを追加" onClick={onAdd}>
            ＋
          </button>
          <button className="calc-tab-add" aria-label="タブの操作" title="タブの操作" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
            ▽
          </button>
        </nav>
        {menu && (
          <>
            <div className="calc-menu-back" onClick={() => setMenu(false)} />
            <div className="calc-menu" role="menu">
              <button
                role="menuitem"
                onClick={() => {
                  setMenu(false)
                  onDuplicate()
                }}
              >
                タブを複製
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
