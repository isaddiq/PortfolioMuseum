// The plan of the museum, drawn from what there is to show.
//
//   z      +--------+--------+--------+--------+ - -
//   north  | I Educ.| II Exp.| III Pub| IV Proj| next bay
//   -8     +--arch--+--arch--+--arch--+--arch--+ - - +-------+
//   FORECOURT | ROTUNDA |          GRAND HALL        |CONTACT|
//   8      +--arch--+--arch--+--arch--+--arch--+ - - +-------+
//   south  |V Skills| VI Tool| VII Awd|VIII Act| next bay
//          +--------+--------+--------+--------+ - -
//
// x runs east, z south, in metres. A gallery is 18 m wide and as deep as its
// collection needs, so a new paper or tool on the site simply makes its room
// longer. Galleries listed in data/galleries.json take the bays after the
// eighth, and the Grand Hall and the contact room move along to suit.

export const SKIN = 0.15;          // half a wall: each room paints its own side
export const EYE = 1.65;
export const HALL_H = 7.6;         // top of the hall's entablature, where the vault springs
export const VAULT_RISE = 4.4;
export const ROOM_H = 5;           // top of a gallery's cornice, where the cove springs
export const COVE = 1;
export const LOBBY_H = 8;
export const OCULUS = { x: -36, z: 0, r: 3, ring: 11, y: 16.7 };
/** The round-headed doorways between the hall and the galleries. */
export const DOOR = { half: 2, spring: 2.5, top: 4.5 };
/** The three-part opening at each end of the hall: an arch between two flat bays. */
export const SCREEN = { half: 6, arch: 2.7, spring: 4.1, top: 6.8 };
export const ENTRANCE = { half: 1.7, height: 4.4 };
export const FACADE_X = -52.9;
export const STEPS = { top: -60, foot: -62.4, rise: 0.9 };

const BAY = 18;
const HALL_X = -20;
const MIN_DEPTH = 18;
const MAX_DEPTH = 64;

const cover = (name) => `assets/images/covers/${name}-cover.webp`;

const GALLERIES = [
    { id: 'education', side: 'N', mini: 'Educ.', title: 'Education', paint: '#35573f', accent: '#5fb283', icon: 'fas fa-graduation-cap', tagline: 'Academic background and credentials', cover: cover('education') },
    { id: 'experience', side: 'N', mini: 'Exper.', title: 'Experience', paint: '#2b4166', accent: '#6f9be0', icon: 'fas fa-briefcase', tagline: 'Professional and research history', cover: cover('experience') },
    { id: 'publications', side: 'N', mini: 'Pubs', title: 'Publications', paint: '#6e2531', accent: '#d8736b', icon: 'fas fa-book', tagline: 'Journals, conferences and reports', cover: cover('publication') },
    { id: 'projects', side: 'N', mini: 'Projects', title: 'Projects', paint: '#573a28', accent: '#d9b06a', icon: 'fas fa-project-diagram', tagline: 'Funded research and design studies', cover: cover('projects') },
    { id: 'skills', side: 'S', mini: 'Skills', title: 'Skills', paint: '#1f5660', accent: '#3fb8b8', icon: 'fas fa-cogs', tagline: 'Proficiency, cast in columns', cover: cover('skills') },
    { id: 'tools', side: 'S', mini: 'Tools', title: 'Tools', paint: '#2e3557', accent: '#7fb0ee', icon: 'fas fa-toolbox', tagline: 'Software, web apps and frameworks for AEC', cover: cover('software') },
    { id: 'certifications', side: 'S', mini: 'Awards', title: 'Awards', paint: '#5f4a1e', accent: '#e0b860', icon: 'fas fa-award', tagline: 'Honours, scholarships and certifications', cover: cover('certifications-awards') },
    { id: 'activities', side: 'S', mini: 'Activ.', title: 'Activities', paint: '#4b2a50', accent: '#c78fd0', icon: 'fas fa-users', tagline: 'Peer review, seminars and collaborations', cover: cover('activities') }
];
const EXTRA_PAINTS = ['#3c4a2c', '#5c2f3f', '#264d4a', '#4a3a5e'];

/** Every room, in navigation order; filled by planMuseum(). `rect` is [x1, z1, x2, z2]. */
export const ROOMS = [];
export const ROOM_BY_ID = {};

/** Metres of wall each collection takes, spacing included (see exhibits.js). */
function wallNeeded(id, data) {
    const n = (list) => (list || []).length;
    switch (id) {
        case 'education': return n(data.profile.education) * 4.7 + 7;
        case 'experience': return n(data.experienceList) * 4.2;
        case 'publications': return n(data.pubList) * 1.85 - 17;     // less its partition wall
        case 'projects': return n(data.projectList) * 4.3;
        case 'skills': return data.skillCategories.reduce((m, c) => m + n(c.skills) * 0.62 + 1.5, 6);
        case 'tools': return n(data.tools) * 3.9;
        case 'certifications': return n(data.certs) * 1.95;
        case 'activities': return n(data.seminarList) * 7;           // seminars have one long wall
        default: return n(data.galleryList.find((g) => g.id === id)?.items) * 3.6;
    }
}

function depthFor(id, data) {
    const ends = 16.6 + 5.6;       // the back wall and one side of the door
    const depth = (wallNeeded(id, data) * 1.08 - ends) / 2 + 1.4;
    return Math.min(MAX_DEPTH, Math.max(MIN_DEPTH, Math.ceil(depth)));
}

const ROMAN = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
export function roman(n) {
    let out = '';
    for (const [v, s] of ROMAN) while (n >= v) { out += s; n -= v; }
    return out;
}

/** Lay the museum out for this data. Call once, before anything is built. */
export function planMuseum(data) {
    const taken = new Set([...GALLERIES.map((g) => g.id), 'home', 'hall', 'contact', 'forecourt']);
    const extras = data.galleryList.filter((g) => !taken.has(g.id) && taken.add(g.id)).map((g, i) => ({
        id: g.id, title: g.title, mini: g.short || g.title.slice(0, 7), tagline: g.tagline || '', icon: g.icon || 'fas fa-landmark',
        paint: g.paint || EXTRA_PAINTS[i % EXTRA_PAINTS.length], accent: g.accent || '#d9b06a', cover: g.cover || cover('home'),
        side: i % 2 ? 'S' : 'N', extra: true
    }));
    const placed = { N: 0, S: 0 };
    const galleries = [...GALLERIES, ...extras].map((g, i) => {
        const cx = HALL_X + BAY * (placed[g.side]++ + 0.5);
        const north = g.side === 'N';
        const depth = depthFor(g.id, data);
        return {
            ...g, cx, depth, numeral: roman(i + 1), nav: g.title, short: g.title, height: ROOM_H, floor: 'wood',
            rect: north ? [cx - BAY / 2, -8 - depth, cx + BAY / 2, -8] : [cx - BAY / 2, 8, cx + BAY / 2, 8 + depth],
            spawn: north ? { x: cx, z: -10.2, yaw: 0 } : { x: cx, z: 10.2, yaw: Math.PI },
            door: { x: cx, z: north ? -8 : 8 },
            openings: [{ side: north ? 'S' : 'N', kind: 'arch', from: cx - DOOR.half, to: cx + DOOR.half }]
        };
    });
    const bays = Math.max(placed.N, placed.S);
    const end = HALL_X + BAY * bays;
    const screen = { kind: 'screen', from: -SCREEN.half, to: SCREEN.half };

    ROOMS.length = 0;
    ROOMS.push(
        {
            id: 'home', title: 'Rotunda', nav: 'Home', short: 'Rotunda', icon: 'fas fa-home', rect: [-52, -16, HALL_X, 16],
            height: LOBBY_H, paint: '#f7e3bd', accent: '#b08d57', floor: 'stone', tagline: 'Portrait, research interests and the news screen',
            cover: cover('home'), spawn: { x: -46.5, z: 0, yaw: -Math.PI / 2 },
            openings: [{ side: 'E', ...screen }, { side: 'W', kind: 'entrance', from: -ENTRANCE.half, to: ENTRANCE.half }]
        },
        ...galleries,
        {
            id: 'contact', title: 'Contact', nav: 'Contact', short: 'Contact', icon: 'fas fa-envelope', rect: [end, -10, end + 16, 10],
            height: HALL_H, paint: '#dfe7cd', accent: '#c2410c', floor: 'stone', tagline: 'Get in touch',
            cover: cover('contact'), spawn: { x: end + 2.5, z: 0, yaw: -Math.PI / 2 },
            openings: [{ side: 'W', ...screen }]
        },
        {
            id: 'hall', title: 'Grand Hall', short: 'Grand Hall', rect: [HALL_X, -8, end, 8], height: HALL_H, bays,
            paint: '#f8e6c4', accent: '#b08d57', floor: 'stone', tagline: 'News and milestones',
            spawn: { x: HALL_X + 4, z: 0, yaw: -Math.PI / 2 },
            openings: [
                { side: 'W', ...screen }, { side: 'E', ...screen },
                ...galleries.map((r) => ({ side: r.side, kind: 'arch', from: r.cx - DOOR.half, to: r.cx + DOOR.half }))
            ]
        },
        {
            id: 'forecourt', title: 'Forecourt', short: 'Garden', mini: 'Garden', icon: 'fas fa-tree', rect: [-92, -19, -52, 19], outdoors: true,
            height: 0, paint: '#e6dcc9', accent: '#6f8f5a', floor: 'gravel', tagline: 'The garden and the front steps',
            spawn: { x: -82, z: 0, yaw: -Math.PI / 2 },
            openings: [{ side: 'E', kind: 'entrance', from: -ENTRANCE.half, to: ENTRANCE.half }]
        }
    );
    for (const id of Object.keys(ROOM_BY_ID)) delete ROOM_BY_ID[id];
    for (const room of ROOMS) ROOM_BY_ID[room.id] = room;
}

export function roomAt(x, z) {
    // The hall comes last of the indoor rooms: its rect shares their door edges.
    let hall = null;
    for (const room of ROOMS) {
        const [x1, z1, x2, z2] = room.rect;
        if (x < x1 || x > x2 || z < z1 || z > z2) continue;
        if (room.id !== 'hall') return room;
        hall = room;
    }
    return hall;
}

/** The room one passes through to leave this one (the hall is the root). */
export function parentOf(room) {
    return room.id === 'hall' ? null : room.id === 'forecourt' ? ROOM_BY_ID.home : ROOM_BY_ID.hall;
}

/** Height of the ground: level indoors, lower in the garden, with the front steps between. */
export function groundAt(x) {
    if (x >= STEPS.top) return 0;
    return -STEPS.rise * Math.min(1, (STEPS.top - x) / (STEPS.top - STEPS.foot));
}

/**
 * Hanging surfaces of a side gallery, in visiting order: left wall, back
 * wall, right wall, then the two short walls either side of the door.
 * Each has a centre point on the wall face, an inward normal and a length.
 */
export function gallerySurfaces(room) {
    const [x1, z1, x2, z2] = room.rect;
    const f = SKIN + 0.01;
    const margin = 0.7;
    const cx = room.cx;
    const midZ = (z1 + z2) / 2;
    const depth = z2 - z1;
    const walls = room.side === 'N' ? {
        left: { x: x1 + f, z: midZ, nx: 1, nz: 0, length: depth },
        back: { x: cx, z: z1 + f, nx: 0, nz: 1, length: x2 - x1 },
        right: { x: x2 - f, z: midZ, nx: -1, nz: 0, length: depth },
        frontRight: { x: cx + 5.6, z: z2 - f, nx: 0, nz: -1, length: 6.8 },
        frontLeft: { x: cx - 5.6, z: z2 - f, nx: 0, nz: -1, length: 6.8 }
    } : {
        left: { x: x2 - f, z: midZ, nx: -1, nz: 0, length: depth },
        back: { x: cx, z: z2 - f, nx: 0, nz: -1, length: x2 - x1 },
        right: { x: x1 + f, z: midZ, nx: 1, nz: 0, length: depth },
        frontRight: { x: cx - 5.6, z: z1 + f, nx: 0, nz: 1, length: 6.8 },
        frontLeft: { x: cx + 5.6, z: z1 + f, nx: 0, nz: 1, length: 6.8 }
    };
    for (const [name, s] of Object.entries(walls)) {
        s.name = name;
        s.length -= margin * 2;
        s.room = room.id;
    }
    return walls;
}

/** Map a gallery's local (u right, v into the room) coordinates to world x/z. */
export function galleryPoint(room, u, v) {
    return room.side === 'N' ? { x: room.cx + u, z: -8 - v } : { x: room.cx - u, z: 8 + v };
}

/** Free lengths of the hall's side walls, between its pilasters, west to east. */
export function hallBays(side) {
    const hall = ROOM_BY_ID.hall;
    const doors = ROOMS.filter((r) => r.door && r.side === side).map((r) => r.cx);
    const f = SKIN + 0.01;
    const out = [];
    for (let b = 0; b < hall.bays; b++) {
        const cx = HALL_X + BAY * (b + 0.5);
        const open = doors.includes(cx);
        for (const s of open ? [-1, 1] : [-1, 0, 1]) {
            out.push({ x: cx + s * (open ? 6 : 6.2), z: side === 'N' ? -8 + f : 8 - f, nx: 0, nz: side === 'N' ? 1 : -1, length: 4.4, bay: b });
        }
    }
    return out;
}
