import React, { useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  ExternalLink,
  Moon,
  Sun,
} from 'lucide-react';
import landingHeroImg from '../assets/images/landing_hero_reading_1797711530796.webp';
import landingEditorialImg from '../assets/images/landing_editorial_pages_1797711529816.webp';
import landingSocialImg from '../assets/images/landing_social_readers_1797711530931.webp';
import landingArchiveImg from '../assets/images/landing_archive_globe_1797711533114.webp';
import { useLiquidHoldPhysics } from '../hooks/useLiquidHoldPhysics';
import { playPaperClick } from '../utils/sound';
import { BrandLogo } from './BrandLogo';

interface LandingViewProps {
  theme: 'light' | 'dark';
  soundEnabled: boolean;
  onToggleTheme: () => void;
  onGetStarted: () => void;
  onLogin: () => void;
}

interface GlassCtaProps {
  children: React.ReactNode;
  onClick: () => void;
  soundEnabled: boolean;
  variant?: 'dark' | 'light';
  className?: string;
}

const GlassCta: React.FC<GlassCtaProps> = ({
  children,
  onClick,
  soundEnabled,
  variant = 'dark',
  className = '',
}) => {
  const hold = useLiquidHoldPhysics({
    baseScaleX: 1.06,
    baseScaleY: 1.06,
    maxStretchX: 0.28,
    maxStretchY: 0.22,
    holdDelayMs: 90,
    capturePointer: true,
    liftShadow: true,
  });

  const toneClass =
    variant === 'dark'
      ? 'bg-black text-white border border-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_0_0_1px_rgba(0,0,0,0.6),0_10px_26px_-6px_rgba(0,0,0,0.48)] dark:bg-white dark:text-black dark:border-white/90 dark:shadow-[inset_0_1px_0_rgba(255,255,255,1),0_10px_26px_-6px_rgba(255,255,255,0.14)]'
      : 'folio-glass-button text-black dark:text-white';

  return (
    <button
      type="button"
      style={hold.style}
      {...hold.handlers}
      onClick={(e) => {
        if (hold.shouldSuppressClick()) {
          e.preventDefault();
          return;
        }
        playPaperClick(soundEnabled);
        onClick();
      }}
      className={`${toneClass} touch-none select-none inline-flex items-center justify-center gap-2 rounded-full whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/30 dark:focus-visible:ring-white/40 ${className}`}
    >
      {children}
    </button>
  );
};

interface EditorialGlassCardProps {
  id?: string;
  children: React.ReactNode;
  className?: string;
}

const EditorialGlassCard: React.FC<EditorialGlassCardProps> = ({
  id,
  children,
  className = '',
}) => {
  const hold = useLiquidHoldPhysics({
    requireHoldToDrag: true,
    captureOnHold: true,
    holdDelayMs: 180,
    baseScaleX: 1.03,
    baseScaleY: 1.03,
    maxStretchX: 0.22,
    maxStretchY: 0.18,
    liftShadow: true,
  });

  return (
    <article
      id={id}
      style={hold.style}
      {...hold.handlers}
      className={`folio-glass touch-pan-y rounded-3xl overflow-hidden transition-colors ${className}`}
    >
      {children}
    </article>
  );
};

const BlingaPagesWordmark: React.FC = () => (
  <span className="inline-flex items-center gap-2 text-black dark:text-white whitespace-nowrap shrink-0">
    <BrandLogo size={24} />
    <span className="text-[15px] font-semibold tracking-tight">Blinga Pages</span>
  </span>
);

const SAMPLE_PROSE = {
  sm: {
    label: 'S',
    sizeClass: 'text-[14px] leading-[1.68]',
    progress: '38%',
  },
  md: {
    label: 'M',
    sizeClass: 'text-[15.5px] leading-[1.72]',
    progress: '62%',
  },
  lg: {
    label: 'L',
    sizeClass: 'text-[17.5px] leading-[1.74]',
    progress: '84%',
  },
} as const;

type PreviewSize = keyof typeof SAMPLE_PROSE;

export const LandingView: React.FC<LandingViewProps> = ({
  theme,
  soundEnabled,
  onToggleTheme,
  onGetStarted,
  onLogin,
}) => {
  const [previewSize, setPreviewSize] = useState<PreviewSize>('md');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [editorialImgFailed, setEditorialImgFailed] = useState(false);
  const [archiveImgFailed, setArchiveImgFailed] = useState(false);
  const [socialImgFailed, setSocialImgFailed] = useState(false);

  const activeSample = SAMPLE_PROSE[previewSize];

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div
      id="top"
      className="min-h-screen w-full bg-white text-black dark:bg-[#0B0B0B] dark:text-white transition-colors duration-200 overflow-x-clip"
    >
      {/* Top Bar — strictly 3 zones: Wordmark — 4 nav links — 1 primary action */}
      <header className="sticky top-0 z-40 pointer-events-none">
        <div
          aria-hidden="true"
          className="folio-header-fade absolute inset-x-0 top-0 h-20 pointer-events-none"
        />
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-3 sm:pt-4">
          <div className="folio-glass pointer-events-auto rounded-full px-4 sm:px-6 py-2 flex items-center justify-between gap-8">
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/25 dark:focus-visible:ring-white/30 rounded-full shrink-0"
              aria-label="Blinga Pages home"
            >
              <BlingaPagesWordmark />
            </a>

            <nav
              aria-label="Landing navigation"
              className="hidden md:flex items-center gap-7 text-[13px] font-medium text-neutral-600 dark:text-neutral-300"
            >
              <button
                type="button"
                onClick={() => scrollToSection('features')}
                className="hover:text-black dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Features
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('reading')}
                className="hover:text-black dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Reading
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('social')}
                className="hover:text-black dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Social
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('credits')}
                className="hover:text-black dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Credits
              </button>
            </nav>

            <GlassCta
              variant="dark"
              soundEnabled={soundEnabled}
              onClick={onGetStarted}
              className="px-4 py-2 text-xs font-semibold"
            >
              <span>Get started</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </GlassCta>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6">
        {/* Hero Section */}
        <section className="pt-12 sm:pt-20 pb-16 sm:pb-24 space-y-10 sm:space-y-12">
          <div className="max-w-3xl space-y-5">
            <p className="text-[13px] text-neutral-500 dark:text-neutral-400">
              Open encyclopedia reader · Live Wikipedia · Shared reading
            </p>
            <h1
              className="font-semibold tracking-[-0.035em] leading-[1.06] text-black dark:text-white"
              style={{
                fontSize: 'clamp(2.35rem, 5.2vw, 4.15rem)',
                textWrap: 'balance',
              }}
            >
              Open knowledge, calm to read and built to share.
            </h1>
            <p className="text-[16px] sm:text-[17px] leading-[1.6] text-neutral-600 dark:text-neutral-300 max-w-2xl">
              Blinga Pages turns live Wikipedia articles into a quiet, uncluttered reader with a synced
              library, daily discovery feeds, friend messaging, stories, and direct voice or video
              calls.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <GlassCta
                variant="dark"
                soundEnabled={soundEnabled}
                onClick={onGetStarted}
                className="px-6 py-3 text-[13px] font-semibold"
              >
                <span>Create account</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </GlassCta>
              <GlassCta
                variant="light"
                soundEnabled={soundEnabled}
                onClick={onLogin}
                className="px-6 py-3 text-[13px] font-medium"
              >
                <span>Log in</span>
              </GlassCta>
            </div>
          </div>

          {/* Dominant 16:9 Focal Visual */}
          <div className="folio-glass rounded-[28px] p-2 sm:p-2.5 overflow-hidden">
            <div className="relative aspect-[16/9] w-full rounded-[20px] overflow-hidden bg-neutral-100 dark:bg-neutral-900">
              {!heroImgFailed ? (
                <img
                  src={landingHeroImg}
                  alt="Quiet sunlit architectural library table with an open hardcover encyclopedia and glass tablet"
                  width={1200}
                  height={670}
                  loading="eager"
                  decoding="async"
                  fetchPriority="high"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover object-center"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-neutral-200 via-neutral-100 to-neutral-300 dark:from-neutral-900 dark:via-neutral-800 dark:to-neutral-950 flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <BookOpen className="w-8 h-8 text-neutral-500 dark:text-neutral-400" />
                  <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
                    Blinga Pages Reading Desk
                  </p>
                </div>
              )}
              <div
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/65 via-black/25 to-transparent pointer-events-none"
              />
              <div className="absolute inset-x-0 bottom-0 p-4 sm:p-6 flex flex-wrap items-end justify-between gap-2 text-white">
                <p className="text-xs sm:text-[13px] font-medium text-white/95">
                  Distraction-free articles, synced shelves, and real-time conversations in one space.
                </p>
                <p className="text-[12px] text-white/75 tabular-nums">
                  Light &amp; Dark · Multi-language
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Core Capabilities — Asymmetric Bento Grid */}
        <section id="features" className="py-16 sm:py-24 border-t border-black/[0.06] dark:border-white/[0.08] space-y-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <p className="text-[13px] text-neutral-500 dark:text-neutral-400">
                Inside Blinga Pages
              </p>
              <h2
                className="text-[28px] sm:text-[36px] font-semibold tracking-[-0.025em] leading-[1.12] text-black dark:text-white"
                style={{ textWrap: 'balance' }}
              >
                Thoughtful tools for deep reading and shared curiosity
              </h2>
            </div>
            <p className="text-[13px] text-neutral-500 dark:text-neutral-400 max-w-xs">
              Press and hold any glass card below to feel the interactive frosted surface.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6 items-stretch">
            {/* 01 — Wide 2-col card */}
            <EditorialGlassCard
              className="lg:col-span-2 grid grid-cols-1 md:grid-cols-5 items-stretch"
            >
              <div className="md:col-span-3 p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-3">
                  <p className="text-[12px] font-mono-tabular text-neutral-500 dark:text-neutral-400">
                    01. Reading experience
                  </p>
                  <h3 className="text-xl sm:text-2xl font-semibold tracking-tight text-black dark:text-white">
                    Articles set like a quiet modern monograph
                  </h3>
                  <p className="text-[15px] leading-[1.6] text-neutral-600 dark:text-neutral-300">
                    Every article opens full-screen without sidebars or banner clutter. A floating
                    vertical rail gives quick access to home, back and forward history, chapters,
                    text sizing, languages, bookmarks, and chat sharing, paired with a yellow
                    frosted-glass progress bar along the top edge.
                  </p>
                </div>
                <p className="text-[12px] text-neutral-500 dark:text-neutral-400">
                  Hover link previews · Collapsible sections · Reading trail
                </p>
              </div>
              <div className="md:col-span-2 relative min-h-[220px] md:min-h-full bg-neutral-100 dark:bg-neutral-900">
                {!editorialImgFailed ? (
                  <img
                    src={landingEditorialImg}
                    alt="Open archival encyclopedia pages with fine architectural drawings"
                    width={800}
                    height={597}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setEditorialImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-neutral-200 to-neutral-300 dark:from-neutral-800 dark:to-neutral-950 flex items-center justify-center">
                    <BookOpen className="w-7 h-7 text-neutral-500" />
                  </div>
                )}
              </div>
            </EditorialGlassCard>

            {/* 02 — 1-col typographic card */}
            <EditorialGlassCard
              className="p-6 sm:p-8 flex flex-col justify-between gap-8"
            >
              <div className="space-y-3">
                <p className="text-[12px] font-mono-tabular text-neutral-500 dark:text-neutral-400">
                  02. Personal library
                </p>
                <h3 className="text-xl font-semibold tracking-tight text-black dark:text-white">
                  Save articles to return to anytime
                </h3>
                <p className="text-[15px] leading-[1.6] text-neutral-600 dark:text-neutral-300">
                  Bookmark any topic to your account-synced shelf, filter your saved list by title,
                  revisit your recently opened history, and confirm before removing items.
                </p>
              </div>

              <div className="space-y-2.5 pt-4 border-t border-black/[0.06] dark:border-white/[0.08] text-[13px]">
                <div className="flex items-center justify-between text-black dark:text-white">
                  <span className="font-medium">Voyager program</span>
                  <span className="text-xs text-neutral-500 dark:text-neutral-400">EN</span>
                </div>
                <div className="flex items-center justify-between text-black dark:text-white">
                  <span className="font-medium">Library of Alexandria</span>
                  <span className="text-xs text-neutral-500 dark:text-neutral-400">EN</span>
                </div>
                <div className="flex items-center justify-between text-black dark:text-white">
                  <span className="font-medium">Bauhaus</span>
                  <span className="text-xs text-neutral-500 dark:text-neutral-400">EN</span>
                </div>
              </div>
            </EditorialGlassCard>

            {/* 03 — 1-col card with image */}
            <EditorialGlassCard
              className="flex flex-col"
            >
              <div className="aspect-[4/3] w-full bg-neutral-100 dark:bg-neutral-900 overflow-hidden">
                {!archiveImgFailed ? (
                  <img
                    src={landingArchiveImg}
                    alt="Minimalist obsidian and brushed silver astronomical armillary globe on travertine"
                    width={800}
                    height={597}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setArchiveImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-neutral-200 to-neutral-300 dark:from-neutral-800 dark:to-neutral-950" />
                )}
              </div>
              <div className="p-6 sm:p-7 flex-1 flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <p className="text-[12px] font-mono-tabular text-neutral-500 dark:text-neutral-400">
                    03. Daily discovery
                  </p>
                  <h3 className="text-xl font-semibold tracking-tight text-black dark:text-white">
                    Fresh history and headlines every day
                  </h3>
                  <p className="text-[15px] leading-[1.6] text-neutral-600 dark:text-neutral-300">
                    Browse Featured Articles, Most Read rankings, In the News briefs, Did You Know
                    notes, and On This Day milestones pulled directly from live daily feeds.
                  </p>
                </div>
              </div>
            </EditorialGlassCard>

            {/* 04 — Wide 2-col social card */}
            <EditorialGlassCard
              id="social"
              className="lg:col-span-2 grid grid-cols-1 md:grid-cols-5 items-stretch scroll-mt-24"
            >
              <div className="md:col-span-2 relative min-h-[220px] md:min-h-full bg-neutral-100 dark:bg-neutral-900 order-2 md:order-1">
                {!socialImgFailed ? (
                  <img
                    src={landingSocialImg}
                    alt="Two readers sitting at a sunlit oak library table sharing an article on a phone"
                    width={800}
                    height={597}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setSocialImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-neutral-200 to-neutral-300 dark:from-neutral-800 dark:to-neutral-950" />
                )}
              </div>
              <div className="md:col-span-3 p-6 sm:p-8 flex flex-col justify-between gap-6 order-1 md:order-2">
                <div className="space-y-3">
                  <p className="text-[12px] font-mono-tabular text-neutral-500 dark:text-neutral-400">
                    04. People &amp; real-time chat
                  </p>
                  <h3 className="text-xl sm:text-2xl font-semibold tracking-tight text-black dark:text-white">
                    Find friends by @handle and read together
                  </h3>
                  <p className="text-[15px] leading-[1.6] text-neutral-600 dark:text-neutral-300">
                    Follow readers, share articles straight into chat threads with live read
                    receipts and online presence, send voice notes and GIF reactions, post 24-hour
                    stories, and start audio or video calls right inside the app.
                  </p>
                </div>
                <p className="text-[12px] text-neutral-500 dark:text-neutral-400">
                  Real-time presence · Read receipts · Voice notes · P2P calls
                </p>
              </div>
            </EditorialGlassCard>
          </div>
        </section>

        {/* Interactive Reading Craft Preview */}
        <section
          id="reading"
          className="py-16 sm:py-24 border-t border-black/[0.06] dark:border-white/[0.08] scroll-mt-24"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-5 space-y-6">
              <div className="space-y-3">
                <p className="text-[13px] text-neutral-500 dark:text-neutral-400">
                  Reading controls
                </p>
                <h2
                  className="text-[28px] sm:text-[34px] font-semibold tracking-[-0.025em] leading-[1.14] text-black dark:text-white"
                  style={{ textWrap: 'balance' }}
                >
                  Tuned for long sessions in light or dark
                </h2>
                <p className="text-[15px] leading-[1.65] text-neutral-600 dark:text-neutral-300">
                  Adjust surface polarity and type size on the fly. Try the controls here to see
                  how Blinga Pages renders prose and reading progress before you sign in.
                </p>
              </div>

              <div className="space-y-4 pt-2">
                <div className="flex items-center justify-between py-3 border-b border-black/[0.06] dark:border-white/[0.08]">
                  <span className="text-[13px] font-medium text-neutral-700 dark:text-neutral-300">
                    Appearance
                  </span>
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    className="folio-glass-button inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-medium text-black dark:text-white active:scale-95 transition-transform cursor-pointer"
                  >
                    {theme === 'dark' ? (
                      <>
                        <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Switch to Light</span>
                      </>
                    ) : (
                      <>
                        <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Switch to Dark</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="flex items-center justify-between py-3 border-b border-black/[0.06] dark:border-white/[0.08]">
                  <span className="text-[13px] font-medium text-neutral-700 dark:text-neutral-300">
                    Article text size
                  </span>
                  <div
                    role="group"
                    aria-label="Preview article text size"
                    className="folio-glass-subtle inline-flex items-center gap-1 p-1 rounded-full"
                  >
                    {(['sm', 'md', 'lg'] as const).map((size) => (
                      <button
                        key={size}
                        type="button"
                        onClick={() => setPreviewSize(size)}
                        className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                          previewSize === size
                            ? 'bg-black text-white dark:bg-white dark:text-black'
                            : 'text-neutral-600 dark:text-neutral-300 hover:text-black dark:hover:text-white'
                        }`}
                      >
                        {SAMPLE_PROSE[size].label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="folio-glass rounded-3xl p-6 sm:p-9 space-y-6">
                {/* Simulated Top Horizontal Yellow Frosted-Glass Progress Pill */}
                <div className="flex items-center justify-between gap-4">
                  <div className="folio-glass-pill w-full max-w-[200px] h-2.5 rounded-full p-0.5 overflow-hidden">
                    <div
                      className="folio-glass-yellow h-full rounded-full transition-all duration-300"
                      style={{ width: activeSample.progress }}
                    />
                  </div>
                  <span className="text-[12px] font-mono-tabular text-neutral-500 dark:text-neutral-400">
                    {activeSample.progress} read
                  </span>
                </div>

                <div className="space-y-2">
                  <p className="text-[12px] text-neutral-500 dark:text-neutral-400">
                    Architecture · Sample excerpt
                  </p>
                  <h3 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-black dark:text-white">
                    Quiet Libraries &amp; Natural Light
                  </h3>
                </div>

                <p
                  className={`${activeSample.sizeClass} text-neutral-700 dark:text-neutral-200 transition-all duration-200`}
                >
                  A well-proportioned reading room balances openness with focus. Rather than framing
                  every paragraph with chrome or distracting notices, Blinga Pages keeps typography crisp,
                  margins generous, and related links close at hand for moments when curiosity leads
                  deeper.
                </p>

                <div className="pt-4 border-t border-black/[0.06] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-[12px] text-neutral-500 dark:text-neutral-400">
                  <span>Multi-language support · EN / ES / FR / DE / JA / HI / UR</span>
                  <span>Keyboard search with Cmd/Ctrl + K</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Final Call to Action */}
        <section className="py-16 sm:py-24 border-t border-black/[0.06] dark:border-white/[0.08]">
          <div className="folio-glass rounded-[32px] px-6 py-12 sm:px-12 sm:py-16 text-center space-y-6">
            <h2
              className="text-[28px] sm:text-[40px] font-semibold tracking-[-0.03em] leading-[1.08] text-black dark:text-white max-w-2xl mx-auto"
              style={{ textWrap: 'balance' }}
            >
              Claim your @handle and start reading
            </h2>
            <p className="text-[15px] sm:text-[16px] text-neutral-600 dark:text-neutral-300 max-w-lg mx-auto">
              Create a free account to sync your saved articles, explore daily Wikipedia editions,
              and connect with friends.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <GlassCta
                variant="dark"
                soundEnabled={soundEnabled}
                onClick={onGetStarted}
                className="px-7 py-3 text-[13px] font-semibold"
              >
                <span>Create account</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </GlassCta>
              <GlassCta
                variant="light"
                soundEnabled={soundEnabled}
                onClick={onLogin}
                className="px-7 py-3 text-[13px] font-medium"
              >
                <span>Log in</span>
              </GlassCta>
            </div>
          </div>
        </section>
      </main>

      {/* Comprehensive Credits, Licenses & Legal Footer */}
      <footer
        id="credits"
        className="border-t border-black/[0.08] dark:border-white/[0.08] bg-neutral-50/70 dark:bg-white/[0.02] scroll-mt-20"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-10">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-10">
            {/* Brand Column */}
            <div className="md:col-span-4 space-y-3">
              <BlingaPagesWordmark />
              <p className="text-[13px] leading-[1.6] text-neutral-600 dark:text-neutral-400 max-w-xs">
                An independent encyclopedia reader and social space built around open knowledge.
                All content attributions and licenses are listed here.
              </p>
            </div>

            {/* Content & Open Knowledge License */}
            <div className="md:col-span-4 space-y-3">
              <h3 className="text-[13px] font-semibold text-black dark:text-white">
                Content &amp; Licensing
              </h3>
              <p className="text-[13px] leading-[1.6] text-neutral-600 dark:text-neutral-400">
                Encyclopedia articles, summaries, Featured feeds, In the News briefs, Did You Know
                notes, and On This Day events are sourced live from{' '}
                <a
                  href="https://www.wikipedia.org/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-black dark:text-white underline decoration-black/25 dark:decoration-white/25 underline-offset-2 hover:decoration-current inline-flex items-center gap-0.5"
                >
                  <span>Wikipedia</span>
                  <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                </a>{' '}
                contributors and available under the{' '}
                <a
                  href="https://creativecommons.org/licenses/by-sa/4.0/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-black dark:text-white underline decoration-black/25 dark:decoration-white/25 underline-offset-2 hover:decoration-current inline-flex items-center gap-0.5"
                >
                  <span>CC BY-SA 4.0</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>{' '}
                license.
              </p>
              <p className="text-[12px] leading-[1.55] text-neutral-500 dark:text-neutral-400">
                Wikipedia&reg; is a registered trademark of the Wikimedia Foundation, Inc. Blinga Pages is
                an independent reader and is not affiliated with or endorsed by the Wikimedia
                Foundation.
              </p>
            </div>

            {/* Services, Fonts & Open-Source Credits */}
            <div className="md:col-span-4 space-y-3">
              <h3 className="text-[13px] font-semibold text-black dark:text-white">
                Credits &amp; Attributions
              </h3>
              <ul className="space-y-2 text-[13px] text-neutral-600 dark:text-neutral-400">
                <li>
                  <span className="font-medium text-black dark:text-white">GIPHY</span>
                  <span className="mx-1.5 text-neutral-400" aria-hidden="true">·</span>
                  <span>
                    GIF search and reactions powered by{' '}
                    <a
                      href="https://giphy.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline decoration-black/25 dark:decoration-white/25 underline-offset-2 hover:text-black dark:hover:text-white"
                    >
                      GIPHY
                    </a>
                  </span>
                </li>
                <li>
                  <span className="font-medium text-black dark:text-white">Supabase &amp; WebRTC</span>
                  <span className="mx-1.5 text-neutral-400" aria-hidden="true">·</span>
                  <span>Accounts, realtime chat sync, and peer-to-peer calling</span>
                </li>
                <li>
                  <span className="font-medium text-black dark:text-white">Typography</span>
                  <span className="mx-1.5 text-neutral-400" aria-hidden="true">·</span>
                  <span>
                    Plus Jakarta Sans, DM Sans, and JetBrains Mono (SIL OFL 1.1) via Google Fonts
                  </span>
                </li>
                <li>
                  <span className="font-medium text-black dark:text-white">Open Source</span>
                  <span className="mx-1.5 text-neutral-400" aria-hidden="true">·</span>
                  <span>React, Vite, Tailwind CSS (MIT) &amp; Lucide Icons (ISC)</span>
                </li>
              </ul>
            </div>
          </div>

          <div className="pt-6 border-t border-black/[0.06] dark:border-white/[0.08] flex flex-col sm:flex-row items-center justify-between gap-4 text-[12px] text-neutral-500 dark:text-neutral-400">
            <span>&copy; 2026 Blinga Pages · Independent open-knowledge reader</span>
            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={onToggleTheme}
                className="inline-flex items-center gap-1.5 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Light mode</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Dark mode</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                className="inline-flex items-center gap-1 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
              >
                <span>Back to top</span>
                <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
