import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeMovie } from '../gallery-data.js';
import {
    buildSummaryMetrics,
    calendarDays,
    formatDateSpan,
    formatPeakMonths,
    groupByMonth,
    posterAt,
    sortChronological,
    summaryColumnsForExport,
    watchedByYear,
    yearSummary,
} from '../almanac-data.js';
import { computeExportLayout } from '../almanac-export.js';

const movie = (id, date, extra = {}) => normalizeMovie({ id, title: `片${id}`, status: 'watched', watchDate: date, ...extra });

test('watched films group by the year of their latest viewing, newest first inside a year', () => {
    const years = watchedByYear([
        movie(1, '2025-03-01'),
        movie(2, '2026-01-02'),
        movie(3, '2026-09-10'),
        movie(4, null),
        normalizeMovie({ id: 5, status: 'watching', watchDate: '2026-05-05' }),
        movie(6, '2025-01-01', { watchDates: ['2025-01-01', '2026-02-02'] }),
    ]);
    assert.deepEqual([...years.keys()], ['2025', '2026']);
    assert.deepEqual(years.get('2026').map(m => m.id), [3, 6, 2]);
    assert.deepEqual(years.get('2025').map(m => m.id), [1]);
});

test('year summary counts hours, cinema visits, average, top genre, span, days and 12-month rhythm', () => {
    const drama = { genres: [{ name: '剧情' }] };
    const summary = yearSummary([
        movie(1, '2026-09-10', { rating: 10, inCinema: true, tmdb: { runtime: 100, ...drama } }),
        movie(2, '2026-08-01', { rating: 10, tmdb: { runtime: 90, ...drama } }),
        movie(3, '2026-08-01', { rating: 7, mediaType: 'tv', tmdb: { runtime: null, genres: [{ name: '恐怖' }] } }),
        movie(4, '2026-06-01', { rating: null }),
    ]);
    assert.equal(summary.count, 4);
    assert.equal(summary.hours, 3);
    assert.equal(summary.averageRating, 9);
    assert.equal(summary.perfectCount, 2);
    assert.equal(summary.cinemaCount, 1);
    assert.equal(summary.watchedDays, 3);
    assert.equal(summary.multiFilmDays, 1);
    assert.equal(summary.firstDate, '2026-06-01');
    assert.equal(summary.lastDate, '2026-09-10');
    assert.equal(summary.topGenre, '剧情');
    assert.equal(summary.topGenreShare, 67);
    assert.equal(summary.favorite.id, 1, '同分时取最近看的那部');
    assert.deepEqual(summary.topRated.map(m => m.id), [1, 2, 3]);
    assert.equal(summary.monthly.length, 12);
    assert.equal(summary.monthly[5].count, 1);
    assert.equal(summary.monthly[7].count, 2);
    assert.equal(summary.monthly[8].count, 1);
    assert.equal(summary.peakMonthCount, 2);
    assert.deepEqual(summary.peakMonths.map(item => item.key), ['08']);
    assert.deepEqual(summary.mediaCounts, { movie: 3, tv: 1, 'web-video': 0 });
    assert.equal(formatDateSpan(summary.firstDate, summary.lastDate), '2026.06.01 — 2026.09.10');
    assert.equal(formatPeakMonths(summary), '峰值 08月 · 2 部');

    const metrics = buildSummaryMetrics(summary);
    assert.equal(metrics.length, 4);
    assert.equal(metrics[0].value, '4');
    assert.equal(metrics[2].value, '9.0');
    assert.equal(metrics[3].value, '剧情');
});

test('an empty or unrated year stays safe with no NaN or invalid peaks', () => {
    const unrated = yearSummary([movie(1, '2024-01-01')]);
    assert.equal(unrated.averageRating, null);
    assert.equal(unrated.favorite, null);
    assert.equal(unrated.topGenre, null);
    assert.equal(formatDateSpan(unrated.firstDate, unrated.lastDate), '2024.01.01');

    const empty = yearSummary([]);
    assert.equal(empty.count, 0);
    assert.equal(empty.watchedDays, 0);
    assert.equal(empty.peakMonthCount, 0);
    assert.deepEqual(empty.peakMonths, []);
    assert.equal(formatPeakMonths(empty), '');
});

test('chronological sorting and monthly grouping keep same-day films as separate cards and skip empty months', () => {
    const list = [
        movie(3, '2026-08-20', { title: '片B' }),
        movie(2, '2026-01-24', { title: '片甲' }),
        movie(1, '2026-01-24', { title: '片乙' }),
    ];
    const ordered = sortChronological(list);
    assert.equal(ordered.length, 3);
    assert.equal(ordered[0].watchSortDate, '2026-01-24');
    assert.equal(ordered[1].watchSortDate, '2026-01-24');
    assert.equal(ordered[2].watchSortDate, '2026-08-20');

    const groups = groupByMonth(list);
    assert.deepEqual(groups.map(group => group.key), ['01', '08']);
    assert.equal(groups[0].films.length, 2);
    assert.equal(groups[1].films.length, 1);
});

test('calendar groups films watched on the same day', () => {
    const days = calendarDays([movie(1, '2026-01-24'), movie(2, '2026-01-24'), movie(3, '2026-02-05')]);
    assert.deepEqual(days.get('01-24').map(m => m.id), [1, 2]);
    assert.deepEqual(days.get('02-05').map(m => m.id), [3]);
});

test('poster sizes only change for TMDB images', () => {
    assert.equal(posterAt('https://image.tmdb.org/t/p/w500/a.jpg', 'w92'), 'https://image.tmdb.org/t/p/w92/a.jpg');
    assert.equal(posterAt('movie_posters/placeholder.png', 'w92'), 'movie_posters/placeholder.png');
});

test('export layout computes non-overlapping 2x grids for landscape and portrait modes', () => {
    const sample = Array.from({ length: 41 }, (_, i) =>
        movie(i + 1, `2026-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 25) + 1).padStart(2, '0')}`),
    );
    assert.equal(summaryColumnsForExport(41, 'landscape'), 8);
    assert.equal(summaryColumnsForExport(41, 'portrait'), 4);

    const landscape = computeExportLayout({ list: sample, layout: 'landscape', order: 'time' });
    assert.equal(landscape.width, 1600);
    assert.equal(landscape.scale, 2);
    assert.equal(landscape.sections[0].cards.length, 41);
    assert.ok(landscape.height > landscape.wallStartY);

    const portrait = computeExportLayout({ list: sample, layout: 'portrait', order: 'month' });
    assert.equal(portrait.width, 900);
    assert.equal(portrait.scale, 2);
    assert.equal(portrait.sections.length, 12);
    const totalCards = portrait.sections.reduce((sum, sec) => sum + sec.cards.length, 0);
    assert.equal(totalCards, 41);
    assert.ok(portrait.height > landscape.height);
});
