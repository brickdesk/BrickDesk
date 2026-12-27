import {
  roundCurrency,
  type AICopilotConfig,
  type CurrencyCode,
  type IncomeChannel,
} from '@brickdesk/core';

export interface AICopilotParsedTask {
  title: string;
  estimatedMinutes?: number;
}

export interface AICopilotParsedTransaction {
  kind: 'income' | 'expense';
  amount: number;
  currency: CurrencyCode;
  channel: IncomeChannel;
  label: string;
}

export interface AICopilotParseResult {
  tasks: AICopilotParsedTask[];
  transactions: AICopilotParsedTransaction[];
  notes: string[];
  summary?: string;
}

const VALID_CURRENCIES = new Set<CurrencyCode>([
  'CNY',
  'USD',
  'HKD',
  'EUR',
  'JPY',
]);

const VALID_CHANNELS = new Set<IncomeChannel>([
  'freelance',
  'ads',
  'sponsorship',
  'saas',
  'other',
]);

function normalizeChatEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('请先填写模型 API Base URL');
  }
  if (trimmed.endsWith('/chat/completions')) {
    return trimmed;
  }
  return `${trimmed}/chat/completions`;
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = (fenced?.[1] ?? trimmed).trim();

  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('模型未返回有效 JSON 结构，请重试或更换模型');
  }
}

function sanitizeParsedResult(
  raw: unknown,
  defaultCurrency: CurrencyCode,
): AICopilotParseResult {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<
    string,
    unknown
  >;

  const tasks: AICopilotParsedTask[] = [];
  if (Array.isArray(obj.tasks)) {
    for (const item of obj.tasks) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const title = typeof rec.title === 'string' ? rec.title.trim() : '';
      if (!title) continue;
      const estimatedMinutes =
        typeof rec.estimatedMinutes === 'number' &&
        Number.isFinite(rec.estimatedMinutes) &&
        rec.estimatedMinutes > 0
          ? Math.round(rec.estimatedMinutes)
          : undefined;
      tasks.push(estimatedMinutes ? { title, estimatedMinutes } : { title });
    }
  }

  const transactions: AICopilotParsedTransaction[] = [];
  if (Array.isArray(obj.transactions)) {
    for (const item of obj.transactions) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const label = typeof rec.label === 'string' ? rec.label.trim() : '';
      const rawAmount = Number(rec.amount);
      if (!label || !Number.isFinite(rawAmount) || rawAmount <= 0) continue;

      const kind = rec.kind === 'expense' ? 'expense' : 'income';
      const currency =
        typeof rec.currency === 'string' &&
        VALID_CURRENCIES.has(rec.currency as CurrencyCode)
          ? (rec.currency as CurrencyCode)
          : defaultCurrency;
      const channel =
        typeof rec.channel === 'string' &&
        VALID_CHANNELS.has(rec.channel as IncomeChannel)
          ? (rec.channel as IncomeChannel)
          : 'other';

      transactions.push({
        kind,
        amount: roundCurrency(rawAmount),
        currency,
        channel,
        label,
      });
    }
  }

  const notes: string[] = [];
  if (Array.isArray(obj.notes)) {
    for (const item of obj.notes) {
      if (typeof item === 'string' && item.trim()) {
        notes.push(item.trim());
      }
    }
  }

  const summary =
    typeof obj.summary === 'string' && obj.summary.trim()
      ? obj.summary.trim()
      : undefined;

  return { tasks, transactions, notes, summary };
}

interface OpenAIChatResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  error?: {
    message?: string;
  };
}

/**
 * 调用兼容 OpenAI 格式的国内模型接口（硅基流动 / 阿里云百炼 / 智谱 AI），
 * 将自然语言碎碎念拆解为结构化待办、收支流水与灵感笔记。
 */
export async function parseNaturalNoteWithAI(
  input: string,
  config: AICopilotConfig,
  options?: {
    fetchImpl?: typeof globalThis.fetch;
    defaultCurrency?: CurrencyCode;
  },
): Promise<AICopilotParseResult> {
  const text = input.trim();
  if (!text) {
    throw new Error('请输入需要拆解的内容');
  }
  if (!config.apiKey.trim()) {
    throw new Error('请先在“模型 API 配置”中填写 API Key');
  }
  if (!config.model.trim()) {
    throw new Error('请先填写模型名称');
  }

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const defaultCurrency = options?.defaultCurrency ?? 'CNY';
  const endpoint = normalizeChatEndpoint(config.baseUrl);

  const systemPrompt = [
    '你是 BrickDesk（拼格）个人工作台的 AI 副驾。',
    '请把用户的中文自然语言碎碎念拆解为严格 JSON 对象，不要输出多余解释。',
    'JSON Schema 如下：',
    '{',
    '  "tasks": [{ "title": "简洁待办标题", "estimatedMinutes": 25 }],',
    '  "transactions": [{ "kind": "income" | "expense", "amount": 500, "currency": "CNY" | "USD" | "HKD" | "EUR" | "JPY", "channel": "freelance" | "ads" | "sponsorship" | "saas" | "other", "label": "账目说明" }],',
    '  "notes": ["值得保存的灵感或备忘"],',
    '  "summary": "一句话总结"',
    '}',
    `默认币种为 ${defaultCurrency}。若某类别没有内容请返回空数组 []。`,
  ].join('\n');

  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: config.model.trim(),
      temperature: Number.isFinite(config.temperature) ? config.temperature : 0.2,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: text },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      `模型接口调用失败（HTTP ${response.status}）${errText ? `：${errText.slice(0, 120)}` : ''}`,
    );
  }

  const data = (await response.json()) as OpenAIChatResponse;
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error(data.error?.message ?? '模型返回内容为空');
  }

  const jsonObj = extractJsonObject(content);
  return sanitizeParsedResult(jsonObj, defaultCurrency);
}

/**
 * 探测模型 API 配置连通性与延迟
 */
export async function testAICopilotConnection(
  config: AICopilotConfig,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch.bind(globalThis),
): Promise<{ ok: boolean; message: string; latencyMs?: number }> {
  if (!config.apiKey.trim()) {
    return { ok: false, message: '请填写 API Key' };
  }
  if (!config.model.trim()) {
    return { ok: false, message: '请填写模型名称' };
  }

  const start = Date.now();
  try {
    const endpoint = normalizeChatEndpoint(config.baseUrl);
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: config.model.trim(),
        temperature: 0,
        max_tokens: 16,
        messages: [{ role: 'user', content: '回复 OK' }],
      }),
    });
    const latencyMs = Date.now() - start;

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        latencyMs,
        message: '鉴权失败，请检查 API Key 是否有效',
      };
    }
    if (!response.ok) {
      return {
        ok: false,
        latencyMs,
        message: `接口返回异常状态码：HTTP ${response.status}`,
      };
    }
    return {
      ok: true,
      latencyMs,
      message: `连接成功（${latencyMs}ms）`,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: err instanceof Error ? `连接失败：${err.message}` : '连接失败',
    };
  }
}
