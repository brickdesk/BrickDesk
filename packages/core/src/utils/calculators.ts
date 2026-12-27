import {
  ASSET_CATEGORY_LABELS,
  CURRENCY_SYMBOLS,
  DEFAULT_EXCHANGE_RATES,
  RENEWAL_CYCLE_LABELS,
  type AssetCategory,
  type AssetRenewalBlockData,
  type AssetRenewalItem,
  type BuiltinAssetCategory,
  type CurrencyCode,
  type FocusBlockData,
  type IncomeChannel,
  type ISODateString,
  type MetricsBriefBlock,
  type MetricsBriefBlockData,
  type ProjectPipelineItem,
  type ProjectStage,
  type RenewalCycle,
  type TransactionEntry,
  type TransactionKind,
} from '../types/blocks.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/* ============================
 * 金额精度、汇率换算与格式化工具
 * ============================ */

/**
 * 保留两位小数并避免浮点误差（如 0.1 + 0.2）
 */
export function roundCurrency(amount: number): number {
  if (!Number.isFinite(amount)) {
    return 0;
  }
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

/**
 * 将金额按汇率换算为目标币种
 */
export function convertCurrency(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  exchangeRates: Record<CurrencyCode, number> = DEFAULT_EXCHANGE_RATES,
): number {
  if (!Number.isFinite(amount) || from === to) {
    return roundCurrency(amount);
  }
  const fromRate = exchangeRates[from] ?? DEFAULT_EXCHANGE_RATES[from];
  const toRate = exchangeRates[to] ?? DEFAULT_EXCHANGE_RATES[to];
  if (toRate <= 0) {
    return roundCurrency(amount);
  }
  const inCny = amount * fromRate;
  return roundCurrency(inCny / toRate);
}

/**
 * 格式化货币显示字符串，如 ¥1,280.00 / -¥89.00
 */
export function formatCurrency(
  amount: number,
  currency: CurrencyCode = 'CNY',
  options?: { showSign?: boolean; maximumFractionDigits?: number },
): string {
  const safeAmount = roundCurrency(amount);
  const symbol = CURRENCY_SYMBOLS[currency] ?? '¥';
  const abs = Math.abs(safeAmount);
  const maxDigits = options?.maximumFractionDigits ?? 2;
  const formatted = abs.toLocaleString('zh-CN', {
    minimumFractionDigits: Number.isInteger(abs) ? 0 : Math.min(2, maxDigits),
    maximumFractionDigits: maxDigits,
  });

  if (safeAmount < 0) {
    return `-${symbol}${formatted}`;
  }
  if (options?.showSign && safeAmount > 0) {
    return `+${symbol}${formatted}`;
  }
  return `${symbol}${formatted}`;
}

/* ============================
 * 本地时区日期处理（避免 UTC 偏移）
 * ============================ */

/**
 * 获取本地日期字符串（YYYY-MM-DD）
 */
export function getLocalDateString(date: Date = new Date()): ISODateString {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 按本地午夜解析 YYYY-MM-DD，避免被解析为 UTC 导致国内时区偏移
 */
export function parseLocalDate(dateStr: ISODateString): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) {
    const fallback = new Date(dateStr);
    if (Number.isNaN(fallback.getTime())) {
      const now = new Date();
      return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    }
    return new Date(fallback.getFullYear(), fallback.getMonth(), fallback.getDate());
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  return new Date(year, month, day);
}

/**
 * 从 YYYY-MM-DD 或 ISO 时间戳中提取月份键 YYYY-MM
 */
export function getMonthKey(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(dateStr.trim());
  if (match) {
    return `${match[1]}-${match[2]}`;
  }
  const d = parseLocalDate(dateStr);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * 返回相对于指定本地日期偏移 offsetDays 天后的 YYYY-MM-DD
 */
export function addDays(dateStr: ISODateString, offsetDays: number): ISODateString {
  const d = parseLocalDate(dateStr);
  d.setDate(d.getDate() + offsetDays);
  return getLocalDateString(d);
}

/* ==================================
 * 资产续费到期天数与预警计算
 * ================================== */

export type RenewalUrgency = 'expired' | 'critical' | 'warning' | 'normal';

export interface EvaluatedAssetRenewal {
  item: AssetRenewalItem;
  daysRemaining: number;
  urgency: RenewalUrgency;
}

export interface AssetRenewalSummary {
  totalCount: number;
  expiredCount: number;
  criticalCount: number;
  warningCount: number;
  upcomingRenewalCost30Days: number;
  estimatedAnnualCost: number;
  baseCurrency: CurrencyCode;
}

/**
 * 计算距离到期日剩余的自然天数（负数表示已逾期）
 */
export function calculateDaysUntilExpiry(
  expiryDate: ISODateString,
  referenceDate: Date | ISODateString = new Date(),
): number {
  const target = parseLocalDate(expiryDate);
  const ref =
    typeof referenceDate === 'string'
      ? parseLocalDate(referenceDate)
      : new Date(
          referenceDate.getFullYear(),
          referenceDate.getMonth(),
          referenceDate.getDate(),
        );
  return Math.round((target.getTime() - ref.getTime()) / MS_PER_DAY);
}

/**
 * 根据剩余天数判断预警等级：
 * - < 0：已逾期（expired）
 * - <= 7（默认）：红标预警（critical）
 * - <= 30（默认）：黄标预警（warning）
 * - 其他：正常（normal）
 */
export function getRenewalUrgency(
  daysRemaining: number,
  warningThresholdDays = 30,
  criticalThresholdDays = 7,
): RenewalUrgency {
  if (daysRemaining < 0) {
    return 'expired';
  }
  if (daysRemaining <= criticalThresholdDays) {
    return 'critical';
  }
  if (daysRemaining <= warningThresholdDays) {
    return 'warning';
  }
  return 'normal';
}

export function getRenewalCycleDays(
  cycle: RenewalCycle,
  customCycleDays?: number,
): number {
  switch (cycle) {
    case 'monthly':
      return 30;
    case 'quarterly':
      return 90;
    case 'yearly':
      return 365;
    case 'biennial':
      return 730;
    case 'triennial':
      return 1095;
    case 'quinquennial':
      return 1825;
    case 'decennial':
      return 3650;
    case 'custom': {
      const n = Number(customCycleDays);
      return Number.isFinite(n) && n > 0 ? Math.round(n) : 365;
    }
    case 'one_time':
      return 0;
  }
}

export function getNextCycleExpiry(
  expiryDate: ISODateString,
  cycle: RenewalCycle,
  customCycleDays?: number,
): ISODateString {
  const days = getRenewalCycleDays(cycle, customCycleDays);
  if (days <= 0) return expiryDate;
  return addDays(expiryDate, days);
}

export function formatRenewalCycleLabel(
  cycle: RenewalCycle,
  customCycleDays?: number,
): string {
  if (cycle === 'custom') {
    const days = getRenewalCycleDays('custom', customCycleDays);
    return `每 ${days} 天`;
  }
  return RENEWAL_CYCLE_LABELS[cycle] ?? cycle;
}

export function resolveAssetCategoryLabel(
  category: AssetCategory,
  data?: Pick<AssetRenewalBlockData, 'customCategories' | 'categoryLabelOverrides'>,
): string {
  const override = data?.categoryLabelOverrides?.[category]?.trim();
  if (override) return override;
  const custom = data?.customCategories?.find((c) => c.id === category);
  if (custom?.label.trim()) return custom.label.trim();
  if (category in ASSET_CATEGORY_LABELS) {
    return ASSET_CATEGORY_LABELS[category as BuiltinAssetCategory];
  }
  return category || '未分类';
}

function getAnnualMultiplier(
  cycle: RenewalCycle,
  customCycleDays?: number,
): number {
  const days = getRenewalCycleDays(cycle, customCycleDays);
  if (days <= 0) return 0;
  if (cycle === 'monthly') return 12;
  if (cycle === 'quarterly') return 4;
  if (cycle === 'yearly') return 1;
  if (cycle === 'biennial') return 0.5;
  if (cycle === 'triennial') return 1 / 3;
  if (cycle === 'quinquennial') return 0.2;
  if (cycle === 'decennial') return 0.1;
  return 365 / days;
}

/**
 * 批量评估资产续费紧迫度并按剩余天数升序排列
 */
export function evaluateAssetRenewals(
  items: readonly AssetRenewalItem[],
  options?: {
    referenceDate?: Date | ISODateString;
    warningThresholdDays?: number;
    criticalThresholdDays?: number;
  },
): EvaluatedAssetRenewal[] {
  const warningDays = options?.warningThresholdDays ?? 30;
  const criticalDays = options?.criticalThresholdDays ?? 7;

  return items
    .map((item) => {
      const daysRemaining = calculateDaysUntilExpiry(
        item.expiryDate,
        options?.referenceDate,
      );
      return {
        item,
        daysRemaining,
        urgency: getRenewalUrgency(daysRemaining, warningDays, criticalDays),
      };
    })
    .sort((a, b) => a.daysRemaining - b.daysRemaining);
}

/**
 * 汇总资产续费预警数量及折算成本
 */
export function summarizeAssetRenewals(
  items: readonly AssetRenewalItem[],
  options?: {
    referenceDate?: Date | ISODateString;
    warningThresholdDays?: number;
    criticalThresholdDays?: number;
    baseCurrency?: CurrencyCode;
    exchangeRates?: Record<CurrencyCode, number>;
  },
): AssetRenewalSummary {
  const baseCurrency = options?.baseCurrency ?? 'CNY';
  const rates = options?.exchangeRates ?? DEFAULT_EXCHANGE_RATES;
  const evaluated = evaluateAssetRenewals(items, options);

  let expiredCount = 0;
  let criticalCount = 0;
  let warningCount = 0;
  let upcomingRenewalCost30Days = 0;
  let estimatedAnnualCost = 0;

  for (const entry of evaluated) {
    if (entry.urgency === 'expired') expiredCount += 1;
    if (entry.urgency === 'critical') criticalCount += 1;
    if (entry.urgency === 'warning') warningCount += 1;

    const converted = convertCurrency(
      entry.item.renewalAmount,
      entry.item.currency,
      baseCurrency,
      rates,
    );

    if (entry.daysRemaining <= 30) {
      upcomingRenewalCost30Days = roundCurrency(
        upcomingRenewalCost30Days + converted,
      );
    }

    estimatedAnnualCost = roundCurrency(
      estimatedAnnualCost +
        converted *
          getAnnualMultiplier(entry.item.cycle, entry.item.customCycleDays),
    );
  }

  return {
    totalCount: evaluated.length,
    expiredCount,
    criticalCount,
    warningCount,
    upcomingRenewalCost30Days,
    estimatedAnnualCost,
    baseCurrency,
  };
}

/* ==================================
 * 接单 / 项目进度与待收尾款计算
 * ================================== */

export interface ProjectPipelineSummary {
  baseCurrency: CurrencyCode;
  totalProjects: number;
  stageCounts: Record<ProjectStage, number>;
  totalContractAmount: number;
  totalDepositPaid: number;
  totalPendingBalance: number;
  awaitingBalanceItems: Array<{
    item: ProjectPipelineItem;
    balance: number;
    daysUntilDue: number;
  }>;
}

/**
 * 计算单个项目待收尾款（最小为 0）
 */
export function calculateProjectBalance(
  item: Pick<ProjectPipelineItem, 'totalAmount' | 'depositPaid'>,
): number {
  return Math.max(0, roundCurrency(item.totalAmount - item.depositPaid));
}

/**
 * 判断项目是否需要高亮提醒待收尾款
 */
export function isProjectBalanceHighlight(item: ProjectPipelineItem): boolean {
  const balance = calculateProjectBalance(item);
  if (balance <= 0) {
    return false;
  }
  return item.stage === 'awaiting_balance' || item.stage === 'developing';
}

/**
 * 汇总项目阶段分布、总合同额、已收定金与待收尾款总额
 */
export function summarizeProjectPipeline(
  items: readonly ProjectPipelineItem[],
  options?: {
    baseCurrency?: CurrencyCode;
    exchangeRates?: Record<CurrencyCode, number>;
    referenceDate?: Date | ISODateString;
  },
): ProjectPipelineSummary {
  const baseCurrency = options?.baseCurrency ?? 'CNY';
  const rates = options?.exchangeRates ?? DEFAULT_EXCHANGE_RATES;
  const stageCounts: Record<ProjectStage, number> = {
    communicating: 0,
    developing: 0,
    awaiting_balance: 0,
    completed: 0,
  };

  let totalContractAmount = 0;
  let totalDepositPaid = 0;
  let totalPendingBalance = 0;
  const awaitingBalanceItems: ProjectPipelineSummary['awaitingBalanceItems'] = [];

  for (const item of items) {
    stageCounts[item.stage] += 1;

    const total = convertCurrency(item.totalAmount, item.currency, baseCurrency, rates);
    const deposit = convertCurrency(item.depositPaid, item.currency, baseCurrency, rates);
    const balance = calculateProjectBalance(item);
    const convertedBalance = convertCurrency(balance, item.currency, baseCurrency, rates);

    totalContractAmount = roundCurrency(totalContractAmount + total);
    totalDepositPaid = roundCurrency(totalDepositPaid + deposit);

    if (item.stage !== 'completed' && balance > 0) {
      totalPendingBalance = roundCurrency(totalPendingBalance + convertedBalance);
      awaitingBalanceItems.push({
        item,
        balance,
        daysUntilDue: calculateDaysUntilExpiry(item.dueDate, options?.referenceDate),
      });
    }
  }

  awaitingBalanceItems.sort((a, b) => a.daysUntilDue - b.daysUntilDue);

  return {
    baseCurrency,
    totalProjects: items.length,
    stageCounts,
    totalContractAmount,
    totalDepositPaid,
    totalPendingBalance,
    awaitingBalanceItems,
  };
}

/* ==================================
 * 流量与收支 / 本月净收入计算
 * ================================== */

export interface TransactionSummary {
  baseCurrency: CurrencyCode;
  totalIncome: number;
  totalExpense: number;
  netIncome: number;
  incomeByChannel: Record<IncomeChannel, number>;
  expenseByChannel: Record<IncomeChannel, number>;
  count: number;
}

export interface MetricsBriefSummary extends TransactionSummary {
  uv: number;
  pv: number;
}

export interface MonthlyMetricsSummary extends MetricsBriefSummary {
  yearMonth: string;
  activeDays: number;
}

function createEmptyChannelMap(): Record<IncomeChannel, number> {
  return {
    freelance: 0,
    ads: 0,
    sponsorship: 0,
    saas: 0,
    other: 0,
  };
}

/**
 * 汇总任意收支流水集合（支持多币种自动折算）
 */
export function summarizeTransactions(
  transactions: readonly TransactionEntry[],
  baseCurrency: CurrencyCode = 'CNY',
  exchangeRates: Record<CurrencyCode, number> = DEFAULT_EXCHANGE_RATES,
): TransactionSummary {
  let totalIncome = 0;
  let totalExpense = 0;
  const incomeByChannel = createEmptyChannelMap();
  const expenseByChannel = createEmptyChannelMap();

  for (const tx of transactions) {
    const amount = Math.abs(
      convertCurrency(tx.amount, tx.currency, baseCurrency, exchangeRates),
    );
    if (tx.kind === 'income') {
      totalIncome = roundCurrency(totalIncome + amount);
      incomeByChannel[tx.channel] = roundCurrency(
        incomeByChannel[tx.channel] + amount,
      );
    } else {
      totalExpense = roundCurrency(totalExpense + amount);
      expenseByChannel[tx.channel] = roundCurrency(
        expenseByChannel[tx.channel] + amount,
      );
    }
  }

  return {
    baseCurrency,
    totalIncome,
    totalExpense,
    netIncome: roundCurrency(totalIncome - totalExpense),
    incomeByChannel,
    expenseByChannel,
    count: transactions.length,
  };
}

/**
 * 汇总单个 metrics-brief-block 的流量与收支
 */
export function summarizeMetricsBrief(
  data: MetricsBriefBlockData,
  exchangeRates: Record<CurrencyCode, number> = DEFAULT_EXCHANGE_RATES,
): MetricsBriefSummary {
  const txSummary = summarizeTransactions(
    data.transactions,
    data.baseCurrency,
    exchangeRates,
  );
  return {
    ...txSummary,
    uv: Math.max(0, Math.round(data.traffic.uv)),
    pv: Math.max(0, Math.round(data.traffic.pv)),
  };
}

/**
 * 跨日期聚合指定月份（YYYY-MM）的 UV、PV、渠道收入、支出与本月净收入
 */
export function summarizeMonthlyMetrics(
  blocks: readonly MetricsBriefBlock[],
  yearMonth: string,
  baseCurrency: CurrencyCode = 'CNY',
  exchangeRates: Record<CurrencyCode, number> = DEFAULT_EXCHANGE_RATES,
): MonthlyMetricsSummary {
  const targetMonth = getMonthKey(yearMonth);
  const matchingBlocks = blocks.filter(
    (block) =>
      !block.deletedAt &&
      (getMonthKey(block.pageDate) === targetMonth ||
        getMonthKey(block.data.period) === targetMonth),
  );

  const daySet = new Set<string>();
  const allTransactions: TransactionEntry[] = [];
  let uv = 0;
  let pv = 0;

  for (const block of matchingBlocks) {
    daySet.add(block.pageDate);
    uv += Math.max(0, Math.round(block.data.traffic.uv));
    pv += Math.max(0, Math.round(block.data.traffic.pv));
    for (const tx of block.data.transactions) {
      allTransactions.push(tx);
    }
  }

  const txSummary = summarizeTransactions(
    allTransactions,
    baseCurrency,
    exchangeRates,
  );

  return {
    ...txSummary,
    yearMonth: targetMonth,
    activeDays: daySet.size,
    uv,
    pv,
  };
}

/* ==================================
 * 聚焦块统计与时长格式化
 * ================================== */

export interface FocusBlockSummary {
  totalTasks: number;
  completedTasks: number;
  totalTrackedSeconds: number;
  completionRate: number;
}

export function formatDurationSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function summarizeFocusBlock(data: FocusBlockData): FocusBlockSummary {
  const totalTasks = data.tasks.length;
  const completedTasks = data.tasks.filter((task) => task.completed).length;
  const totalTrackedSeconds = data.tasks.reduce(
    (sum, task) => sum + Math.max(0, Math.floor(task.trackedSeconds)),
    0,
  );
  return {
    totalTasks,
    completedTasks,
    totalTrackedSeconds,
    completionRate:
      totalTasks > 0 ? roundCurrency((completedTasks / totalTasks) * 100) : 0,
  };
}

/* ==================================
 * Cmd/Ctrl + J 快捷账目指令解析器
 * ================================== */

export interface ParsedQuickFinanceCommand {
  kind: TransactionKind;
  amount: number;
  currency: CurrencyCode;
  channel: IncomeChannel;
  label: string;
}

function detectCurrency(token: string, fallback: CurrencyCode): CurrencyCode {
  if (/^\$|^USD$/i.test(token)) return 'USD';
  if (/^HK\$|^HKD$/i.test(token)) return 'HKD';
  if (/^€|^EUR$/i.test(token)) return 'EUR';
  if (/^JP¥|^JPY$/i.test(token)) return 'JPY';
  if (/^¥|^￥|^CNY$|^RMB$/i.test(token)) return 'CNY';
  return fallback;
}

function inferChannelFromLabel(label: string): IncomeChannel {
  const lower = label.toLowerCase();
  if (/尾款|定金|接单|项目|外包|定制|客户|设计|开发/.test(lower)) {
    return 'freelance';
  }
  if (/广告|流量主|adsense|推广|商单|投放/.test(lower)) {
    return 'ads';
  }
  if (/赞赏|打赏|赞助|coffee|爱发电/.test(lower)) {
    return 'sponsorship';
  }
  if (/saas|订阅|会员|年费|月费|付费用户|stripe|支付宝/.test(lower)) {
    return 'saas';
  }
  return 'other';
}

/**
 * 解析快捷记账指令，例如：
 * - "+500 网站定制尾款"
 * - "+$49 SaaS订阅"
 * - "-89 阿里云服务器续费"
 */
export function parseQuickFinanceCommand(
  rawInput: string,
  defaultCurrency: CurrencyCode = 'CNY',
): ParsedQuickFinanceCommand | null {
  const input = rawInput.trim();
  const match =
    /^([+-])\s*(HK\$|JP¥|USD|HKD|EUR|JPY|CNY|RMB|¥|￥|\$|€)?\s*(\d+(?:\.\d{1,2})?)\s+(.+)$/i.exec(
      input,
    );
  if (!match) {
    return null;
  }
  const sign = match[1];
  const currencyToken = match[2] ?? '';
  const amountToken = match[3] ?? '0';
  const labelToken = (match[4] ?? '').trim();
  const amount = roundCurrency(Number(amountToken));
  if (!Number.isFinite(amount) || amount <= 0 || !labelToken) {
    return null;
  }

  return {
    kind: sign === '-' ? 'expense' : 'income',
    amount,
    currency: detectCurrency(currencyToken, defaultCurrency),
    channel: inferChannelFromLabel(labelToken),
    label: labelToken,
  };
}
