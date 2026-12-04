import { memo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

const components: Components = {
  // Answers render inside someone else's page: always open links in a new tab.
  a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
};

/**
 * Renders model output as Markdown. Raw HTML in the output is not rendered
 * (react-markdown escapes it by default), so answers can't inject markup.
 */
export const Answer = memo(function Answer({ text }: { text: string }) {
  return (
    <div className="answer-md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
