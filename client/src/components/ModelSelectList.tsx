import React from 'react'
import { ChevronDown } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

type ModelPickerProps = {
  models: string[]
  value: string
  labels?: Record<string, string>
  onSelect: (model: string) => void
  align?: 'start' | 'end'
  prefix?: string
  disabled?: boolean
}

export default function ModelSelectList({
  models,
  value,
  labels,
  onSelect,
  align = 'start',
  prefix,
  disabled = false,
}: ModelPickerProps) {
  const activeLabel = labels?.[value] || value || 'Loading models…'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled || models.length === 0}
          aria-label="Select model"
          className="max-w-[220px] justify-between font-normal"
        >
          <span className="truncate">
            {prefix ? `${prefix}: ${activeLabel}` : activeLabel}
          </span>
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} side="top" className="w-60">
        <DropdownMenuLabel>Model</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={value} onValueChange={onSelect}>
          {models.map((m) => (
            <DropdownMenuRadioItem key={m} value={m} title={m}>
              <span className="truncate">{labels?.[m] || m}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
