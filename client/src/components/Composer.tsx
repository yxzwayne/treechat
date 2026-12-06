import React, { useEffect, useRef, useState } from 'react'
import { SendHorizontal, Sparkles } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { pickEnabledModel } from '@/lib/model-utils'
import ModelSelectList from './ModelSelectList'

export default function Composer({
  placeholder,
  models,
  defaultModel,
  initialModel,
  labels,
  autoFocus = false,
  onSend,
  onSendAll,
}: {
  placeholder?: string
  models: string[]
  defaultModel: string
  initialModel?: string
  labels?: Record<string, string>
  autoFocus?: boolean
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
    ta.style.height = `${Math.min(280, Math.max(84, ta.scrollHeight))}px`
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
    <div className="mt-2 rounded-lg border border-border bg-card/60 p-3 transition-colors focus-within:border-primary/60">
      <Textarea
        ref={taRef}
        rows={3}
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
        className="resize-none overflow-hidden border-0 bg-transparent px-1 py-1 text-[15px] shadow-none focus-visible:ring-0"
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
        <ModelSelectList
          models={models}
          value={model}
          labels={labels}
          onSelect={(m) => setPreferredModel(m)}
        />
        <div className="flex items-center gap-2">
          {onSendAll && models.length > 1 && (
            <Button
              type="button"
              variant="outline"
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
