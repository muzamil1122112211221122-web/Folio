export type ThemeMode = 'light' | 'dark';
export type ReaderFont = 'jakarta' | 'dm';
export type ReaderSize = 'sm' | 'md' | 'lg';

export interface ReaderPreferences {
  theme: ThemeMode;
  font: ReaderFont;
  size: ReaderSize;
  language: string;
  soundEnabled: boolean;
}

export interface WikiLanguageOption {
  code: string;
  name: string;
  nativeName: string;
}

export const SUPPORTED_LANGUAGES: WikiLanguageOption[] = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português' },
  { code: 'it', name: 'Italian', nativeName: 'Italiano' },
  { code: 'zh', name: 'Chinese', nativeName: '中文' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
];

export interface WikiSearchResult {
  pageid: number;
  title: string;
  description?: string;
  extract?: string;
  thumbnail?: {
    source: string;
    width: number;
    height: number;
  };
}

export interface WikiSummary {
  title: string;
  displaytitle?: string;
  description?: string;
  extract?: string;
  thumbnail?: {
    source: string;
    width: number;
    height: number;
  };
  originalimage?: {
    source: string;
    width: number;
    height: number;
  };
  timestamp?: string;
  coordinates?: {
    lat: number;
    lon: number;
  };
  content_urls?: {
    desktop?: {
      page: string;
    };
  };
}

export interface WikiSection {
  index: string;
  level: string;
  line: string;
  anchor: string;
}

export interface WikiLangLink {
  lang: string;
  autonym: string;
  title: string;
}

export interface InfoboxRow {
  label: string;
  value: string;
}

export interface InfoboxData {
  title?: string;
  image?: {
    src: string;
    alt: string;
    caption?: string;
  };
  rows: InfoboxRow[];
}

export interface CitationItem {
  id: string;
  number: string;
  text: string;
  url?: string;
}

export interface ArticleMediaItem {
  src: string;
  alt: string;
  caption?: string;
}

export interface ParsedArticle {
  title: string;
  displayTitle: string;
  description?: string;
  extract?: string;
  heroImage?: string;
  heroImageAlt?: string;
  timestamp?: string;
  revisionId?: number;
  sourceUrl: string;
  coordinates?: { lat: number; lon: number };
  sections: WikiSection[];
  cleanHtml: string;
  plainTextForSpeech: string;
  wordCount: number;
  readingTimeMinutes: number;
  infobox: InfoboxData | null;
  citations: Record<string, CitationItem>;
  citationList: CitationItem[];
  mediaGallery: ArticleMediaItem[];
  categories: string[];
  langLinks: WikiLangLink[];
  related: WikiSummary[];
}

export interface FeaturedFeed {
  tfa?: WikiSummary;
  mostread?: {
    articles: Array<WikiSummary & { views?: number; rank?: number }>;
  };
  news?: Array<{
    story: string;
    links: WikiSummary[];
  }>;
  dyk?: Array<{
    html: string;
    text: string;
  }>;
  image?: {
    title: string;
    thumbnail?: { source: string };
    image?: { source: string };
    description?: { text: string };
  };
}

export interface OnThisDayEvent {
  text: string;
  year?: number;
  pages: WikiSummary[];
}

export interface OnThisDayFeed {
  selected?: OnThisDayEvent[];
  births?: OnThisDayEvent[];
  deaths?: OnThisDayEvent[];
  events?: OnThisDayEvent[];
  holidays?: OnThisDayEvent[];
}

export interface SavedArticleItem {
  title: string;
  language: string;
  description?: string;
  extract?: string;
  thumbnail?: string;
  savedAt: number;
}

export interface HistoryArticleItem {
  title: string;
  language: string;
  description?: string;
  thumbnail?: string;
  visitedAt: number;
}
