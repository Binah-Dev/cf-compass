import { ChevronRight, CodeXml } from "lucide-react";
import { lazy, Suspense, useState } from "react";

const HighlightedTemplateCode = lazy(() => import("./HighlightedTemplateCode"));

export default function TemplateCodePreview({ body, languageIds = [] }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <details
      className="vscode-template-card__code"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>
        <CodeXml size={15} aria-hidden="true" />
        <span>查看代码</span>
        <ChevronRight className="template-code-preview__chevron" size={15} aria-hidden="true" />
      </summary>
      {expanded ? (
        <Suspense fallback={<div className="template-code-preview__loading" role="status">正在加载代码预览…</div>}>
          <HighlightedTemplateCode body={body} languageIds={languageIds} />
        </Suspense>
      ) : null}
    </details>
  );
}
