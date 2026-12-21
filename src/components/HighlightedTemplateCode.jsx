import { useMemo, useRef, useState } from "react";
import Prism from "prismjs/components/prism-core";
import "prismjs/components/prism-markup";
import "prismjs/components/prism-clike";
import "prismjs/components/prism-c";
import "prismjs/components/prism-cpp";
import "prismjs/components/prism-csharp";
import "prismjs/components/prism-java";
import "prismjs/components/prism-javascript";
import "prismjs/components/prism-typescript";
import "prismjs/components/prism-jsx";
import "prismjs/components/prism-tsx";
import "prismjs/components/prism-python";
import "prismjs/components/prism-go";
import "prismjs/components/prism-rust";
import "prismjs/components/prism-kotlin";
import "prismjs/components/prism-json";

const LANGUAGE_ALIASES = {
  javascriptreact: "jsx",
  typescriptreact: "tsx",
};

function renderTokens(tokens) {
  return tokens.map((token, index) => {
    if (typeof token === "string") return token;
    const content = Array.isArray(token.content) ? renderTokens(token.content) : token.content;
    return <span key={index} className={`token ${token.type}`}>{content}</span>;
  });
}

export default function HighlightedTemplateCode({
  body,
  languageIds = [],
  editable = false,
  onChange,
  rows = 12,
  label = "模板代码",
}) {
  const highlightRef = useRef(null);
  const [editing, setEditing] = useState(false);
  const language = languageIds
    .map((id) => LANGUAGE_ALIASES[id] || id)
    .find((id) => Object.hasOwn(Prism.languages, id) && typeof Prism.languages[id] === "object");
  const code = useMemo(
    () => editing || !language ? body : renderTokens(Prism.tokenize(body, Prism.languages[language])),
    [body, editing, language],
  );

  function syncScroll(input) {
    if (!highlightRef.current) return;
    highlightRef.current.style.transform = `translate(${-input.scrollLeft}px, ${-input.scrollTop}px)`;
  }

  if (editable) {
    return (
      <div className="template-manager__code-editor template-manager__code-editor--highlighted">
        <pre className="template-manager__code-highlight" aria-hidden="true" data-i18n-preserve>
          <code className="template-code" ref={highlightRef}>{code}</code>
        </pre>
        <textarea
          className="template-manager__code-input"
          value={body}
          onChange={(event) => onChange?.(event.target.value)}
          onFocus={() => setEditing(true)}
          onBlur={(event) => {
            syncScroll(event.currentTarget);
            setEditing(false);
          }}
          onScroll={(event) => syncScroll(event.currentTarget)}
          rows={rows}
          wrap="off"
          maxLength={100000}
          required
          spellCheck="false"
          aria-label={label}
          data-i18n-preserve
        />
      </div>
    );
  }

  return (
    <div className="template-code-preview" tabIndex={0} role="region" aria-label="模板代码预览">
      <div className="template-code-preview__content" data-i18n-preserve>
        <div className="template-code-preview__gutter" aria-hidden="true">
          {body.split("\n").map((_line, index) => <span key={index}>{index + 1}</span>)}
        </div>
        <pre><code className="template-code">{code}</code></pre>
      </div>
    </div>
  );
}
