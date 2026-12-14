import { useState } from 'react'
import { Input } from '../ui/Input'

/**
 * A row's number on the phone. It holds the typed text, so the field can be emptied to type
 * another number; leaving it empty puts the last one back.
 */
export function NumberInput({ value, onChange }: { value: number; onChange: (next: number) => void }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <Input
      type="number"
      inputMode="numeric"
      min={1}
      className="font-mono"
      value={text ?? value}
      onChange={(event) => {
        setText(event.target.value)
        const next = Number(event.target.value)
        if (Number.isInteger(next) && next > 0) onChange(next)
      }}
      onBlur={() => setText(null)}
    />
  )
}
