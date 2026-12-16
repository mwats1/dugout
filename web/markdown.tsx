import { memo, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Check, Copy } from 'lucide-react'
import { IconButton } from './ui.tsx'

function CopyCode({ text }: { text: string }) {
  const [copied, set] = useState(false)
  return (
    <IconButton
      className="copy"
      label="Copy code"
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        set(true)
        setTimeout(() => set(false), 1700)
      }}
    >
      {copied ? <Check /> : <Copy />}
    </IconButton>
  )
}

export const MessageBody = memo(function MessageBody({ text }: { text: string }) {
  return (
    <div className="md">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          img: ({ alt }) => <span>[{alt || 'image'}]</span>,
          a: ({ href, children }) =>
            /^https?:\/\//.test(href || '') ? (
              <a target="_blank" href={href} rel="noreferrer noopener">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
          pre: ({ node, children }) => {
            const code = node?.children[0]
            const value = code?.type === 'element' ? code.children[0] : null
            return (
              <div className="snippet">
                <pre>{children}</pre>
                {value?.type === 'text' && <CopyCode text={value.value} />}
              </div>
            )
          },
          table: ({ children }) => (
            <div className="scroll-table">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  )
})
