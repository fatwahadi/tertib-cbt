import React from 'react';
import katex from 'katex';

export default function MathText({ text, className = '' }) {
  if (text === null || text === undefined || text === '') return null;
  const content = String(text);

  // Pisahkan teks biasa dengan blok $$...$$ atau $...$
  const parts = content.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g);

  return (
    <span className={`whitespace-pre-line ${className}`}>
      {parts.map((part, idx) => {
        if (part.startsWith('$$') && part.endsWith('$$') && part.length > 4) {
          const expr = part.slice(2, -2).trim();
          try {
            const html = katex.renderToString(expr, {
              displayMode: true,
              throwOnError: false,
            });
            return (
              <span
                key={idx}
                className="block my-1.5 overflow-x-auto"
                dangerouslySetInnerHTML={{ __html: html }}
              />
            );
          } catch (e) {
            return <span key={idx}>{part}</span>;
          }
        }

        if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
          const expr = part.slice(1, -1).trim();
          try {
            const html = katex.renderToString(expr, {
              displayMode: false,
              throwOnError: false,
            });
            return (
              <span
                key={idx}
                className="inline-block align-middle max-w-full overflow-x-auto"
                dangerouslySetInnerHTML={{ __html: html }}
              />
            );
          } catch (e) {
            return <span key={idx}>{part}</span>;
          }
        }

        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </span>
  );
}
