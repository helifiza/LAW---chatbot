"use client";

import { Fragment, type ReactNode } from "react";
import type { QuestionSource } from "./api";
import styles from "./LegalMarkdown.module.css";

export type CitationTarget = {
  fileName: string;
  pageNumber: number;
  pageEndNumber: number;
  dieu: string | null;
};

function normalizeFileKey(name: string): string {
  return name
    .normalize("NFC")
    .toLowerCase()
    .trim()
    .replace(/\.(pdf|docx?|txt)$/i, "")
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeDieuNumber(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = value.match(/(\d+)\s*([A-Za-z]?)/);
  if (!match) return null;
  const num = match[1].replace(/^0+/, "") || "0";
  return `${num}${match[2].toLowerCase()}`;
}

function tokenOverlapScore(a: string, b: string): number {
  const na = normalizeFileKey(a);
  const nb = normalizeFileKey(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.88;
  const setA = new Set(na.split(" "));
  const setB = new Set(nb.split(" "));
  let common = 0;
  setA.forEach((token) => {
    if (setB.has(token)) common += 1;
  });
  return common / Math.max(1, Math.min(setA.size, setB.size));
}

function matchCitationToSourceIndex(
  citedFile: string,
  locatorRaw: string,
  sources: QuestionSource[],
): number {
  if (!sources.length) return -1;

  const pageMatch = locatorRaw.match(
    /(?:trang|tr\.?)\s*(\d+)(?:\s*[-–]\s*(\d+))?/i,
  );
  const dieuMatch = locatorRaw.match(
    /(?:[Đđ]i[eề]u|[Dd]ieu)\s*(\d+[A-Za-z]?)/,
  );

  const p1 = pageMatch ? Number(pageMatch[1]) : null;
  const p2 = pageMatch ? Number(pageMatch[2] || pageMatch[1]) : null;
  const citedDieu = dieuMatch ? normalizeDieuNumber(dieuMatch[1]) : null;

  let bestIndex = -1;
  let bestScore = 0;

  sources.forEach((src, index) => {
    const nameScore = tokenOverlapScore(citedFile, src.file_name);
    if (nameScore < 0.55) return;

    let locationOk = false;
    if (citedDieu !== null) {
      locationOk = normalizeDieuNumber(src.dieu) === citedDieu;
    } else if (p1 !== null && p2 !== null) {
      locationOk = !(p2 < src.page_number || p1 > src.page_end_number);
    }

    const effective = locationOk ? nameScore + 0.25 : nameScore * 0.6;
    if (effective > bestScore) {
      bestScore = effective;
      bestIndex = index;
    }
  });

  return bestScore >= 0.65 ? bestIndex : -1;
}

function shortenFileName(value: string, maxLen = 28): string {
  const clean = value.trim().replace(/\.pdf$/i, "");
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

const CITATION_REGEX =
  /\[([^\[\],]+),\s*((?:trang|tr\.?)\s*\d+(?:\s*[-–]\s*\d+)?|(?:[Đđ]i[eề]u|[Dd]ieu)\s*\d+[A-Za-z]?)\]/g;

function renderFormattedText(text: string, keyPrefix: string): ReactNode[] {
  // Handle `code`, **bold**, and *italic*
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*)/g;
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${match.index}`;
    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code key={key} className={styles.inlineCode}>
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    } else {
      nodes.push(token);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function renderInline(
  text: string,
  sources: QuestionSource[],
  onSelectSource?: (index: number) => void,
  keyPrefix = "in",
): ReactNode[] {
  const output: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  CITATION_REGEX.lastIndex = 0;

  while ((match = CITATION_REGEX.exec(text)) !== null) {
    if (match.index > cursor) {
      output.push(
        ...renderFormattedText(
          text.slice(cursor, match.index),
          `${keyPrefix}-t${cursor}`,
        ),
      );
    }

    const rawCitation = match[0];
    const filePart = match[1].trim();
    const locatorPart = match[2].trim();
    const matchedIdx = matchCitationToSourceIndex(
      filePart,
      locatorPart,
      sources,
    );
    const shortLabel = `${shortenFileName(filePart)}, ${locatorPart}`;
    const key = `${keyPrefix}-c${match.index}`;

    if (matchedIdx >= 0 && onSelectSource) {
      output.push(
        <button
          key={key}
          type="button"
          className={styles.citationPill}
          onClick={() => onSelectSource(matchedIdx)}
          title={`Mở nguồn tham khảo #${matchedIdx + 1}: ${rawCitation.slice(1, -1)}`}
        >
          <span className={styles.citationIndex}>{matchedIdx + 1}</span>
          <span>{shortLabel}</span>
        </button>,
      );
    } else {
      output.push(
        <span
          key={key}
          className={styles.citationStatic}
          title={rawCitation.slice(1, -1)}
        >
          {shortLabel}
        </span>,
      );
    }

    cursor = match.index + rawCitation.length;
  }

  if (cursor < text.length) {
    output.push(
      ...renderFormattedText(text.slice(cursor), `${keyPrefix}-end`),
    );
  }

  return output;
}

function isTableRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.length > 2;
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|[\s:\-|]+\|$/.test(trimmed) && trimmed.includes("-");
}

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

export function LegalMarkdown({
  content,
  sources = [],
  onSelectSource,
}: {
  content: string;
  sources?: QuestionSource[];
  onSelectSource?: (index: number) => void;
}) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <pre key={`code-${i}`} className={styles.codeBlock}>
          <code>{codeLines.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    // Horizontal divider
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className={styles.divider} />);
      i += 1;
      continue;
    }

    // Heading
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2];
      const children = renderInline(
        headingText,
        sources,
        onSelectSource,
        `h-${i}`,
      );
      if (level === 1) {
        blocks.push(
          <h2 key={`h1-${i}`} className={styles.h1}>
            {children}
          </h2>,
        );
      } else if (level === 2) {
        blocks.push(
          <h3 key={`h2-${i}`} className={styles.h2}>
            {children}
          </h3>,
        );
      } else if (level === 3) {
        blocks.push(
          <h4 key={`h3-${i}`} className={styles.h3}>
            {children}
          </h4>,
        );
      } else {
        blocks.push(
          <h5 key={`h4-${i}`} className={styles.h4}>
            {children}
          </h5>,
        );
      }
      i += 1;
      continue;
    }

    // Markdown Table
    if (
      isTableRow(trimmed) &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableCells(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i])) {
        rows.push(splitTableCells(lines[i]));
        i += 1;
      }
      blocks.push(
        <div key={`tbl-${i}`} className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                {headers.map((header, hIdx) => (
                  <th key={hIdx}>
                    {renderInline(
                      header,
                      sources,
                      onSelectSource,
                      `th-${i}-${hIdx}`,
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {headers.map((_, cIdx) => (
                    <td key={cIdx}>
                      {renderInline(
                        row[cIdx] ?? "",
                        sources,
                        onSelectSource,
                        `td-${i}-${rIdx}-${cIdx}`,
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push(
        <blockquote key={`bq-${i}`} className={styles.blockquote}>
          {quoteLines.map((qLine, qIdx) => (
            <Fragment key={qIdx}>
              {qIdx > 0 && <br />}
              {renderInline(
                qLine,
                sources,
                onSelectSource,
                `bq-${i}-${qIdx}`,
              )}
            </Fragment>
          ))}
        </blockquote>,
      );
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const current = lines[i].trim();
        if (/^[-*•]\s+/.test(current)) {
          items.push(current.replace(/^[-*•]\s+/, ""));
          i += 1;
        } else if (
          current &&
          items.length > 0 &&
          /^\s{2,}/.test(lines[i]) &&
          !/^\d+[.)]\s+/.test(current)
        ) {
          items[items.length - 1] += ` ${current}`;
          i += 1;
        } else {
          break;
        }
      }
      blocks.push(
        <ul key={`ul-${i}`} className={styles.list}>
          {items.map((item, idx) => (
            <li key={idx}>
              {renderInline(item, sources, onSelectSource, `ul-${i}-${idx}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const current = lines[i].trim();
        if (/^\d+[.)]\s+/.test(current)) {
          items.push(current.replace(/^\d+[.)]\s+/, ""));
          i += 1;
        } else if (
          current &&
          items.length > 0 &&
          /^\s{2,}/.test(lines[i]) &&
          !/^[-*•]\s+/.test(current)
        ) {
          items[items.length - 1] += ` ${current}`;
          i += 1;
        } else {
          break;
        }
      }
      blocks.push(
        <ol key={`ol-${i}`} className={styles.list}>
          {items.map((item, idx) => (
            <li key={idx}>
              {renderInline(item, sources, onSelectSource, `ol-${i}-${idx}`)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Normal paragraph (consume consecutive plain lines)
    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        !next ||
        next.startsWith("```") ||
        next.startsWith(">") ||
        /^(#{1,4})\s+/.test(next) ||
        /^[-*•]\s+/.test(next) ||
        /^\d+[.)]\s+/.test(next) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(next) ||
        (isTableRow(next) &&
          i + 1 < lines.length &&
          isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(next);
      i += 1;
    }

    blocks.push(
      <p key={`p-${i}`}>
        {paraLines.map((pLine, pIdx) => (
          <Fragment key={pIdx}>
            {pIdx > 0 && <br />}
            {renderInline(pLine, sources, onSelectSource, `p-${i}-${pIdx}`)}
          </Fragment>
        ))}
      </p>,
    );
  }

  return <div className={styles.markdown}>{blocks}</div>;
}
