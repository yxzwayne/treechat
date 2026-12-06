export const defaultEnabledModels = [
  'google/gemini-3-flash-preview',
  'openai/gpt-5.2-chat',
  'anthropic/claude-sonnet-4.5',
] as const

export const defaultModelId = 'openai/gpt-5.2-chat'

export const fallbackModelLabels: Record<string, string> = {
  'google/gemini-3-flash-preview': 'Gemini 3 Flash Preview',
  'openai/gpt-5.2-chat': 'GPT-5.2 Chat',
  'anthropic/claude-sonnet-4.5': 'Claude 4.5 Sonnet',
}
