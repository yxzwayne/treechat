import React from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'

const MARKDOWN_COMPONENTS: Components = {
  a: ({ node: _node, href, children, ...props }) => (
    <a href={href} target="_blank" rel="noreferrer noopener" {...props}>
      {children}
    </a>
  ),
}

const MarkdownBody = React.memo(function MarkdownBody({ content }: { content: string }) {
  return <ReactMarkdown components={MARKDOWN_COMPONENTS}>{content}</ReactMarkdown>
})

export default MarkdownBody
