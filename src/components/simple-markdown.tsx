import { Fragment, type ReactNode } from "react";

/**
 * Renders the small subset of Markdown the Copilot is asked to use: **bold**, "- " bullets and pipe tables.
 * Everything is built as React elements from text, so model output can never inject HTML.
 */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>);
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
const isRule = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

export function SimpleMarkdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) { i++; continue; }
    // Table: a header row, a rule row, then body rows.
    if (line.trim().startsWith("|") && i + 1 < lines.length && isRule(lines[i + 1]!)) {
      const head = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i]!.trim().startsWith("|")) rows.push(cells(lines[i++]!));
      blocks.push(
        <div key={blocks.length} className="-mx-1 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead><tr>{head.map((h, n) => <th key={n} className="border-b border-line px-2 py-1.5 font-semibold">{inline(h)}</th>)}</tr></thead>
            <tbody>{rows.map((r, n) => <tr key={n} className="align-top">{r.map((c, m) => <td key={m} className="border-b border-line px-2 py-1.5">{inline(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*([-*•]|\d+\.)\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*•]|\d+\.)\s+/.test(lines[i]!)) items.push(lines[i++]!.replace(/^\s*([-*•]|\d+\.)\s+/, ""));
      blocks.push(<ul key={blocks.length} className="list-disc space-y-1 pl-5">{items.map((it, n) => <li key={n}>{inline(it)}</li>)}</ul>);
      continue;
    }
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
    blocks.push(<p key={blocks.length} className={heading ? "font-semibold" : undefined}>{inline(heading ? heading[1]! : line)}</p>);
    i++;
  }
  return <div className="space-y-2">{blocks}</div>;
}
