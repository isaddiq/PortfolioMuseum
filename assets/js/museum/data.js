// Loads every data/*.json file the museum shows and derives the lookups the
// exhibits and panels share.

import { fetchJSON } from './util.js';

export const SELF = 'Saddiq Ur Rehman';

/** Publication types: `keys` are the publications.json arrays each reads. */
export const PUB_TYPES = [
    { id: 'journals', keys: ['journals'], label: 'International Journals', short: 'Journal Article' },
    { id: 'conferences', keys: ['conferences'], label: 'International Conferences', short: 'Conference Paper' },
    { id: 'korean', keys: ['korean_conferences', 'korean'], label: 'Korean Conferences', short: 'Korean Conference' },
    { id: 'reports', keys: ['technical_reports', 'reports'], label: 'Technical Reports', short: 'Technical Report' }
];

/** The page-based portfolio. Its data files are the museum's source of truth. */
export const SITE = 'https://isaddiq.github.io/';
const LIVE_TIMEOUT = 3500;

/**
 * What each file must contain. `live` files are read from the site itself, so
 * a paper or a tool added there hangs here on the next visit; the copy in
 * data/ (kept by scripts/sync-portfolio.py) is used when the site cannot be
 * reached or answers with something else.
 */
const FILES = {
    profile: {},
    news: { live: (d) => Array.isArray(d) && d.length },
    experience: { live: (d) => Array.isArray(d.academic_experience) },
    publications: { live: (d) => Array.isArray(d.journals) && d.journals.length },
    projects: { live: (d) => Array.isArray(d.research_projects) },
    skills: { live: (d) => !Array.isArray(d) && Object.keys(d).length },
    certificates: { live: (d) => Array.isArray(d.certifications) },
    seminars: { live: (d) => Array.isArray(d.seminars) },
    collaborations: { live: (d) => Array.isArray(d.byAuthor) },
    software: { live: (d) => Array.isArray(d.tools) && d.tools.length },
    pages: { live: (d) => !!d.papers },
    galleries: {},
    textures: { file: 'museum-textures' },
    venues: {},
    worldDots: { file: 'world-dots' }
};

function titleKey(title) {
    return String(title || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** One of the site's data files as it is right now, or null. */
async function fetchLive(name, valid) {
    try {
        const value = await fetchJSON(`${SITE}data/${name}.json`, { cache: 'no-cache', signal: AbortSignal.timeout(LIVE_TIMEOUT) });
        return value && valid(value) ? value : null;
    } catch {
        return null;
    }
}

export async function loadAllData(onProgress) {
    // ?snapshot shows the copy in this repository, for checking it.
    const live = !new URLSearchParams(location.search).has('snapshot');
    const entries = Object.entries(FILES);
    let done = 0;
    const results = await Promise.all(entries.map(async ([key, def]) => {
        const name = def.file || key;
        try {
            const fresh = live && def.live ? await fetchLive(name, def.live) : null;
            return [key, fresh || await fetchJSON(`data/${name}.json`, { cache: 'no-cache' })];
        } catch (error) {
            console.warn('Could not load', name, error);
            return [key, null];
        } finally {
            done += 1;
            onProgress?.(done / (entries.length + 1));
        }
    }));
    const data = Object.fromEntries(results);

    // Both repositories refresh the Scholar metrics: show the newer ones.
    const [ours, theirs] = await Promise.all([
        fetchJSON('data/scholar.json', { cache: 'no-cache' }).catch(() => null),
        live ? fetchLive('scholar', (d) => Number.isInteger(d.citations)) : null
    ]);
    data.scholar = theirs && (!ours || String(theirs.updated) > String(ours.updated)) ? theirs : ours;
    data.textures ||= {};
    await measureNewPictures(data);
    onProgress?.(1);
    return derive(data);
}

/**
 * A picture added to the site since the last sync has no wall-sized copy yet,
 * and its frame needs its proportions: read them from the picture itself.
 */
async function measureNewPictures(data) {
    const paths = new Set();
    const visit = (value, key) => {
        if (typeof value === 'string') {
            if (/^(image|previewImage|src|thumbnail|logo|icon)$/.test(key) && /^assets\/.+\.(png|jpe?g|webp|gif|avif)$/i.test(value) && !data.textures[value]) paths.add(value);
        } else if (value && typeof value === 'object') {
            for (const [k, v] of Object.entries(value)) if (k !== 'sections') visit(v, k);
        }
    };
    for (const key of ['news', 'experience', 'projects', 'skills', 'certificates', 'seminars', 'software', 'galleries']) visit(data[key], key);
    await Promise.all([...paths].slice(0, 40).map((path) => new Promise((resolve) => {
        const img = new Image();
        const timer = setTimeout(resolve, LIVE_TIMEOUT);
        img.onload = () => {
            data.textures[path] = { src: SITE + path, w: img.naturalWidth, h: img.naturalHeight };
            clearTimeout(timer);
            resolve();
        };
        img.onerror = () => { clearTimeout(timer); resolve(); };
        img.crossOrigin = 'anonymous';
        img.src = SITE + path;
    })));
}

function derive(data) {
    data.profile ||= { name: SELF, about: [], researchInterests: [], education: [], reviewing: [], social: [] };
    data.news ||= [];

    const pubs = data.publications || {};
    data.pubList = [];
    for (const type of PUB_TYPES) {
        const key = type.keys.find((k) => Array.isArray(pubs[k]));
        (key ? pubs[key] : []).forEach((pub, index) => {
            data.pubList.push({ ...pub, _type: type.id, _typeLabel: type.short, _key: `${type.id}:${index}` });
        });
    }

    const citations = new Map();
    for (const paper of data.scholar?.papers || []) {
        if (Number.isInteger(paper.citations) && paper.citations > 0) citations.set(titleKey(paper.title), paper);
    }
    data.citationsFor = (pub) => citations.get(titleKey(pub.title)) || null;

    const covers = new Map(Object.entries(data.venues?.covers || {}).map(([name, src]) => [titleKey(name), src]));
    data.venueCover = (pub) => covers.get(titleKey(pub.journal || pub.conference)) || null;

    const journals = data.pubList.filter((p) => p._type === 'journals');
    const cumulativeIF = journals.reduce((sum, p) => sum + (Number(p.impactFactor) || 0), 0);
    data.pubStats = {
        total: data.pubList.length,
        byType: Object.fromEntries(PUB_TYPES.map((t) => [t.id, data.pubList.filter((p) => p._type === t.id).length])),
        cumulativeIF: (Math.round(cumulativeIF * 10) / 10).toFixed(1),
        journalCount: journals.length
    };

    data.highlights = data.news.slice(0, 4);
    data.newsRest = data.news.slice(4);

    const exp = data.experience || {};
    data.experienceList = [
        ...(exp.academic_experience || []).map((e) => ({ ...e, _kind: 'Academic' })),
        ...(exp.industry_experience || []).map((e) => ({ ...e, _kind: 'Industry' }))
    ];

    data.projectList = [
        ...(data.projects?.research_projects || []),
        ...(data.projects?.collaboration_projects || []),
        ...(data.projects?.student_projects || [])
    ];

    data.skillCategories = Object.entries(data.skills || {}).map(([id, cat]) => ({ id, ...cat }));
    data.tools = data.software?.tools || [];
    data.awards = data.certificates?.awards || [];
    data.certs = data.certificates?.certifications || [];
    data.seminarList = data.seminars?.seminars || [];
    data.galleryList = (data.galleries?.galleries || []).filter((g) => g?.id && g.title);
    // The site's own page about a paper or a tool, where it has one.
    data.pageFor = (kind, id) => (data.pages?.[kind]?.[id] ? SITE + data.pages[kind][id] : null);
    return data;
}

/**
 * The wall-sized copy of a picture, with its original dimensions. The museum
 * keeps one copy of each; the full-size originals are on the portfolio site.
 */
export function textureInfo(data, src) {
    if (!src) return null;
    const entry = data.textures[src];
    if (entry) return { src: entry.src, original: src, w: entry.w, h: entry.h };
    return { src: siteUrl(src), original: src, w: 0, h: 0 };
}

/** A picture at full size: on the site, or here for the museum's own. */
export function fullSize(data, src) {
    return data.textures[src]?.src === src ? src : siteUrl(src);
}

export function siteUrl(path) {
    return /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(path) ? path : SITE + path;
}

export function isFirstAuthor(pub) {
    return String((pub.authors || [])[0] || '').includes(SELF);
}

export function isCorresponding(pub) {
    return pub.corresponding === true || (pub.badges || []).some((b) => /corresponding/i.test(b));
}

export function pubVenue(pub) {
    return pub.journal || pub.conference || '';
}
