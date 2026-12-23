// Small shared pieces for the research demonstrations: easing curves,
// instancing helpers, live canvases and signs.

import * as THREE from 'three';
import * as art from './art.js';
import { clamp } from './util.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export const lin = (a, b, t) => clamp((t - a) / (b - a), 0, 1);
export const sstep = (a, b, t) => { const x = lin(a, b, t); return x * x * (3 - 2 * x); };
export const easeOut = (x) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
/** Minimum-jerk profile: zero velocity and acceleration at both ends. */
export const minJerk = (x) => { x = clamp(x, 0, 1); return x * x * x * (10 + x * (-15 + 6 * x)); };
export const mix = (a, b, t) => a + (b - a) * t;
/** Shortest signed turn from a to b. */
export const turn = (a, b) => ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;

/** Tell the surface shader how big a box is, so that it can soften its edges. */
function withEdges(geometry) {
    if (geometry.type !== 'BoxGeometry' || geometry.attributes.aHalf) return geometry;
    const { width, height, depth } = geometry.parameters;
    const n = geometry.attributes.position.count;
    const half = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) half.set([width / 2, height / 2, depth / 2], i * 3);
    geometry.setAttribute('aHalf', new THREE.BufferAttribute(half, 3));
    return geometry;
}

export const UNIT_BOX = withEdges(new THREE.BoxGeometry(1, 1, 1));
export const WHITE = new THREE.Color(1, 1, 1);

const _o = new THREE.Object3D();

/** Write one instance's transform; a zero scale hides it. */
export function setInst(mesh, i, x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) {
    _o.position.set(x, y, z);
    _o.rotation.set(rx, ry, rz);
    _o.scale.set(sx || 1e-5, sy || 1e-5, sz || 1e-5);
    _o.updateMatrix();
    mesh.setMatrixAt(i, _o.matrix);
}

/** An instanced box set with per-instance colour, ready to animate. */
export function boxes(count, mat, parent, geometry = UNIT_BOX) {
    const mesh = new THREE.InstancedMesh(geometry, mat, Math.max(1, count));
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < count; i++) {
        mesh.setColorAt(i, WHITE);
        setInst(mesh, i, 0, 0, 0, 0, 0, 0);
    }
    parent.add(mesh);
    return mesh;
}

export function flush(...meshes) {
    for (const m of meshes) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
}

/** A plain mesh added to a parent at a position. */
export function part(geometry, material, parent, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(withEdges(geometry), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
}

/** A canvas that is repainted while the model runs (screens, dashboards); drawn in w × h units, twice as fine. */
export function liveCanvas(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w * 2;
    canvas.height = h * 2;
    canvas.getContext('2d').scale(2, 2);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 16;
    return { canvas, ctx: canvas.getContext('2d'), tex, key: null };
}

/** A sign painted once (labels floating over a model). */
export function signTexture(draw, w = 512, h = 128) {
    const canvas = art.makeCanvas(w, h, 2.25);
    draw(canvas.getContext('2d'), w, h);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 16;
    return tex;
}

/** A dark card with an accent bar: the floating labels' style. */
export function cardSign(title, sub, accent, w = 520, h = 128) {
    return signTexture((ctx) => {
        roundRect(ctx, 2, 2, w - 4, h - 4, 14);
        ctx.fillStyle = 'rgba(16,18,22,0.88)';
        ctx.fill();
        ctx.fillStyle = accent;
        ctx.fillRect(18, 22, 6, h - 44);
        ctx.fillStyle = '#f4f1ea';
        ctx.font = `600 ${sub ? 34 : 38}px ${art.SANS}`;
        ctx.textBaseline = 'middle';
        ctx.fillText(title, 40, sub ? h * 0.36 : h / 2, w - 56);
        if (sub) {
            ctx.fillStyle = '#b9c2cc';
            ctx.font = `400 26px ${art.SANS}`;
            ctx.fillText(sub, 40, h * 0.7, w - 56);
        }
    }, w, h);
}

export function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

/** A material in the accent colour, a touch brighter than white so it reads as lit. */
export function accentGlow(color, k = 1.4, opacity = 1) {
    const c = new THREE.Color(color);
    c.multiplyScalar(k / Math.max(c.r, c.g, c.b, 0.2));
    return new THREE.MeshBasicMaterial({ color: c, toneMapped: false, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
}

/** Outline (edges) of a set of boxes [w, h, d, x, y, z] as one line geometry. */
export function boxEdges(list) {
    const pos = [];
    for (const [w, h, d, x, y, z] of list) {
        const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d));
        const a = edges.attributes.position;
        for (let i = 0; i < a.count; i++) pos.push(a.getX(i) + x, a.getY(i) + y, a.getZ(i) + z);
        edges.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return g;
}

/** Point on a quadratic Bezier. */
export function bezier(a, c, b, t, out = new THREE.Vector3()) {
    const u = 1 - t;
    return out.set(
        u * u * a.x + 2 * u * t * c.x + t * t * b.x,
        u * u * a.y + 2 * u * t * c.y + t * t * b.y,
        u * u * a.z + 2 * u * t * c.z + t * t * b.z
    );
}

// ---------------------------------------------------------------------------
// Model-maker's details: scale figures and trees
// ---------------------------------------------------------------------------

let figureGeo = null;
const FIGURE_SKIN = ['#e8bd9b', '#c98f68', '#8d5a3c', '#f0cdb0'];
const FIGURE_TOP = ['#2f5d8a', '#b8483c', '#e9e4da', '#4d6b57', '#d79a3a', '#5b4a78'];
const FIGURE_LEGS = ['#2b2f38', '#5a5348', '#394a63', '#3a3532'];
const FIGURE_HAIR = ['#241a14', '#4a3020', '#15151a', '#7a5a3a'];

/** The parts of a 1:16 scale figure (about 11 cm): [geometry, which colour it takes, how it swings in a step]. */
function figureParts(hat = false) {
    const parts = [];
    const add = (role, g, x, y, z, rx = 0, rz = 0, sx = 1, sz = 1, swing = 0) => {
        g.scale(sx, 1, sz);
        g.rotateX(rx);
        g.rotateZ(rz);
        g.translate(x, y, z);
        g.deleteAttribute('uv');
        parts.push([g.index ? g.toNonIndexed() : g, role, swing]);
    };
    for (const s of [-1, 1]) {
        add('legs', new THREE.CylinderGeometry(0.0056, 0.0042, 0.05, 12), s * 0.0056, 0.029, s * 0.0012, s * 0.05, 0, 1, 1, s);
        add('shoes', new THREE.CapsuleGeometry(0.0036, 0.006, 4, 10), s * 0.006, 0.0036, 0.002 + s * 0.002, Math.PI / 2, 0, 1, 1, s);
        add('top', new THREE.CapsuleGeometry(0.0034, 0.028, 5, 10), s * 0.0148, 0.0665, 0, -s * 0.12, s * 0.12, 1, 1, -s * 0.8);
        add('skin', new THREE.SphereGeometry(0.0034, 10, 8), s * 0.0168, 0.0475, s * 0.0022, 0, 0, 1, 1, -s * 0.8);
    }
    add('legs', new THREE.CapsuleGeometry(0.0088, 0.004, 5, 14), 0, 0.054, 0, 0, 0, 1.12, 0.82);
    add('top', new THREE.CapsuleGeometry(0.0098, 0.021, 6, 16), 0, 0.071, 0, 0, 0, 1.18, 0.78);
    add('skin', new THREE.CylinderGeometry(0.0032, 0.0036, 0.008, 10), 0, 0.0905, 0);
    add('skin', new THREE.SphereGeometry(0.0074, 18, 14), 0, 0.1, 0.0006, 0, 0, 0.92, 1);
    if (hat) {
        add('hat', new THREE.SphereGeometry(0.0086, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.1022, 0.0002);
        add('hat', new THREE.CylinderGeometry(0.0106, 0.0106, 0.0009, 20), 0, 0.1026, 0.0014);
    } else add('hair', new THREE.SphereGeometry(0.0079, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), 0, 0.1012, -0.0008, -0.32);
    return parts;
}

/** Scale figures at [x, z, yaw, heightScale] in one plain colour (white models, silhouettes). */
export function figures(parent, list, mat) {
    figureGeo ||= mergeGeometries(figureParts().map(([g]) => g));
    const mesh = new THREE.InstancedMesh(figureGeo, mat, list.length);
    list.forEach(([x, z, yaw = 0, k = 1], i) => setInst(mesh, i, x, 0, z, k, k * (0.94 + ((i * 37) % 10) / 80), k, yaw));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
}

/** People in clothes of their own at [x, z, yaw, heightScale, y], one draw call. `site`: helmets and safety vests. */
export function people(parent, list, mat, { site = false, seed = 0 } = {}) {
    const all = [];
    const c = new THREE.Color();
    list.forEach(([x, z, yaw = 0, k = 1, y = 0], i) => {
        const pick = (from, step) => from[(i * step + seed + step) % from.length];
        const colours = {
            skin: pick(FIGURE_SKIN, 3), legs: pick(FIGURE_LEGS, 1), shoes: '#1d1c1f', hair: pick(FIGURE_HAIR, 3),
            top: site ? ['#f08a24', '#d8e034'][i % 2] : pick(FIGURE_TOP, 5), hat: ['#f4f2ec', '#f2c230'][(i + 1) % 2]
        };
        _o.position.set(x, y, z);
        _o.rotation.set(0, yaw, 0);
        _o.scale.set(k, k * (0.94 + ((i * 37 + seed * 11) % 10) / 80), k);
        _o.updateMatrix();
        for (const [g, role] of figureParts(site)) {
            g.applyMatrix4(_o.matrix);
            c.set(colours[role]);
            const n = g.attributes.position.count;
            const rgb = new Float32Array(n * 3);
            for (let v = 0; v < n; v++) c.toArray(rgb, v * 3);
            g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
            all.push(g);
        }
    });
    const mesh = new THREE.Mesh(mergeGeometries(all), mat);
    all.forEach((g) => g.dispose());
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
}

/**
 * People who walk: each has a path [[x, z], …] walked round and round (or to
 * and fro, if `back`), legs and arms swinging with the ground they cover.
 * `place(i, x, z, yaw, stride, scale)` moves one by hand. One draw call.
 */
export function walkers(parent, list, { site = false, seed = 0, y = 0 } = {}) {
    const geo = mergeGeometries(figureParts(site).map(([g, role, swing]) => {
        const n = g.attributes.position.count;
        const rgb = new Float32Array(n * 3);
        const gait = new Float32Array(n * 3);
        const c = new THREE.Color({ skin: '#d9a17c', legs: '#2f3540', shoes: '#1d1c1f', hair: '#2c1f18', top: '#ffffff', hat: '#f4f2ec' }[role]);
        // Swing, the height of the joint it turns about, and whether the shirt colour applies.
        for (let v = 0; v < n; v++) { c.toArray(rgb, v * 3); gait.set([swing, role === 'legs' || role === 'shoes' ? 0.054 : 0.08, role === 'top' ? 1 : 0], v * 3); }
        g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
        g.setAttribute('aGait', new THREE.BufferAttribute(gait, 3));
        return g;
    }));
    const stride = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 2), 2);
    stride.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aStride', stride);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
    mat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute vec3 aGait;\nattribute vec2 aStride;')
            .replace('#include <color_vertex>', 'vColor = color;\n#ifdef USE_INSTANCING_COLOR\nvColor *= mix(vec3(1.0), instanceColor, aGait.z);\n#endif')
            .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
                float gaitA = aGait.x * sin(aStride.x) * aStride.y;
                mat2 gaitR = mat2(cos(gaitA), sin(gaitA), -sin(gaitA), cos(gaitA));
                objectNormal.yz = gaitR * objectNormal.yz;`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                transformed.yz = gaitR * (transformed.yz - vec2(aGait.y, 0.0)) + vec2(aGait.y, 0.0);
                transformed.y += 0.0014 * abs(cos(aStride.x)) * aStride.y;`);
    };
    mat.customProgramCacheKey = () => 'walker';
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    parent.add(mesh);
    const tops = site ? ['#f08a24', '#d8e034'] : FIGURE_TOP;
    const routes = list.map((w, i) => {
        mesh.setColorAt(i, new THREE.Color(tops[(i + seed) % tops.length]));
        const pts = w.path ? (w.back ? [...w.path, ...w.path.slice(1, -1).reverse()] : w.path) : null;
        if (!pts) return null;
        // A smooth closed line through the points, so nobody turns on the spot.
        const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
        return { curve, length: curve.getLength() };
    });
    const p = new THREE.Vector3();
    const d = new THREE.Vector3();
    const api = {
        mesh,
        place(i, x, z, yaw, phase, pace = 1, k = 0.95) {
            setInst(mesh, i, x, y, z, k, k, k, yaw);
            stride.setXY(i, phase, 0.52 * pace);
            stride.needsUpdate = mesh.instanceMatrix.needsUpdate = true;
        },
        update(t, k = 1) {
            list.forEach((w, i) => {
                const r = routes[i];
                if (!r) return;
                const way = t * (w.speed || 0.045) + (w.start || 0) * r.length;
                const u = ((way / r.length) % 1 + 1) % 1;
                r.curve.getPointAt(u, p);
                r.curve.getTangentAt(u, d);
                // One full stride covers about 5 cm at this scale.
                api.place(i, p.x, p.z, Math.atan2(d.x, d.z), (way / 0.052) * Math.PI * 2, 1, (w.k || 0.95) * k);
            });
        }
    };
    api.update(0);
    return api;
}

/**
 * Something heavy set down: it gathers speed, lands at 62 % of the time, and
 * gives a little before it lies still. 0 at the start, 1 when down.
 */
export function settle(x) {
    x = clamp(x, 0, 1);
    if (x < 0.62) return (x / 0.62) ** 2;
    const s = (x - 0.62) / 0.38;
    return 1 - 0.07 * 4 * s * (1 - s) * (1 - s * 0.6);
}

let dotTex = null;

/**
 * Dust and sparks, worked out from the clock alone (so they are right after a
 * jump to another stage too). Each frame: clear(), burst(…) for every event
 * under way, commit().
 */
export function particles(parent, { max = 160, size = 0.02, color = '#cbb89a', sparks = false } = {}) {
    if (!dotTex) {
        const c = document.createElement('canvas');
        c.width = c.height = 64;
        const ctx = c.getContext('2d');
        const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 64, 64);
        dotTex = new THREE.CanvasTexture(c);
    }
    const geo = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array(max * 3), 3);
    const rgba = new THREE.BufferAttribute(new Float32Array(max * 4), 4);
    pos.setUsage(THREE.DynamicDrawUsage);
    rgba.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', pos);
    geo.setAttribute('color', rgba);
    const points = new THREE.Points(geo, new THREE.PointsMaterial({
        size, map: dotTex, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false,
        blending: sparks ? THREE.AdditiveBlending : THREE.NormalBlending
    }));
    points.frustumCulled = false;
    points.userData.noShadow = points.userData.noPick = true;
    parent.add(points);
    const c = new THREE.Color(color).multiplyScalar(sparks ? 2.4 : 1);      // sparks are bright enough to glow
    const rnd = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
    let n = 0;
    return {
        clear() { n = 0; },
        /** A burst that began `age` seconds ago at (x, y, z), spreading over a w × d footprint. */
        burst(x, y, z, age, { life = 0.9, count = 20, w = 0.05, d = 0.05, speed = 0.1, rise = 0.05, fall = 0, id = 0, strength = 0.5 } = {}) {
            if (age <= 0 || age >= life) return;
            for (let i = 0; i < count && n < max; i++) {
                const own = life * (0.55 + 0.45 * rnd(i, id + 1));
                if (age >= own) continue;
                const f = age / own;
                const a = rnd(i, id + 2) * Math.PI * 2;
                const reach = speed * (0.4 + 0.6 * rnd(i, id + 3)) * (1 - Math.exp(-age * 5)) / 5 * 5;
                const cx = Math.cos(a);
                const cz = Math.sin(a);
                pos.setXYZ(n, x + cx * (w / 2 + reach), y + rise * (0.3 + 0.7 * rnd(i, id + 4)) * (sparks ? age * 4 : 1 - Math.exp(-age * 3)) - fall * age * age, z + cz * (d / 2 + reach));
                const k = strength * Math.sin(Math.PI * Math.min(1, f * 0.85 + 0.15)) ;
                rgba.setXYZW(n, c.r, c.g, c.b, sparks ? strength * (1 - f) : k);
                n++;
            }
        },
        commit() {
            geo.setDrawRange(0, n);
            points.visible = n > 0;
            pos.needsUpdate = rgba.needsUpdate = true;
        }
    };
}

let canopyGeo = null;

/** A lump of foliage: a ball broken up into leafy clumps, darker in the hollows and underneath. */
function foliage() {
    if (canopyGeo) return canopyGeo;
    const ball = new THREE.IcosahedronGeometry(1, 9);
    ball.deleteAttribute('uv');
    ball.deleteAttribute('normal');
    const g = mergeVertices(ball, 1e-4);
    const p = g.attributes.position;
    const rgb = new Float32Array(p.count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        const big = Math.sin(v.x * 5.1 + v.y * 2.3) * Math.sin(v.y * 4.7 + v.z * 3.1) * Math.sin(v.z * 5.6 + v.x * 1.9);
        const clump = Math.abs(Math.sin(v.x * 11 + v.z * 5) * Math.sin(v.y * 12 + v.x * 4) * Math.sin(v.z * 10 + v.y * 6));
        const leaf = hash3(v.x * 43, v.y * 43, v.z * 43);
        const lift = 0.1 * big + 0.26 * Math.sqrt(clump) + 0.09 * leaf - 0.12;
        const shade = Math.min(1, 0.5 + 0.9 * Math.sqrt(clump) + 0.25 * leaf) * (0.72 + 0.28 * (v.y * 0.5 + 0.5));
        rgb.set([shade, shade, shade * 0.94], i * 3);
        v.multiplyScalar(1 + lift);
        p.setXYZ(i, v.x, v.y, v.z);
    }
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    g.computeVertexNormals();
    ball.dispose();
    return (canopyGeo = g);
}
const hash3 = (x, y, z) => { const n = Math.sin(Math.round(x) * 127.1 + Math.round(y) * 311.7 + Math.round(z) * 74.7) * 43758.5453; return n - Math.floor(n); };

/** Model trees at [x, z, size]: a trunk with two boughs and a leafy canopy. */
export function trees(parent, list, mats) {
    const stem = (r1, r2, h, x, y, z, rz) => { const g = new THREE.CylinderGeometry(r1, r2, h, 10); g.rotateZ(rz); g.translate(x, y, z); return g; };
    const trunkGeo = mergeGeometries([stem(0.0034, 0.0062, 0.078, 0, 0.039, 0, 0), stem(0.0016, 0.0028, 0.04, 0.008, 0.077, -0.002, -0.55), stem(0.0016, 0.0028, 0.036, -0.007, 0.078, 0.002, 0.5)]);
    const trunks = new THREE.InstancedMesh(trunkGeo, mats.bark, list.length);
    // Overlapping lumps of foliage, each a slightly different green.
    const lumps = [[0, 0.096, 0, 0.036, 0.035], [0.02, 0.112, -0.008, 0.027, 0.027], [-0.019, 0.108, 0.01, 0.027, 0.026], [0.002, 0.127, 0.004, 0.026, 0.025], [0.004, 0.1, 0.022, 0.022, 0.021]];
    const canopies = new THREE.InstancedMesh(foliage(), mats.leaf, list.length * lumps.length);
    list.forEach(([x, z, s = 1], i) => {
        setInst(trunks, i, x, 0, z, s, s, s, i * 1.7);
        lumps.forEach(([lx, ly, lz, r, ry], k) => {
            const j = i * lumps.length + k;
            const c = Math.cos(i * 1.7);
            const sn = Math.sin(i * 1.7);
            setInst(canopies, j, x + (lx * c + lz * sn) * s, ly * s, z + (-lx * sn + lz * c) * s, r * s, ry * s, r * s, i * 2.1 + k * 1.3);
            // The foliage texture is already green: tint lightly, a little different per lump.
            canopies.setColorAt(j, new THREE.Color().setHSL(0.2 + ((i + k) % 3) * 0.03, 0.3, 0.88 + (k % 3) * 0.04));
        });
    });
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    trunks.castShadow = canopies.castShadow = true;
    parent.add(trunks, canopies);
    return { trunks, canopies };
}

/** A rounded-edge box: soft edges catch the light like real parts. */
export function softBox(w, h, d, r = 0.004) {
    return new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.2, h / 2.2, d / 2.2));
}

let shadowTex = null;

/** A soft contact shadow under a footprint w × d (blurred, darkest at the middle). */
export function groundShadow(parent, x, z, w, d, strength = 0.45, y = 0.0009) {
    if (!shadowTex) {
        const c = document.createElement('canvas');
        c.width = c.height = 128;
        const ctx = c.getContext('2d');
        ctx.shadowColor = 'rgba(0,0,0,1)';
        ctx.shadowBlur = 22;
        ctx.shadowOffsetX = 1000;
        ctx.fillStyle = '#000';
        ctx.fillRect(28 - 1000, 28, 72, 72);
        shadowTex = new THREE.CanvasTexture(c);
    }
    const mat = new THREE.MeshBasicMaterial({ color: '#000000', alphaMap: shadowTex, transparent: true, opacity: strength, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.55, d * 1.55), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.userData.noShadow = true;
    mesh.renderOrder = 1;
    parent.add(mesh);
    return mesh;
}
