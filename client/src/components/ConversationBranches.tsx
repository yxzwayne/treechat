import { useMemo, useRef, type CSSProperties } from 'react'
import { ChevronLeft, ChevronRight, GitBranch } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import { useNodeContent, type ConversationStore, type NodeMeta } from '@/store/conversation-store'
import MessageNode, { type MessageControls } from './MessageNode'

type BranchTreeProps = MessageControls & {
  rootId: string
  subtreeCols: Map<string, number>
  expanded: boolean
}

export default function ConversationBranches({ rootId, ...props }: BranchTreeProps) {
  const selectedChildren = useMemo(() => {
    const path = new Map<string, string>()
    let node = props.nodes[props.selectedLeafId]
    while (node?.parentId) {
      path.set(node.parentId, node.id)
      node = props.nodes[node.parentId]
    }
    return path
  }, [props.nodes, props.selectedLeafId])

  return (
    <div className={cn(!props.expanded && '@container mx-auto max-w-[76rem]')}>
      <BranchRow parentId={rootId} selectedChildren={selectedChildren} {...props} />
    </div>
  )
}

type BranchRowProps = Omit<BranchTreeProps, 'rootId'> & {
  parentId: string
  selectedChildren: Map<string, string>
  continuation?: boolean
  insideBranchCard?: boolean
}

function BranchRow({
  parentId, selectedChildren, continuation, insideBranchCard = false, expanded, subtreeCols, ...messageProps
}: BranchRowProps) {
  const { nodes, store, labels, callbacks } = messageProps
  const children = nodes[parentId].children
  const activeIndex = Math.max(0, children.indexOf(selectedChildren.get(parentId) ?? ''))
  const previous = children[activeIndex - 1]
  const next = children[activeIndex + 1]
  const stacked = !expanded && children.length > 1
  const inBranchCard = stacked || insideBranchCard
  const visible = expanded ? children : [children[activeIndex], previous, next].filter(Boolean)
  const navigation = useRef<HTMLDivElement>(null)

  const openPreview = (id: string) => {
    navigation.current?.focus({ preventScroll: true })
    callbacks.onSelect(id)
  }

  return (
    <div
      className={cn(
        expanded ? 'flex items-start gap-[var(--col-gap)]' : 'branch-focus-row',
        continuation && (expanded ? 'mt-3' : 'branch-focus-continuation')
      )}
      data-branch-layout={expanded ? 'expanded' : 'focused'}
      data-branch-stack={stacked ? '' : undefined}
    >
      {stacked && (
        <div
          ref={navigation}
          role="group"
          aria-label="Sibling branches"
          tabIndex={-1}
          className="branch-focus-nav flex items-center justify-between gap-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          <Button
            type="button" variant="outline" size="icon" className="rounded-full"
            aria-label="Previous branch" aria-disabled={!previous}
            onClick={() => previous && callbacks.onSelect(previous)}
          >
            <ChevronLeft />
          </Button>
          <span aria-live="polite" className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
            <GitBranch className="size-3.5 text-primary" aria-hidden="true" />
            Branch {activeIndex + 1} of {children.length}
          </span>
          <Button
            type="button" variant="outline" size="icon" className="rounded-full"
            aria-label="Next branch" aria-disabled={!next}
            onClick={() => next && callbacks.onSelect(next)}
          >
            <ChevronRight />
          </Button>
        </div>
      )}

      {visible.map((id, index) => {
        const node = nodes[id]
        const showFull = expanded || id === children[activeIndex]
        const columns = subtreeCols.get(id) ?? 1
        const linearContinuation = columns === 1
        const hasInnerContinuation = linearContinuation && node.children.length > 0
        const childRow = showFull && node.children.length > 0 && (
          <BranchRow
            {...messageProps}
            parentId={id}
            selectedChildren={selectedChildren}
            subtreeCols={subtreeCols}
            expanded={expanded}
            continuation
            insideBranchCard={inBranchCard && linearContinuation}
          />
        )
        return (
          <div
            key={id}
            className={cn(
              expanded ? 'tree-column flex flex-col gap-2' : showFull ? 'contents' : 'branch-focus-preview',
              !showFull && (id === previous ? 'branch-focus-previous' : 'branch-focus-next')
            )}
            style={expanded ? { '--extra-cols': columns - 1 } as CSSProperties : undefined}
          >
            {showFull ? (
              <>
                <div className={cn(
                  !expanded && 'branch-focus-message min-w-0',
                  stacked && 'branch-focus-front rounded-2xl border border-border bg-background'
                )}>
                  <MessageNode
                    {...messageProps}
                    nodeId={id}
                    selectOnClick={expanded}
                    dockComposer={inBranchCard && !hasInnerContinuation}
                    siblingIndex={index}
                    siblingCount={expanded ? children.length : 1}
                  />
                  {linearContinuation && childRow}
                </div>
                {!linearContinuation && childRow}
              </>
            ) : (
              <BranchPreview
                node={node}
                nodes={nodes}
                store={store}
                label={node.model ? labels[node.model] || node.model : node.role === 'user' ? 'You' : 'Assistant'}
                index={activeIndex + (id === previous ? 0 : 2)}
                direction={id === previous ? 'previous' : 'next'}
                onOpen={openPreview}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

function previewText(content: string): string {
  return content.slice(0, 1600)
    .replace(/^\s{0,3}(?:#{1,6}|>)\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*|```[^\n]*/g, '')
    .trim()
}

function BranchPreview({ node, nodes, store, label, index, direction, onOpen }: {
  node: NodeMeta
  nodes: Record<string, NodeMeta>
  store: ConversationStore
  label: string
  index: number
  direction: 'previous' | 'next'
  onOpen: (id: string) => void
}) {
  const content = useNodeContent(store, node.id)
  const excerpt = useMemo(() => previewText(content), [content])
  const visibleReplies = node.children.slice(0, 2)
  const additionalReplies = node.children.length - visibleReplies.length
  const Arrow = direction === 'previous' ? ChevronLeft : ChevronRight

  return (
    <div className="branch-preview-card rounded-xl border border-border bg-card">
      <button
        type="button"
        aria-label={`Open branch ${index}, ${label}`}
        className="branch-preview-trigger flex w-full cursor-pointer flex-col gap-2 rounded-xl text-left hover:bg-accent/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        onClick={() => onOpen(node.id)}
      >
        <span className="branch-preview-heading flex w-full items-center gap-2 text-xs font-medium text-muted-foreground">
          <span className="branch-preview-label">Branch {index}</span>
          <Arrow className="size-4 shrink-0" aria-hidden="true" />
        </span>
        <span className="branch-preview-text line-clamp-5 whitespace-pre-line text-[13px] leading-relaxed wrap-anywhere">
          {excerpt || (node.status === 'streaming' ? 'Generating…' : node.error || 'Empty message')}
        </span>
        <span className="branch-preview-label w-full truncate text-xs text-muted-foreground">{label}</span>
      </button>

      {visibleReplies.length > 0 && (
        <div className="branch-preview-replies flex-col gap-1 px-3 pb-2">
          <Separator />
          <span className="pt-1.5 text-xs text-muted-foreground">
            {node.children.length} {node.children.length === 1 ? 'reply' : 'replies'}
          </span>
          <ul className="flex min-w-0 flex-col">
            {visibleReplies.map(id => (
              <ReplyPreview key={id} node={nodes[id]} store={store} onOpen={onOpen} />
            ))}
          </ul>
          {additionalReplies > 0 && (
            <button
              type="button"
              className="min-h-8 cursor-pointer self-start rounded text-left text-xs text-muted-foreground hover:text-foreground focus-visible:outline-ring"
              onClick={() => onOpen(node.id)}
            >
              Open branch for {additionalReplies} more
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function ReplyPreview({ node, store, onOpen }: {
  node: NodeMeta
  store: ConversationStore
  onOpen: (id: string) => void
}) {
  const content = useNodeContent(store, node.id)
  const excerpt = useMemo(() => previewText(content), [content])
  return (
    <li className="min-w-0">
      <button
        type="button"
        className="flex min-h-8 w-full cursor-pointer items-center gap-1.5 rounded-md px-1 text-left text-xs hover:bg-accent/50 focus-visible:outline-ring"
        onClick={() => onOpen(node.id)}
      >
        <GitBranch className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="line-clamp-2 wrap-anywhere">
          {excerpt || (node.status === 'streaming' ? 'Generating…' : 'Open reply')}
        </span>
      </button>
    </li>
  )
}
