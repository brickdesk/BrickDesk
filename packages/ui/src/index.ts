export {
  ContextMenu,
  type ContextMenuItem,
  type ContextMenuProps,
} from './components/ContextMenu.js';

export {
  Select,
  type SelectOption,
  type SelectProps,
} from './components/Select.js';

export {
  BrickDeskLogo,
  type BrickDeskLogoProps,
} from './components/BrickDeskLogo.js';

export {
  THEME_CACHE_KEY,
  ThemeProvider,
  ThemeToggleButton,
  useTheme,
  type ThemeProviderProps,
  type ThemeToggleButtonProps,
} from './components/ThemeProvider.js';

export { BlockShell, type BlockShellProps } from './components/BlockShell.js';

export {
  SlashCommandMenu,
  renderBlockIcon,
  type SlashCommandAnchor,
  type SlashCommandMenuProps,
} from './components/SlashCommandMenu.js';

export {
  GlobalSearchModal,
  type GlobalSearchModalProps,
} from './components/GlobalSearchModal.js';

export {
  AICopilotPanel,
  type AICopilotPanelProps,
} from './components/AICopilotPanel.js';

export {
  BlockEngine,
  type BlockEngineProps,
} from './components/BlockEngine.js';

export {
  FocusBlockView,
  type FocusBlockViewProps,
} from './components/blocks/FocusBlockView.js';

export {
  ProjectPipelineBlockView,
  type ProjectPipelineBlockViewProps,
} from './components/blocks/ProjectPipelineBlockView.js';

export {
  AssetRenewalBlockView,
  type AssetRenewalBlockViewProps,
} from './components/blocks/AssetRenewalBlockView.js';

export {
  MetricsBriefBlockView,
  type MetricsBriefBlockViewProps,
} from './components/blocks/MetricsBriefBlockView.js';

export {
  ClipNoteBlockView,
  type ClipNoteBlockViewProps,
} from './components/blocks/ClipNoteBlockView.js';

export {
  DailyReviewBlockView,
  type DailyReviewBlockViewProps,
} from './components/blocks/DailyReviewBlockView.js';

export {
  QuickLinksBlockView,
  type QuickLinksBlockViewProps,
} from './components/blocks/QuickLinksBlockView.js';

export {
  CountdownBlockView,
  type CountdownBlockViewProps,
} from './components/blocks/CountdownBlockView.js';

export { cn } from './utils/cn.js';

export {
  parseInlineTokens,
  parseMarkdownBlocks,
  type InlineToken,
  type MarkdownListItem,
  type MarkdownNode,
} from './utils/markdown.js';

export {
  parseNaturalNoteWithAI,
  testAICopilotConnection,
  type AICopilotParseResult,
  type AICopilotParsedTask,
  type AICopilotParsedTransaction,
} from './utils/ai-copilot.js';
