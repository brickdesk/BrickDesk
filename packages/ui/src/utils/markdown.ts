export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'italic'; value: string }
  | { type: 'strike'; value: string }
  | { type: 'link'; label: string; url: string };

export interface MarkdownListItem {
  text: string;
  checked?: boolean;
}

export type MarkdownNode =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'code'; language: string; content: string }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'list'; ordered: boolean; items: MarkdownListItem[] }
  | { type: 'hr' }
  | { type: 'paragraph'; text: string };

const SAFE_URL_RE = /^(?:https?:\/\/|mailto:)/i;

function sanitizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  return SAFE_URL_RE.test(trimmed) ? trimmed : null;
}

/**
 * 纯 TypeScript 行内 Markdown 词法解析器（无 dangerouslySetInnerHTML）
 */
export function parseInlineTokens(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern =
    /(`[^`]+`|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*]+\*|\[([^\]]+)\]\(([^)]+)\))/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null = pattern.exec(text);

  while (match !== null) {
    if (match.index > lastIndex) {
      tokens.push({
        type: 'text',
        value: text.slice(lastIndex, match.index),
      });
    }

    const full = match[0];
    if (full.startsWith('`') && full.endsWith('`') && full.length >= 2) {
      tokens.push({ type: 'code', value: full.slice(1, -1) });
    } else if (full.startsWith('**') && full.endsWith('**') && full.length >= 4) {
      tokens.push({ type: 'bold', value: full.slice(2, -2) });
    } else if (full.startsWith('~~') && full.endsWith('~~') && full.length >= 4) {
      tokens.push({ type: 'strike', value: full.slice(2, -2) });
    } else if (full.startsWith('*') && full.endsWith('*') && full.length >= 2) {
      tokens.push({ type: 'italic', value: full.slice(1, -1) });
    } else if (full.startsWith('[')) {
      const label = match[2] ?? '';
      const safeUrl = sanitizeUrl(match[3] ?? '');
      if (safeUrl) {
        tokens.push({ type: 'link', label, url: safeUrl });
      } else {
        tokens.push({ type: 'text', value: full });
      }
    } else {
      tokens.push({ type: 'text', value: full });
    }

    lastIndex = match.index + full.length;
    match = pattern.exec(text);
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return tokens;
}

/**
 * 纯 TypeScript 块级 Markdown AST 解析器
 */
export function parseMarkdownBlocks(markdown: string): MarkdownNode[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const nodes: MarkdownNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // 围栏代码块
    const fenceMatch = /^```([\w+-]*)\s*$/.exec(trimmed);
    if (fenceMatch) {
      const language = (fenceMatch[1] ?? '').trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const codeLine = lines[i] ?? '';
        if (/^```\s*$/.test(codeLine.trim())) {
          i += 1;
          break;
        }
        codeLines.push(codeLine);
        i += 1;
      }
      nodes.push({
        type: 'code',
        language,
        content: codeLines.join('\n'),
      });
      continue;
    }

    // 分隔线
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      nodes.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // 标题
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = (headingMatch[1]?.length ?? 1) as 1 | 2 | 3;
      nodes.push({
        type: 'heading',
        level,
        text: (headingMatch[2] ?? '').trim(),
      });
      i += 1;
      continue;
    }

    // 引用块
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const cur = (lines[i] ?? '').trim();
        if (!/^>\s?/.test(cur)) break;
        quoteLines.push(cur.replace(/^>\s?/, ''));
        i += 1;
      }
      nodes.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // 无序列表 / 任务列表
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: MarkdownListItem[] = [];
      while (i < lines.length) {
        const cur = (lines[i] ?? '').trim();
        const match = /^[-*+]\s+(.+)$/.exec(cur);
        if (!match) break;
        const rawItem = match[1] ?? '';
        const taskMatch = /^\[( |x|X)\]\s+(.*)$/.exec(rawItem);
        if (taskMatch) {
          items.push({
            checked: (taskMatch[1] ?? '').toLowerCase() === 'x',
            text: taskMatch[2] ?? '',
          });
        } else {
          items.push({ text: rawItem });
        }
        i += 1;
      }
      nodes.push({ type: 'list', ordered: false, items });
      continue;
    }

    // 有序列表
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: MarkdownListItem[] = [];
      while (i < lines.length) {
        const cur = (lines[i] ?? '').trim();
        const match = /^\d+\.\s+(.+)$/.exec(cur);
        if (!match) break;
        items.push({ text: match[1] ?? '' });
        i += 1;
      }
      nodes.push({ type: 'list', ordered: true, items });
      continue;
    }

    // 普通段落
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i] ?? '';
      const curTrim = cur.trim();
      if (
        !curTrim ||
        /^```/.test(curTrim) ||
        /^(#{1,3})\s+/.test(curTrim) ||
        /^>\s?/.test(curTrim) ||
        /^[-*+]\s+/.test(curTrim) ||
        /^\d+\.\s+/.test(curTrim) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(curTrim)
      ) {
        break;
      }
      paraLines.push(curTrim);
      i += 1;
    }
    nodes.push({
      type: 'paragraph',
      text: paraLines.join('\n'),
    });
  }

  return nodes;
}
