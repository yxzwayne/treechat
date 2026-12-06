import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertCircle, Info, Monitor, Moon, RefreshCw, Square, Sun } from 'lucide-react'

import MarkdownBody from '@/components/MarkdownBody'
import ModelSelectList from '@/components/ModelSelectList'
import PageHeader from '@/components/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useApp } from '@/store/app-context'

const SWATCHES = [
  { name: 'Background', cls: 'bg-background text-foreground shadow-xs' },
  { name: 'Card', cls: 'bg-card text-card-foreground' },
  { name: 'Secondary', cls: 'bg-secondary text-secondary-foreground' },
  { name: 'Primary (Blue)', cls: 'bg-primary text-primary-foreground' },
  { name: 'Accent Surface', cls: 'bg-accent text-accent-foreground' },
  { name: 'Destructive', cls: 'bg-destructive text-destructive-foreground' },
]

const SAMPLE_MODELS = ['openai/gpt-5.2-chat', 'anthropic/claude-sonnet-4.5', 'google/gemini-3-flash-preview']
const SAMPLE_LABELS: Record<string, string> = {
  'openai/gpt-5.2-chat': 'GPT-5.2 Chat',
  'anthropic/claude-sonnet-4.5': 'Claude 4.5 Sonnet',
  'google/gemini-3-flash-preview': 'Gemini 3 Flash Preview',
}

export default function DesignSystemView() {
  const navigate = useNavigate()
  const { theme, setTheme, showToast } = useApp()
  const [selectedModel, setSelectedModel] = useState(SAMPLE_MODELS[0])
  const [provider, setProvider] = useState('openai')

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto flex max-w-5xl flex-col gap-8 px-6 pb-16">
        <PageHeader
          title="Design System"
          description="shadcn/ui · Neutral + Blue · Figtree 15px"
          backLabel="Back to settings"
          onBack={() => navigate('/settings')}
          actions={
            <div className="flex items-center gap-1 rounded-xl bg-card p-1">
              <Button
                type="button"
                variant={theme === 'light' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setTheme('light')}
              >
                <Sun className="size-3.5" />
                Light
              </Button>
              <Button
                type="button"
                variant={theme === 'dark' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setTheme('dark')}
              >
                <Moon className="size-3.5" />
                Dark
              </Button>
              <Button
                type="button"
                variant={theme === 'auto' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setTheme('auto')}
              >
                <Monitor className="size-3.5" />
                Auto
              </Button>
            </div>
          }
        />

        <main className="flex flex-col gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Semantic Tokens</CardTitle>
            <CardDescription>
              Neutral grayscale surfaces paired with a blue primary accent. Every component reads from
              CSS custom properties in <code>client/src/index.css</code>.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {SWATCHES.map((s) => (
              <div key={s.name} className={`rounded-lg px-4 py-5 text-sm font-medium ${s.cls}`}>
                {s.name}
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Typography</CardTitle>
            <CardDescription>
              Figtree at <code>15px</code> body with <code>letter-spacing: 0.01em</code> and a{' '}
              <code>12px</code> floor, paired with JetBrains Mono for code.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="text-2xl font-semibold">Heading 1 — Branching conversations at full width</div>
            <div className="text-lg font-medium">Heading 2 — Compare sibling responses side by side</div>
            <p className="max-w-2xl text-[15px] leading-relaxed text-foreground/90">
              Body copy renders in Figtree at 15px with comfortable line height for scanning
              multi-model replies without visual fatigue.
            </p>
            <div className="text-xs text-muted-foreground">
              12px minimum caption · timestamps · model metadata
            </div>
            <pre className="rounded-lg bg-background p-3 font-mono text-xs">
              {'{"type":"delete","targetId":"node-123","ts":1760000010000}'}
            </pre>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Buttons & Badges</CardTitle>
            <CardDescription>Unified interactive variants and status indicators.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button">Primary</Button>
              <Button type="button" variant="secondary">Secondary</Button>
              <Button type="button" variant="outline">Outline</Button>
              <Button type="button" variant="ghost">Ghost</Button>
              <Button type="button" variant="destructive">Destructive</Button>
              <Button type="button" variant="link">Link</Button>
              <Button type="button" disabled>Disabled</Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => showToast('Sample toast notification')}
              >
                Trigger Toast
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <Badge>Default</Badge>
              <Badge variant="secondary">Secondary</Badge>
              <Badge variant="accent">Stopped</Badge>
              <Badge variant="muted">GPT-5.2 Chat</Badge>
              <Badge variant="outline">Outline</Badge>
              <Badge variant="destructive">Error</Badge>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Hover, Active & Motion System</CardTitle>
            <CardDescription>
              Pointer-gated hover colors (<code>120ms ease</code>), tactile press feedback (
              <code>scale(0.97)</code> at <code>140ms cubic-bezier(0.23, 1, 0.32, 1)</code>),
              origin-aware popovers (<code>160ms</code> enter / <code>130ms</code> exit), instant-skip
              tooltips, and <code>prefers-reduced-motion</code> support.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg bg-background p-3">
                <div className="font-medium text-foreground">Hover</div>
                <div className="mt-1 font-mono text-muted-foreground">120ms ease · fine pointer</div>
              </div>
              <div className="rounded-lg bg-background p-3">
                <div className="font-medium text-foreground">Active press</div>
                <div className="mt-1 font-mono text-muted-foreground">scale(0.97) · 140ms ease-out</div>
              </div>
              <div className="rounded-lg bg-background p-3">
                <div className="font-medium text-foreground">Popovers & menus</div>
                <div className="mt-1 font-mono text-muted-foreground">0.96→1 · 160ms / 130ms</div>
              </div>
              <div className="rounded-lg bg-background p-3">
                <div className="font-medium text-foreground">Dialogs</div>
                <div className="mt-1 font-mono text-muted-foreground">center · 200ms / 130ms</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">Hover across to test instant-skip tooltips:</span>
              {(['Retry branch', 'Edit message', 'Branch reply', 'Delete subtree'] as const).map(
                (label) => (
                  <Tooltip key={label}>
                    <TooltipTrigger asChild>
                      <Button type="button" variant="outline" size="sm">
                        {label}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{label}</TooltipContent>
                  </Tooltip>
                )
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Inputs, Menus & Overlays</CardTitle>
            <CardDescription>Radix-backed form controls, popovers, dropdowns, and dialogs.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input placeholder="Search models or rename chat…" />
              <Select value={provider} onValueChange={setProvider}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose provider" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="openai">OpenAI</SelectItem>
                    <SelectItem value="anthropic">Anthropic</SelectItem>
                    <SelectItem value="google">Google</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <Textarea placeholder="Draft a branching reply…" rows={3} />
            <div className="flex flex-wrap items-center gap-2">
              <ModelSelectList
                models={SAMPLE_MODELS}
                value={selectedModel}
                labels={SAMPLE_LABELS}
                onSelect={setSelectedModel}
              />

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline" size="sm">
                    <RefreshCw className="size-3.5" />
                    Retry menu
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuGroup>
                    <DropdownMenuItem>Retry</DropdownMenuItem>
                    <DropdownMenuItem>Retry all enabled models (3)</DropdownMenuItem>
                  </DropdownMenuGroup>
                  <DropdownMenuGroup className="mt-1">
                    <DropdownMenuItem>Retry with model…</DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>

              <Popover>
                <PopoverTrigger asChild>
                  <Button type="button" variant="outline" size="sm">Popover</Button>
                </PopoverTrigger>
                <PopoverContent className="text-sm">
                  Anchored popover content with automatic collision handling and Escape dismissal.
                </PopoverContent>
              </Popover>

              <Dialog>
                <DialogTrigger asChild>
                  <Button type="button" variant="outline" size="sm">Open Dialog</Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Settings Dialog</DialogTitle>
                    <DialogDescription>Standard modal container built on Radix Dialog.</DialogDescription>
                  </DialogHeader>
                  <p className="text-sm text-muted-foreground">
                    Focus trapping, backdrop click, and Escape key handling work out of the box.
                  </p>
                  <DialogFooter>
                    <Button type="button" size="sm">Save</Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="destructive" size="sm">Delete Confirm</Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete this branch?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Appends a non-destructive tombstone entry hiding this node and its children.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction>Delete</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Alerts, Skeletons & Message States</CardTitle>
            <CardDescription>
              Feedback callouts, loading placeholders, and TreeChat conversation states.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Alert variant="info">
              <Info />
              <AlertTitle>Empty conversation</AlertTitle>
              <AlertDescription>
                Send a message to create the root branch, or compare multiple models side by side.
              </AlertDescription>
            </Alert>

            <Alert variant="destructive">
              <AlertCircle />
              <AlertTitle>Upstream model error</AlertTitle>
              <AlertDescription>
                Simulated upstream provider failure (429 rate limited). Retry or pick another model.
              </AlertDescription>
            </Alert>

            <div className="flex flex-col gap-2">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-16 w-full rounded-xl" />
            </div>

            <div className="rounded-xl bg-background p-4">
              <div className="text-[15px]">Compare append-only JSONL sessions with SQLite WAL.</div>
              <div className="mt-2 text-xs text-muted-foreground">You</div>
            </div>

            <div className="rounded-xl bg-background/70 p-4">
              <div className="tc-markdown">
                <MarkdownBody
                  content={`### Append-only JSONL\n\nSingle-file sessions give crash-safe writes and simple diffing.\n\n> Tombstone entries keep deletes non-destructive.`}
                />
              </div>
              <div className="mt-3 flex items-center gap-2">
                <Badge variant="muted">GPT-5.2 Chat</Badge>
                <Badge variant="accent">Stopped</Badge>
                <Button type="button" variant="secondary" size="sm" className="ml-auto h-7 text-xs">
                  <Square className="size-3 fill-current" />
                  Stop
                </Button>
              </div>
            </div>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Model</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead className="text-right">Context</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <TableCell className="font-mono text-xs">openai/gpt-5.2-chat</TableCell>
                  <TableCell><Badge variant="muted">openai</Badge></TableCell>
                  <TableCell className="text-right tabular-nums">256,000</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="font-mono text-xs">anthropic/claude-sonnet-4.5</TableCell>
                  <TableCell><Badge variant="muted">anthropic</Badge></TableCell>
                  <TableCell className="text-right tabular-nums">200,000</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        </main>
      </div>
    </div>
  )
}
