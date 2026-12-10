// get-news-args-1209.test.mjs — Grok 2026-12-09 P0-2.
// get_news documents category=deals|permits|outages|policy and date_from/date_to, but /api/news stores Industry, AI,
// Expansion, M&A, Cooling, Power, Sustainability and reads no date parameter: "deals" came back empty with no reason
// and dates were ignored. lib/news-args.mjs maps the categories, applies the dates and says why a result is empty.
import { describe, it, expect } from 'vitest';
import { newsRequest, shapeNewsResult, fetchNews, NEWS_DATE_WIDE_LIMIT } from '../lib/news-args.mjs';

const art = (day, category = 'AI') => ({ title: `t ${day}`, published_at: new Date(day + 'T12:00:00Z').toUTCString(), category });

describe('get_news category mapping', () => {
  it('deals reads the stored M&A category and says so', () => {
    const { params, filter } = newsRequest({ category: 'deals', limit: 5 });
    expect(params.category).toBe('M&A');
    expect(filter.category).toMatch(/M&A/);
  });
  it('a stored category passes unchanged with no note', () => {
    const { params, filter } = newsRequest({ category: 'AI' });
    expect(params.category).toBe('AI');
    expect(filter.category).toBeUndefined();
  });
  it('outages / permits / policy become a keyword search', () => {
    for (const [c, kw] of [['outages', 'outage'], ['permits', 'permit'], ['policy', 'policy']]) {
      const { params, filter } = newsRequest({ category: c });
      expect(params.category).toBeUndefined();
      expect(params.query).toBe(kw);
      expect(filter.category).toMatch(/not a stored news category/);
    }
  });
});

describe('get_news date window', () => {
  it('date params are not sent to the backend and widen the page', () => {
    const { params, filter } = newsRequest({ date_from: '2026-12-01', date_to: '2026-12-02', limit: 5 });
    expect(params.date_from).toBeUndefined();
    expect(params.date_to).toBeUndefined();
    expect(params.limit).toBe(NEWS_DATE_WIDE_LIMIT);
    expect(filter).toMatchObject({ date_from: '2026-12-01', date_to: '2026-12-02', requested_limit: 5 });
  });
  it('rows outside the window are dropped and the caller limit kept', () => {
    const { filter, params } = newsRequest({ date_from: '2026-12-02', date_to: '2026-12-03', limit: 1 });
    const body = { articles: [art('2026-12-04'), art('2026-12-03'), art('2026-12-02'), art('2026-12-01')] };
    const out = shapeNewsResult(body, filter, params);
    expect(out.articles.map((a) => a.title)).toEqual(['t 2026-12-03']);
    expect(out.news_filter.date_basis).toMatch(/published_at/);
    expect(out.empty_reason).toBeUndefined();
  });
  it('pages back until a row is older than date_from', async () => {
    const days = [];
    for (let i = 0; i < 250; i += 1) days.push(art(i < 120 ? '2026-12-09' : i < 220 ? '2026-12-08' : '2026-12-07'));
    const calls = [];
    const fetchPage = async (p) => { calls.push(p.offset); return { articles: days.slice(p.offset, p.offset + p.limit) }; };
    const { params, filter } = newsRequest({ date_from: '2026-12-07', date_to: '2026-12-07', limit: 5 });
    const body = await fetchNews(fetchPage, params, filter);
    const out = shapeNewsResult(body, filter, params);
    expect(calls).toEqual([0, 100, 200]);
    expect(out.articles.length).toBe(5);
    expect(out.articles.every((a) => a.title === 't 2026-12-07')).toBe(true);
  });
});

describe('get_news date window without a limit', () => {
  it('returns at most the backend default (50), not the widened page', () => {
    const { filter, params } = newsRequest({ date_from: '2026-12-01' });
    const body = { articles: Array.from({ length: 100 }, () => art('2026-12-05')) };
    expect(shapeNewsResult(body, filter, params).articles.length).toBe(50);
  });
});

describe('get_news empty_reason', () => {
  it('zero rows name the filter', () => {
    const { filter, params } = newsRequest({ category: 'policy', date_from: '2027-01-01' });
    const out = shapeNewsResult({ articles: [art('2026-12-09')], data: [] }, filter, params);
    expect(out.articles).toEqual([]);
    expect(out.empty_reason.code).toBe('no_match_for_filters');
    expect(out.empty_reason.message).toMatch(/2027-01-01/);
  });
  it('a plain empty feed still says so', () => {
    const { filter, params } = newsRequest({ category: 'AI' });
    const out = shapeNewsResult({ articles: [] }, filter, params);
    expect(out.empty_reason).toBeTruthy();
  });
});
