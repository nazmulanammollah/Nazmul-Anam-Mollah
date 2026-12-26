import React, { useMemo, useState } from 'react';
import { ArrowRight, Bookmark, Search } from 'lucide-react';
import { CmsSectionsRenderer, isValidCmsHex } from '../components/CmsSectionsRenderer';
import { SafeImage } from '../components/SharedUI';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { isPostLiveNow, toggleUserSavedItem } from '../services/dataService';
import type { BlogPostItem, CmsPageSnapshot } from '../types';

function slugifyTaxonomy(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\u0980-\u09ff\s-]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

interface BlogListPageProps {
  posts: BlogPostItem[];
  bookmarkedPostIds: string[];
  onBookmarkChange: (postId: string, saved: boolean) => void;
  onNavigate: (path: string) => void;
  cmsPage?: CmsPageSnapshot;
  initialCategorySlug?: string | null;
  initialTagSlug?: string | null;
}

export const BlogListPage: React.FC<BlogListPageProps> = ({
  posts,
  bookmarkedPostIds,
  onBookmarkChange,
  onNavigate,
  cmsPage,
  initialCategorySlug = null,
  initialTagSlug = null,
}) => {
  const { user } = useAuth();
  const { lang, t } = useLanguage();
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  const getTitle = (p: BlogPostItem) =>
    lang === 'bn' ? p.titleBn || p.title : p.titleEn || p.title;
  const getExcerpt = (p: BlogPostItem) =>
    lang === 'bn' ? p.excerptBn || p.excerpt : p.excerptEn || p.excerpt;
  const getCategoryLabel = (p: BlogPostItem) =>
    lang === 'bn' ? p.categoryBn || p.category : p.categoryEn || p.category;

  const publishedPosts = useMemo(
    () =>
      [...posts]
        .filter((p) => isPostLiveNow(p))
        .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || '')),
    [posts],
  );

  const activeCategorySlug = initialCategorySlug ? slugifyTaxonomy(initialCategorySlug) : null;
  const activeTagSlug = initialTagSlug ? slugifyTaxonomy(initialTagSlug) : null;

  const categories = useMemo(() => {
    const map = new Map<string, string>();
    map.set('All', lang === 'bn' ? 'সবগুলো' : 'All');
    publishedPosts.forEach((p) => {
      if (p.category) {
        map.set(p.category, getCategoryLabel(p));
      }
    });
    return Array.from(map.entries()).map(([key, label]) => ({ key, label }));
  }, [publishedPosts, lang]);

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return publishedPosts.filter((p) => {
      const catSlug = slugifyTaxonomy(p.category || '');
      const routeCatMatch = !activeCategorySlug || catSlug === activeCategorySlug;
      const routeTagMatch =
        !activeTagSlug || (p.tags || []).some((tag) => slugifyTaxonomy(tag) === activeTagSlug);
      const catMatch =
        activeCategorySlug || selectedCategory === 'All' || p.category === selectedCategory;
      const localizedTitle = getTitle(p).toLowerCase();
      const localizedExcerpt = getExcerpt(p).toLowerCase();
      const textMatch =
        !q ||
        localizedTitle.includes(q) ||
        localizedExcerpt.includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.excerpt.toLowerCase().includes(q) ||
        p.tags.some((tag) => tag.toLowerCase().includes(q)) ||
        p.keywords.some((k) => k.toLowerCase().includes(q));
      return routeCatMatch && routeTagMatch && catMatch && textMatch;
    });
  }, [publishedPosts, activeCategorySlug, activeTagSlug, selectedCategory, searchQuery, lang]);

  const handleToggleBookmark = async (e: React.MouseEvent, post: BlogPostItem) => {
    e.stopPropagation();
    if (!user) return;
    const currentlySaved = bookmarkedPostIds.includes(post.id);
    if (user.authSource === 'firebase') {
      await toggleUserSavedItem(
        user.uid,
        'bookmarks',
        {
          itemId: post.id,
          title: getTitle(post),
          slug: post.slug,
          category: getCategoryLabel(post),
          image: post.featuredImage,
        },
        currentlySaved,
      );
    }
    onBookmarkChange(post.id, !currentlySaved);
  };

  const pageStyle: React.CSSProperties = {};
  if (isValidCmsHex(cmsPage?.backgroundColor)) pageStyle.backgroundColor = cmsPage!.backgroundColor;
  if (isValidCmsHex(cmsPage?.textColor)) pageStyle.color = cmsPage!.textColor;

  const heading =
    (lang === 'bn' ? cmsPage?.titleBn || cmsPage?.titleEn : cmsPage?.titleEn) ||
    t('আইটি নিউজ, ইসলামিক গবেষণা ও টেকনোলজি ব্লগ', 'IT News, Islamic Research & Technical Guides');
  const subheading =
    (lang === 'bn' ? cmsPage?.subtitleBn || cmsPage?.subtitleEn : cmsPage?.subtitleEn) ||
    t(
      'সর্বশেষ প্রযুক্তি ও আইটি সংবাদ, কুরআন ও আধুনিক বিজ্ঞান, মোবাইল হার্ডওয়্যার-সফটওয়্যার সার্ভিসিং এবং ডিজিটাল সিকিউরিটি বিষয়ক বিস্তারিত লেখা।',
      'Latest IT and cybersecurity news, Quran & modern science reflections, smartphone hardware/software engineering, and technical guides.',
    );

  return (
    <div style={pageStyle} className="max-w-7xl mx-auto px-6 py-16 space-y-12">
      <header className="space-y-4 max-w-3xl">
        <div className="flex items-center gap-2 text-xs font-medium brand-text-accent">
          <span>{t('এডিটোরিয়াল জার্নাল', 'Editorial Journal')}</span>
          <span aria-hidden="true">&middot;</span>
          <span>
            {t(
              'আইটি নিউজ, কুরআন ও বিজ্ঞান, মোবাইল ল্যাব',
              'IT News, Quran & Science & Mobile Lab',
            )}
          </span>
        </div>
        <h1 className="font-display text-3xl sm:text-5xl font-bold theme-text-primary tracking-tight text-balance">
          {activeCategorySlug
            ? `${t('ক্যাটাগরি:', 'Category:')} ${initialCategorySlug?.replace(/-/g, ' ')}`
            : activeTagSlug
              ? `#${initialTagSlug?.replace(/-/g, ' ')}`
              : heading}
        </h1>
        <p className="text-base theme-text-secondary leading-relaxed">
          {subheading}
        </p>
        {(activeCategorySlug || activeTagSlug) && (
          <button
            type="button"
            onClick={() => onNavigate('/blog')}
            className="text-xs font-semibold brand-text-accent hover:underline"
          >
            {t('← সব আর্টিকেল দেখুন', '← View all articles')}
          </button>
        )}
      </header>

      {/* Filter & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-y theme-border py-4">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
          {categories.map((cat) => {
            const catSlug = slugifyTaxonomy(cat.key);
            const isActive = activeCategorySlug
              ? catSlug === activeCategorySlug
              : selectedCategory === cat.key && !activeTagSlug;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => {
                  if (cat.key === 'All') {
                    setSelectedCategory('All');
                    if (activeCategorySlug || activeTagSlug) onNavigate('/blog');
                  } else {
                    setSelectedCategory(cat.key);
                    onNavigate(`/category/${catSlug}`);
                  }
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'brand-btn-primary'
                    : 'theme-text-secondary hover:opacity-80'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72 shrink-0">
          <Search className="w-4 h-4 theme-text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('নিউজ, আর্টিকেল বা বিষয় খুঁজুন...', 'Search news, articles, keywords...')}
            aria-label={t('ব্লগ আর্টিকেল খুঁজুন', 'Search blog articles')}
            className="w-full pl-10 pr-4 py-2 rounded-xl border theme-input text-sm"
          />
        </div>
      </div>

      {filteredPosts.length === 0 ? (
        <div className="rounded-2xl border theme-border theme-surface-solid p-12 text-center space-y-3">
          <p className="font-display text-lg font-semibold theme-text-primary">
            {t('আপনার সার্চের সাথে কোনো আর্টিকেল মিলেনি', 'No published articles matched your search')}
          </p>
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('All');
              setSearchQuery('');
              if (activeCategorySlug || activeTagSlug) onNavigate('/blog');
            }}
            className="px-4 py-2 rounded-xl brand-btn-primary text-xs font-semibold"
          >
            {t('ফিল্টার রিসেট করুন', 'Reset Filters')}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredPosts.map((post) => {
            const isBookmarked = bookmarkedPostIds.includes(post.id);
            const title = getTitle(post);
            const excerpt = getExcerpt(post);
            const categoryLabel = getCategoryLabel(post);
            return (
              <article
                key={post.id}
                onClick={() => onNavigate(`/blog/${post.slug}`)}
                className="group cursor-pointer rounded-2xl border theme-border theme-surface-solid overflow-hidden hover:border-[var(--brand-accent)] transition-all duration-200 flex flex-col"
              >
                <div className="relative w-full aspect-[16/10] overflow-hidden theme-surface-muted shrink-0">
                  <SafeImage
                    src={post.featuredImage}
                    alt={post.imageAlt || title}
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    fallbackTitle={title}
                  />
                  {user && (
                    <button
                      type="button"
                      onClick={(e) => handleToggleBookmark(e, post)}
                      aria-label={
                        isBookmarked
                          ? t('বুকমার্ক সরান', 'Remove bookmark')
                          : t('আর্টিকেল বুকমার্ক করুন', 'Bookmark article')
                      }
                      className={`absolute top-3 right-3 w-9 h-9 rounded-xl backdrop-blur-md border flex items-center justify-center transition-colors ${
                        isBookmarked
                          ? 'brand-btn-primary'
                          : 'bg-slate-950/65 border-white/25 text-white hover:bg-slate-950/85'
                      }`}
                    >
                      <Bookmark className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="p-6 flex-1 flex flex-col justify-between space-y-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs theme-text-muted mb-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onNavigate(`/category/${slugifyTaxonomy(post.category)}`);
                        }}
                        className="font-semibold brand-text-accent hover:underline"
                      >
                        {categoryLabel}
                      </button>
                      <span aria-hidden="true">&middot;</span>
                      <span>{post.publishedAt}</span>
                      <span aria-hidden="true">&middot;</span>
                      <span className="font-mono-tabular">
                        {post.readingTimeMinutes} {t('মিনিট পাঠ', 'min read')}
                      </span>
                    </div>
                    <h2 className="font-display text-lg font-bold theme-text-primary transition-colors leading-snug">
                      {title}
                    </h2>
                    <p className="text-sm theme-text-secondary mt-2 leading-relaxed line-clamp-3">
                      {excerpt}
                    </p>
                  </div>

                  <div className="pt-3 border-t theme-border flex items-center justify-between gap-4 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
                      {post.tags.slice(0, 2).map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onNavigate(`/tag/${slugifyTaxonomy(tag)}`);
                          }}
                          className="theme-text-muted hover:text-[var(--brand-accent)] truncate"
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                    <span className="inline-flex items-center gap-1 font-semibold brand-text-accent shrink-0">
                      <span>{t('সম্পূর্ণ পড়ুন', 'Read Article')}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {cmsPage?.sections && cmsPage.sections.length > 0 && (
        <section className="border-t theme-border pt-10">
          <CmsSectionsRenderer
            sections={cmsPage.sections}
            containerWidth={cmsPage.containerWidth}
            defaultSpacing={cmsPage.spacing}
            onNavigate={onNavigate}
          />
        </section>
      )}
    </div>
  );
};
