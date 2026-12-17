// 观影年鉴的纯数据计算，输入是 gallery-data.js 的 normalizeMovie 结果
const TMDB_SIZE = /\/t\/p\/w\d+\//;

export function posterAt(url, size) {
    return typeof url === 'string' && url.includes('image.tmdb.org') ? url.replace(TMDB_SIZE, `/t/p/${size}/`) : url;
}

export function watchedByYear(movies) {
    const years = new Map();
    movies
        .filter(movie => movie.category === 'watched' && movie.watchSortDate)
        .sort((a, b) => b.watchSortDate.localeCompare(a.watchSortDate))
        .forEach(movie => {
            const year = movie.watchSortDate.slice(0, 4);
            years.set(year, [...(years.get(year) || []), movie]);
        });
    return new Map([...years].sort(([a], [b]) => a.localeCompare(b)));
}

export function sortChronological(list) {
    return [...list].sort((a, b) =>
        (a.watchSortDate || '').localeCompare(b.watchSortDate || '')
        || (a.title || '').localeCompare(b.title || '', 'zh-CN')
        || String(a.key || '').localeCompare(String(b.key || ''))
    );
}

export function groupByMonth(list) {
    const ordered = sortChronological(list);
    const buckets = new Map();
    ordered.forEach(movie => {
        const key = (movie.watchSortDate || '').slice(5, 7);
        const month = Number(key);
        if (!Number.isInteger(month) || month < 1 || month > 12) return;
        if (!buckets.has(key)) buckets.set(key, { month, key, label: `${key}月`, films: [] });
        buckets.get(key).films.push(movie);
    });
    return [...buckets.values()].sort((a, b) => a.month - b.month);
}

export function formatDateSpan(firstDate, lastDate) {
    if (!firstDate && !lastDate) return '';
    const start = (firstDate || lastDate).replaceAll('-', '.');
    const end = (lastDate || firstDate).replaceAll('-', '.');
    return start === end ? start : `${start} — ${end}`;
}

export function formatPeakMonths(summary) {
    if (!summary?.peakMonthCount || !summary.peakMonths?.length) return '';
    const labels = summary.peakMonths.map(item => item.label).join(' / ');
    return summary.peakMonths.length > 1
        ? `峰值 ${labels} · 各 ${summary.peakMonthCount} 部`
        : `峰值 ${labels} · ${summary.peakMonthCount} 部`;
}

export function buildSummaryMetrics(summary) {
    if (!summary) return [];
    const { movie = 0, tv = 0, 'web-video': webVideo = 0 } = summary.mediaCounts || {};
    const mediaParts = [
        movie ? `${movie} 电影` : '',
        tv ? `${tv} 剧集` : '',
        webVideo ? `${webVideo} 视频` : '',
    ].filter(Boolean);
    const countSub = mediaParts.length > 1
        ? mediaParts.join(' · ')
        : summary.multiFilmDays > 0
            ? `含 ${summary.multiFilmDays} 天连看多部`
            : `${summary.watchedDays} 个观影日`;

    const hoursMetric = {
        label: '银幕时长',
        value: summary.hours > 0 ? String(summary.hours) : '—',
        unit: summary.hours > 0 ? '小时' : '',
        sub: summary.cinemaCount > 0 ? `影院观影 ${summary.cinemaCount} 次` : '全部居家观影',
        isText: summary.hours <= 0,
    };

    const ratingMetric = {
        label: '个人均分',
        value: summary.averageRating != null ? summary.averageRating.toFixed(1) : '未评分',
        unit: summary.averageRating != null ? '/ 10' : '',
        sub: summary.perfectCount > 0
            ? `满分 10 分共 ${summary.perfectCount} 部`
            : summary.ratedCount > 0
                ? `已评分 ${summary.ratedCount} 部`
                : '暂未打分',
        isText: summary.averageRating == null,
    };

    const genreMetric = {
        label: '常看类型',
        value: summary.topGenre || '—',
        unit: '',
        sub: summary.favorite
            ? `最爱《${summary.favorite.title}》`
            : summary.topGenreShare > 0
                ? `占全年 ${summary.topGenreShare}%`
                : '暂无类型记录',
        isText: true,
    };

    return [
        {
            label: '本年观影',
            value: String(summary.count),
            unit: '部',
            sub: countSub,
            isText: false,
        },
        hoursMetric,
        ratingMetric,
        genreMetric,
    ];
}

export function summaryColumnsForExport(count, layout = 'landscape') {
    if (layout === 'portrait') {
        if (count <= 2) return 2;
        if (count <= 12) return 3;
        if (count <= 48) return 4;
        if (count <= 90) return 5;
        return 6;
    }
    if (count <= 4) return 4;
    if (count <= 12) return 6;
    if (count <= 56) return 8;
    if (count <= 96) return 10;
    return 11;
}

export function yearSummary(list) {
    const items = Array.isArray(list) ? list : [];
    const rated = items.filter(movie => movie.personalRating != null);
    const genres = new Map();
    const dayCounts = new Map();
    const monthCounts = Array(12).fill(0);
    const mediaCounts = { movie: 0, tv: 0, 'web-video': 0 };
    const dates = [];

    items.forEach(movie => {
        const genre = movie.tmdb?.genres?.[0]?.name;
        if (genre) genres.set(genre, (genres.get(genre) || 0) + 1);
        const date = movie.watchSortDate;
        if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
            dates.push(date);
            dayCounts.set(date, (dayCounts.get(date) || 0) + 1);
            const monthIndex = Number(date.slice(5, 7)) - 1;
            if (monthIndex >= 0 && monthIndex < 12) monthCounts[monthIndex]++;
        }
        const media = movie.mediaType || 'movie';
        if (media in mediaCounts) mediaCounts[media]++;
    });

    dates.sort();
    const sortedGenres = [...genres].sort((a, b) => b[1] - a[1]);
    const genreTotal = sortedGenres.reduce((sum, [, count]) => sum + count, 0);
    const favorite = [...rated].sort((a, b) => b.personalRating - a.personalRating || b.watchSortDate.localeCompare(a.watchSortDate))[0] || null;
    const monthly = monthCounts.map((count, index) => {
        const key = String(index + 1).padStart(2, '0');
        return { month: index + 1, key, label: `${key}月`, count };
    });
    const peakMonthCount = Math.max(0, ...monthCounts);
    const peakMonths = peakMonthCount > 0 ? monthly.filter(item => item.count === peakMonthCount) : [];

    return {
        count: items.length,
        hours: Math.round(items.reduce((sum, movie) => sum + (movie.tmdb?.runtime || 0), 0) / 60),
        averageRating: rated.length ? rated.reduce((sum, movie) => sum + movie.personalRating, 0) / rated.length : null,
        ratedCount: rated.length,
        perfectCount: rated.filter(movie => movie.personalRating === 10).length,
        highRatedCount: rated.filter(movie => movie.personalRating >= 9).length,
        cinemaCount: items.filter(movie => movie.inCinema).length,
        watchedDays: dayCounts.size,
        multiFilmDays: [...dayCounts.values()].filter(count => count > 1).length,
        firstDate: dates[0] || null,
        lastDate: dates.at(-1) || null,
        topGenre: sortedGenres[0]?.[0] || null,
        topGenreCount: sortedGenres[0]?.[1] || 0,
        topGenreShare: genreTotal ? Math.round((sortedGenres[0][1] / genreTotal) * 100) : 0,
        favorite,
        topRated: [...rated].sort((a, b) => b.personalRating - a.personalRating || b.watchSortDate.localeCompare(a.watchSortDate)).slice(0, 6),
        genres: sortedGenres,
        monthly,
        peakMonthCount,
        peakMonths,
        mediaCounts,
    };
}

export function calendarDays(list) {
    const days = new Map();
    list.forEach(movie => {
        const key = movie.watchSortDate.slice(5);
        days.set(key, [...(days.get(key) || []), movie]);
    });
    return days;
}
