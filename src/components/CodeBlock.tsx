import { useEffect, useRef } from 'react';
import Prism from 'prismjs';
import 'prismjs/components/prism-clike';
import 'prismjs/components/prism-javascript';
import 'prismjs/components/prism-python';
import 'prismjs/components/prism-c';
import 'prismjs/components/prism-cpp';
import 'prismjs/components/prism-markup';
import 'prismjs/components/prism-css';
import { PRISM_SAFE_LIMIT } from '../config/constants';
import type { SnippetLanguage } from '../types/snippet';

interface CodeBlockProps {
  code: string;
  language: SnippetLanguage;
}

const PRISM_LANG_MAP: Record<SnippetLanguage, string> = {
  javascript: 'javascript',
  python: 'python',
  cpp: 'cpp',
  html: 'markup',
  css: 'css',
};

export function CodeBlock({ code, language }: CodeBlockProps) {
  const codeRef = useRef<HTMLElement | null>(null);
  const prismLang = PRISM_LANG_MAP[language] ?? 'javascript';
  const isOversized = code.length > PRISM_SAFE_LIMIT;

  useEffect(() => {
    const el = codeRef.current;
    if (!el || isOversized) return;

    // Reset plain text before re-highlighting to prevent double token wrapping
    el.textContent = code;
    try {
      Prism.highlightElement(el);
    } catch {
      el.textContent = code;
    }
  }, [code, prismLang, isOversized]);

  return (
    <div className="bg-[#0B1120] border-t border-slate-800/80">
      {isOversized ? (
        <div className="px-4 py-2 text-xs text-amber-400 border-b border-slate-800/80">
          Pewarnaan sintaks dinonaktifkan otomatis untuk kode di atas 200.000 karakter agar browser tetap responsif.
        </div>
      ) : null}
      <pre className="dev-scroll m-0 max-h-[420px] overflow-auto px-4 py-4 text-[13px] leading-relaxed font-mono text-slate-200">
        <code ref={codeRef} className={isOversized ? '' : `language-${prismLang}`}>
          {code}
        </code>
      </pre>
    </div>
  );
}
