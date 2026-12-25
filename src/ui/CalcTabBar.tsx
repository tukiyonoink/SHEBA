// 手動計算のタブの並び：タブ・追加（＋）・その他（▽ = 複製）と、別の枠の削除（×）
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'

export function CalcTabBar({
  labels,
  idx,
  onSelect,
  onAdd,
  onDuplicate,
  onRemove,
}: {
  labels: ReactNode[]
  idx: number
  onSelect: (i: number) => void
  onAdd: () => void
  onDuplicate: () => void
  /** 無ければ削除ボタンを出さない（タブが 1 つのとき） */
  onRemove?: () => void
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
            <button key={i} className={idx === i ? 'on' : ''} onClick={() => onSelect(i)}>
              {label}
            </button>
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
      {onRemove && (
        <button className="calc-tab-del" aria-label="このタブを削除" title="このタブを削除" onClick={onRemove}>
          ×
        </button>
      )}
    </div>
  )
}
