import { ReactNode, useState } from 'react'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/app/components/ui/select'

/**
 * Compact select used across Rimelight settings.
 *
 * Its options are made when the pointer or the keyboard comes to it (0.8.3).
 * Radix builds the options of a closed select, too, only to know the name of
 * the chosen one, which is given here; and it builds them in a second pass
 * right behind the page's own, which nothing can interrupt: 8 ms for the three
 * on the first page, each time Settings opened.
 */
export function SettingSelect<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: { value: T; label: ReactNode }[]
  onChange: (value: T) => void
}) {
  const current = options.find((o) => o.value === value)
  const [near, setNear] = useState(false)
  const come = () => setNear(true)
  return (
    <Select
      value={value}
      onValueChange={(v) => onChange(v as T)}
      onOpenChange={come}
    >
      <SelectTrigger
        onPointerEnter={come}
        onFocus={come}
        className="h-8 min-w-[150px] rounded-full ring-offset-transparent focus:ring-0 focus:ring-transparent text-left"
      >
        <SelectValue>
          <span className="text-sm text-foreground">{current?.label}</span>
        </SelectValue>
      </SelectTrigger>
      {near && (
        <SelectContent align="end">
          <SelectGroup>
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                <span>{o.label}</span>
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      )}
    </Select>
  )
}
