import { Fragment, type ReactNode } from "react";
import { Copy } from "lucide-react";
import { copyText } from "@/lib/copy";

/** Small, safe markdown renderer for AI answers: code blocks, headings, lists, bold, italic, inline code, links. No HTML is ever injected. */

function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const k = `${keyBase}-${i++}`;
    if (tok.startsWith("`")) out.push(<code key={k} className="rounded bg-foreground/10 px-1 py-0.5 text-[0.9em] font-mono">{tok.slice(1, -1)}</code>);
    else if (tok.startsWith("**")) out.push(<strong key={k}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith("*")) out.push(<em key={k}>{tok.slice(1, -1)}</em>);
    else {
      const mm = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(tok);
      if (mm) out.push(<a key={k} href={mm[2]} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2 break-all">{mm[1]}</a>);
      else out.push(tok);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function CodeBlock({ code, lang }: { code: string; lang: string }) {
  return (
    <div className="my-2 overflow-hidden rounded-xl border border-border bg-foreground/5">
      <div className="flex items-center justify-between px-3 py-1.5 text-[11px] text-muted-foreground border-b border-border">
        <span className="font-mono">{lang || "code"}</span>
        <button onClick={() => void copyText(code)} className="inline-flex items-center gap-1 press" aria-label="Copy code">
          <Copy size={13} aria-hidden /> Copy
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-[13px] leading-snug font-mono"><code>{code}</code></pre>
    </div>
  );
}

function blocks(text: string, keyBase: string): ReactNode[] {
  const lines = text.split("\n");
  const out: ReactNode[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flushPara = () => {
    if (!para.length) return;
    const k = `${keyBase}-p${out.length}`;
    out.push(<p key={k} className="my-1.5 whitespace-pre-wrap">{inline(para.join("\n"), k)}</p>);
    para = [];
  };
  const flushList = () => {
    if (!list) return;
    const k = `${keyBase}-l${out.length}`;
    const Tag = list.ordered ? "ol" : "ul";
    out.push(
      <Tag key={k} className={`my-1.5 pl-5 ${list.ordered ? "list-decimal" : "list-disc"} space-y-0.5`}>
        {list.items.map((it, i) => <li key={i}>{inline(it, `${k}-${i}`)}</li>)}
      </Tag>,
    );
    list = null;
  };
  for (const line of lines) {
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    const ul = /^\s*[-*•]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (h) {
      flushPara(); flushList();
      const k = `${keyBase}-h${out.length}`;
      out.push(<div key={k} className="mt-2 mb-1 font-bold text-[1.05em]">{inline(h[2], k)}</div>);
    } else if (ul || ol) {
      flushPara();
      const ordered = !!ol;
      if (list && list.ordered !== ordered) flushList();
      if (!list) list = { ordered, items: [] };
      list.items.push((ul ?? ol)![1]);
    } else if (line.trim() === "") {
      flushPara(); flushList();
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara(); flushList();
  return out;
}

export function Markdown({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  const re = /```([\w+-]*)\n([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(<Fragment key={`t${i}`}>{blocks(text.slice(last, m.index), `t${i}`)}</Fragment>);
    parts.push(<CodeBlock key={`c${i}`} code={m[2].replace(/\n$/, "")} lang={m[1]} />);
    last = m.index + m[0].length;
    i++;
  }
  // a code block that is still being typed (no closing fence yet) is shown as plain text
  if (last < text.length) parts.push(<Fragment key={`t${i}`}>{blocks(text.slice(last), `t${i}`)}</Fragment>);
  return <div className="text-[15px] leading-relaxed break-words">{parts}</div>;
}
