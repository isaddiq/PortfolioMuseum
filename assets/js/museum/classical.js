// The classical orders, as geometry: mouldings, columns and pilasters,
// arches, coffered vaults and domes, windows, balustrades, chandeliers.
//
// Everything is built from quads in world coordinates, with flat normals that
// are always turned the right way, UVs in metres and an occlusion shade baked
// into the vertex colours, so the pieces can be merged by material.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const { PI, sin, cos, sqrt, abs, hypot, round, max } = Math;

/** Collects quads and triangles into one BufferGeometry. */
export class Mesher {
    constructor() {
        this.p = [];
        this.n = [];
        this.c = [];
    }

    /** A triangle facing `d` (a rough outward direction). */
    tri(a, b, c, d, shade = 1) {
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const len = hypot(nx, ny, nz);
        if (len < 1e-10) return;
        const flip = nx * d[0] + ny * d[1] + nz * d[2] < 0;
        const s = (flip ? -1 : 1) / len;
        nx *= s; ny *= s; nz *= s;
        for (const v of flip ? [a, c, b] : [a, b, c]) {
            this.p.push(v[0], v[1], v[2]);
            this.n.push(nx, ny, nz);
            if (typeof shade === 'number') this.c.push(shade, shade, shade);
            else this.c.push(shade[0], shade[1], shade[2]);
        }
    }

    quad(a, b, c, d, dir, shade) {
        this.tri(a, b, c, dir, shade);
        this.tri(a, c, d, dir, shade);
    }

    /** An axis-aligned box from min to max corner. */
    box(x1, y1, z1, x2, y2, z2, shade) {
        const v = (i) => [i & 1 ? x2 : x1, i & 2 ? y2 : y1, i & 4 ? z2 : z1];
        this.quad(v(0), v(1), v(3), v(2), [0, 0, -1], shade);
        this.quad(v(4), v(5), v(7), v(6), [0, 0, 1], shade);
        this.quad(v(0), v(2), v(6), v(4), [-1, 0, 0], shade);
        this.quad(v(1), v(3), v(7), v(5), [1, 0, 0], shade);
        this.quad(v(0), v(1), v(5), v(4), [0, -1, 0], shade);
        this.quad(v(2), v(3), v(7), v(6), [0, 1, 0], shade);
    }

    /** Append a ready-made geometry, moved by a matrix. */
    add(geo, matrix, shade = 1) {
        const g = geo.index ? geo.toNonIndexed() : geo.clone();
        if (matrix) g.applyMatrix4(matrix);
        const { position, normal, color } = g.attributes;
        for (let i = 0; i < position.array.length; i++) {
            this.p.push(position.array[i]);
            this.n.push(normal.array[i]);
            this.c.push(color ? color.array[i] * shade : shade);
        }
        g.dispose();
    }

    get empty() { return !this.p.length; }

    build({ uv = true } = {}) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
        if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(metricUVs(this.p, this.n), 2));
        return g;
    }
}

/** UVs in metres, projected along the main axis of each normal. */
export function metricUVs(p, n) {
    const uv = new Float32Array((p.length / 3) * 2);
    for (let i = 0; i < p.length / 3; i++) {
        const ax = abs(n[i * 3]), ay = abs(n[i * 3 + 1]), az = abs(n[i * 3 + 2]);
        const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
        if (ay >= ax && ay >= az) { uv[i * 2] = x; uv[i * 2 + 1] = -z; }
        else if (ax >= az) { uv[i * 2] = z; uv[i * 2 + 1] = y; }
        else { uv[i * 2] = x; uv[i * 2 + 1] = y; }
    }
    return uv;
}

// ---------------------------------------------------------------------------
// Profiles: lists of [projection, height] from the bottom up
// ---------------------------------------------------------------------------

/** An S-curve (cyma) or, with bulge, a round (ovolo) between two points. */
function curve(from, to, kind, n = 5) {
    const out = [];
    for (let i = 1; i <= n; i++) {
        const t = i / n;
        const h = kind === 'cyma' ? (1 - cos(t * PI)) / 2 : kind === 'ovolo' ? sin(t * PI / 2) : 1 - cos(t * PI / 2);
        out.push([from[0] + (to[0] - from[0]) * h, from[1] + (to[1] - from[1]) * t]);
    }
    return out;
}

/** A cornice `h` high and `o` deep: bed mould, dentil band, corona, cyma. */
export function corniceProfile(h, o) {
    const a = [o * 0.1, h * 0.12];
    const b = [o * 0.3, h * 0.3];
    const c = [o * 0.72, h * 0.72];
    return [[0, 0], [o * 0.1, 0], a, ...curve(a, b, 'ovolo'), [o * 0.3, h * 0.48], [o * 0.68, h * 0.5], [o * 0.68, h * 0.7], c,
        ...curve(c, [o, h * 0.95], 'cyma', 6), [o, h], [0, h]];
}

/** Three stepped fasciae and a small crowning mould. */
export const architraveProfile = (h, o) => [[0, 0], [o * 0.35, 0], [o * 0.35, h * 0.3], [o * 0.55, h * 0.32], [o * 0.55, h * 0.64], [o * 0.75, h * 0.66],
    [o * 0.75, h * 0.86], ...curve([o * 0.75, h * 0.86], [o, h * 0.97], 'ovolo', 3), [o, h], [0, h]];

export const skirtingProfile = (h, o) => [[o, 0], [o, h * 0.72], ...curve([o, h * 0.72], [o * 0.25, h], 'cyma', 4), [0, h]];

/** A simple bead, for chair and picture rails. */
export const railProfile = (h, o) => [[0, 0], ...curve([0, 0], [o, h * 0.45], 'ovolo', 3), [o, h * 0.6], ...curve([o, h * 0.6], [0, h], 'cavetto', 3)];

/** The quarter curve that carries a gallery's wall over into its ceiling. */
export function coveProfile(reach, rise, n = 10) {
    const out = [];
    for (let i = 0; i <= n; i++) {
        const t = (i / n) * PI / 2;
        out.push([reach * (1 - cos(t)), rise * sin(t)]);
    }
    return out;
}

/** Turns (along, height, projection) on one side of a room into world x, y, z. */
export function sideFrame(side, face) {
    switch (side) {
        case 'N': return { at: (t, y, o) => [t, y, face + o], out: [0, 0, 1] };
        case 'S': return { at: (t, y, o) => [t, y, face - o], out: [0, 0, -1] };
        case 'W': return { at: (t, y, o) => [face + o, y, t], out: [1, 0, 0] };
        default: return { at: (t, y, o) => [face - o, y, t], out: [-1, 0, 0] };
    }
}

/** Run a moulding along a wall. In a corner two runs cross and form the mitre by themselves. */
export function run(m, frame, profile, a, b, y0, { shade = 1, caps = false } = {}) {
    for (let i = 1; i < profile.length; i++) {
        const [o1, h1] = profile[i - 1];
        const [o2, h2] = profile[i];
        // Outward normal of the profile, in (projection, height).
        const no = h2 - h1;
        const nh = -(o2 - o1);
        const dir = [frame.out[0] * no, nh, frame.out[2] * no];
        const under = nh < 0 && abs(nh) > abs(no) ? 0.72 : 1;   // undersides are darker
        m.quad(frame.at(a, y0 + h1, o1), frame.at(b, y0 + h1, o1), frame.at(b, y0 + h2, o2), frame.at(a, y0 + h2, o2), dir, shade * under);
    }
    if (!caps) return;
    const mid = frame.at(0, 0, 0);
    const one = frame.at(1, 0, 0);
    const along = [one[0] - mid[0], 0, one[2] - mid[2]];
    for (const [t, s] of [[a, -1], [b, 1]]) {
        for (let i = 1; i < profile.length; i++) {
            const [o1, h1] = profile[i - 1];
            const [o2, h2] = profile[i];
            m.quad(frame.at(t, y0 + h1, 0), frame.at(t, y0 + h1, o1), frame.at(t, y0 + h2, o2), frame.at(t, y0 + h2, 0), along.map((v) => v * s), shade * 0.9);
        }
    }
}

export function dentils(m, frame, a, b, y, h, o1, o2, pitch) {
    const n = round((b - a) / pitch);
    const step = (b - a) / n;
    for (let i = 0; i < n; i++) {
        const t = a + step * (i + 0.2);
        const e = t + step * 0.6;
        const p = (tt, yy, oo) => frame.at(tt, yy, oo);
        m.quad(p(t, y, o2), p(e, y, o2), p(e, y + h, o2), p(t, y + h, o2), frame.out, 1);
        m.quad(p(t, y, o1), p(e, y, o1), p(e, y, o2), p(t, y, o2), [0, -1, 0], 0.62);
        const along = p(1, 0, 0).map((v, k) => v - p(0, 0, 0)[k]);
        m.quad(p(t, y, o1), p(t, y, o2), p(t, y + h, o2), p(t, y + h, o1), along.map((v) => -v), 0.8);
        m.quad(p(e, y, o1), p(e, y, o2), p(e, y + h, o2), p(e, y + h, o1), along, 0.8);
    }
}

/** A rectangular raised frame on a wall (boiserie). */
export function panelFrame(m, frame, a, b, y1, y2, o, w = 0.035, proud = 0.018) {
    const strip = (t1, h1, t2, h2) => {
        const p = (t, y, d) => frame.at(t, y, o + d);
        m.quad(p(t1, h1, proud), p(t2, h1, proud), p(t2, h2, proud), p(t1, h2, proud), frame.out, 1);
        m.quad(p(t1, h1, 0), p(t2, h1, 0), p(t2, h1, proud), p(t1, h1, proud), [0, -1, 0], 0.6);
        m.quad(p(t1, h2, 0), p(t2, h2, 0), p(t2, h2, proud), p(t1, h2, proud), [0, 1, 0], 1.05);
    };
    strip(a, y1, b, y1 + w);
    strip(a, y2 - w, b, y2);
    strip(a, y1 + w, a + w, y2 - w);
    strip(b - w, y1 + w, b, y2 - w);
}

// ---------------------------------------------------------------------------
// Openings
// ---------------------------------------------------------------------------

/** Outline of a round-headed opening, foot to foot: [t, y, nt, ny], normals pointing away from it. */
export function archOutline(centre, half, spring, n = 20, foot = 0) {
    const pts = [[centre - half, foot, -1, 0], [centre - half, spring, -1, 0]];
    for (let i = 0; i <= n; i++) {
        const a = PI - (PI * i) / n;
        pts.push([centre + cos(a) * half, spring + sin(a) * half, cos(a), sin(a)]);
    }
    pts.push([centre + half, spring, 1, 0], [centre + half, foot, 1, 0]);
    return pts;
}

export const rectOutline = (centre, half, top, foot = 0) => [
    [centre - half, foot, -1, 0], [centre - half, top, -1, 0], [centre - half, top, -1, 1], [centre + half, top, 1, 1], [centre + half, top, 1, 0], [centre + half, foot, 1, 0]
];

/** Sweep a surround round an outline. Profile: [distance from the edge, projection]. */
export function surround(m, frame, outline, profile, shade = 1) {
    for (let i = 1; i < outline.length; i++) {
        const [t1, y1, nt1, ny1] = outline[i - 1];
        const [t2, y2, nt2, ny2] = outline[i];
        if (abs(t1 - t2) + abs(y1 - y2) < 1e-6 && abs(nt1 - nt2) + abs(ny1 - ny2) < 1e-6) continue;
        for (let k = 1; k < profile.length; k++) {
            const [w1, o1] = profile[k - 1];
            const [w2, o2] = profile[k];
            // Which way this strip faces: out of the wall, and towards or away from the opening.
            const away = -(o2 - o1);
            const front = w2 - w1;
            const nt = (nt1 + nt2) / 2;
            const ny = (ny1 + ny2) / 2;
            const axis = frame.at(nt, 0, 0).map((v, j) => v - frame.at(0, 0, 0)[j]);
            const dir = [axis[0] * away + frame.out[0] * front, ny * away, axis[2] * away + frame.out[2] * front];
            const P = (t, y, tt, yy, w, o) => frame.at(t + tt * w, y + yy * w, o);
            m.quad(P(t1, y1, nt1, ny1, w1, o1), P(t2, y2, nt2, ny2, w1, o1), P(t2, y2, nt2, ny2, w2, o2), P(t1, y1, nt1, ny1, w2, o2), dir, away < 0 ? shade * 0.8 : shade);
        }
    }
}

export const archivolt = (w, o, depth = 0) => [[0, -depth], [0, o * 0.55], [w * 0.3, o * 0.55], [w * 0.34, o * 0.75], [w * 0.66, o * 0.75], [w * 0.72, o], [w * 0.94, o], [w, o * 0.4], [w, 0]];

/** The wall over a round-headed opening, as a fan of quads between the arch and the top. */
export function spandrel(m, frame, centre, half, spring, top, o = 0, n = 20) {
    for (let i = 0; i < n; i++) {
        const a1 = PI - (PI * i) / n;
        const a2 = PI - (PI * (i + 1)) / n;
        const t1 = centre + cos(a1) * half;
        const t2 = centre + cos(a2) * half;
        m.quad(frame.at(t1, spring + sin(a1) * half, o), frame.at(t2, spring + sin(a2) * half, o), frame.at(t2, top, o), frame.at(t1, top, o), frame.out, 1);
    }
}

// ---------------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------------

/** Revolve a [radius, height] profile about a vertical axis, smooth or flat. */
export function revolve(profile, segments, { inside = false, shade } = {}) {
    const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
    // LatheGeometry faces outwards for a profile listed from the bottom up.
    if (inside) {
        const idx = g.index.array;
        for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
        for (let i = 0; i < g.attributes.normal.array.length; i++) g.attributes.normal.array[i] *= -1;
    }
    if (shade) {
        const pos = g.attributes.position;
        const col = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) col.fill(shade(pos.getY(i)), i * 3, i * 3 + 3);
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    return g;
}

/** One acanthus leaf: a strip that climbs the bell, leans out and curls over. */
function leaf(h, w, r, lean) {
    const rows = 7;
    const cols = 4;
    const pos = [];
    const idx = [];
    for (let j = 0; j <= rows; j++) {
        const t = j / rows;
        const y = h * (t < 0.82 ? t * 1.1 : 0.902 + 0.1 * sin(((t - 0.82) / 0.18) * PI) - (t - 0.82) * 0.8);
        const out = r + lean * t ** 2.6;
        const half = (w / 2) * (0.72 + 0.4 * sin(t * PI * 0.8)) * (t > 0.85 ? 1 - ((t - 0.85) / 0.15) * 0.55 : 1) * (j % 2 ? 1.08 : 0.92);
        for (let i = 0; i <= cols; i++) {
            const s = (i / cols) * 2 - 1;
            pos.push(s * half, y - abs(s) * h * 0.05, out - abs(s) * 0.12 * w + (i % 2 ? -0.03 * w : 0));
        }
    }
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
            const a = j * (cols + 1) + i;
            idx.push(a, a + 1, a + cols + 2, a, a + cols + 2, a + cols + 1);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
}

function capital(m, r, h) {
    const M = new THREE.Matrix4();
    const bell = (y) => r * (0.86 + 0.42 * (y / h) ** 3);
    m.add(revolve([[r * 0.9, -0.05 * h], [r * 1.0, -0.03 * h], [r * 1.0, 0.0], [r * 0.86, 0.02 * h], ...[0.2, 0.4, 0.6, 0.75, 0.86].map((t) => [bell(t * h), t * h])], 28, { shade: (y) => 0.6 + 0.3 * max(0, y / h) }));
    for (const [count, lh, turn, lean, y0] of [[8, 0.42 * h, 0, 0.34 * r, 0], [8, 0.7 * h, PI / 8, 0.42 * r, 0.02 * h]]) {
        const g = leaf(lh, r * 0.72, r * 0.9, lean);
        for (let i = 0; i < count; i++) m.add(g, M.makeRotationY(turn + (i / count) * PI * 2).setPosition(0, y0, 0));
    }
    // A volute under each corner of the abacus.
    const scroll = new THREE.TorusGeometry(r * 0.17, r * 0.06, 6, 16);
    const eye = new THREE.SphereGeometry(r * 0.09, 8, 6);
    for (let i = 0; i < 4; i++) {
        const a = PI / 4 + (i * PI) / 2;
        const R = r * 1.32;
        for (const g of [scroll, eye]) m.add(g, M.makeRotationY(a + PI / 2).setPosition(sin(a) * R, h * 0.74, cos(a) * R));
        const stem = leaf(0.4 * h, r * 0.26, 0, r * 0.42);
        m.add(stem, M.makeRotationY(a).setPosition(sin(a) * r * 0.9, h * 0.42, cos(a) * r * 0.9));
    }
    // The abacus: a square with hollowed sides and cut corners.
    const shape = new THREE.Shape();
    const c = r * 1.38;
    const hollow = r * 1.12;
    const k = r * 0.16;
    shape.moveTo(-c + k, -c);
    shape.quadraticCurveTo(0, -2 * hollow + c, c - k, -c);
    shape.lineTo(c, -c + k);
    shape.quadraticCurveTo(2 * hollow - c, 0, c, c - k);
    shape.lineTo(c - k, c);
    shape.quadraticCurveTo(0, 2 * hollow - c, -c + k, c);
    shape.lineTo(-c, c - k);
    shape.quadraticCurveTo(-2 * hollow + c, 0, -c, -c + k);
    shape.closePath();
    const abacus = new THREE.ExtrudeGeometry(shape, { depth: h * 0.12, bevelEnabled: false, curveSegments: 8 });
    abacus.rotateX(-PI / 2);
    m.add(abacus, M.makeTranslation(0, h * 0.88, 0));
}

/**
 * A Corinthian column of height h and lower radius r, standing at the origin.
 * `squash` flattens it against a wall (z), for a pilaster.
 */
export function column(h, r) {
    const m = new Mesher();
    const cap = r * 2.2;
    const foot = r * 0.42;
    m.box(-r * 1.38, 0, -r * 1.38, r * 1.38, foot, r * 1.38, 0.95);
    // Attic base: two rounds with a hollow between.
    const round_ = (y0, y1, rr, b) => Array.from({ length: 7 }, (_, i) => {
        const a = -PI / 2 + (PI * i) / 6;
        return [rr + cos(a) * b, (y0 + y1) / 2 + sin(a) * (y1 - y0) / 2];
    });
    const f = foot;
    m.add(revolve([...round_(f, f + r * 0.32, r * 1.2, r * 0.15), [r * 1.16, f + r * 0.36], [r * 1.07, f + r * 0.46], [r * 1.1, f + r * 0.56],
        ...round_(f + r * 0.58, f + r * 0.8, r * 1.08, r * 0.1), [r * 1.05, f + r * 0.86], [r, f + r]], 40, { shade: () => 0.95 }));
    // A fluted shaft with a slight swelling (entasis).
    const y0 = f + r;
    const y1 = h - cap;
    const flutes = 20;
    const per = 5;
    const segs = flutes * per;
    const rows = [0, 0.018, 0.04, 0.33, 0.66, 0.96, 0.982, 1];
    const pos = [];
    const col = [];
    const idx = [];
    for (const t of rows) {
        const R = r * (1 - 0.16 * t ** 1.8);
        const cut = t > 0.03 && t < 0.97 ? 1 : 0;   // the flutes stop short of both ends
        for (let i = 0; i <= segs; i++) {
            const s = (i % per) / per;
            const d = cut * (s === 0 ? 0 : sqrt(max(0, 1 - ((s - 0.5) * 2.3) ** 2)));
            const a = (i / segs) * PI * 2;
            const rr = R * (1 - 0.075 * d);
            pos.push(cos(a) * rr, y0 + (y1 - y0) * t, sin(a) * rr);
            const shade = 1 - 0.3 * d;
            col.push(shade, shade, shade);
        }
    }
    for (let j = 0; j < rows.length - 1; j++) {
        for (let i = 0; i < segs; i++) {
            const a = j * (segs + 1) + i;
            idx.push(a, a + segs + 1, a + 1, a + 1, a + segs + 1, a + segs + 2);
        }
    }
    const shaft = new THREE.BufferGeometry();
    shaft.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    shaft.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    shaft.setIndex(idx);
    shaft.computeVertexNormals();
    m.add(shaft);
    const head = new Mesher();
    capital(head, r * 0.84, cap);
    m.add(head.build({ uv: false }), new THREE.Matrix4().makeTranslation(0, y1, 0));
    return m.build({ uv: false });
}

/** A fluted pilaster of height h and width w, its back at z = 0, facing +z. */
export function pilaster(h, w, proud = 0.13) {
    const m = new Mesher();
    const r = w / 2;
    const cap = r * 2.1;
    const foot = 0.62;
    const f = sideFrame('N', 0);
    m.box(-r * 1.25, 0, 0, r * 1.25, foot * 0.62, proud * 1.7, 0.95);
    run(m, f, [[proud * 1.6, 0], [proud * 1.75, 0.05], [proud * 1.6, 0.1], [proud * 1.2, 0.13], [proud * 1.35, 0.18], [proud * 1.1, foot * 0.38]], -r * 1.12, r * 1.12, foot * 0.62, { caps: true });
    const y0 = foot;
    const y1 = h - cap;
    const n = 5;
    const edge = w * 0.09;
    const pitch = (w - edge * 2) / n;
    const deep = 0.035;
    m.quad([-r, y0, 0], [-r, y1, 0], [-r, y1, proud], [-r, y0, proud], [-1, 0, 0], 0.85);
    m.quad([r, y0, 0], [r, y1, 0], [r, y1, proud], [r, y0, proud], [1, 0, 0], 0.85);
    m.quad([-r, y0, proud], [r, y0, proud], [r, y0 + 0.22, proud], [-r, y0 + 0.22, proud], [0, 0, 1], 1);
    m.quad([-r, y1 - 0.18, proud], [r, y1 - 0.18, proud], [r, y1, proud], [-r, y1, proud], [0, 0, 1], 1);
    const a = y0 + 0.22;
    const b = y1 - 0.18;
    let x = -r;
    const strip = (x1, z1, x2, z2, d, s) => m.quad([x1, a, z1], [x2, a, z2], [x2, b, z2], [x1, b, z1], d, s);
    strip(x, proud, x + edge + pitch * 0.12, proud, [0, 0, 1], 1);
    x += edge;
    for (let i = 0; i < n; i++) {
        const x1 = x + pitch * 0.12;
        const x2 = x + pitch * 0.88;
        for (let k = 0; k < 4; k++) {
            const t1 = k / 4, t2 = (k + 1) / 4;
            strip(x1 + (x2 - x1) * t1, proud - sin(t1 * PI) * deep, x1 + (x2 - x1) * t2, proud - sin(t2 * PI) * deep, [0.5 - (t1 + t2) / 2, 0, 1], 0.72 + 0.16 * abs(t1 + t2 - 1));
        }
        strip(x2, proud, x2 + pitch * 0.24, proud, [0, 0, 1], 1);
        x += pitch;
    }
    const head = new Mesher();
    capital(head, r * 0.86, cap);
    // Only the half in front of the wall shows; press it nearly flat.
    m.add(head.build({ uv: false }), new THREE.Matrix4().makeScale(1, 1, 0.42).setPosition(0, y1, proud * 0.55));
    return m.build({ uv: false });
}

// ---------------------------------------------------------------------------
// Vaults and domes
// ---------------------------------------------------------------------------

/**
 * Coffer a curved ceiling. `at(u, v, d)` gives the point at depth d behind the
 * surface; each cell of the us x vs grid becomes a border, two sunk steps, a
 * back and a gilded rosette. `skip(i, j)` leaves a cell out (for glazing).
 */
export function coffers(shell, back, gold, at, us, vs, { rim = 0.15, depth = 0.16, skip, rosette = 0.1 } = {}) {
    const lerp = (a, b, t) => a + (b - a) * t;
    for (let i = 0; i < us.length - 1; i++) {
        for (let j = 0; j < vs.length - 1; j++) {
            if (skip?.(i, j)) continue;
            const c = (fu, fv, d) => at(lerp(us[i], us[i + 1], fu), lerp(vs[j], vs[j + 1], fv), d);
            const target = c(0.5, 0.5, -0.4);
            const ring = (e, d) => [c(e, e, d), c(1 - e, e, d), c(1 - e, 1 - e, d), c(e, 1 - e, d)];
            const face = (m, a, b, s, shade) => {
                for (let k = 0; k < 4; k++) {
                    const l = (k + 1) % 4;
                    const mid = [0, 1, 2].map((q) => (a[k][q] + b[l][q]) / 2);
                    m.quad(a[k], a[l], b[l], b[k], target.map((v, q) => v - mid[q]), shade * (k === s ? 0.8 : 1));
                }
            };
            const r0 = ring(0, 0), r1 = ring(rim, 0), r2 = ring(rim * 1.12, depth * 0.55), r3 = ring(rim * 1.9, depth * 0.55), r4 = ring(rim * 2, depth);
            face(shell, r0, r1, -1, 1);
            face(shell, r1, r2, 2, 0.7);
            face(shell, r2, r3, -1, 0.9);
            face(gold, r3, ring(rim * 2.12, depth * 0.62), -1, 1);
            face(shell, r3, r4, 2, 0.62);
            const mid = c(0.5, 0.5, depth);
            back.quad(...r4, target.map((v, q) => v - mid[q]), 0.86);
            if (!rosette) continue;
            // An eight-petalled boss at the centre of the coffer.
            const tip = c(0.5, 0.5, depth - 0.09);
            const du = c(0.6, 0.5, depth).map((v, q) => v - mid[q]);
            const dv = c(0.5, 0.6, depth).map((v, q) => v - mid[q]);
            const lu = hypot(...du), lv = hypot(...dv);
            const petal = (k) => {
                const a = (k / 16) * PI * 2;
                const rr = rosette * (k % 2 ? 0.62 : 1.15);
                return mid.map((v, q) => v + (du[q] / lu) * cos(a) * rr + (dv[q] / lv) * sin(a) * rr);
            };
            for (let k = 0; k < 16; k++) gold.tri(tip, petal(k), petal(k + 1), target.map((v, q) => v - mid[q]), k % 2 ? 0.8 : 1);
        }
    }
}

/** Angles that cut a quarter or half ellipse into n equal lengths. */
export function ellipseSteps(a, b, from, to, n) {
    const N = 400;
    const len = [0];
    for (let i = 1; i <= N; i++) {
        const t1 = from + ((to - from) * (i - 1)) / N;
        const t2 = from + ((to - from) * i) / N;
        len.push(len[i - 1] + hypot(a * (cos(t2) - cos(t1)), b * (sin(t2) - sin(t1))));
    }
    const out = [];
    let i = 0;
    for (let k = 0; k <= n; k++) {
        const want = (len[N] * k) / n;
        while (i < N && len[i] < want - 1e-9) i += 1;
        out.push(from + ((to - from) * i) / N);
    }
    out[n] = to;
    return out;
}

/** A band across a barrel vault, standing `proud` below its surface. */
export function vaultRib(m, at, u1, u2, vs, proud) {
    const um = (u1 + u2) / 2;
    for (let j = 0; j < vs.length - 1; j++) {
        const [a, b] = [vs[j], vs[j + 1]];
        const inside = at(um, (a + b) / 2, -1).map((v, q) => v - at(um, (a + b) / 2, 0)[q]);
        m.quad(at(u1, a, -proud), at(u2, a, -proud), at(u2, b, -proud), at(u1, b, -proud), inside, 1);
        m.quad(at(u1, a, 0), at(u1, a, -proud), at(u1, b, -proud), at(u1, b, 0), [-1, 0, 0], 0.75);
        m.quad(at(u2, a, 0), at(u2, a, -proud), at(u2, b, -proud), at(u2, b, 0), [1, 0, 0], 0.75);
    }
}

// ---------------------------------------------------------------------------
// Smaller pieces
// ---------------------------------------------------------------------------

/** A round-headed window on a wall: surround, glazing bars and the pane itself. */
export function archedWindow(stone, bars, pane, frame, t, y0, w, h) {
    const half = w / 2;
    const spring = y0 + h - half;
    const outline = archOutline(t, half, spring, 16, y0);
    surround(stone, frame, outline, archivolt(0.22, 0.13));
    stone.box(...boxOn(frame, t - half - 0.3, t + half + 0.3, y0 - 0.16, y0, 0, 0.24));
    stone.box(...boxOn(frame, t - 0.14, t + 0.14, spring + half - 0.02, spring + half + 0.36, 0, 0.2));
    for (let i = 1; i < outline.length; i++) {
        const [t1, y1] = outline[i - 1];
        const [t2, y2] = outline[i];
        pane.tri(frame.at(t, spring, 0.012), frame.at(t1, y1, 0.012), frame.at(t2, y2, 0.012), frame.out, 1);
    }
    pane.tri(frame.at(t, spring, 0.012), frame.at(t - half, y0, 0.012), frame.at(t + half, y0, 0.012), frame.out, 1);
    const bar = (t1, y1, t2, y2, s = 0.022) => bars.box(...boxOn(frame, t1 - (t1 === t2 ? s : 0), t2 + (t1 === t2 ? s : 0), y1 - (y1 === y2 ? s : 0), y2 + (y1 === y2 ? s : 0), 0.012, 0.05));
    bar(t, y0, t, spring + half, 0.032);
    for (const s of [-0.5, 0.5]) bar(t + s * half, y0, t + s * half, spring + half * 0.85);
    const rows = max(2, round((spring - y0) / 0.7));
    for (let i = 0; i <= rows; i++) bar(t - half, y0 + ((spring - y0) * i) / rows, t + half, y0 + ((spring - y0) * i) / rows, i === rows ? 0.04 : 0.022);
}

/** Box corners (for Mesher.box) of a block set against a wall. */
export function boxOn(frame, t1, t2, y1, y2, o1, o2) {
    const a = frame.at(t1, y1, o1);
    const b = frame.at(t2, y2, o2);
    return [Math.min(a[0], b[0]), y1, Math.min(a[2], b[2]), max(a[0], b[0]), y2, max(a[2], b[2])];
}

const BALUSTER = [[0.075, 0], [0.075, 0.05], [0.045, 0.07], [0.05, 0.11], [0.085, 0.2], [0.08, 0.27], [0.042, 0.42], [0.036, 0.5], [0.055, 0.52], [0.055, 0.55], [0.07, 0.57], [0.07, 0.62]];

/** A balustrade from (x1, z1) to (x2, z2), standing at height y. */
export function balustrade(m, x1, z1, x2, z2, y, { pier = 3, segments = 9 } = {}) {
    const L = hypot(x2 - x1, z2 - z1);
    const dx = (x2 - x1) / L;
    const dz = (z2 - z1) / L;
    const block = (a, b, w, y1, y2, s) => {
        const xs = [x1 + dx * a, x1 + dx * b];
        const zs = [z1 + dz * a, z1 + dz * b];
        m.box(Math.min(...xs) - abs(dz) * w, y1, Math.min(...zs) - abs(dx) * w, max(...xs) + abs(dz) * w, y2, max(...zs) + abs(dx) * w, s);
    };
    block(0, L, 0.15, y, y + 0.16, 0.9);
    block(0, L, 0.17, y + 0.78, y + 0.92, 1);
    const g = revolve(BALUSTER, segments, { shade: (h) => 0.75 + 0.25 * (h / 0.62) });
    const bays = max(1, round(L / pier));
    const M = new THREE.Matrix4();
    for (let i = 0; i <= bays; i++) {
        const c = (L * i) / bays;
        block(max(0, c - 0.22), Math.min(L, c + 0.22), 0.22, y, y + 0.98, 1);
        if (i === bays) break;
        const free = L / bays - 0.44;
        const n = round(free / 0.26);
        for (let k = 0; k < n; k++) {
            const s = c + 0.22 + (free * (k + 0.5)) / n;
            m.add(g, M.makeTranslation(x1 + dx * s, y + 0.16, z1 + dz * s));
        }
    }
}

/** A gilded chandelier hanging from `top`; returns the height of its candles. */
export function chandelier(gold, crystal, flame, x, y, z, top, R = 1.15) {
    const M = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    gold.box(x - 0.012, y + 0.9, z - 0.012, x + 0.012, top, z + 0.012, 0.8);
    gold.add(revolve([[0.02, 1.0], [0.09, 0.9], [0.05, 0.78], [0.14, 0.62], [0.06, 0.45], [0.05, 0.25], [0.17, 0.08], [0.2, -0.05], [0.1, -0.2], [0.04, -0.3], [0.07, -0.36], [0.001, -0.44]].reverse(), 18), M.makeTranslation(x, y, z));
    const drop = new THREE.OctahedronGeometry(0.05, 0);
    drop.scale(0.6, 1.5, 0.6);
    const cup = revolve([[0.012, -0.05], [0.07, 0], [0.075, 0.015], [0.02, 0.02], [0.02, 0.13], [0.001, 0.13]], 10);
    const fire = new THREE.SphereGeometry(0.03, 8, 6);
    fire.scale(1, 1.9, 1);
    for (const [r, count, yy] of [[R, 12, 0], [R * 0.58, 6, 0.42]]) {
        const hoop = new THREE.TorusGeometry(r, 0.022, 6, 48);
        hoop.rotateX(PI / 2);
        gold.add(hoop, M.makeTranslation(x, y + yy - 0.06, z));
        for (let i = 0; i < count; i++) {
            const a = (i / count) * PI * 2;
            const cx = x + cos(a) * r;
            const cz = z + sin(a) * r;
            // An arm that dips and rises from the stem to the candle.
            const path = new THREE.CatmullRomCurve3([new THREE.Vector3(0.05, yy - 0.02, 0), new THREE.Vector3(r * 0.4, yy - 0.24, 0), new THREE.Vector3(r * 0.8, yy - 0.2, 0), new THREE.Vector3(r, yy - 0.05, 0)]);
            gold.add(new THREE.TubeGeometry(path, 10, 0.013, 5), M.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a), one));
            gold.add(cup, M.makeTranslation(cx, y + yy, cz));
            flame.add(fire, M.makeTranslation(cx, y + yy + 0.18, cz));
            crystal.add(drop, M.makeTranslation(cx, y + yy - 0.17, cz));
            for (const s of [0.33, 0.66]) {
                const b = a + (s / count) * PI * 2;
                crystal.add(drop, M.makeTranslation(x + cos(b) * r, y + yy - 0.15 - 0.05 * sin(s * PI), z + sin(b) * r));
            }
        }
    }
}

/** Cut a convex polygon ([x, z] points) by a rectangle. */
function clip(poly, x1, z1, x2, z2) {
    const cut = (pts, inside, cross) => {
        const out = [];
        pts.forEach((p, i) => {
            const q = pts[(i + 1) % pts.length];
            if (inside(p)) out.push(p);
            if (inside(p) !== inside(q)) out.push(cross(p, q));
        });
        return out;
    };
    const at = (axis, v) => (p, q) => {
        const t = (v - p[axis]) / (q[axis] - p[axis]);
        return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    };
    let out = cut(poly, (p) => p[0] >= x1, at(0, x1));
    out = cut(out, (p) => p[0] <= x2, at(0, x2));
    out = cut(out, (p) => p[1] >= z1, at(1, z1));
    return cut(out, (p) => p[1] <= z2, at(1, z2));
}

/**
 * A stone floor laid slab by slab: every slab is its own polygon with its own
 * tint and its own piece of the veined marble, so the pattern is sharp at any
 * distance. `slabs(add)` calls add(points, colour) with convex [x, z] outlines.
 */
export function pavement(rect, slabs) {
    const [rx1, rz1, rx2, rz2] = rect;
    const pos = [];
    const uv = [];
    const uv1 = [];
    const col = [];
    let n = 0;
    const colour = new THREE.Color();
    slabs((points, hex, vary = 0.05) => {
        const poly = clip(points, rx1, rz1, rx2, rz2);
        if (poly.length < 3) return;
        n += 1;
        const h = (k) => { const s = sin(n * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
        colour.set(hex).multiplyScalar(1 - vary + 2 * vary * h(1));
        const turn = Math.floor(h(2) * 4) * (PI / 2);
        const [c, s, ou, ov] = [cos(turn), sin(turn), h(3), h(4)];
        for (let i = 1; i < poly.length - 1; i++) {
            const tri = [poly[0], poly[i], poly[i + 1]];
            const area = (tri[1][0] - tri[0][0]) * (tri[2][1] - tri[0][1]) - (tri[2][0] - tri[0][0]) * (tri[1][1] - tri[0][1]);
            if (area > 0) [tri[1], tri[2]] = [tri[2], tri[1]];   // face up
            for (const [x, z] of tri) {
                pos.push(x, 0, z);
                uv.push((x * c - z * s) * 0.45 + ou, (x * s + z * c) * 0.45 + ov);
                uv1.push((x - rx1) / (rx2 - rx1), 1 - (z - rz1) / (rz2 - rz1));
                col.push(colour.r, colour.g, colour.b);
            }
        }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return g;
}

export { mergeGeometries };
