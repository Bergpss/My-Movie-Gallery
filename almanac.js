import { normalizeMovie, selectMovies, PLACEHOLDER } from './gallery-data.js?v=20261217-2';
import {
    buildSummaryMetrics,
    calendarDays,
    formatDateSpan,
    formatPeakMonths,
    groupByMonth,
    posterAt,
    sortChronological,
    watchedByYear,
    yearSummary,
} from './almanac-data.js?v=20261217-2';
import { formatWatchPeriod } from './watch-dates.js?v=20261217-2';

window.__bergAlmanacBooted = true;
const DATA_FETCH_TIMEOUT_MS = 15000;

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
const labels = { watched: '看过', watching: '正在看', wishlist: '想看', discover: '发现', recap: '看过解说', dropped: '弃剧' };
const typeLabels = { movie: '电影', tv: '剧集', 'web-video': '网络视频' };
const state = {
    status: 'home',
    type: 'all',
    query: '',
    year: null,
    wall: true,
    summaryOrder: 'time',
    exportLayout: 'landscape',
    highlightMonth: null,
};
let exporting = false;
let exportGeneration = 0;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let memories = [];
let memoryIndex = 0;
let selection = [];
let movies = [];
let years = new Map();
let recommendations = [];
let dataLoading = true;
let dataError = false;
let dataErrorReason = '';
let dataLoadGeneration = 0;
let recommendationState = 'idle';
let recommendationMessage = '';
let lastFocus = null;

const typeLabel = movie => typeLabels[movie.mediaType] || '电影';
const genreNames = movie => (movie.tmdb?.genres || []).map(genre => genre.name).filter(Boolean);
const findMovie = key => [...movies, ...recommendations].find(movie => movie.key === key);

function render() {
    const almanac = state.status === 'home' && !state.query && !dataError;
    $('almanac').hidden = dataLoading || !almanac;
    $('list-view').hidden = dataLoading || almanac;
    document.querySelectorAll('[data-status]').forEach(button => {
        if (button.dataset.status === state.status) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
    });
    $('feedback').textContent = dataLoading ? '正在翻开你的观影年鉴…'
        : state.status === 'discover' ? recommendationMessage : '';
    const bootFallback = $('boot-fallback');
    if (bootFallback && !dataLoading) bootFallback.hidden = true;
    const watchedCount = movies.filter(movie => movie.category === 'watched').length;
    $('collection-count').textContent = dataLoading ? '' : `共收藏 ${movies.length} 部 · 看过 ${watchedCount} 部`;
    if (dataLoading) return;
    if (almanac) renderHome();
    else renderList();
}

function renderHome() {
    const watched = selectMovies(movies);
    const wishlist = selectMovies(movies, { status: 'wishlist' });
    $('counts').innerHTML = `<span>收藏 ${movies.length} 部</span>
        <button data-go="watched">看过 ${watched.length} 部</button>
        <button data-go="wishlist">想看 ${wishlist.length} 部</button>
        ${years.size ? '<a href="#archive">观影年鉴 ↓</a>' : ''}`;
    $('recent-section').hidden = !watched.length;
    $('recent').innerHTML = watched.slice(0, 24).map((movie, index) => posterCard(movie, index < 6)).join('');
    $('recent').scrollLeft = 0;
    updateArrows();
    memories = watched.filter(m => m.note?.trim() && m.tmdb?.backdrop_path);
    $('memory').hidden = !memories.length;
    if (memories.length) showMemory();
    renderNow();
    $('archive').hidden = $('annual').hidden = !years.size;
    if (years.size) renderAlmanac();
}

function showMemory() {
    const movie = memories[memoryIndex % memories.length];
    $('another').hidden = memories.length < 2;
    $('story').dataset.key = movie.key;
    $('story').innerHTML = `<img loading="lazy" alt="" src="https://image.tmdb.org/t/p/w1280${esc(movie.tmdb.backdrop_path)}">
        <span class="quotation">“${esc(movie.note)}”</span>
        <span class="byline"><strong>${esc(movie.title)}</strong> ${esc(movie.tmdb.directors?.join('、'))}
        <time>${esc(movie.watchSortDate.replaceAll('-', '.'))}</time>
        ${movie.personalRating == null ? '' : '<b>★ ' + movie.personalRating + '/10</b>'}</span>`;
}

function updateArrows() {
    const strip = $('recent');
    $('prev').disabled = strip.scrollLeft < 2;
    $('next').disabled = strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 2;
}

function stepReel(direction) {
    const strip = $('recent');
    const step = strip.firstElementChild.offsetWidth + parseFloat(getComputedStyle(strip).columnGap);
    strip.scrollBy({ left: direction * step * Math.round(strip.clientWidth / step), behavior: reduced.matches ? 'instant' : 'smooth' });
}

function renderNow() {
    const watching = selectMovies(movies, { status: 'watching' });
    $('now-section').hidden = watching.length === 0;
    $('now-count').textContent = `${watching.length} 部`;
    $('now').dataset.count = String(Math.min(watching.length, 3));
    $('now').innerHTML = watching.map(movie => `<button data-key="${esc(movie.key)}" aria-label="查看《${esc(movie.title)}》">
        <img loading="lazy" alt="" src="${esc(movie.tmdb?.backdrop_path ? `https://image.tmdb.org/t/p/w780${movie.tmdb.backdrop_path}` : movie.poster)}">
        <p>${esc(movie.title)}<span>${typeLabel(movie)}${genreNames(movie)[0] ? ' · ' + esc(genreNames(movie)[0]) : ''}</span></p>
    </button>`).join('');
}

function renderAlmanac() {
    if (!years.has(state.year)) state.year = [...years.keys()].at(-1);
    const year = state.year;
    const list = years.get(year);
    const summary = yearSummary(list);
    const max = Math.max(...[...years.values()].map(items => items.length));

    $('year').textContent = year;
    $('year-bars').innerHTML = [...years].map(([y, items]) => `<button data-year="${y}" aria-pressed="${y === year}" aria-label="${y} 年，${items.length} 部">
        <span class="n">${items.length}</span><span class="bar" style="height:${(items.length / max) * 100}%"></span><span class="y">’${y.slice(2)}</span></button>`).join('');

    $('summary').innerHTML = `这一年，看了<em>${summary.count}</em>部片，在银幕前度过<em>${summary.hours}</em>小时。`
        + (summary.averageRating != null ? `平均给出<em>${summary.averageRating.toFixed(1)}</em>分，` : '')
        + (summary.cinemaCount ? `其中<em>${summary.cinemaCount}</em>次走进影院。` : '全部在家里看完。')
        + (summary.topGenre ? `看得最多的是<b>${esc(summary.topGenre)}</b>片` : '')
        + (summary.favorite ? `，最难忘的也许是<b>《${esc(summary.favorite.title)}》</b>。` : '。');

    renderYearView(list, summary);

    const total = summary.genres.reduce((sum, [, count]) => sum + count, 0);
    $('genres').innerHTML = summary.genres.slice(0, 7).map(([genre, count]) =>
        `<span style="flex:${count}" title="${esc(genre)} ${count} 部">${esc(genre)} ${Math.round(count / total * 100)}%</span>`).join('');
    $('genres').closest('section').hidden = summary.genres.length === 0;

    $('best').innerHTML = summary.topRated.map((movie, index) => `<button data-key="${esc(movie.key)}" aria-label="查看《${esc(movie.title)}》">
        <img loading="lazy" alt="" src="${esc(posterAt(movie.poster, 'w342'))}">
        <span class="cap"><span class="rk">${index + 1}</span><span class="tt">${esc(movie.title)}</span><span class="sc">${movie.personalRating} / 10</span></span>
    </button>`).join('');
    $('best').closest('section').hidden = summary.topRated.length === 0;
}

function summaryPosterCard(movie) {
    const mm = (movie.watchSortDate || '').slice(5, 7);
    const dd = (movie.watchSortDate || '').slice(8, 10);
    const shortDate = mm && dd ? `${mm}.${dd}` : '';
    const ratingText = movie.personalRating != null ? `★ ${movie.personalRating.toFixed(1)}` : '';
    const posterUrl = posterAt(movie.poster, 'w342');
    const highlighted = state.highlightMonth && state.highlightMonth === mm ? ' is-highlighted' : '';
    const aria = [
        `查看《${movie.title}》`,
        mm && dd ? `${Number(mm)}月${Number(dd)}日观看` : '',
        movie.personalRating != null ? `我的评分 ${movie.personalRating} 分` : '',
    ].filter(Boolean).join('，');

    return `<button class="summary-card${highlighted}" data-key="${esc(movie.key)}" data-month="${esc(mm)}" aria-label="${esc(aria)}">
        <img loading="lazy" decoding="async" alt="" src="${esc(posterUrl)}">
        ${shortDate ? `<span class="summary-card-date">${esc(shortDate)}</span>` : ''}
        ${movie.inCinema ? '<span class="summary-card-cinema">影院</span>' : ''}
        <span class="summary-card-overlay">
            <span class="summary-card-title">${esc(movie.title)}</span>
            <span class="summary-card-meta">${esc([shortDate, ratingText].filter(Boolean).join(' · '))}</span>
        </span>
    </button>`;
}

function renderSummaryPanel(year, list, summary) {
    const hasFilms = Array.isArray(list) && list.length > 0;
    $('export-png').disabled = !hasFilms || exporting;
    document.querySelectorAll('[data-summary-order]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.summaryOrder === state.summaryOrder));
    });
    document.querySelectorAll('[data-export-layout]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.exportLayout === state.exportLayout));
    });

    if (!hasFilms) {
        $('summary-banner').innerHTML = `<div class="summary-banner-top">
            <div class="summary-title-block">
                <p class="summary-kicker">BERG FILM ARCHIVE · ANNUAL SUMMARY</p>
                <h2 id="summary-poster-title"><span class="summary-year-num">${esc(year)}</span> 年度观影汇总</h2>
                <p class="summary-span">暂无观影记录</p>
            </div>
        </div>`;
        $('summary-wall').innerHTML = `<div class="summary-empty">
            <p class="summary-empty-title">${esc(year)} 年还没有已记录的观影</p>
            <p class="summary-empty-desc">点击上方年份柱状图切换其他年份，或为影片补充观影日期后即可自动生成年度汇总图。</p>
        </div>`;
        return;
    }

    const spanText = formatDateSpan(summary.firstDate, summary.lastDate);
    const spanLine = [spanText, summary.watchedDays ? `${summary.watchedDays} 个观影日` : ''].filter(Boolean).join(' · ');
    const metrics = buildSummaryMetrics(summary);
    const peakText = formatPeakMonths(summary);
    const peakCount = summary.peakMonthCount || 1;

    $('summary-banner').innerHTML = `<div class="summary-banner-top">
            <div class="summary-title-block">
                <p class="summary-kicker">BERG FILM ARCHIVE · ANNUAL SUMMARY</p>
                <h2 id="summary-poster-title"><span class="summary-year-num">${esc(year)}</span> 年度观影汇总</h2>
                <p class="summary-span">${esc(spanLine)}</p>
            </div>
            <dl class="summary-metrics">${metrics.map((metric, index) => `
                <div class="summary-metric">
                    <dt>${esc(metric.label)}</dt>
                    <dd class="${metric.isText ? 'metric-text' : index === 0 ? 'metric-accent' : ''}"><strong>${esc(metric.value)}</strong>${metric.unit ? `<small>${esc(metric.unit)}</small>` : ''}</dd>
                    <dd class="metric-sub" title="${esc(metric.sub)}">${esc(metric.sub)}</dd>
                </div>`).join('')}
            </dl>
        </div>
        <div class="month-rhythm" aria-label="12个月观影分布">
            <div class="month-rhythm-head">
                <span class="label">月度观影分布 · 01月—12月</span>
                ${peakText ? `<span class="month-rhythm-peak">${esc(peakText)}</span>` : ''}
            </div>
            <div class="month-bars">${summary.monthly.map(item => {
                const isPeak = summary.peakMonthCount > 0 && item.count === summary.peakMonthCount;
                const active = item.count > 0;
                const selected = state.highlightMonth === item.key;
                const pct = active ? Math.max(16, Math.round((item.count / peakCount) * 100)) : 0;
                const cls = ['month-bar-item', active ? 'has-films' : 'is-empty', isPeak ? 'is-peak' : '', selected ? 'is-selected' : ''].filter(Boolean).join(' ');
                return `<button type="button" class="${cls}" data-month-jump="${item.key}" ${active ? '' : 'disabled'} title="${esc(`${year}年${item.label}：${item.count} 部`)}" aria-label="${esc(`${year}年${item.label}，${item.count} 部`)}">
                    <span class="mb-count">${active ? item.count : ''}</span>
                    <span class="mb-track"><span class="mb-fill" style="height:${pct}%"></span></span>
                    <span class="mb-label">${item.key}<span class="mb-unit">月</span></span>
                </button>`;
            }).join('')}</div>
        </div>`;

    const wall = $('summary-wall');
    wall.dataset.order = state.summaryOrder;
    if (state.summaryOrder === 'month') {
        const groups = groupByMonth(list);
        wall.innerHTML = groups.map(group => `<section class="summary-month-group" id="summary-month-${group.key}" data-month="${group.key}">
            <header class="summary-month-head">
                <h3><span>${group.key}</span>月</h3>
                <span class="label">${group.films.length} 部</span>
            </header>
            <div class="summary-grid">${group.films.map(summaryPosterCard).join('')}</div>
        </section>`).join('');
    } else {
        const ordered = sortChronological(list);
        wall.innerHTML = `<div class="summary-grid">${ordered.map(summaryPosterCard).join('')}</div>`;
    }
}

function renderYearView(list, summary = yearSummary(list)) {
    $('summary-panel').hidden = !state.wall;
    $('calendar-panel').hidden = state.wall;
    $('gallery-mode').setAttribute('aria-pressed', String(state.wall));
    $('calendar-mode').setAttribute('aria-pressed', String(!state.wall));
    if (state.wall) {
        renderSummaryPanel(state.year, list, summary);
    } else {
        renderCalendar(state.year, list);
        if (list.length) showDay(list[0].watchSortDate, list);
        else $('focus').replaceChildren();
    }
}

function switchView(wall) {
    if (wall === state.wall) return;
    const list = years.get(state.year) || [];
    const swap = () => {
        state.wall = wall;
        renderYearView(list);
    };
    if (!document.startViewTransition || reduced.matches) return swap();
    const mark = () => {
        const selector = state.wall ? '#summary-wall .summary-card img' : '#cal img';
        const names = new Map(list.map((m, i) => [m.key, 'poster-' + i]));
        document.querySelectorAll(selector).forEach(img => {
            const key = img.dataset.film || img.parentElement.dataset.key;
            if (names.has(key)) img.style.viewTransitionName = names.get(key);
        });
    };
    mark();
    document.startViewTransition(() => { swap(); mark(); }).finished.finally(() => {
        document.querySelectorAll('#annual img').forEach(img => img.style.viewTransitionName = '');
    });
}

async function handleExportSummary() {
    const year = state.year;
    const list = years.get(year) || [];
    if (!list.length || exporting) return;
    exporting = true;
    const gen = ++exportGeneration;
    const button = $('export-png');
    const status = $('export-status');
    button.disabled = true;
    button.textContent = '生成中…';
    status.dataset.tone = 'info';
    status.textContent = '正在准备导出模块…';

    try {
        const { exportAnnualSummaryPng } = await import('./almanac-export.js?v=20261217-2');
        if (gen !== exportGeneration) return;
        status.textContent = `正在加载 ${list.length} 张高清海报…`;
        const summary = yearSummary(list);
        const theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
        const result = await exportAnnualSummaryPng({
            year,
            list,
            summary,
            layout: state.exportLayout,
            order: state.summaryOrder,
            theme,
            onProgress(done, total) {
                if (gen === exportGeneration) {
                    status.textContent = `正在准备高清海报（${done} / ${total}）…`;
                }
            },
        });
        if (gen !== exportGeneration) return;
        status.dataset.tone = result.fallbackCount ? 'warn' : 'ok';
        const layoutLabel = state.exportLayout === 'portrait' ? '竖版分享图' : '横版海报墙';
        const detail = result.fallbackCount
            ? `${result.okCount} 张海报已渲染，${result.fallbackCount} 张外链封面因跨域限制使用文字卡替代`
            : `${result.okCount} 张海报完整渲染`;
        status.textContent = `已导出 ${year} ${layoutLabel}（${result.width} × ${result.height} px，${detail}）`;
    } catch (error) {
        console.warn('导出年度汇总图失败', error);
        if (gen === exportGeneration) {
            status.dataset.tone = 'error';
            status.textContent = `导出失败：${error?.message || '请稍后重试'}`;
        }
    } finally {
        exporting = false;
        button.textContent = '导出汇总图';
        button.disabled = !(years.get(state.year) || []).length;
    }
}

function renderCalendar(year, list) {
    const days = calendarDays(list);
    let html = '<span></span>' + Array.from({ length: 31 }, (_, i) => `<span class="dnum">${i === 0 || (i + 1) % 5 === 0 ? i + 1 : ''}</span>`).join('');
    for (let month = 1; month <= 12; month++) {
        const mm = String(month).padStart(2, '0');
        const monthDays = new Date(+year, month, 0).getDate();
        html += `<span class="m">${mm}月</span>`;
        for (let day = 1; day <= 31; day++) {
            const key = `${mm}-${String(day).padStart(2, '0')}`;
            const films = days.get(key);
            if (day > monthDays) html += '<span class="c x"></span>';
            else if (!films) html += '<span class="c"></span>';
            // 同一天看了多部：海报在格子里并排切开，最多显示 3 张
            else html += `<span class="c"${films.length > 1 ? ` data-count="${films.length}"` : ''}><button data-day="${year}-${key}" aria-pressed="false" title="${esc(films.map(film => film.title).join(' / '))}" aria-label="${month}月${day}日：${esc(films.map(film => film.title).join('、'))}">
                ${films.slice(0, 3).map(film => `<img data-film="${esc(film.key)}" loading="lazy" alt="" src="${esc(posterAt(film.poster, 'w92'))}">`).join('')}</button></span>`;
        }
    }
    $('cal').innerHTML = html;
}

function focusFilm(movie) {
    const meta = [movie.tmdb?.original_title !== movie.title && movie.tmdb?.original_title, movie.tmdb?.release_date?.slice(0, 4),
        movie.tmdb?.directors?.join('、'), movie.tmdb?.runtime && `${movie.tmdb.runtime} min`,
        movie.personalRating != null && `我的评分 ${movie.personalRating}`].filter(Boolean).join(' · ');
    return `<article class="focus-film"><img alt="" src="${esc(posterAt(movie.poster, 'w342'))}">
        <div>${movie.inCinema ? '<p class="label">影院</p>' : ''}<h3>${esc(movie.title)}</h3><p class="meta">${esc(meta)}</p>
        ${movie.note ? `<blockquote>${esc(movie.note)}</blockquote>` : ''}
        <button class="focus-more" data-key="${esc(movie.key)}">查看完整记录 →</button></div></article>`;
}

// 按天展示：列出这一天看的每一部
function showDay(date, list) {
    const films = list.filter(movie => movie.watchSortDate === date);
    if (!films.length) { $('focus').replaceChildren(); return; }
    $('focus').dataset.count = String(films.length);
    $('focus').innerHTML = `<p class="label focus-date">${esc(date.replaceAll('-', '.'))}${films.length > 1 ? ` · ${films.length} 部` : ''}</p>`
        + films.map(focusFilm).join('');
    document.querySelectorAll('#cal button[data-day]').forEach(button =>
        button.setAttribute('aria-pressed', String(button.dataset.day === date)));
}

function posterCard(movie, priority = false) {
    const date = movie.watchSortDate || movie.tmdb?.release_date?.slice(0, 4) || typeLabel(movie);
    const score = movie.personalRating != null ? '★ ' + movie.personalRating.toFixed(1)
        : movie.tmdbRating != null ? 'TMDB ' + movie.tmdbRating.toFixed(1) : '';
    return `<button class="poster-card" data-key="${esc(movie.key)}" aria-label="查看《${esc(movie.title)}》">
        <img loading="lazy" fetchpriority="${priority === true ? 'high' : 'auto'}" decoding="async" alt="" src="${esc(posterAt(movie.poster, 'w342'))}">
        ${movie.note ? `<span class="hover-note">${esc(movie.note)}</span>` : ''}
        ${movie.mustSeeInCinema && movie.category === 'wishlist' ? '<span class="must-see-badge">必须去影院</span>' : ''}
        <span class="film-name">${esc(movie.title)}</span>
        <span class="card-meta"><span>${esc(date)}</span>
        <span class="card-rating ${movie.personalRating === 10 ? 'perfect' : ''}">${score}</span></span>
    </button>`;
}

function renderList() {
    const source = state.status === 'discover' ? recommendations : movies;
    const selected = state.status === 'home'
        ? Object.keys(labels).flatMap(status => selectMovies(source, { ...state, status }))
        : selectMovies(source, state);
    selection = selected;
    $('draw').hidden = state.status !== 'wishlist' || !selection.length;
    const discovering = state.status === 'discover';
    const waiting = discovering && recommendationState === 'loading';
    $('list-eyebrow').textContent = state.query ? `搜索「${state.query}」` : 'BERG 的收藏';
    $('list-title').textContent = labels[state.status] || '全部收藏';
    $('list-subtitle').textContent = selected.length ? `共 ${selected.length} 部` : '';
    const empty = !waiting && selected.length === 0;
    $('empty-state').hidden = !empty;
    $('empty-title').textContent = dataError
        ? (dataErrorReason === 'timeout' ? '观影记录加载超时' : '观影记录暂时无法加载')
        : state.query ? '没有找到这部影片'
            : discovering ? '暂时没有新的推荐' : '这里还没有影片';
    $('empty-description').textContent = dataError
        ? (dataErrorReason === 'timeout' ? '网络连接较慢，等待已超时，请点击下方按钮重试。' : '请检查网络连接后重试。')
        : state.query ? '试试其他片名，或清空搜索。'
            : discovering ? recommendationMessage
                : state.type !== 'all' ? '切换影片类型，看看其他收藏。' : '';
    $('retry').hidden = !dataError && !(discovering && recommendationState === 'error');
    $('grid').innerHTML = waiting || empty ? '' : selected.map(posterCard).join('');
}

function openMovie(movie, drawn = false) {
    if (!movie) return;
    lastFocus = document.activeElement;
    $('detail-title').textContent = movie.title;
    $('detail-status').textContent = `${labels[movie.category]} / ${typeLabel(movie)}`;
    $('detail-original').textContent = movie.tmdb?.original_title === movie.title ? '' : movie.tmdb?.original_title || '';
    $('detail-poster').src = movie.poster;
    $('detail-poster').alt = `${movie.title}海报`;
    $('detail-ratings').replaceChildren();
    [['我的评分', movie.personalRating], ['TMDB', movie.tmdbRating]].forEach(([label, value]) => {
        if (value == null && label === 'TMDB') return;
        if (label === '我的评分' && movie.category === 'discover') return;
        const element = document.createElement('span');
        element.textContent = label;
        const score = document.createElement('strong');
        score.textContent = value == null ? '未评分' : `${value.toFixed(1)} / 10`;
        element.append(score);
        $('detail-ratings').append(element);
    });
    const period = formatWatchPeriod({ ...movie, status: movie.category });
    $('ticket').hidden = !movie.inCinema && !drawn;
    $('ticket').innerHTML = `<span>BERG CINÉMA · ADMIT ONE</span><strong>${esc(movie.title)}</strong>
        <span>${drawn ? '今晚看这部' : esc(period)}　｜　NO. ${esc(movie.id)}</span>`;
    $('movie-dialog').style.setProperty('--still', /^\/[\w.-]+$/.test(movie.tmdb?.backdrop_path)
        ? `url("https://image.tmdb.org/t/p/w300${movie.tmdb.backdrop_path}")` : 'none');
    const firstDate = movie.watchStartDate || movie.watchDate || movie.watchDates?.[0];
    const rewatch = (Array.isArray(movie.watchDates) ? movie.watchDates : []).filter(date => date !== firstDate);
    const rows = [
        ['观影', period], ['重温', rewatch.join('、')], ['地点', movie.inCinema ? '影院观影' : ''],
        ['影院', movie.mustSeeInCinema && movie.category === 'wishlist' ? '必须去影院看' : ''],
        ['上映', movie.tmdb?.release_date], ['导演', movie.tmdb?.directors?.join('、')],
        ['类型', genreNames(movie).join(' / ')],
        ['时长', movie.duration || (movie.tmdb?.runtime ? `${movie.tmdb.runtime} 分钟` : '')],
        ['平台', movie.platform], ['作者', movie.creator],
    ];
    $('detail-meta').replaceChildren();
    rows.forEach(([label, value]) => {
        if (!value) return;
        const term = document.createElement('dt');
        term.textContent = label;
        const description = document.createElement('dd');
        description.textContent = value;
        $('detail-meta').append(term, description);
    });
    [['note', movie.note], ['reason', movie.recommendationReason || movie.wishlistReason], ['overview', movie.tmdb?.overview]].forEach(([id, value]) => {
        $(`detail-${id}-section`).hidden = !value;
        $(`detail-${id}`).textContent = value || '';
    });
    $('detail-reason-heading').textContent = movie.category === 'discover' ? '推荐理由' : '想看理由';
    $('detail-link').hidden = !movie.externalUrl;
    $('detail-link').href = movie.externalUrl || '#';
    $('detail-link').textContent = movie.mediaType === 'web-video' ? '打开原视频 ↗' : '在 TMDB 查看 ↗';
    // 防剧透：每次打开都先遮住简介
    setOverviewRevealed(false);
    $('movie-dialog').showModal();
    $('movie-dialog').scrollTop = 0;
    $('close-dialog').focus();
}

function setOverviewRevealed(revealed) {
    $('detail-spoiler').classList.toggle('revealed', revealed);
    $('detail-overview').inert = !revealed;
    $('detail-overview').setAttribute('aria-hidden', String(!revealed));
    $('reveal-overview').hidden = revealed;
}

async function loadData() {
    const gen = ++dataLoadGeneration;
    dataLoading = true;
    dataError = false;
    dataErrorReason = '';
    render();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DATA_FETCH_TIMEOUT_MS);
    try {
        const response = await fetch('data/movies.json', {
            credentials: 'same-origin',
            signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (!Array.isArray(data.items)) throw new Error('Invalid movie collection');
        if (gen !== dataLoadGeneration) return;
        movies = data.items.map(normalizeMovie);
        const days = Math.floor((Date.now() - Date.parse(data.generatedAt)) / 86400000);
        memoryIndex = Math.max(0, days || 0);
    } catch (error) {
        if (gen !== dataLoadGeneration) return;
        console.warn('观影记录加载失败', error);
        movies = [];
        dataError = true;
        dataErrorReason = error?.name === 'AbortError' ? 'timeout' : 'network';
    } finally {
        clearTimeout(timeout);
        if (gen !== dataLoadGeneration) return;
        years = watchedByYear(movies);
        dataLoading = false;
        render();
    }
    if (state.status === 'discover' && !dataError) loadRecommendations();
}

async function loadRecommendations() {
    if (recommendationState === 'loading' || recommendationState === 'ready' || dataLoading || dataError) return;
    recommendationState = 'loading';
    recommendationMessage = '正在寻找库外的好电影…';
    render();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
        const engine = window.MovieRecommendationEngine;
        if (!engine) throw new Error('Recommendation engine unavailable');
        const profile = engine.buildTasteProfile(movies);
        const response = await fetch('/api/recommendations', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ profile, limit: 40 }), signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        recommendations = engine.rankExternalRecommendations(data.results || [], profile, { genreMap: data.genreMap || {}, limit: 8 })
            .map((movie, index) => normalizeMovie({ ...movie, status: 'discover', rating: null }, index));
        recommendationState = 'ready';
        recommendationMessage = recommendations.length ? '来自 TMDB，已排除库里已有电影' : 'TMDB 暂无新的匹配电影';
    } catch (error) {
        console.info('在线推荐暂不可用', error);
        recommendationState = 'error';
        recommendationMessage = '在线推荐暂不可用，请稍后重试。';
    } finally {
        clearTimeout(timeout);
        render();
    }
}

function navigate(status) {
    clearTimeout(searchTimeout);
    state.status = status;
    state.type = 'all';
    document.querySelectorAll('[data-type]').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.type === 'all')));
    state.query = '';
    $('search').value = '';
    render();
    window.scrollTo({ top: 0 });
    if (state.status === 'discover') loadRecommendations();
}
document.querySelectorAll('[data-type]').forEach(button => button.addEventListener('click', () => {
    state.type = button.dataset.type;
    document.querySelectorAll('[data-type]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    render();
}));
let searchTimeout;
$('search').addEventListener('input', () => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => { state.query = $('search').value.trim(); render(); window.scrollTo(0, 0); }, 180);
});
$('year-bars').addEventListener('click', event => {
    const button = event.target.closest('button[data-year]');
    if (button) {
        state.year = button.dataset.year;
        state.highlightMonth = null;
        $('export-status').textContent = '';
        renderAlmanac();
    }
});
document.querySelectorAll('[data-summary-order]').forEach(button => button.addEventListener('click', () => {
    const order = button.dataset.summaryOrder;
    if (order === state.summaryOrder) return;
    state.summaryOrder = order;
    state.highlightMonth = null;
    const list = years.get(state.year) || [];
    renderSummaryPanel(state.year, list, yearSummary(list));
}));
document.querySelectorAll('[data-export-layout]').forEach(button => button.addEventListener('click', () => {
    state.exportLayout = button.dataset.exportLayout;
    document.querySelectorAll('[data-export-layout]').forEach(item => {
        item.setAttribute('aria-pressed', String(item === button));
    });
}));
$('export-png').addEventListener('click', handleExportSummary);
$('summary-banner').addEventListener('click', event => {
    const bar = event.target.closest('button[data-month-jump]');
    if (!bar || bar.disabled) return;
    const month = bar.dataset.monthJump;
    if (state.summaryOrder === 'month') {
        const target = $(`summary-month-${month}`);
        if (target) target.scrollIntoView({ behavior: reduced.matches ? 'instant' : 'smooth', block: 'start' });
        return;
    }
    state.highlightMonth = state.highlightMonth === month ? null : month;
    const list = years.get(state.year) || [];
    renderSummaryPanel(state.year, list, yearSummary(list));
    if (state.highlightMonth) {
        const firstCard = $('summary-wall').querySelector(`.summary-card[data-month="${month}"]`);
        firstCard?.scrollIntoView({ behavior: reduced.matches ? 'instant' : 'smooth', block: 'nearest' });
    }
});
document.addEventListener('click', event => {
    const nav = event.target.closest('[data-status], [data-go]');
    if (nav) return navigate(nav.dataset.status || nav.dataset.go);
    const day = event.target.closest('[data-day]');
    if (day) return showDay(day.dataset.day, years.get(state.year) || []);
    const card = event.target.closest('[data-key]');
    if (card) {
        const show = () => openMovie(findMovie(card.dataset.key));
        const cover = card.querySelector('img');
        if (!cover || !document.startViewTransition || reduced.matches || card === $('story')) return show();
        cover.style.viewTransitionName = 'selected-film';
        document.startViewTransition(() => {
            cover.style.viewTransitionName = '';
            $('detail-poster').style.viewTransitionName = 'selected-film';
            show();
        }).finished.finally(() => $('detail-poster').style.viewTransitionName = '');
    }
});
// 海报加载失败时换成占位图
document.addEventListener('error', event => {
    const image = event.target;
    if (image instanceof HTMLImageElement && !image.src.endsWith(PLACEHOLDER)) image.src = PLACEHOLDER;
}, true);
$('retry').addEventListener('click', () => dataError ? loadData() : loadRecommendations());
$('reveal-overview').addEventListener('click', () => {
    setOverviewRevealed(true);
    $('detail-overview').focus();
});
$('close-dialog').addEventListener('click', () => $('movie-dialog').close());
$('movie-dialog').addEventListener('click', event => {
    if (event.target !== $('movie-dialog')) return;
    const rect = $('movie-dialog').getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) $('movie-dialog').close();
});
$('movie-dialog').addEventListener('close', () => { if (lastFocus?.isConnected) lastFocus.focus(); });
$('another').onclick = () => { memoryIndex++; showMemory(); };
$('draw').onclick = () => openMovie(selection[Math.floor(Math.random() * selection.length)], true);
$('prev').onclick = () => stepReel(-1);
$('next').onclick = () => stepReel(1);
$('recent').addEventListener('scroll', updateArrows);
// 只为当前悬停的海报绘制柔和的环境色。
$('recent').addEventListener('pointerover', event => {
    const card = event.target.closest('.poster-card');
    if (!card || event.pointerType !== 'mouse') return;
    card.style.setProperty('--cover', `url("${card.querySelector('img').src}")`);
});
new ResizeObserver(updateArrows).observe($('recent'));
$('gallery-mode').onclick = () => switchView(true);
$('calendar-mode').onclick = () => switchView(false);
document.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !$('movie-dialog').open) {
        event.preventDefault();
        window.scrollTo(0, 0);
        $('search').focus();
        $('search').select();
    }
});
function setTheme(dark) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    $('theme').setAttribute('aria-pressed', String(dark));
    document.querySelector('meta[name="theme-color"]').content = dark ? '#141412' : '#f8f5ee';
}
setTheme(document.documentElement.dataset.theme === 'dark');
$('theme').onclick = () => {
    setTheme(document.documentElement.dataset.theme !== 'dark');
    try { localStorage.setItem('berg-theme', document.documentElement.dataset.theme); } catch {}
};

// 先显示静态图。首次进入视口才启动模型，切换片库分类时复用同一画布。
const machine = $('machine');
const startProjector = new IntersectionObserver(async (entries, observer) => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    await machine.querySelector('img').decode().catch(() => {});
    try {
        const { createProjector } = await import('./projector.js?v=20261217-2');
        await createProjector(machine, reduced);
    } catch (error) {
        console.warn('放映机使用静态图', error);
    }
});
startProjector.observe(machine);
loadData();
