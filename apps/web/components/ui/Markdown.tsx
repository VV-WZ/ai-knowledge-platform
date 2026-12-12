import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

/**
 * 轻量 Markdown 渲染：只做模型回答里常见的块级/行内语法，
 * 全程输出 React 节点，不使用 dangerouslySetInnerHTML。
 */
export function Markdown({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fence = line.match(/^```([\w-]*)\s*$/);
    if (fence) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !/^```/.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1;
      blocks.push(
        <pre
          key={`code-${index}`}
          className="scroll-thin overflow-x-auto rounded-md border border-line bg-paper px-3 py-2.5 text-[12px] leading-6 text-ink"
        >
          <code className="font-mono">{code.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const content = inline(heading[2]);
      const size =
        level <= 1
          ? "text-[19px] leading-7"
          : level === 2
            ? "text-[17px] leading-7"
            : "text-[15px] leading-6";
      blocks.push(
        <p key={`h-${index}`} className={cn("mt-4 font-semibold text-ink first:mt-0", size)}>
          {content}
        </p>,
      );
      index += 1;
      continue;
    }

    if (/^\s*(---+|\*\*\*+)\s*$/.test(line)) {
      blocks.push(<hr key={`hr-${index}`} className="my-4 border-line" />);
      index += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index])) {
        quote.push(lines[index].replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push(
        <blockquote
          key={`q-${index}`}
          className="border-l-2 border-signal/50 bg-surface-subtle py-2 pl-3 pr-2 text-[13px] leading-6 text-muted"
        >
          {inline(quote.join("\n"))}
        </blockquote>,
      );
      continue;
    }

    const ordered = /^\s*\d+[.)]\s+/.test(line);
    const bulleted = /^\s*[-*+]\s+/.test(line);
    if (ordered || bulleted) {
      const items: string[] = [];
      while (index < lines.length) {
        const current = lines[index];
        if (ordered ? /^\s*\d+[.)]\s+/.test(current) : /^\s*[-*+]\s+/.test(current)) {
          items.push(current.replace(ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*+]\s+/, ""));
          index += 1;
        } else {
          break;
        }
      }
      const Tag = ordered ? "ol" : "ul";
      blocks.push(
        <Tag
          key={`list-${index}`}
          className={cn(
            "space-y-1.5 pl-5 text-[14px] leading-6 text-ink",
            ordered ? "list-decimal" : "list-disc",
          )}
        >
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{inline(item)}</li>
          ))}
        </Tag>,
      );
      continue;
    }

    const paragraph: string[] = [line];
    index += 1;
    while (
      index < lines.length &&
      lines[index].trim() &&
      !/^(#{1,4})\s+/.test(lines[index]) &&
      !/^\s*([-*+]|\d+[.)])\s+/.test(lines[index]) &&
      !/^>\s?/.test(lines[index]) &&
      !/^```/.test(lines[index])
    ) {
      paragraph.push(lines[index]);
      index += 1;
    }
    blocks.push(
      <p key={`p-${index}`} className="whitespace-pre-wrap text-[14px] leading-7 text-ink">
        {inline(paragraph.join("\n"))}
      </p>,
    );
  }

  return <div className={cn("space-y-3 break-words", className)}>{blocks}</div>;
}

function safeHref(raw: string): string | null {
  const value = raw.trim();
  if (/^(https?:\/\/|mailto:)/i.test(value)) return value;
  if (value.startsWith("/") || value.startsWith("#")) return value;
  return null;
}

function inline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern =
    /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\n]+\*)|(\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith("`")) {
      nodes.push(
        <code
          key={`c-${key++}`}
          className="rounded bg-paper px-1 py-0.5 font-mono text-[0.9em] text-ink"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**")) {
      nodes.push(
        <strong key={`b-${key++}`} className="font-semibold text-ink">
          {inline(token.slice(2, -2))}
        </strong>,
      );
    } else if (token.startsWith("*")) {
      nodes.push(<em key={`i-${key++}`}>{inline(token.slice(1, -1))}</em>);
    } else {
      const link = token.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      const href = link ? safeHref(link[2]) : null;
      if (link && href) {
        nodes.push(
          <a
            key={`a-${key++}`}
            href={href}
            target={href.startsWith("http") ? "_blank" : undefined}
            rel={href.startsWith("http") ? "noreferrer" : undefined}
            className="text-signal underline decoration-signal/30 underline-offset-2 hover:decoration-signal"
          >
            {link[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    }
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}
