// news-args.mjs — get_news arguments the backend can answer (Grok 2026-12-09 P0-2).
//
// The tool documents category=deals|permits|outages|policy|AI and date_from/date_to, but /api/news stores the
// categories Industry, AI, Expansion, M&A, Cooling, Power, Sustainability (matched with ILIKE) and reads no date
// parameter at all. So "deals" returned 0 rows with no reason and the dates were silently ignored.
//   * a documented category is mapped to the stored one (deals -> M&A); one with no stored category (permits,
//     outages, policy) becomes a keyword search on title and summary, said in news_filter.
//   * date_from / date_to are applied here, over the rows the backend returned (newest first, a wider page read
//     when a date is given), and said in news_filter.
//   * zero rows carry empty_reason naming the filter that emptied it.
// Pure; no I/O.

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

export const STORED_NEWS_CATEGORIES = Object.freeze(['Industry', 'AI', 'Expansion', 'M&A', 'Cooling', 'Power', 'Sustainability']);

// Documented or common names -> the stored category.
const CATEGORY_MAP = Object.freeze({
  deals: 'M&A', deal: 'M&A', 'm&a': 'M&A', ma: 'M&A', 'mergers': 'M&A', acquisitions: 'M&A', transactions: 'M&A',
  ai: 'AI', industry: 'Industry', expansion: 'Expansion', expansions: 'Expansion', construction: 'Expansion',
  cooling: 'Cooling', power: 'Power', energy: 'Power', sustainability: 'Sustainability', esg: 'Sustainability',
});
// Documented categories with no stored category: read as a keyword on title and summary.
const KEYWORD_MAP = Object.freeze({ permits: 'permit', permit: 'permit', permitting: 'permit', outages: 'outage',
  outage: 'outage', policy: 'policy', regulation: 'regulat', regulatory: 'regulat' });

export const NEWS_DATE_WIDE_LIMIT = 100;
export const NEWS_DATE_MAX_PAGES = 8;
export const NEWS_DEFAULT_LIMIT = 50;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
function dayOf(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s || !DAY_RE.test(s.slice(0, 10))) return null;
  const t = Date.parse(s.slice(0, 10) + 'T00:00:00Z');
  return Number.isFinite(t) ? s.slice(0, 10) : null;
}

/** { params, filter } — the backend params to send and what was done to the caller's args. Never throws. */
export function newsRequest(a) {
  const args = isObj(a) ? { ...a } : {};
  const filter = {};
  const cat = typeof args.category === 'string' ? args.category.trim() : '';
  if (cat) {
    const key = cat.toLowerCase();
    const stored = STORED_NEWS_CATEGORIES.find((c) => c.toLowerCase() === key) || CATEGORY_MAP[key] || null;
    if (stored) {
      args.category = stored;
      if (stored !== cat) filter.category = `"${cat}" read as the stored category "${stored}"`;
    } else if (KEYWORD_MAP[key]) {
      delete args.category;
      const kw = KEYWORD_MAP[key];
      if (!(typeof args.query === 'string' && args.query.trim())) {
        args.query = kw;
        filter.category = `"${cat}" is not a stored news category (stored: ${STORED_NEWS_CATEGORIES.join(', ')}); read as the keyword "${kw}" in titles and summaries`;
      } else {
        filter.category = `"${cat}" is not a stored news category (stored: ${STORED_NEWS_CATEGORIES.join(', ')}); not applied, the query "${args.query.trim()}" was used`;
      }
    } else {
      filter.category = `"${cat}" is not a stored news category; stored categories are ${STORED_NEWS_CATEGORIES.join(', ')}`;
    }
  }
  const from = dayOf(args.date_from), to = dayOf(args.date_to);
  for (const k of ['date_from', 'date_to']) delete args[k];
  const limit = Number.isFinite(Number(a && a.limit)) && Number(a.limit) > 0 ? Math.floor(Number(a.limit)) : null;
  if (from || to) {
    filter.date_from = from || null;
    filter.date_to = to || null;
    filter.requested_limit = limit || NEWS_DEFAULT_LIMIT;   // the backend's own default when none was asked: never the widened page
    args.limit = Math.max(limit || 0, NEWS_DATE_WIDE_LIMIT);
    if (args.offset == null) args.offset = 0;
  }
  const badDate = ['date_from', 'date_to'].filter((k) => isObj(a) && a[k] != null && String(a[k]).trim() && !dayOf(String(a[k])));
  if (badDate.length) filter.date_ignored = `${badDate.join(' and ')} not read: use YYYY-MM-DD`;
  return { params: args, filter };
}

function rowDay(r) {
  if (!isObj(r)) return null;
  const v = r.published_at || r.date || r.published;
  if (typeof v !== 'string' || !v.trim()) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

const ROW_KEYS = ['articles', 'data'];

/**
 * Reads /api/news through `fetchPage(params)`. With a date window, pages back (newest first, NEWS_DATE_WIDE_LIMIT a page,
 * at most NEWS_DATE_MAX_PAGES) until a row is older than date_from, so a window a few days back is reached. Returns the
 * first page's body with every page's rows; filter.rows_read says how many rows were read. Never throws past fetchPage.
 */
export async function fetchNews(fetchPage, params, filter) {
  const first = await fetchPage(params);
  if (!isObj(first) || !isObj(filter) || !(filter.date_from || filter.date_to)) return first;
  const rows = { articles: Array.isArray(first.articles) ? [...first.articles] : null, data: Array.isArray(first.data) ? [...first.data] : null };
  const main = () => rows.articles || rows.data || [];
  const oldest = () => { const r = main(); return r.length ? rowDay(r[r.length - 1]) : null; };
  let page = first, pages = 1;
  const stop = filter.date_from || filter.date_to;
  while (pages < NEWS_DATE_MAX_PAGES && page) {
    const got = Array.isArray(page.articles) ? page.articles.length : Array.isArray(page.data) ? page.data.length : 0;
    if (got < (Number(params.limit) || NEWS_DATE_WIDE_LIMIT)) break;
    const o = oldest();
    if (!o || o < stop) break;
    page = await fetchPage({ ...params, offset: (Number(params.offset) || 0) + pages * (Number(params.limit) || NEWS_DATE_WIDE_LIMIT) });
    pages += 1;
    if (!isObj(page)) break;
    for (const k of ROW_KEYS) if (rows[k] && Array.isArray(page[k])) rows[k].push(...page[k]);
  }
  filter.rows_read = main().length;
  return { ...first, ...(rows.articles ? { articles: rows.articles } : {}), ...(rows.data ? { data: rows.data } : {}) };
}

/** The backend body with the date window applied, news_filter said, and empty_reason on zero rows. Never throws. */
export function shapeNewsResult(body, filter, args = {}) {
  try {
    if (!isObj(body) || !isObj(filter)) return body;
    const out = { ...body };
    const from = filter.date_from || null, to = filter.date_to || null;
    let outside = 0, undated = 0;
    if (from || to) {
      for (const k of ROW_KEYS) {
        if (!Array.isArray(out[k])) continue;
        let kept = out[k].filter((r) => {
          const d = rowDay(r);
          if (!d) { if (k === 'articles') undated += 1; return false; }
          const ok = (!from || d >= from) && (!to || d <= to);
          if (!ok && k === 'articles') outside += 1;
          return ok;
        });
        if (filter.requested_limit) kept = kept.slice(0, filter.requested_limit);
        out[k] = kept;
      }
    }
    const nf = { ...filter };
    delete nf.requested_limit;
    delete nf.rows_read;
    if (from || to) {
      nf.date_basis = `published_at, applied by DC Hub over the ${filter.rows_read || NEWS_DATE_WIDE_LIMIT} newest matching rows read`
        + (outside ? `; ${outside} outside the window dropped` : '') + (undated ? `; ${undated} with no readable date dropped` : '');
    }
    if (Object.keys(nf).length) out.news_filter = nf;
    const rows = Array.isArray(out.articles) ? out.articles : (Array.isArray(out.data) ? out.data : null);
    if (rows && rows.length === 0 && !out.empty_reason) {
      const why = [];
      if (filter.category) why.push(`category: ${filter.category}`);
      else if (args && args.category) why.push(`no article in the category "${args.category}"`);
      if (from || to) why.push(`no article published ${from ? `from ${from}` : ''}${from && to ? ' ' : ''}${to ? `to ${to}` : ''} among the ${filter.rows_read || NEWS_DATE_WIDE_LIMIT} newest matching rows read`);
      if (!(from || to) && !filter.category && args && typeof args.query === 'string' && args.query.trim()) why.push(`no title or summary matches "${args.query.trim()}"`);
      if (args && args.source) why.push(`no article from the source "${args.source}"`);
      out.empty_reason = { code: why.length ? 'no_match_for_filters' : 'no_rows',
        message: (why.length ? why.join('; ') : 'the news feed returned no rows') + `. Stored categories include ${STORED_NEWS_CATEGORIES.join(', ')}.` };
    }
    return out;
  } catch (_e) { return body; }
}
