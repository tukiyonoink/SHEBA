// 画像つきの選択欄（標準の select は画像を出せないので、自前で開く）。
import { useEffect, useRef, useState } from 'react'
import type { QuestGroup } from './questList'
import { QuestImage } from './QuestImage'

export interface Option {
  id: number
  label: string
  image?: string
}

export function QuestDropdown({ groups, value, onChange, label = 'クエスト' }: { groups: QuestGroup<Option>[]; value?: number; onChange: (id: number) => void; label?: string }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const all = groups.flatMap((g) => g.quests)
  const current = all.find((o) => o.id === value)
  const withImage = all.some((o) => o.image)
  useEffect(() => {
    if (!open) return
    // 開いたときは、選んでいるクエストが見える位置にする
    const on = list.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (on) list.current!.scrollTop = on.offsetTop - list.current!.clientHeight / 2 + on.clientHeight / 2
    const outside = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', key)
    }
  }, [open])

  return (
    <div className="qc-drop" ref={root}>
      <button className="qc-drop-button" aria-label={label} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {withImage && current && <QuestImage src={current.image} />}
        <span>{current?.label ?? '選ぶ…'}</span>
        <i>▼</i>
      </button>
      {open && (
        <div className="qc-drop-list" role="listbox" ref={list}>
          {groups.map((g, i) => (
            <div key={i}>
              {g.title && <div className="qc-drop-title">{g.title}</div>}
              {g.quests.map((o) => (
                <button
                  key={o.id}
                  role="option"
                  aria-selected={o.id === value}
                  onClick={() => {
                    setOpen(false)
                    if (o.id !== value) onChange(o.id)
                  }}
                >
                  {withImage && <QuestImage src={o.image} />}
                  <span>{o.label}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
