import React from 'react'
import { ArrowLeft } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type PageHeaderProps = {
  title: string
  description?: string
  backLabel?: string
  onBack: () => void
  actions?: React.ReactNode
  className?: string
}

/**
 * Shared header for secondary routes (/settings, /models, /design-system).
 * Places the back action optically flush-left above a clear page title so the
 * arrow, heading, and page content share one vertical alignment edge.
 */
export default function PageHeader({
  title,
  description,
  backLabel = 'Back to chat',
  onBack,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <header className={cn('flex flex-col gap-5 pt-8 pb-2', className)}>
      <div>
        <Button
          type="button"
          variant="ghost"
          onClick={onBack}
          className="-ml-2.5 h-8 gap-1.5 px-2.5 text-sm font-normal text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          <span>{backLabel}</span>
        </Button>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    </header>
  )
}
