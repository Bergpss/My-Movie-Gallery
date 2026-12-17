// 年度观影海报汇总图 2x 高清 PNG 导出器（零外部依赖，纯 Canvas 2D 排版）
import {
    buildSummaryMetrics,
    formatDateSpan,
    formatPeakMonths,
    groupByMonth,
    posterAt,
    sortChronological,
    summaryColumnsForExport,
} from './almanac-data.js?v=20261217-2';

const PALETTES = {
    light: {
        paper: '#f8f5ee',
        surface: '#fcfaf5',
        ink: '#141310',
        muted: '#68655e',
        grid: 'rgba(20, 19, 16, 0.16)',
        cell: 'rgba(20, 19, 16, 0.055)',
        accent: '#bc3019',
        red: '#ed381c',
        onAccent: '#ffffff',
        chipBg: 'rgba(20, 19, 16, 0.78)',
        chipText: '#f8f5ee',
    },
    dark: {
        paper: '#141412',
        surface: '#1d1c19',
        ink: '#f6f2e9',
        muted: '#bcb6ab',
        grid: 'rgba(255, 255, 255, 0.2)',
        cell: 'rgba(255, 255, 255, 0.065)',
        accent: '#ff7459',
        red: '#ff7459',
        onAccent: '#141412',
        chipBg: 'rgba(20, 20, 18, 0.84)',
        chipText: '#f6f2e9',
    },
};

const FONT_DISPLAY = 'Archivo, "Helvetica Neue", Arial, sans-serif';
const FONT_SANS = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
const FONT_MONO = '"IBM Plex Mono", ui-monospace, Menlo, monospace';
const MAX_CANVAS_PX = 15200;

export function computeExportLayout({ list = [], layout = 'landscape', order = 'time' } = {}) {
    const portrait = layout === 'portrait';
    const ordered = sortChronological(list);
    const cols = summaryColumnsForExport(ordered.length, layout);
    const width = portrait ? 900 : 1600;
    const outerPad = portrait ? 28 : 44;
    const innerPad = portrait ? 28 : 36;
    const sheetX = outerPad;
    const sheetY = outerPad;
    const sheetW = width - outerPad * 2;
    const contentX = sheetX + innerPad;
    const contentW = sheetW - innerPad * 2;
    const gap = portrait ? 10 : 12;
    const cardW = (contentW - gap * (cols - 1)) / cols;
    const cardH = Math.round(cardW * 1.5);

    // 顶部摘要栏高度计算
    const headerTopY = sheetY + innerPad;
    const titleBlockH = portrait ? 92 : 104;
    const metricsH = portrait ? 84 : 0; // 横版 KPI 在标题右侧并排，竖版在标题下方独立一行
    const headerSplitY = portrait
        ? headerTopY + titleBlockH + 18 + metricsH + 22
        : headerTopY + titleBlockH + 24;

    const monthStripTopY = headerSplitY + 20;
    const monthStripH = 82;
    const wallTopRuleY = monthStripTopY + monthStripH + 22;
    const wallStartY = wallTopRuleY + 24;

    const sections = [];
    let cursorY = wallStartY;

    if (order === 'month') {
        const groups = groupByMonth(ordered);
        const monthHeadH = 32;
        const groupGap = portrait ? 22 : 26;
        groups.forEach((group, groupIndex) => {
            if (groupIndex > 0) cursorY += groupGap;
            const headY = cursorY;
            cursorY += monthHeadH;
            const cards = group.films.map((movie, index) => {
                const col = index % cols;
                const row = Math.floor(index / cols);
                return {
                    movie,
                    x: contentX + col * (cardW + gap),
                    y: cursorY + row * (cardH + gap),
                    w: cardW,
                    h: cardH,
                };
            });
            const rows = Math.ceil(group.films.length / cols);
            cursorY += rows * cardH + Math.max(0, rows - 1) * gap;
            sections.push({ type: 'month', group, headY, cards });
        });
    } else {
        const cards = ordered.map((movie, index) => {
            const col = index % cols;
            const row = Math.floor(index / cols);
            return {
                movie,
                x: contentX + col * (cardW + gap),
                y: cursorY + row * (cardH + gap),
                w: cardW,
                h: cardH,
            };
        });
        const rows = Math.ceil(ordered.length / cols);
        cursorY += rows * cardH + Math.max(0, rows - 1) * gap;
        sections.push({ type: 'flat', cards });
    }

    const footerRuleY = cursorY + (portrait ? 26 : 30);
    const footerH = 38;
    const sheetH = footerRuleY + footerH + innerPad - sheetY;
    const height = Math.ceil(sheetY + sheetH + outerPad);
    const scale = Math.min(2, Math.floor((MAX_CANVAS_PX / Math.max(width, height)) * 100) / 100);

    return {
        portrait,
        width,
        height,
        scale: Math.max(1, scale),
        cols,
        gap,
        cardW,
        cardH,
        outerPad,
        innerPad,
        sheetX,
        sheetY,
        sheetW,
        sheetH,
        contentX,
        contentW,
        headerTopY,
        titleBlockH,
        metricsH,
        headerSplitY,
        monthStripTopY,
        monthStripH,
        wallTopRuleY,
        wallStartY,
        footerRuleY,
        sections,
        ordered,
    };
}

function isSameOriginUrl(url) {
    try {
        return new URL(url, window.location.href).origin === window.location.origin;
    } catch {
        return false;
    }
}

async function fetchImageBlob(url, timeoutMs = 12000) {
    const attempt = async cacheMode => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const options = isSameOriginUrl(url)
                ? { signal: controller.signal }
                : { mode: 'cors', credentials: 'omit', cache: cacheMode, signal: controller.signal };
            const response = await fetch(url, options);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return await response.blob();
        } finally {
            clearTimeout(timer);
        }
    };

    try {
        return await attempt('default');
    } catch {
        if (isSameOriginUrl(url)) throw new Error('local image load failed');
        // TMDB 图片在无 crossorigin <img> 请求时会被缓存为无 ACAO 头，强制 reload 获取带 CORS 头的副本
        return await attempt('reload');
    }
}

async function loadPosterForCanvas(url) {
    if (!url) return { status: 'fallback', image: null };
    try {
        const blob = await fetchImageBlob(url);
        const objectUrl = URL.createObjectURL(blob);
        try {
            const image = new Image();
            image.decoding = 'async';
            image.src = objectUrl;
            await image.decode();
            return { status: 'ok', image };
        } finally {
            URL.revokeObjectURL(objectUrl);
        }
    } catch {
        return { status: 'fallback', image: null };
    }
}

async function loadPostersWithPool(movies, size, onProgress) {
    const results = new Map();
    const total = movies.length;
    let completed = 0;
    let cursor = 0;
    const concurrency = Math.min(8, Math.max(1, total));

    async function worker() {
        while (cursor < total) {
            const index = cursor++;
            const movie = movies[index];
            const url = posterAt(movie.poster, size);
            const loaded = await loadPosterForCanvas(url);
            results.set(movie.key, loaded);
            completed++;
            onProgress?.(completed, total);
        }
    }

    await Promise.all(Array.from({ length: concurrency }, worker));
    return results;
}

function truncateText(ctx, text, maxWidth) {
    const value = String(text ?? '');
    if (ctx.measureText(value).width <= maxWidth) return value;
    let end = value.length;
    while (end > 1 && ctx.measureText(`${value.slice(0, end)}…`).width > maxWidth) {
        end--;
    }
    return `${value.slice(0, end)}…`;
}

function drawCoverImage(ctx, image, x, y, w, h) {
    const iw = image.naturalWidth || image.width;
    const ih = image.naturalHeight || image.height;
    if (!iw || !ih) return;
    const targetRatio = w / h;
    const imageRatio = iw / ih;
    let sx = 0;
    let sy = 0;
    let sw = iw;
    let sh = ih;
    if (imageRatio > targetRatio) {
        sw = ih * targetRatio;
        sx = (iw - sw) / 2;
    } else {
        sh = iw / targetRatio;
        sy = (ih - sh) / 2;
    }
    ctx.drawImage(image, sx, sy, sw, sh, x, y, w, h);
}

function drawFallbackPoster(ctx, movie, rect, palette) {
    const { x, y, w, h } = rect;
    ctx.fillStyle = palette.cell;
    ctx.fillRect(x, y, w, h);

    // 柔和的纸面文字占位卡，避免跨域受限时出现空白方块
    const pad = Math.max(10, Math.round(w * 0.08));
    ctx.fillStyle = palette.muted;
    ctx.font = `500 10px ${FONT_MONO}`;
    ctx.textBaseline = 'top';
    ctx.fillText((movie.watchSortDate || '').slice(5).replace('-', '.'), x + pad, y + pad);

    const fontSize = Math.max(12, Math.min(18, Math.round(w * 0.1)));
    ctx.fillStyle = palette.ink;
    ctx.font = `700 ${fontSize}px ${FONT_SANS}`;
    const maxW = w - pad * 2;
    const chars = [...String(movie.title || '未命名影片')];
    const lines = [];
    let current = '';
    for (const ch of chars) {
        if (ctx.measureText(current + ch).width > maxW && current) {
            lines.push(current);
            current = ch;
            if (lines.length === 4) break;
        } else {
            current += ch;
        }
    }
    if (current && lines.length < 4) lines.push(current);
    const lineHeight = Math.round(fontSize * 1.4);
    const startY = y + Math.round((h - lines.length * lineHeight) / 2);
    lines.forEach((line, idx) => {
        const text = idx === 3 && chars.join('') !== lines.join('') ? truncateText(ctx, `${line}…`, maxW) : line;
        ctx.fillText(text, x + pad, startY + idx * lineHeight);
    });

    if (movie.personalRating != null) {
        ctx.fillStyle = palette.accent;
        ctx.font = `600 11px ${FONT_MONO}`;
        ctx.textBaseline = 'bottom';
        ctx.fillText(`★ ${movie.personalRating.toFixed(1)}`, x + pad, y + h - pad);
    }
}

function drawPosterCard(ctx, card, loaded, palette, portrait) {
    const { movie, x, y, w, h } = card;
    ctx.save();
    ctx.fillStyle = palette.cell;
    ctx.fillRect(x, y, w, h);

    if (loaded?.status === 'ok' && loaded.image) {
        drawCoverImage(ctx, loaded.image, x, y, w, h);
    } else {
        drawFallbackPoster(ctx, movie, card, palette);
    }

    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

    // 左下角克制的观影日期印记
    const dateLabel = (movie.watchSortDate || '').slice(5).replace('-', '.');
    if (dateLabel && loaded?.status === 'ok') {
        const fontSize = portrait ? 10 : Math.max(9, Math.min(11, Math.round(w * 0.062)));
        ctx.font = `500 ${fontSize}px ${FONT_MONO}`;
        const textW = ctx.measureText(dateLabel).width;
        const padX = 5;
        const padY = 3;
        const chipW = textW + padX * 2;
        const chipH = fontSize + padY * 2;
        const chipX = x + 6;
        const chipY = y + h - chipH - 6;
        ctx.fillStyle = palette.chipBg;
        ctx.fillRect(chipX, chipY, chipW, chipH);
        ctx.fillStyle = palette.chipText;
        ctx.textBaseline = 'middle';
        ctx.fillText(dateLabel, chipX + padX, chipY + chipH / 2 + 0.5);
    }

    // 影院观影微标
    if (movie.inCinema) {
        const tag = '影院';
        const fontSize = portrait ? 10 : 10;
        ctx.font = `600 ${fontSize}px ${FONT_SANS}`;
        const textW = ctx.measureText(tag).width;
        const padX = 5;
        const padY = 3;
        const chipW = textW + padX * 2;
        const chipH = fontSize + padY * 2;
        const chipX = x + w - chipW - 6;
        const chipY = y + 6;
        ctx.fillStyle = palette.accent;
        ctx.fillRect(chipX, chipY, chipW, chipH);
        ctx.fillStyle = palette.onAccent;
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, chipX + padX, chipY + chipH / 2 + 0.5);
    }

    ctx.restore();
}

function drawMetricsRow(ctx, metrics, boxX, boxY, boxW, palette, portrait) {
    const colW = boxW / metrics.length;
    metrics.forEach((metric, index) => {
        const x = boxX + index * colW;
        if (index > 0) {
            ctx.strokeStyle = palette.grid;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x, boxY + 2);
            ctx.lineTo(x, boxY + (portrait ? 74 : 84));
            ctx.stroke();
        }
        const padL = index === 0 ? 0 : (portrait ? 14 : 18);
        const maxW = colW - padL - 10;

        ctx.textBaseline = 'top';
        ctx.fillStyle = palette.muted;
        ctx.font = `500 11px ${FONT_MONO}`;
        ctx.fillText(metric.label, x + padL, boxY + 2);

        const valueY = boxY + 22;
        if (metric.isText) {
            ctx.fillStyle = palette.ink;
            ctx.font = `800 ${portrait ? 22 : 26}px ${FONT_SANS}`;
            ctx.fillText(truncateText(ctx, metric.value, maxW), x + padL, valueY + 4);
        } else {
            ctx.fillStyle = index === 0 ? palette.accent : palette.ink;
            ctx.font = `800 ${portrait ? 28 : 34}px ${FONT_DISPLAY}`;
            const valText = metric.value;
            ctx.fillText(valText, x + padL, valueY);
            if (metric.unit) {
                const valW = ctx.measureText(valText).width;
                ctx.fillStyle = palette.muted;
                ctx.font = `500 ${portrait ? 11 : 12}px ${FONT_MONO}`;
                ctx.fillText(metric.unit, x + padL + valW + 5, valueY + (portrait ? 13 : 16));
            }
        }

        ctx.fillStyle = palette.muted;
        ctx.font = `400 11px ${FONT_SANS}`;
        ctx.fillText(truncateText(ctx, metric.sub, maxW), x + padL, boxY + (portrait ? 58 : 64));
    });
}

function drawMonthlyStrip(ctx, summary, x, y, w, palette) {
    ctx.textBaseline = 'top';
    ctx.fillStyle = palette.muted;
    ctx.font = `500 11px ${FONT_MONO}`;
    ctx.fillText('月度观影分布 · 01月—12月', x, y);

    const peakText = formatPeakMonths(summary);
    if (peakText) {
        ctx.fillStyle = palette.accent;
        ctx.font = `600 11px ${FONT_MONO}`;
        const pw = ctx.measureText(peakText).width;
        ctx.fillText(peakText, x + w - pw, y);
    }

    const barAreaTop = y + 28;
    const barMaxH = 26;
    const barBottomY = barAreaTop + 14 + barMaxH;
    const gap = 8;
    const colW = (w - gap * 11) / 12;
    const peak = summary.peakMonthCount || 1;

    summary.monthly.forEach((item, index) => {
        const cx = x + index * (colW + gap);
        const isPeak = summary.peakMonthCount > 0 && item.count === summary.peakMonthCount;
        const hasFilms = item.count > 0;
        const barH = hasFilms ? Math.max(4, Math.round((item.count / peak) * barMaxH)) : 2;
        const barY = barBottomY - barH;

        if (hasFilms) {
            ctx.fillStyle = isPeak ? palette.accent : palette.ink;
            ctx.font = `${isPeak ? '700' : '500'} 10px ${FONT_MONO}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillText(String(item.count), cx + colW / 2, barY - 3);
        }

        ctx.fillStyle = isPeak ? palette.accent : hasFilms ? palette.ink : palette.grid;
        ctx.fillRect(cx, barY, colW, barH);

        ctx.fillStyle = isPeak ? palette.accent : palette.muted;
        ctx.font = `${isPeak ? '700' : '500'} 10px ${FONT_MONO}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(item.label, cx + colW / 2, barBottomY + 6);
    });
    ctx.textAlign = 'left';
}

export async function renderAnnualSummaryCanvas({
    year,
    list,
    summary,
    layout = 'landscape',
    order = 'time',
    theme = 'light',
    onProgress,
}) {
    if (!Array.isArray(list) || !list.length) {
        throw new Error('当前年份暂无可导出的观影记录');
    }
    if (document.fonts?.ready) {
        await document.fonts.ready.catch(() => {});
    }

    const geo = computeExportLayout({ list, layout, order });
    const palette = PALETTES[theme === 'dark' ? 'dark' : 'light'];
    const posterSize = geo.ordered.length > 60 ? 'w342' : 'w500';
    const loadedMap = await loadPostersWithPool(geo.ordered, posterSize, onProgress);

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(geo.width * geo.scale);
    canvas.height = Math.round(geo.height * geo.scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(geo.scale, geo.scale);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // 纸面底色与外框
    ctx.fillStyle = palette.paper;
    ctx.fillRect(0, 0, geo.width, geo.height);

    ctx.fillStyle = palette.surface;
    ctx.fillRect(geo.sheetX, geo.sheetY, geo.sheetW, geo.sheetH);
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 1.25;
    ctx.strokeRect(geo.sheetX + 0.5, geo.sheetY + 0.5, geo.sheetW - 1, geo.sheetH - 1);

    // 顶部 Kicker + 年份标题 + 时间跨度
    const dotR = 4;
    ctx.fillStyle = palette.red;
    ctx.beginPath();
    ctx.arc(geo.contentX + dotR, geo.headerTopY + 6, dotR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = palette.muted;
    ctx.font = `500 11px ${FONT_MONO}`;
    ctx.textBaseline = 'top';
    ctx.fillText('BERG FILM ARCHIVE · ANNUAL POSTER SUMMARY', geo.contentX + dotR * 2 + 8, geo.headerTopY);

    const titleY = geo.headerTopY + 24;
    ctx.fillStyle = palette.ink;
    ctx.font = `900 ${geo.portrait ? 40 : 46}px ${FONT_DISPLAY}`;
    const yearStr = String(year);
    ctx.fillText(yearStr, geo.contentX, titleY);
    const yearW = ctx.measureText(yearStr).width;

    ctx.font = `800 ${geo.portrait ? 28 : 34}px ${FONT_SANS}`;
    ctx.fillText('年度观影汇总', geo.contentX + yearW + 12, titleY + (geo.portrait ? 9 : 10));

    const spanText = formatDateSpan(summary.firstDate, summary.lastDate);
    const spanLine = [spanText, summary.watchedDays ? `${summary.watchedDays} 个观影日` : ''].filter(Boolean).join(' · ');
    ctx.fillStyle = palette.muted;
    ctx.font = `500 12px ${FONT_MONO}`;
    ctx.fillText(spanLine, geo.contentX, titleY + (geo.portrait ? 54 : 60));

    // KPI 指标区
    const metrics = buildSummaryMetrics(summary);
    if (geo.portrait) {
        const metricsTop = geo.headerTopY + geo.titleBlockH + 18;
        ctx.strokeStyle = palette.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(geo.contentX, metricsTop - 10);
        ctx.lineTo(geo.contentX + geo.contentW, metricsTop - 10);
        ctx.stroke();
        drawMetricsRow(ctx, metrics, geo.contentX, metricsTop, geo.contentW, palette, true);
    } else {
        const metricsW = Math.min(760, Math.round(geo.contentW * 0.54));
        const metricsX = geo.contentX + geo.contentW - metricsW;
        drawMetricsRow(ctx, metrics, metricsX, geo.headerTopY + 12, metricsW, palette, false);
    }

    // 分隔线 + 12 个月观影分布迷你条
    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(geo.contentX, geo.headerSplitY);
    ctx.lineTo(geo.contentX + geo.contentW, geo.headerSplitY);
    ctx.stroke();

    drawMonthlyStrip(ctx, summary, geo.contentX, geo.monthStripTopY, geo.contentW, palette);

    // 海报墙顶部分隔线
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(geo.contentX, geo.wallTopRuleY);
    ctx.lineTo(geo.contentX + geo.contentW, geo.wallTopRuleY);
    ctx.stroke();

    // 绘制所有海报卡片
    let okCount = 0;
    let fallbackCount = 0;
    geo.sections.forEach(section => {
        if (section.type === 'month') {
            ctx.textBaseline = 'top';
            ctx.fillStyle = palette.ink;
            ctx.font = `800 18px ${FONT_DISPLAY}`;
            ctx.fillText(section.group.key, geo.contentX, section.headY + 2);
            const kw = ctx.measureText(section.group.key).width;
            ctx.font = `700 14px ${FONT_SANS}`;
            ctx.fillText('月', geo.contentX + kw + 2, section.headY + 5);

            const countText = `${section.group.films.length} 部`;
            ctx.fillStyle = palette.muted;
            ctx.font = `500 11px ${FONT_MONO}`;
            const cw = ctx.measureText(countText).width;
            ctx.fillText(countText, geo.contentX + geo.contentW - cw, section.headY + 7);

            ctx.strokeStyle = palette.grid;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(geo.contentX + kw + 28, section.headY + 13);
            ctx.lineTo(geo.contentX + geo.contentW - cw - 12, section.headY + 13);
            ctx.stroke();
        }
        section.cards.forEach(card => {
            const loaded = loadedMap.get(card.movie.key);
            if (loaded?.status === 'ok') okCount++;
            else fallbackCount++;
            drawPosterCard(ctx, card, loaded, palette, geo.portrait);
        });
    });

    // 页脚印记
    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(geo.contentX, geo.footerRuleY);
    ctx.lineTo(geo.contentX + geo.contentW, geo.footerRuleY);
    ctx.stroke();

    ctx.textBaseline = 'middle';
    const footerMidY = geo.footerRuleY + 22;
    ctx.fillStyle = palette.ink;
    ctx.font = `800 13px ${FONT_DISPLAY}`;
    ctx.fillText('BERG®', geo.contentX, footerMidY);
    ctx.fillStyle = palette.muted;
    ctx.font = `400 11px ${FONT_SANS}`;
    ctx.fillText('私人电影资料馆', geo.contentX + 52, footerMidY);

    const rightFooter = `共 ${summary.count} 部 · ${order === 'month' ? '按月份分组' : '按观影时间排列'} · ${geo.portrait ? '竖版分享图' : '横版海报墙'}`;
    ctx.font = `500 11px ${FONT_MONO}`;
    const rfw = ctx.measureText(rightFooter).width;
    ctx.fillText(rightFooter, geo.contentX + geo.contentW - rfw, footerMidY);

    return {
        canvas,
        width: canvas.width,
        height: canvas.height,
        scale: geo.scale,
        okCount,
        fallbackCount,
        totalCount: geo.ordered.length,
    };
}

export async function exportAnnualSummaryPng(options) {
    const result = await renderAnnualSummaryCanvas(options);
    const blob = await new Promise((resolve, reject) => {
        result.canvas.toBlob(value => {
            if (value) resolve(value);
            else reject(new Error('PNG 编码失败'));
        }, 'image/png');
    });

    const suffix = options.layout === 'portrait' ? '竖版分享图' : '横版海报墙';
    const filename = `BERG-${options.year}-年度观影汇总-${suffix}.png`;
    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 4000);

    return {
        ...result,
        filename,
        sizeBytes: blob.size,
    };
}
