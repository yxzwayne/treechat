import React, { useEffect, useRef, useState } from 'react'
import { SendHorizontal, Sparkles } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { pickEnabledModel } from '@/lib/model-utils'
import { cn } from '@/lib/utils'
import ModelSelectList from './ModelSelectList'

export default function Composer({
  placeholder,
  models,
  defaultModel,
  initialModel,
  labels,
  autoFocus = false,
  docked = false,
  onSend,
  onSendAll,
}: {
  placeholder?: string
  models: string[]
  defaultModel: string
  initialModel?: string
  labels?: Record<string, string>
  autoFocus?: boolean
  docked?: boolean
  onSend: (text: string, model: string) => void
  onSendAll?: (text: string, primaryModel: string) => void
}) {
  const [text, setText] = useState('')
  const [preferredModel, setPreferredModel] = useState<string>(initialModel || defaultModel)
  const taRef = useRef<HTMLTextAreaElement | null>(null)
  const model = pickEnabledModel(preferredModel, models, defaultModel)

  useEffect(() => {
    if (initialModel) {
      setPreferredModel(initialModel)
    }
  }, [initialModel])

  useEffect(() => {
    const ta = taRef.current
    if (!ta) return
    ta.style.height = '0px'
    ta.style.height = `${Math.min(280, Math.max(56, ta.scrollHeight))}px`
  }, [text])

  function handleSend() {
    const trimmed = text.trim()
    if (!trimmed) return
    onSend(trimmed, model)
    setText('')
  }

  function handleSendAll() {
    const trimmed = text.trim()
    if (!trimmed || !onSendAll) return
    onSendAll(trimmed, model)
    setText('')
  }

  const canSend = text.trim().length > 0 && (models.length > 0 || Boolean(model))

  return (
    <div
      data-composer=""
      data-composer-docked={docked ? '' : undefined}
      className={cn(
        'flex flex-col gap-1.5 bg-card p-2.5 transition-shadow focus-within:ring-2 focus-within:ring-ring/50',
        docked
          ? 'rounded-t-none rounded-b-[calc(var(--radius-2xl)-1px)]'
          : 'mt-1.5 rounded-xl'
      )}
    >
      <Textarea
        ref={taRef}
        rows={2}
        autoFocus={autoFocus}
        placeholder={placeholder || 'Reply…'}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            handleSend()
          }
        }}
        className="resize-none overflow-hidden rounded-none border-0 bg-transparent px-1 py-0.5 text-[15px] leading-relaxed shadow-none focus-visible:bg-transparent focus-visible:ring-0"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ModelSelectList
            models={models}
            value={model}
            labels={labels}
            onSelect={(m) => setPreferredModel(m)}
          />
        </div>
        <div className="flex items-center gap-2">
          {onSendAll && models.length > 1 && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!canSend}
              onClick={handleSendAll}
              title={`Send to all enabled models (${models.length})`}
            >
              <Sparkles className="size-3.5 text-primary" />
              Send all ({models.length})
            </Button>
          )}
          <Button type="button" size="sm" disabled={!canSend} onClick={handleSend}>
            <SendHorizontal className="size-3.5" />
            Send
          </Button>
        </div>
      </div>
    </div>
  )
}
