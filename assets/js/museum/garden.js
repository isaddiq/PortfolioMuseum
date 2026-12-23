// What grows in and around the museum: trees with trunks, boughs and leaves,
// clipped hedges and balls, cypresses, mown lawns, rose and lavender beds.
//
// Everything leafy is made of small cards cut from one painted sheet, laid
// over dark solid cores, all in one mesh. Each card takes its shading from the
// shape it belongs to, not from its own tilt, so a crown reads as a crown.

import * as THREE from 'three';
import * as C from './classical.js';
import { makeCanvas } from './art.js';
import { seededRandom } from './util.js';

const CELL = 512;
const COLS = 3;
const ROWS = 2;
const SHEET = { leaves: 0, box: 1, cypress: 2, grass: 3, blossom: 4, spikes: 5 };

/** One leaf, pointing up from (x, y), in two halves with a pale rib between. */
function leaf(ctx, x, y, len, w, turn, hue, light, sat = 38) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(turn);
    for (const s of [-1, 1]) {
        ctx.fillStyle = `hsl(${hue} ${sat}% ${light + s * 4}%)`;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(s * w, -len * 0.25, s * w * 0.8, -len * 0.75, 0, -len);
        ctx.closePath();
        ctx.fill();
    }
    ctx.strokeStyle = `hsl(${hue - 6} ${sat - 6}% ${light + 15}%)`;
    ctx.lineWidth = Math.max(1, len * 0.022);
    ctx.beginPath();
    ctx.moveTo(0, len * 0.08);
    ctx.lineTo(0, -len * 0.9);
    ctx.stroke();
    ctx.restore();
}

/** Dense foliage, seen from outside: the skin of hedges and the inside of crowns. Tiles. */
export function paintFoliage(seed = 3) {
    const S = 512;
    const canvas = makeCanvas(S, S, 1);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#16240e';
    ctx.fillRect(0, 0, S, S);
    const rand = seededRandom(seed);
    const N = 1500;
    for (let i = 0; i < N; i++) {
        const x = rand() * S, y = rand() * S, turn = rand() * 6.28, len = 26 + rand() * 14, hue = 88 + rand() * 20, light = 11 + (i / N) * 17 + rand() * 8;
        for (const dx of x < 50 ? [0, S] : x > S - 50 ? [0, -S] : [0]) for (const dy of y < 50 ? [0, S] : y > S - 50 ? [0, -S] : [0]) leaf(ctx, x + dx, y + dy, len, len * 0.4, turn, hue, light);
    }
    return canvas;
}

/** The painted sheet: six kinds of growth, each on a clear ground. */
function paintSheet() {
    const canvas = makeCanvas(CELL * COLS, CELL * ROWS, 1);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const rand = seededRandom(77);
    const cell = (name, draw) => {
        const k = SHEET[name];
        ctx.save();
        ctx.beginPath();
        ctx.rect((k % COLS) * CELL + 8, Math.floor(k / COLS) * CELL + 8, CELL - 16, CELL - 16);
        ctx.clip();
        ctx.translate((k % COLS) * CELL, Math.floor(k / COLS) * CELL);
        draw();
        ctx.restore();
    };
    const twig = (x1, y1, x2, y2, w) => {
        ctx.strokeStyle = '#4b3b28';
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
    };
    const scattered = (n, reach, draw) => {
        for (let i = 0; i < n; i++) {
            const a = rand() * Math.PI * 2;
            const r = Math.sqrt(rand()) * reach;
            draw(256 + Math.cos(a) * r, 256 + Math.sin(a) * r, a, i / n);
        }
    };
    cell('leaves', () => {
        for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28 + rand(); twig(256, 256, 256 + Math.cos(a) * 170, 256 + Math.sin(a) * 170, 4); }
        scattered(100, 176, (x, y, a, k) => leaf(ctx, x, y, 60 + rand() * 28, 21 + rand() * 8, a + Math.PI / 2 + (rand() - 0.5) * 1.7, 84 + rand() * 18, 21 + k * 17 + rand() * 7));
    });
    cell('box', () => scattered(170, 200, (x, y, a, k) => leaf(ctx, x, y, 44 + rand() * 20, 17 + rand() * 6, rand() * 6.28, 92 + rand() * 18, 18 + k * 18 + rand() * 8)));
    cell('cypress', () => {
        for (let i = 0; i < 210; i++) {
            const t = Math.pow(rand(), 0.8);
            const x = 256 + (rand() - 0.5) * 2 * (150 - 118 * t);
            const y = 500 - t * 390;
            leaf(ctx, x, y, 62 + rand() * 42, 6 + rand() * 3, (x - 256) / 190 + (rand() - 0.5) * 0.7, 104 + rand() * 22, 16 + rand() * 17, 28);
        }
    });
    cell('grass', () => {
        for (let i = 0; i < 90; i++) {
            const x = 40 + rand() * 432;
            const h = 190 + rand() * 280;
            const lean = (rand() - 0.5) * 150;
            const w = 7 + rand() * 6;
            ctx.fillStyle = `hsl(${78 + rand() * 20} 42% ${26 + rand() * 20}%)`;
            ctx.beginPath();
            ctx.moveTo(x - w, 508);
            ctx.quadraticCurveTo(x, 508 - h * 0.6, x + lean, 508 - h);
            ctx.quadraticCurveTo(x + w, 508 - h * 0.55, x + w, 508);
            ctx.fill();
        }
    });
    // Blossom is painted almost white, and coloured card by card.
    cell('blossom', () => {
        const at = [[150, 150], [345, 120], [256, 262], [120, 345], [385, 300], [270, 415], [415, 430]];
        for (const [x, y] of at) {
            const R = 58 + rand() * 24;
            for (let ring = 0; ring < 4; ring++) {
                const n = 7 - ring;
                for (let i = 0; i < n; i++) {
                    const a = (i / n) * 6.283 + ring * 0.7;
                    const d = R * (0.62 - ring * 0.18);
                    ctx.fillStyle = `hsl(0 0% ${97 - ring * 6 - rand() * 8}%)`;
                    ctx.strokeStyle = 'rgba(90,60,60,0.35)';
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.ellipse(x + Math.cos(a) * d, y + Math.sin(a) * d, R * (0.46 - ring * 0.06), R * (0.38 - ring * 0.05), a, 0, 6.283);
                    ctx.fill();
                    ctx.stroke();
                }
            }
        }
    });
    cell('spikes', () => {
        for (let i = 0; i < 17; i++) {
            const x = 45 + (i / 16) * 422 + (rand() - 0.5) * 18;
            const top = 50 + rand() * 130;
            const lean = (x - 256) * 0.16;
            ctx.strokeStyle = 'hsl(95 14% 52%)';
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.moveTo(x - lean, 508);
            ctx.lineTo(x + lean, top);
            ctx.stroke();
            for (let k = 0; k < 13; k++) {
                const t = k / 13;
                ctx.fillStyle = `hsl(0 0% ${74 + rand() * 24}%)`;
                for (const s of [-1, 1]) {
                    ctx.beginPath();
                    ctx.ellipse(x + lean + s * 8 * (0.5 + t * 0.6), top + t * 165, 9, 7, s * 0.5, 0, 6.283);
                    ctx.fill();
                }
            }
        }
    });
    // Clear pixels take the colour of their cell, or every edge would be drawn with a dark line.
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let k = 0; k < COLS * ROWS; k++) {
        const x0 = (k % COLS) * CELL, y0 = Math.floor(k / COLS) * CELL;
        const sum = [0, 0, 0, 0];
        const each = (fn) => { for (let y = y0; y < y0 + CELL; y++) for (let x = x0; x < x0 + CELL; x++) fn((y * canvas.width + x) * 4); };
        each((i) => { if (data[i + 3] > 200) { sum[0] += data[i]; sum[1] += data[i + 1]; sum[2] += data[i + 2]; sum[3] += 1; } });
        each((i) => { if (data[i + 3] < 24) for (let c = 0; c < 3; c++) data[i + c] = sum[c] / sum[3]; });
    }
    const tex = new THREE.DataTexture(new Uint8Array(data.buffer), canvas.width, canvas.height, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
}

const swaying = { value: 0 };
let sheetMat = null;

/** One material for everything that grows. */
function leafCards() {
    if (sheetMat) return sheetMat;
    sheetMat = new THREE.MeshStandardMaterial({ map: paintSheet(), vertexColors: true, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.82 });
    sheetMat.onBeforeCompile = (shader) => {
        shader.uniforms.uSwaying = swaying;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute float aSway; uniform float uSwaying;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                float gust = 0.6 + 0.4 * sin(uSwaying * 0.37 + position.x * 0.11);
                transformed.xz += aSway * gust * vec2(sin(uSwaying * 1.25 + position.x * 0.7 + position.y * 0.5), sin(uSwaying * 1.05 + position.z * 0.8 + position.y * 0.4 + 1.7));`);
        // The shading comes from the crown, whichever way the card is turned.
        shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
    };
    return sheetMat;
}

const UP = new THREE.Vector3(0, 1, 0);

/** Gathers cards for one room, and makes them into one mesh. */
export class Foliage {
    constructor(seed = 5) {
        this.cards = [];
        this.rand = seededRandom(seed);
    }

    /** `from` the root of the card (its middle if `centred`), `normal` for the light, `up` along the card. */
    card(kind, from, normal, up, w, h, tint, { sway = 0, facing = null, centred = true } = {}) {
        this.cards.push({ kind, from, normal, up, w, h, tint, sway, facing, centred });
    }

    any() {
        const v = new THREE.Vector3(this.rand() - 0.5, this.rand() - 0.5, this.rand() - 0.5);
        return v.lengthSq() < 1e-4 ? v.set(0, 1, 0) : v.normalize();
    }

    /** Leaves over a rounded mass. `lit(point)` darkens what is hidden or low. */
    ball(c, r, n, size, tint, { kind = 'leaves', sway = 0, squash = 1, spread = 0.9, lit = () => 1 } = {}) {
        for (let i = 0; i < n; i++) {
            // Evenly over the sphere, a golden angle at a time.
            const y = 1 - (2 * (i + 0.5)) / n;
            const a = i * 2.39996 + this.rand() * 0.6;
            const s = Math.sqrt(Math.max(0, 1 - y * y));
            const out = new THREE.Vector3(Math.cos(a) * s, y, Math.sin(a) * s);
            const p = new THREE.Vector3(c.x + out.x * r, c.y + out.y * r * squash, c.z + out.z * r).addScaledVector(out, (this.rand() - 0.55) * size * 0.35);
            const k = lit(p, out) * (0.82 + this.rand() * 0.36);
            const facing = out.clone().addScaledVector(this.any(), spread).normalize();
            this.card(kind, p, out.clone().addScaledVector(this.any(), 0.35).normalize(), this.any(), size * (0.8 + this.rand() * 0.4), size * (0.8 + this.rand() * 0.4), [tint[0] * k * (0.92 + this.rand() * 0.2), tint[1] * k, tint[2] * k * (0.85 + this.rand() * 0.3)], { sway, facing });
        }
    }

    /** Leaves over the top and the sides of a clipped hedge. */
    hedge(x1, z1, x2, z2, y0, h, size, perM2, tint) {
        const w = x2 - x1, d = z2 - z1;
        const faces = [[w * d, UP], [w * h, new THREE.Vector3(0, 0, 1)], [w * h, new THREE.Vector3(0, 0, -1)], [d * h, new THREE.Vector3(1, 0, 0)], [d * h, new THREE.Vector3(-1, 0, 0)]];
        for (const [area, out] of faces) {
            const n = Math.round(area * perM2);
            for (let i = 0; i < n; i++) {
                const p = new THREE.Vector3(x1 + this.rand() * w, y0 + this.rand() * h, z1 + this.rand() * d);
                if (out.y) p.y = y0 + h; else if (out.x) p.x = out.x > 0 ? x2 : x1; else p.z = out.z > 0 ? z2 : z1;
                const k = (0.62 + 0.42 * ((p.y - y0) / h)) * (0.85 + this.rand() * 0.35);
                this.card('box', p, out.clone().addScaledVector(this.any(), 0.45).normalize(), this.any(), size, size, [tint[0] * k, tint[1] * k, tint[2] * k], { facing: out.clone().addScaledVector(this.any(), 0.5).normalize() });
            }
        }
    }

    build(kit) {
        const { cards, rand } = this;
        if (!cards.length) return null;
        // Shuffled, so that any first part of them is an even thinning of the whole.
        for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
        const N = cards.length;
        const position = new Float32Array(N * 12), normal = new Float32Array(N * 12), color = new Float32Array(N * 12), uv = new Float32Array(N * 8), aSway = new Float32Array(N * 4);
        const index = new Uint32Array(N * 6);
        const right = new THREE.Vector3(), up = new THREE.Vector3(), p = new THREE.Vector3(), face = new THREE.Vector3();
        cards.forEach((c, i) => {
            face.copy(c.facing || c.normal);
            right.crossVectors(c.up, face);
            if (right.lengthSq() < 1e-4) right.crossVectors(UP, face).x += 1e-3;
            right.normalize();
            up.crossVectors(face, right).normalize();
            const k = SHEET[c.kind];
            for (let v = 0; v < 4; v++) {
                const sx = v === 0 || v === 3 ? -0.5 : 0.5;
                const sy = v < 2 ? 0 : 1;
                p.copy(c.from).addScaledVector(right, sx * c.w).addScaledVector(up, (sy - (c.centred ? 0.5 : 0)) * c.h);
                p.toArray(position, (i * 4 + v) * 3);
                c.normal.toArray(normal, (i * 4 + v) * 3);
                color.set(c.tint, (i * 4 + v) * 3);
                uv[(i * 4 + v) * 2] = ((k % COLS) + 0.012 + (sx + 0.5) * 0.976) / COLS;
                uv[(i * 4 + v) * 2 + 1] = (Math.floor(k / COLS) + 0.988 - sy * 0.976) / ROWS;
                aSway[i * 4 + v] = c.sway * (c.centred ? 1 : sy);
            }
            index.set([0, 1, 2, 0, 2, 3].map((v) => i * 4 + v), i * 6);
        });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        geo.setAttribute('aSway', new THREE.BufferAttribute(aSway, 1));
        geo.setIndex(new THREE.BufferAttribute(index, 1));
        const mesh = kit.mesh(geo, leafCards());
        mesh.userData.noPick = true;
        mesh.userData.cards = N;
        this.cards = [];
        return mesh;
    }
}

/** The forecourt's planting. `lawns` and `hedges` are rectangles; the woods stand beyond them. */
export function plantGarden({ kit, std, tile, leafBall, stone, hedge, GROUND, lawns, hedges, beds, cypresses, balls }) {
    const F = new Foliage(11);
    const rand = seededRandom(23);
    const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const core = std({ color: '#d5dfc0', map: tile(paintFoliage(8), 1.7), roughness: 1 }, true);
    const bark = std({ color: '#6a5a48', roughness: 0.95 }, true);
    const soil = std({ color: '#4a3626', roughness: 1 });
    const cores = kit.of(core), trunks = kit.of(bark);
    const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

    function limb(a, b, r1, r2, sides = 7) {
        const len = a.distanceTo(b);
        const g = new THREE.CylinderGeometry(r2, r1, len, sides, 1, true);
        trunks.add(g, new THREE.Matrix4().compose(a.clone().lerp(b, 0.5), new THREE.Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize()), V(1, 1, 1)), 0.9);
    }

    /** A broad tree: trunk, boughs, and a crown heaped up from several masses of leaves. */
    function tree(x, z, h, r, leaves, detail = 2) {
        const lean = V(x + (rand() - 0.5) * 0.6, GROUND + h * 0.42, z + (rand() - 0.5) * 0.6);
        limb(V(x, GROUND - 0.1, z), lean, 0.075 * r + 0.06, 0.05 * r + 0.04, 9);
        const mid = GROUND + h - r * 1.05;
        const masses = [[V(x, GROUND + h - r * 0.62, z), r * 0.62], [V(x, mid, z), r * 0.72]];
        const n = 6;
        const a0 = rand() * 6;
        for (let i = 0; i < n; i++) {
            const a = a0 + (i / n) * Math.PI * 2 + (rand() - 0.5) * 0.4;
            const d = r * (0.50 + rand() * 0.14);
            masses.push([V(x + Math.cos(a) * d, mid + r * (-0.34 + rand() * 0.62), z + Math.sin(a) * d), r * (0.42 + rand() * 0.13)]);
        }
        const lo = GROUND + h - r * 1.95, hi = GROUND + h;
        const tone = 0.86 + rand() * 0.3;
        const tint = [tone * (0.94 + rand() * 0.22), tone, tone * (0.74 + rand() * 0.2)];
        const centre = V(x, mid, z);
        let total = 0;
        for (const [, m] of masses) total += m * m;
        for (const [c, m] of masses) {
            cores.add(leafBall(m * 0.88, detail, 0.2), T(c.x, c.y, c.z), 0.62 + 0.4 * smooth(lo, hi, c.y));
            if (c.y < hi - r * 0.7) limb(lean, c, 0.03 * r + 0.02, 0.012 * r + 0.01, 5);
            F.ball(c, m, Math.round((leaves * m * m) / total), r * (detail > 1 ? 0.36 : 0.52), tint, {
                sway: 0.035,
                lit: (p) => (0.54 + 0.56 * smooth(lo, hi, p.y)) * (0.70 + 0.36 * smooth(0.35 * r, 0.95 * r, p.distanceTo(centre)))
            });
        }
    }

    function cypress(x, z, h) {
        const radius = (t) => 0.76 * Math.pow(Math.sin(Math.PI * Math.pow(Math.min(0.999, t * 0.97 + 0.03), 0.62)), 0.8) * (1 - t * 0.35);
        cores.add(C.revolve(Array.from({ length: 12 }, (_, i) => [Math.max(0.001, radius(i / 11) * 0.84), (i / 11) * h * 0.96]), 12), T(x, GROUND, z), 0.75);
        limb(V(x, GROUND - 0.1, z), V(x, GROUND + 0.5, z), 0.11, 0.1);
        for (let i = 0; i < 520; i++) {
            const t = Math.pow((i + rand()) / 520, 1.12);
            const a = i * 2.39996;
            const rr = radius(t) * (0.9 + 0.14 * Math.sin(a * 5 + t * 30));
            const out = V(Math.cos(a), 0.12, Math.sin(a));
            const k = (0.62 + 0.5 * t) * (0.8 + rand() * 0.42);
            F.card('cypress', V(x + Math.cos(a) * rr, GROUND + t * h * 0.97 - 0.12, z + Math.sin(a) * rr), out.clone().addScaledVector(F.any(), 0.3).normalize(),
                V(Math.cos(a) * 0.20, 1, Math.sin(a) * 0.20), 0.34, 0.62, [0.92 * k, k, 0.86 * k], { facing: out.clone().addScaledVector(F.any(), 0.45).setY(0).normalize(), centred: false, sway: 0.02 * t });
        }
    }

    // --- The court ------------------------------------------------------------------
    for (const [x1, z1, x2, z2, h] of hedges) F.hedge(x1, z1, x2, z2, GROUND, h, h > 1 ? 0.40 : 0.24, h > 1 ? 13 : 26, h > 1 ? [0.92, 0.95, 0.85] : [1.02, 1.05, 0.9]);
    for (const [x, z, h] of cypresses) cypress(x, z, h);
    for (const [x, z, r] of balls) {
        const c = V(x, GROUND + r + 0.32, z);
        cores.add(leafBall(r * 0.93, 3, 0.05), T(c.x, c.y, c.z), 1);
        limb(V(x, GROUND, z), V(x, GROUND + 0.5, z), 0.05, 0.05);
        F.ball(c, r, 520, 0.25, [1.05, 1.08, 0.88], { kind: 'box', spread: 0.55, lit: (p, out) => 0.66 + 0.4 * (out.y * 0.5 + 0.5) });
    }

    const ROSES = [[1.0, 0.86, 0.80], [0.95, 0.42, 0.45], [1.0, 0.97, 0.90], [0.86, 0.16, 0.24], [1.0, 0.70, 0.62]];
    const green = (k) => [0.95 * k, 1.0 * k, 0.8 * k];
    /** A rose bush: leaves, with blossom towards the light. */
    function rose(x, y, z, r, colour) {
        F.ball(V(x, y + r * 0.7, z), r, 26, r * 0.85, [0.92, 0.98, 0.82], { sway: 0.012, squash: 0.85, lit: (p, out) => 0.62 + 0.42 * (out.y * 0.5 + 0.5) });
        for (let i = 0; i < 9; i++) {
            const a = rand() * 6.283, e = 0.25 + rand() * 1.2;
            const out = V(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
            const k = 0.86 + rand() * 0.2;
            F.card('blossom', V(x, y + r * 0.7, z).addScaledVector(out, r * 1.08), out, F.any(), r * 0.72, r * 0.72, colour.map((c) => c * k), { sway: 0.012, facing: out });
        }
    }
    function lavender(x, y, z) {
        for (let i = 0; i < 3; i++) {
            const a = rand() * Math.PI;
            const k = 0.85 + rand() * 0.3;
            const face = V(Math.cos(a), 0, Math.sin(a));
            F.card('spikes', V(x + (rand() - 0.5) * 0.12, y, z + (rand() - 0.5) * 0.12), V(face.x * 0.4, 1, face.z * 0.4).normalize(), V((rand() - 0.5) * 0.3, 1, (rand() - 0.5) * 0.3), 0.42, 0.44 + rand() * 0.12, [0.36 * k, 0.24 * k, 0.60 * k], { facing: face, centred: false, sway: 0.03 });
            F.card('grass', V(x, y, z), UP, UP, 0.4, 0.24, [0.72, 0.85, 0.82], { facing: face, centred: false });
        }
    }

    for (const [x1, z1, x2, z2] of lawns) {
        const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2 + Math.sign(z1) * -0.6;
        const R = 1.75;
        // A round bed in the middle: box, lavender, roses, and an urn brimming over.
        kit.of(hedge).add(C.revolve([[R - 0.22, 0], [R + 0.12, 0], [R + 0.12, 0.3], [R - 0.22, 0.3], [R - 0.22, 0]], 40), T(cx, GROUND + 0.06, cz));
        for (let i = 0; i < 230; i++) {
            const a = (i / 230) * 6.283;
            const side = i % 3;
            const out = side === 0 ? V(0, 1, 0) : V(Math.cos(a), 0.25, Math.sin(a)).normalize();
            const rr = side === 0 ? R - 0.22 + rand() * 0.34 : R + 0.12;
            const k = 0.82 + rand() * 0.35;
            F.card('box', V(cx + Math.cos(a) * rr, GROUND + (side === 0 ? 0.36 : 0.08 + rand() * 0.27), cz + Math.sin(a) * rr), out, F.any(), 0.22, 0.22, [1.02 * k, 1.05 * k, 0.9 * k], { facing: out.clone().addScaledVector(F.any(), 0.5).normalize() });
        }
        const bed = new THREE.CircleGeometry(R - 0.2, 32);
        bed.rotateX(-Math.PI / 2);
        kit.of(soil).add(bed, T(cx, GROUND + 0.13, cz));
        for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.283; lavender(cx + Math.cos(a) * 1.32, GROUND + 0.12, cz + Math.sin(a) * 1.32); }
        for (let i = 0; i < 11; i++) { const a = (i / 11) * 6.283; rose(cx + Math.cos(a) * 0.86, GROUND + 0.14, cz + Math.sin(a) * 0.86, 0.25, ROSES[i % 2 ? 0 : 1]); }
        kit.of(stone).box(cx - 0.3, GROUND, cz - 0.3, cx + 0.3, GROUND + 0.62, cz + 0.3, 0.95);
        kit.of(stone).box(cx - 0.36, GROUND + 0.62, cz - 0.36, cx + 0.36, GROUND + 0.7, cz + 0.36, 1);
        kit.of(stone).add(C.revolve([[0.001, 0], [0.2, 0], [0.2, 0.05], [0.07, 0.12], [0.08, 0.2], [0.27, 0.36], [0.34, 0.6], [0.4, 0.66], [0.4, 0.7], [0.3, 0.68], [0.001, 0.62]], 28), T(cx, GROUND + 0.7, cz));
        rose(cx, GROUND + 1.32, cz, 0.34, ROSES[2]);
        for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.283; rose(cx + Math.cos(a) * 0.3, GROUND + 1.24, cz + Math.sin(a) * 0.3, 0.2, ROSES[i % 2 ? 2 : 0]); }

        // Blades of grass, thick enough to take the flatness off the lawn.
        const n = Math.round((x2 - x1 - 1) * (z2 - z1 - 1) * 15);
        for (let i = 0; i < n; i++) {
            const x = x1 + 0.5 + rand() * (x2 - x1 - 1), z = z1 + 0.5 + rand() * (z2 - z1 - 1);
            if (Math.hypot(x - cx, z - cz) < R + 0.15) continue;
            const a = rand() * Math.PI;
            const stripe = Math.floor((x - x1) / 1.07) % 2 ? 0.92 : 1.1;
            const k = stripe * (0.88 + rand() * 0.24);
            F.card('grass', V(x, GROUND + 0.075, z), UP, UP, 0.30, 0.075 + rand() * 0.05, [1.05 * k, 1.02 * k, 0.82 * k], { facing: V(Math.cos(a), 0, Math.sin(a)), centred: false, sway: 0.006 });
        }
    }

    // Roses along the foot of the building, lavender in front of them.
    for (const [x1, z1, x2, z2, y] of beds) {
        const cols = Math.floor((z2 - z1) / 0.62);
        for (let i = 0; i <= cols; i++) {
            const z = z1 + 0.3 + (i / cols) * (z2 - z1 - 0.6);
            for (let x = x1 + 0.95, row = 0; x < Math.min(x2, x1 + 3); x += 0.68, row++) rose(x + (rand() - 0.5) * 0.15, y - 0.06, z + (row % 2) * 0.3, 0.27 + rand() * 0.07, ROSES[(row * 2 + Math.floor(i / 4)) % ROSES.length]);
            for (const dz of [0, 0.31]) lavender(x1 + 0.35, y - 0.04, z + dz);
        }
    }

    // --- Beyond the hedges --------------------------------------------------------------
    for (let i = 0; i < 22; i++) {
        const s = i % 2 ? 1 : -1;
        const x = -98 + (i >> 1) * 4.5 + rand() * 2;
        const r = 2.7 + rand() * 1.5;
        tree(x, s * (24.5 + rand() * 8), r * 2.05 + 1.9 + rand() * 1.4, r, 640);
    }
    // Woods all round, out to where the mist takes them.
    for (let i = 0; i < 64; i++) {
        const a = (i / 64) * Math.PI * 2 + rand() * 0.07;
        const d = 46 + rand() * 40;
        const x = -72 + Math.cos(a) * d, z = Math.sin(a) * d;
        if (Math.abs(z) < (x > -28 ? 84 : x > -66 ? 30 : x > -100 ? 36 : 0)) continue;
        const r = 3.6 + rand() * 2.2;
        tree(x, z, r * 2 + 1.6 + rand() * 2, r, 190, 1);
    }
    const mesh = F.build(kit);
    return { mesh, sway: swaying };
}
