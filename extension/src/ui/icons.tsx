import {
  ArrowLeftRight,
  AtSign,
  BookmarkPlus,
  Layers,
  Move,
  MousePointer2,
  Workflow,
  AppWindow,
  ArrowDown,
  ChevronRight,
  CornerDownRight,
  Download,
  Ellipsis,
  File,
  Image,
  Link2,
  Paperclip,
  RefreshCcw,
  Share,
  ThumbsDown,
  ThumbsUp,
  Video,
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Send,
  ArrowUpRight,
  Ban,
  Check,
  ChevronDown,
  ChevronsUpDown,
  CircleAlert,
  CircleHelp,
  CircleUserRound,
  Cloud,
  CloudCheck,
  Code,
  Contrast,
  Copy,
  CornerDownLeft,
  Cpu,
  Eye,
  FileText,
  Globe,
  Hourglass,
  Info,
  KeyRound,
  Keyboard,
  Languages,
  Laptop,
  Lightbulb,
  List,
  ListChecks,
  Loader2,
  Lock,
  LogOut,
  type LucideIcon,
  MessageCircle,
  MessageSquare,
  MessageSquareText,
  Monitor,
  Moon,
  MousePointerClick,
  Newspaper,
  Palette,
  PanelLeft,
  PanelRight,
  Pencil,
  Pin,
  Plane,
  Play,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Settings,
  ShieldCheck,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquarePen,
  Sun,
  Trash2,
  TrendingUp,
  WandSparkles,
  X,
  Zap,
} from 'lucide-react';

/** One icon set (Lucide), referenced by name so data can carry icons as strings. */
const ICONS: Record<string, LucideIcon> = {
  'airplane': Plane,
  'arrow-clockwise': RotateCw,
  'arrow-counterclockwise': RotateCcw,
  'arrow-down-up': ArrowDownUp,
  'arrow-left': ArrowLeft,
  'arrow-repeat': RefreshCw,
  'arrow-return-left': CornerDownLeft,
  'arrow-up': ArrowUp,
  'arrow-right': ArrowRight,
  send: Send,
  'box-arrow-left': LogOut,
  'box-arrow-up-right': ArrowUpRight,
  'chat-dots': MessageCircle,
  'chat-left-text': MessageSquareText,
  'chat-square-text': MessageSquare,
  'check-lg': Check,
  'check2': Check,
  'chevron-down': ChevronDown,
  'chevron-expand': ChevronsUpDown,
  'circle-half': Contrast,
  'cloud': Cloud,
  'cloud-check': CloudCheck,
  'code-slash': Code,
  'copy': Copy,
  'cpu': Cpu,
  'cursor': MousePointerClick,
  'exclamation-octagon': CircleAlert,
  'eye': Eye,
  'file-earmark-text': FileText,
  'gear': Settings,
  'globe2': Globe,
  'graph-up-arrow': TrendingUp,
  'hourglass-split': Hourglass,
  'info-circle': Info,
  'key': KeyRound,
  'keyboard': Keyboard,
  'laptop': Laptop,
  'layout-sidebar': PanelLeft,
  'layout-sidebar-reverse': PanelRight,
  'lightbulb': Lightbulb,
  'lightning-charge': Zap,
  'list-ul': List,
  'lock': Lock,
  'magic': WandSparkles,
  'moon-stars': Moon,
  'newspaper': Newspaper,
  'palette': Palette,
  'pc-display': Monitor,
  'pencil': Pencil,
  'pencil-square': SquarePen,
  'person-circle': CircleUserRound,
  'pin-angle': Pin,
  'pin-angle-fill': Pin,
  'play-fill': Play,
  'plug': Plug,
  'plus-lg': Plus,
  'question-circle': CircleHelp,
  'search': Search,
  'shield-check': ShieldCheck,
  'shield-lock': Lock,
  'shuffle': Shuffle,
  'slash-circle': Ban,
  'sliders': SlidersHorizontal,
  'stars': Sparkles,
  'stop-fill': Square,
  'sun': Sun,
  'translate': Languages,
  'trash3': Trash2,
  'ui-radios': ListChecks,
  'window-plus': AppWindow,
  'x-lg': X,
  'spinner': Loader2,
  'thumbs-up': ThumbsUp,
  'thumbs-down': ThumbsDown,
  'share': Share,
  'more': Ellipsis,
  'download': Download,
  'arrow-down': ArrowDown,
  'related': CornerDownRight,
  'paperclip': Paperclip,
  'image': Image,
  'video': Video,
  'link': Link2,
  'rewrite': RefreshCcw,
  'file': File,
  'chevron-right': ChevronRight,
  'move': Move,
  'tabs': Layers,
  'switch': ArrowLeftRight,
  'bookmark-plus': BookmarkPlus,
  'workflow': Workflow,
  'pointer': MousePointer2,
  'at': AtSign,
};

export function Icon({
  name,
  className = '',
  label,
  strokeWidth = 1.75,
}: {
  name: string;
  className?: string;
  /** Accessible name; omit for decorative icons. */
  label?: string;
  strokeWidth?: number;
}) {
  if (name === 'ignite') return <IgniteMark className={className} label={label} />;
  const Component = ICONS[name] ?? CircleHelp;
  const filled = name.endsWith('-fill');
  return (
    <Component
      size="1em"
      strokeWidth={strokeWidth}
      className={`inline-block shrink-0 align-[-0.14em] ${filled ? 'fill-current' : ''} ${className}`}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
    />
  );
}

/**
 * The Ignite flame, drawn from the IgniteAI Studio logo's own paths
 * (branding/source/logo.svg) as a monochrome mark: used wherever AI shows up
 * (Auto engine, Answer tab, thinking state) instead of a generic sparkle.
 */
export function IgniteMark({ className = '', label }: { className?: string; label?: string }) {
  return (
    <svg
      viewBox="15 9 34 43"
      width="1em"
      height="1em"
      className={`inline-block shrink-0 align-[-0.14em] ${className}`}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
    >
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M32 11c1.5 6-1 9 3 13 3 3 8 6 8 12 0 8-5 14-11 14s-11-6-11-14c0-5 3-8 5-11 1.5 3 4 4 4 1 0-5 0-10 2-15zM32 30c1 3 5 4 5 8 0 4-2.5 7-5 7s-5-3-5-7c0-4 4-5 5-8z"
      />
    </svg>
  );
}
