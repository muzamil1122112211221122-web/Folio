import {
  ArticleMediaItem,
  CitationItem,
  InfoboxData,
  InfoboxRow,
  WikiSection,
} from '../types/wiki';

interface ParseResult {
  cleanHtml: string;
  plainTextForSpeech: string;
  wordCount: number;
  readingTimeMinutes: number;
  infobox: InfoboxData | null;
  citations: Record<string, CitationItem>;
  citationList: CitationItem[];
  mediaGallery: ArticleMediaItem[];
  sections: WikiSection[];
}

function normalizeImageUrl(src: string | null): string | null {
  if (!src) return null;
  if (src.startsWith('//')) return `https:${src}`;
  if (src.startsWith('/')) return `https://en.wikipedia.org${src}`;
  return src;
}

function extractWikiTitleFromHref(href: string): string | null {
  // Matches /wiki/Article_Name or https://en.wikipedia.org/wiki/Article_Name
  const match = href.match(/\/wiki\/([^#?]+)/);
  if (!match) return null;
  const raw = decodeURIComponent(match[1]);
  // Filter out special MediaWiki namespaces
  const ignoredPrefixes = [
    'File:',
    'Special:',
    'Wikipedia:',
    'Help:',
    'Category:',
    'Portal:',
    'Template:',
    'Template_talk:',
    'Talk:',
    'Module:',
    'User:',
  ];
  if (ignoredPrefixes.some((p) => raw.startsWith(p))) {
    return null;
  }
  return raw.replace(/_/g, ' ');
}

export function parseWikiHtml(
  rawHtml: string,
  apiSections: WikiSection[],
  lang: string
): ParseResult {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');
  const root = doc.querySelector('.mw-parser-output') || doc.body;

  // 1. Extract Citations before stripping references
  const citations: Record<string, CitationItem> = {};
  const citationList: CitationItem[] = [];
  const citeNotes = root.querySelectorAll('li[id^="cite_note-"]');
  citeNotes.forEach((li, idx) => {
    const id = li.getAttribute('id') || '';
    const refTextEl = li.querySelector('.reference-text') || li;
    const refClone = refTextEl.cloneNode(true) as HTMLElement;
    refClone.querySelectorAll('style, script').forEach((n) => n.remove());
    const text = (refClone.textContent || '').replace(/\s+/g, ' ').trim();
    const externalAnchor = refTextEl.querySelector('a.external, a[href^="http"]');
    const url = externalAnchor?.getAttribute('href') || undefined;
    if (id && text) {
      const item: CitationItem = {
        id,
        number: String(idx + 1),
        text,
        url,
      };
      citations[id] = item;
      citationList.push(item);
    }
  });

  // 2. Extract Infobox into structured card data
  let infobox: InfoboxData | null = null;
  const infoboxEl = root.querySelector('table.infobox');
  if (infoboxEl) {
    const captionEl = infoboxEl.querySelector('caption, th.infobox-above');
    const title = captionEl?.textContent?.replace(/\s+/g, ' ').trim();
    const imgEl = infoboxEl.querySelector('td.infobox-image img, img');
    const imgSrc = normalizeImageUrl(imgEl?.getAttribute('src') || null);
    const imgCaption = infoboxEl
      .querySelector('.infobox-caption')
      ?.textContent?.replace(/\s+/g, ' ')
      .trim();

    const rows: InfoboxRow[] = [];
    infoboxEl.querySelectorAll('tr').forEach((tr) => {
      const th = tr.querySelector('th.infobox-label, th[scope="row"]');
      const td = tr.querySelector('td.infobox-data, td');
      if (th && td && !tr.querySelector('.infobox-image')) {
        const label = (th.textContent || '').replace(/\s+/g, ' ').trim();
        // Clean citation markers from infobox values and separate list/line-break items with commas
        const tdClone = td.cloneNode(true) as HTMLElement;
        tdClone.querySelectorAll('sup.reference, style, script').forEach((n) => n.remove());
        tdClone.querySelectorAll('br').forEach((br) => {
          br.replaceWith(doc.createTextNode(', '));
        });
        tdClone.querySelectorAll('li, p, div').forEach((block) => {
          if (block.querySelector('li, p, div')) return;
          const txt = (block.textContent || '').trim();
          if (txt && !/[,.;:!?]$/.test(txt)) {
            block.appendChild(doc.createTextNode(', '));
          } else if (txt) {
            block.appendChild(doc.createTextNode(' '));
          }
        });
        const value = (tdClone.textContent || '')
          .replace(/\s+/g, ' ')
          .replace(/,\s*,+/g, ',')
          .replace(/\s+,/g, ',')
          .replace(/,\s*$/, '')
          .trim();
        if (label && value && rows.length < 18) {
          rows.push({ label, value });
        }
      }
    });

    if (title || imgSrc || rows.length > 0) {
      infobox = {
        title,
        image: imgSrc
          ? {
              src: imgSrc,
              alt: imgEl?.getAttribute('alt') || title || 'Article illustration',
              caption: imgCaption,
            }
          : undefined,
        rows,
      };
    }
  }

  // 3. Remove noisy Wikipedia chrome & clutter
  const selectorsToRemove = [
    'script',
    'style',
    'noscript',
    'iframe',
    'table.infobox',
    '.mw-editsection',
    '.ambox',
    '.mbox-small',
    '.navbox',
    '.vertical-navbox',
    '.sistersitebox',
    '.noprint',
    '.mw-empty-elt',
    '#toc',
    '.toc',
    '.reflist',
    '.refbegin',
    '.mw-references-wrap',
    '.catlinks',
    '.metadata',
    '.shortdescription',
    '.nomobile',
    '.side-box',
  ];
  selectorsToRemove.forEach((sel) => {
    root.querySelectorAll(sel).forEach((el) => el.remove());
  });

  // Remove empty "References", "External links", "Notes", "Further reading" trailing headings if empty
  const headingsToClean = ['References', 'Notes', 'External links', 'Further reading', 'Sources', 'Citations'];
  root.querySelectorAll('h2, .mw-heading2').forEach((headingWrapper) => {
    const headingText = (headingWrapper.textContent || '').trim();
    if (headingsToClean.some((t) => headingText.toLowerCase() === t.toLowerCase())) {
      // Remove the heading and any empty trailing elements until next h2
      let next = headingWrapper.nextElementSibling;
      while (next && !next.matches('h2, .mw-heading2')) {
        const toRemove = next;
        next = next.nextElementSibling;
        if (
          toRemove.matches('ul, ol, div, p') &&
          (toRemove.textContent?.trim().length === 0 || headingText === 'References' || headingText === 'External links')
        ) {
          toRemove.remove();
        }
      }
      if (headingText === 'References' || headingText === 'Citations' || headingText === 'External links') {
        headingWrapper.remove();
      }
    }
  });

  // 4. Unwrap MediaWiki .mw-heading divs into clean h2/h3/h4 tags with matching anchors
  root.querySelectorAll('.mw-heading').forEach((wrapper) => {
    const h = wrapper.querySelector('h2, h3, h4, h5, h6');
    if (h) {
      wrapper.replaceWith(h);
    }
  });

  // 5. Collect media gallery & sanitize figures / images
  const mediaGallery: ArticleMediaItem[] = [];
  if (infobox?.image) {
    mediaGallery.push({
      src: infobox.image.src,
      alt: infobox.image.alt,
      caption: infobox.image.caption,
    });
  }

  root.querySelectorAll('img').forEach((img) => {
    const rawSrc = img.getAttribute('src');
    const normalized = normalizeImageUrl(rawSrc);
    if (!normalized || normalized.includes('Red_pog') || normalized.includes('Symbol_') || Number(img.getAttribute('width')) < 24) {
      // Remove tiny UI icons
      const parentFigure = img.closest('figure');
      if (parentFigure && parentFigure.querySelectorAll('img').length <= 1) {
        parentFigure.remove();
      } else {
        img.remove();
      }
      return;
    }

    // Upgrade thumbnail to cleaner resolution if possible
    img.setAttribute('src', normalized);
    img.setAttribute('loading', 'lazy');
    img.setAttribute('referrerpolicy', 'no-referrer');
    img.removeAttribute('srcset');
    img.removeAttribute('width');
    img.removeAttribute('height');
    img.setAttribute('data-gallery-src', normalized);

    const figure = img.closest('figure');
    const caption = figure?.querySelector('figcaption')?.textContent?.replace(/\s+/g, ' ').trim();
    const alt = img.getAttribute('alt') || caption || 'Article media';

    if (!mediaGallery.some((m) => m.src === normalized)) {
      mediaGallery.push({ src: normalized, alt, caption });
    }
  });

  // 6. Sanitize and enrich links
  root.querySelectorAll('a').forEach((a) => {
    const href = a.getAttribute('href') || '';

    // Citation anchor (#cite_note-...)
    if (href.startsWith('#cite_note-')) {
      const citeId = href.slice(1);
      if (citations[citeId]) {
        a.setAttribute('data-citation-id', citeId);
        a.setAttribute('href', `#${citeId}`);
        a.setAttribute('role', 'button');
        a.setAttribute('title', `View source ${citations[citeId].number}`);
        a.textContent = `[${citations[citeId].number}]`;
        return;
      }
    }

    // Internal Wikipedia article link
    if (href.startsWith('/wiki/') || href.includes('.wikipedia.org/wiki/')) {
      const wikiTitle = extractWikiTitleFromHref(href);
      if (wikiTitle) {
        a.setAttribute('data-wiki-title', wikiTitle);
        a.setAttribute('href', `#article/${encodeURIComponent(lang)}/${encodeURIComponent(wikiTitle)}`);
        return;
      }
      // File or special link: point to Wikipedia directly
      const fullHref = href.startsWith('/') ? `https://${lang}.wikipedia.org${href}` : href;
      a.setAttribute('href', fullHref);
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
      a.classList.add('folio-ext-link');
      return;
    }

    // Section anchor link
    if (href.startsWith('#')) {
      return;
    }

    // External link
    if (href.startsWith('http') || href.startsWith('//')) {
      const fullHref = href.startsWith('//') ? `https:${href}` : href;
      a.setAttribute('href', fullHref);
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
      a.classList.add('folio-ext-link');
      return;
    }

    // Fallback: unwrap unusable links
    a.replaceWith(doc.createTextNode(a.textContent || ''));
  });

  // 7. Wrap tables cleanly & strip risky inline attributes
  root.querySelectorAll('table').forEach((table) => {
    table.removeAttribute('style');
    table.removeAttribute('bgcolor');
    table.removeAttribute('border');
    const wrap = doc.createElement('div');
    wrap.className = 'folio-table-wrap';
    table.parentNode?.insertBefore(wrap, table);
    wrap.appendChild(table);
  });

  root.querySelectorAll('*').forEach((el) => {
    // Strip inline event handlers and noisy inline styles
    Array.from(el.attributes).forEach((attr) => {
      if (attr.name.startsWith('on') || attr.name === 'style') {
        el.removeAttribute(attr.name);
      }
    });
  });

  // 8. Filter sections to only those still present in DOM
  const validSections = apiSections.filter((s) => {
    const target = root.querySelector(`[id="${CSS.escape(s.anchor)}"]`);
    return Boolean(target);
  });

  // 9. Compute plain text for speech & reading time
  const proseClone = root.cloneNode(true) as HTMLElement;
  proseClone.querySelectorAll('sup, table, figcaption').forEach((n) => n.remove());
  proseClone.querySelectorAll('h1, h2, h3, h4, h5, h6, p, li, blockquote').forEach((el) => {
    const txt = (el.textContent || '').trim();
    if (txt && !/[.!?…:;]$/.test(txt)) {
      el.appendChild(doc.createTextNode(el.matches('li') ? ', ' : '. '));
    } else if (txt) {
      el.appendChild(doc.createTextNode(' '));
    }
  });
  const plainTextForSpeech = (proseClone.textContent || '').replace(/\s+/g, ' ').trim();
  const wordCount = plainTextForSpeech ? plainTextForSpeech.split(/\s+/).length : 0;
  const readingTimeMinutes = Math.max(1, Math.round(wordCount / 225));

  return {
    cleanHtml: root.innerHTML,
    plainTextForSpeech,
    wordCount,
    readingTimeMinutes,
    infobox,
    citations,
    citationList,
    mediaGallery,
    sections: validSections,
  };
}
