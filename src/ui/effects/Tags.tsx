// 選んでいる絞り込みの札（押すと外せる）
export function Tags({ tags }: { tags: [string, () => void][] }) {
  if (!tags.length) return null
  return (
    <div className="fx-tags">
      {tags.map(([text, remove]) => (
        <button key={text} type="button" className="fx-tag" onClick={remove} aria-label={`${text} を外す`}>
          {text}
          <span aria-hidden="true">×</span>
        </button>
      ))}
    </div>
  )
}
