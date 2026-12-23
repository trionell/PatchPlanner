export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: [T, string][]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div aria-label={label} className="sp-seg" role="group">
      {options.map(([id, text]) => (
        <button aria-pressed={id === value} key={id} onClick={() => onChange(id)} type="button">
          {text}
        </button>
      ))}
    </div>
  )
}
