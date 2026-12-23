// The building: a neoclassical museum. A garden and a portico with a pediment
// lead into a domed rotunda; a coffered barrel vault runs down the Grand
// Hall; the galleries have damask walls, panelled dados, gilded cornices and
// a glass laylight under a cove. The plan comes from layout.js, the orders
// and mouldings from classical.js.
//
// Each room's static pieces are merged into one mesh per material, in a group
// of the room's own, so a room that cannot be seen is not drawn (cull.js).

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as art from './art.js';
import * as C from './classical.js';
import {
    ROOMS, ROOM_BY_ID, SKIN, HALL_H, VAULT_RISE, ROOM_H, COVE, LOBBY_H, OCULUS, DOOR, SCREEN, ENTRANCE, FACADE_X, STEPS, galleryPoint
} from './layout.js';
import { buildForecourt } from './forecourt.js';
import { Foliage } from './garden.js';

export * from './layout.js';

const AO_HEIGHT = 8;               // wall AO texture spans 0..8 m
const DADO = 0.6;
const { makeCanvas } = art;

/** Yaw that faces the given world-space direction. */
export function yawFacing(dx, dz) {
    return Math.atan2(-dx, -dz);
}

// ---------------------------------------------------------------------------
// Surface textures
// ---------------------------------------------------------------------------

const TEXTURE_DIR = 'assets/museum/textures/';
const SURFACES = {
    parquet: { size: 3.4, maps: ['color', 'normal', 'rough'] },
    marble: { size: 3.0, maps: ['color', 'normal', 'rough'] },
    plaster: { size: 1.6, maps: ['color', 'normal', 'rough'] },
    wool: { size: 0.55, maps: ['color', 'normal', 'rough'] }
};

/** Load every surface texture; a missing one is simply left out. */
export async function loadSurfaces(renderer, onProgress) {
    const loader = new THREE.TextureLoader();
    const aniso = renderer.capabilities.getMaxAnisotropy();
    const jobs = Object.entries(SURFACES).flatMap(([name, s]) => s.maps.map((map) => ({ name, map, size: s.size })));
    const out = Object.fromEntries(Object.keys(SURFACES).map((k) => [k, {}]));
    let done = 0;
    await Promise.all(jobs.map(async ({ name, map, size }) => {
        try {
            const tex = await loader.loadAsync(`${TEXTURE_DIR}${name}-${map}.webp`);
            tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
            tex.repeat.set(1 / size, 1 / size);
            tex.anisotropy = aniso;
            tex.colorSpace = map === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
            out[name][map] = tex;
        } catch (error) {
            console.warn('Surface texture missing', name, map, error);
        } finally {
            onProgress?.(++done / jobs.length);
        }
    }));
    const grain = canvasTexture(art.paintWoodGrain('#8a6038'), aniso);
    grain.repeat.set(1 / 0.7, 1 / 0.7);
    out.grain = grain;
    out.veined = canvasTexture(art.paintMarble(), aniso);
    out.damask = canvasTexture(art.paintDamask(), aniso);
    out.damask.repeat.set(1 / 1.15, 1 / 1.15);
    return out;
}

/**
 * Give a mesh UVs in metres from its world position, projected along the
 * dominant axis of each face, plus (optionally) a uv1 channel holding the
 * height for the wall occlusion gradient.
 */
function worldUVs(mesh, withHeight = false) {
    mesh.updateMatrix();
    const geo = mesh.geometry;
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrix);
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    const uv = new Float32Array(pos.count * 2);
    const uv1 = withHeight ? new Float32Array(pos.count * 2) : null;
    for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrix);
        n.fromBufferAttribute(nor, i).applyMatrix3(normalMatrix);
        const ax = Math.abs(n.x);
        const ay = Math.abs(n.y);
        const az = Math.abs(n.z);
        if (ay >= ax && ay >= az) { uv[i * 2] = v.x; uv[i * 2 + 1] = -v.z; }
        else if (ax >= az) { uv[i * 2] = v.z; uv[i * 2 + 1] = v.y; }
        else { uv[i * 2] = v.x; uv[i * 2 + 1] = v.y; }
        if (uv1) {
            uv1[i * 2] = 0.5;
            uv1[i * 2 + 1] = v.y / AO_HEIGHT;
        }
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (uv1) geo.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
}

/** Vertical occlusion for walls: darker where they meet the floor. */
function wallOcclusion() {
    const canvas = makeCanvas(4, 256, 1);
    const ctx = canvas.getContext('2d');
    const grad = ctx.createLinearGradient(0, 256, 0, 0);
    grad.addColorStop(0, 'rgb(120,120,120)');
    grad.addColorStop(0.03, 'rgb(175,175,175)');
    grad.addColorStop(0.12, 'rgb(238,238,238)');
    grad.addColorStop(0.3, 'rgb(255,255,255)');
    grad.addColorStop(0.5, 'rgb(250,250,250)');
    grad.addColorStop(0.62, 'rgb(214,214,214)');
    grad.addColorStop(1, 'rgb(150,150,150)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 4, 256);
    const tex = new THREE.CanvasTexture(canvas);
    tex.channel = 1;
    return tex;
}

// ---------------------------------------------------------------------------

/**
 * Collects the pieces of each room by material. `kit.in(id)` picks the room,
 * `kit.of(mat)` gives the Mesher to draw into, `kit.mesh()` adds a finished
 * geometry that needs its own UVs.
 */
class Kit {
    constructor(scene) {
        this.root = new THREE.Group();
        this.root.name = 'architecture';
        scene.add(this.root);
        this.rooms = {};
        this.meshers = new Map();
        this.room = null;
    }

    in(id) {
        if (!this.rooms[id]) {
            this.rooms[id] = new THREE.Group();
            this.rooms[id].name = `building:${id}`;
            this.root.add(this.rooms[id]);
            this.meshers.set(id, new Map());
        }
        this.room = id;
        return this;
    }

    get group() { return this.rooms[this.room]; }

    of(mat) {
        const map = this.meshers.get(this.room);
        if (!map.has(mat)) map.set(mat, new C.Mesher());
        return map.get(mat);
    }

    box(w, h, d, mat, x, y, z, shade) {
        this.of(mat).box(x - w / 2, y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2, shade);
    }

    mesh(geo, mat, x = 0, y = 0, z = 0) {
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(x, y, z);
        mesh.castShadow = mat.userData.cast === true;
        mesh.receiveShadow = !mat.isMeshBasicMaterial;
        this.group.add(mesh);
        return mesh;
    }

    finish() {
        for (const [id, map] of this.meshers) {
            this.in(id);
            for (const [mat, m] of map) {
                if (m.empty) continue;
                const geo = m.build();
                if (mat.aoMap) {
                    const pos = geo.attributes.position;
                    const uv1 = new Float32Array(pos.count * 2);
                    for (let i = 0; i < pos.count; i++) { uv1[i * 2] = 0.5; uv1[i * 2 + 1] = pos.getY(i) / AO_HEIGHT; }
                    geo.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
                }
                this.mesh(geo, mat);
            }
        }
    }
}

export function buildWorld(scene, renderer, surfaces = {}) {
    const colliders = [];   // axis-aligned rects { x1, z1, x2, z2 } and circles { x, z, r }
    const floors = [];
    const animators = [];
    const themed = { paints: [], floors: [], emissive: [], washes: [], glows: [], bounce: [], sun: [] };
    const kit = new Kit(scene);
    const plaster = surfaces.plaster || {};
    const marble = surfaces.marble || {};
    const wallAO = wallOcclusion();
    const v2 = (k) => new THREE.Vector2(k, k);

    // --- Materials ---------------------------------------------------------
    const std = (o, cast = false) => {
        const m = new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
        m.userData.cast = cast;
        return m;
    };
    /** A material that glows a little, standing in for light off the floor: [day, night]. */
    const bounce = (m, day, night) => {
        m.emissive = new THREE.Color(day);
        m.userData.day = new THREE.Color(day);
        m.userData.night = new THREE.Color(night);
        themed.bounce.push(m);
        return m;
    };
    const glowing = (day, night) => {
        const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(...day), toneMapped: false });
        m.userData.day = m.color.clone();
        m.userData.night = new THREE.Color(...night);
        themed.emissive.push(m);
        return m;
    };
    const trimMat = std({ color: '#3a2c20', roughness: 0.45, metalness: 0.05 });
    // Plaster mouldings, and the shell of the vault and the dome.
    const corniceMat = bounce(std({ color: '#f2eadb', roughness: 0.72, normalMap: plaster.normal || null, normalScale: v2(0.15) }), '#2f2c27', '#080706');
    const shellMat = bounce(std({ color: '#f1e8d7', roughness: 0.85 }), '#443f37', '#0b0a08');
    const cofferMat = bounce(std({ color: '#b9c3c4', roughness: 0.9 }), '#30363a', '#07090b');
    const giltMat = bounce(std({ color: '#d8ab55', roughness: 0.34, metalness: 0.85 }), '#2b1f0a', '#120c03');
    const bronzeMat = new THREE.MeshStandardMaterial({ color: '#8a6a43', roughness: 0.32, metalness: 0.9 });
    bronzeMat.userData.cast = true;
    const bronzeRun = std({ color: '#8a6a43', roughness: 0.32, metalness: 0.9 });
    const railMat = std({ color: '#17161a', roughness: 0.5, metalness: 0.6 });
    const stoneMat = std({ color: '#f0e8d9', roughness: 0.5, map: surfaces.veined || null });
    const columnMat = std({ color: '#efe5d4', roughness: 0.38 }, true);
    const pilasterMat = std({ color: '#f3ebdc', roughness: 0.6 });
    const tabletMat = new THREE.MeshStandardMaterial({ color: '#efe4cf', roughness: 0.45, map: surfaces.veined || null });
    const paneMat = glowing([1.12, 1.1, 1.02], [0.1, 0.13, 0.22]);           // glass roofs
    const flameMat = glowing([2.4, 1.9, 1.15], [4.2, 2.9, 1.4]);             // candle bulbs
    const crystalMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.05, metalness: 0.4, envMapIntensity: 2.2, vertexColors: true });
    const gardenTex = canvasTexture(art.paintGardenView());
    const windowMat = glowing([1.1, 1.08, 1.02], [0.05, 0.075, 0.16]);
    windowMat.map = gardenTex;
    const damaskMats = new Map();
    const paintFor = (hex, cloth) => {
        const id = hex + cloth;
        if (!damaskMats.has(id)) {
            const mat = std({
                color: hex, map: (cloth ? surfaces.damask : plaster.color) || null, normalMap: plaster.normal || null,
                normalScale: v2(cloth ? 0.12 : 0.3), roughness: cloth ? 0.82 : 1, aoMap: wallAO, aoMapIntensity: 1
            });
            mat.userData.base = new THREE.Color(hex);
            damaskMats.set(id, mat);
            themed.paints.push(mat);
        }
        return damaskMats.get(id);
    };
    const skyDay = new THREE.CanvasTexture(art.paintSky(false));
    const skyNight = new THREE.CanvasTexture(art.paintSky(true));
    skyDay.colorSpace = skyNight.colorSpace = THREE.SRGBColorSpace;
    const skyMat = new THREE.MeshBasicMaterial({ map: skyDay, color: new THREE.Color(1.3, 1.3, 1.3), toneMapped: false });
    themed.sky = { mat: skyMat, day: skyDay, night: skyNight };

    // --- Walls -------------------------------------------------------------
    /** The four sides of a room: a frame on each wall face, and where it runs. */
    const sidesOf = ([x1, z1, x2, z2]) => ({
        N: { frame: C.sideFrame('N', z1 + SKIN), from: x1, to: x2, line: z1 },
        S: { frame: C.sideFrame('S', z2 - SKIN), from: x1, to: x2, line: z2 },
        W: { frame: C.sideFrame('W', x1 + SKIN), from: z1, to: z2, line: x1 },
        E: { frame: C.sideFrame('E', x2 - SKIN), from: z1, to: z2, line: x2 }
    });
    const collideWall = (side, line, a, b) => {
        const s = side === 'N' || side === 'W' ? 1 : -1;
        const [p, q] = s > 0 ? [line, line + SKIN] : [line - SKIN, line];
        colliders.push(side === 'N' || side === 'S' ? { x1: a, z1: p, x2: b, z2: q, wall: true } : { x1: p, z1: a, x2: q, z2: b, wall: true });
    };

    for (const room of ROOMS) {
        room.solid = [];
        room.lights = [];
        if (room.outdoors) continue;
        kit.in(room.id);
        const [x1, z1, x2, z2] = room.rect;
        const h = room.height;
        const cloth = !!room.numeral;
        const paint = paintFor(room.paint, cloth);
        const sides = sidesOf(room.rect);
        room.sides = sides;
        for (const [side, s] of Object.entries(sides)) {
            const wall = kit.of(paint);
            const flat = (a, b, y0, y1) => wall.quad(s.frame.at(a, y0, 0), s.frame.at(b, y0, 0), s.frame.at(b, y1, 0), s.frame.at(a, y1, 0), s.frame.out, 1);
            let cursor = s.from;
            for (const cut of room.openings.filter((o) => o.side === side).sort((a, b) => a.from - b.from)) {
                const mid = (cut.from + cut.to) / 2;
                if (cut.from > cursor) { flat(cursor, cut.from, 0, h); room.solid.push({ side, a: cursor, b: cut.from }); }
                if (cut.kind === 'arch') {
                    C.spandrel(wall, s.frame, mid, DOOR.half, DOOR.spring, h);
                    const line = C.archOutline(mid, DOOR.half, DOOR.spring, 24);
                    C.surround(kit.of(cloth ? corniceMat : stoneMat), s.frame, line, C.archivolt(0.34, 0.13, SKIN));
                    for (const t of [mid - DOOR.half - 0.17, mid + DOOR.half + 0.17]) {
                        kit.of(corniceMat).box(...C.boxOn(s.frame, t - 0.22, t + 0.22, DOOR.spring - 0.09, DOOR.spring + 0.09, 0, 0.18));
                        kit.of(corniceMat).box(...C.boxOn(s.frame, t - 0.2, t + 0.2, 0, 0.26, 0, 0.17));
                    }
                    const key = kit.of(giltMat);
                    key.box(...C.boxOn(s.frame, mid - 0.13, mid + 0.13, DOOR.top - 0.06, DOOR.top + 0.4, 0, 0.19));
                } else if (cut.kind === 'screen') {
                    // An arch on columns between two flat bays.
                    flat(cut.from, mid - SCREEN.arch, SCREEN.spring, h);
                    flat(mid + SCREEN.arch, cut.to, SCREEN.spring, h);
                    C.spandrel(wall, s.frame, mid, SCREEN.arch, SCREEN.spring, h, 0, 28);
                    const line = C.archOutline(mid, SCREEN.arch, SCREEN.spring, 32, SCREEN.spring);
                    C.surround(kit.of(corniceMat), s.frame, line, C.archivolt(0.42, 0.15, SKIN));
                    kit.of(giltMat).box(...C.boxOn(s.frame, mid - 0.17, mid + 0.17, SCREEN.top - 0.08, SCREEN.top + 0.5, 0, 0.22));
                    for (const [a, b] of [[cut.from, mid - SCREEN.arch], [mid + SCREEN.arch, cut.to]]) {
                        C.run(kit.of(corniceMat), s.frame, C.architraveProfile(0.42, 0.16), a, b, SCREEN.spring, { caps: true });
                        const m = kit.of(corniceMat);   // the soffit over the side bay
                        m.quad(s.frame.at(a, SCREEN.spring, 0), s.frame.at(b, SCREEN.spring, 0), s.frame.at(b, SCREEN.spring, -SKIN), s.frame.at(a, SCREEN.spring, -SKIN), [0, -1, 0], 0.7);
                    }
                    for (const t of [cut.from, cut.to]) kit.of(stoneMat).box(...C.boxOn(s.frame, t - 0.2, t + 0.2, 0, SCREEN.spring, -SKIN, 0.1));
                } else {
                    flat(cut.from, cut.to, ENTRANCE.height, h);
                    C.surround(kit.of(stoneMat), s.frame, C.rectOutline(mid, ENTRANCE.half, ENTRANCE.height), C.archivolt(0.36, 0.14, SKIN));
                    C.run(kit.of(corniceMat), s.frame, C.corniceProfile(0.32, 0.3), cut.from - 0.55, cut.to + 0.55, ENTRANCE.height + 0.42, { caps: true });
                }
                cursor = cut.to;
            }
            if (cursor < s.to) { flat(cursor, s.to, 0, h); room.solid.push({ side, a: cursor, b: s.to }); }
            for (const piece of room.solid.filter((q) => q.side === side)) collideWall(side, s.line, piece.a, piece.b);
        }
        if (cloth) gallery(room, sides, x1, z1, x2, z2);
        else publicWalls(room, sides);
    }

    /** Skirting, a marble dado with its cap, and an entablature all round. */
    function publicWalls(room, sides) {
        const h = room.height;
        const top = { cornice: 0.4, frieze: 0.28, arch: 0.24 };
        const y = h - top.cornice - top.frieze - top.arch;
        room.springing = y;
        for (const s of Object.values(sides)) {
            C.run(kit.of(corniceMat), s.frame, C.architraveProfile(top.arch, 0.13), s.from, s.to, y);
            C.run(kit.of(corniceMat), s.frame, C.corniceProfile(top.cornice, 0.46), s.from, s.to, h - top.cornice);
            C.dentils(kit.of(corniceMat), s.frame, s.from, s.to, h - top.cornice * 0.52, 0.09, 0.14, 0.24, 0.26);
            C.run(kit.of(giltMat), s.frame, C.railProfile(0.035, 0.16), s.from, s.to, y + top.arch);
        }
        for (const p of room.solid) {
            if (p.b - p.a < 0.2) continue;
            const f = sides[p.side].frame;
            C.run(kit.of(dadoMat), f, [[0.05, 0], [0.05, DADO]], p.a, p.b, 0, { caps: true });
            C.run(kit.of(stoneMat), f, C.skirtingProfile(0.16, 0.09), p.a, p.b, 0, { caps: true });
            C.run(kit.of(stoneMat), f, C.railProfile(0.09, 0.1), p.a, p.b, DADO - 0.03, { caps: true });
        }
    }

    /** A picture gallery: panelled dado, gilded rail and cornice, a cove and a glass ceiling. */
    function gallery(room, sides, x1, z1, x2, z2) {
        const wood = paintFor(art.mixHex(room.paint, '#1a120c', 0.45), false);
        const CORNICE = 0.42;
        for (const s of Object.values(sides)) {
            C.run(kit.of(corniceMat), s.frame, C.corniceProfile(CORNICE, 0.34), s.from, s.to, ROOM_H - CORNICE);
            C.run(kit.of(giltMat), s.frame, C.railProfile(0.05, 0.05), s.from, s.to, ROOM_H - CORNICE - 0.06);
            C.run(kit.of(giltMat), s.frame, C.railProfile(0.03, 0.36), s.from, s.to, ROOM_H - 0.03);
            C.run(kit.of(shellMat), s.frame, C.coveProfile(COVE * 1.25, COVE).map(([o, y]) => [o + 0.3, y]), s.from, s.to, ROOM_H, { shade: 0.96 });
        }
        for (const p of room.solid) {
            if (p.b - p.a < 0.3) continue;
            const f = sides[p.side].frame;
            C.run(kit.of(wood), f, [[0.035, 0], [0.035, DADO]], p.a, p.b, 0, { caps: true });
            C.run(kit.of(wood), f, C.skirtingProfile(0.15, 0.075), p.a, p.b, 0, { caps: true });
            C.run(kit.of(wood), f, C.railProfile(0.08, 0.085), p.a, p.b, DADO - 0.02, { caps: true });
            C.run(kit.of(giltMat), f, C.railProfile(0.014, 0.092), p.a, p.b, DADO + 0.012, { caps: true });
            const n = Math.max(1, Math.round((p.b - p.a) / 1.5));
            const w = (p.b - p.a) / n;
            for (let i = 0; i < n; i++) C.panelFrame(kit.of(giltMat), f, p.a + w * i + 0.12, p.a + w * (i + 1) - 0.12, 0.21, DADO - 0.08, 0.035, 0.016, 0.01);
        }
        // The laylight: panes between glazing bars, framed by a gilded border.
        const y = ROOM_H + COVE;
        const inset = COVE * 1.25 + 0.3;
        const cx = (x1 + x2) / 2;
        const cz = (z1 + z2) / 2;
        const gx = (x2 - x1) / 2 - inset - 1.5;
        const gz = (z2 - z1) / 2 - inset - 1.5;
        const flat = (m, a, b, c, d, yy, shade) => m.quad([a, yy, b], [c, yy, b], [c, yy, d], [a, yy, d], [0, -1, 0], shade);
        const shell = kit.of(shellMat);
        const out = [x1 + inset - 0.02, z1 + inset - 0.02, x2 - inset + 0.02, z2 - inset + 0.02];
        flat(shell, out[0], out[1], out[2], cz - gz, y);
        flat(shell, out[0], cz + gz, out[2], out[3], y);
        flat(shell, out[0], cz - gz, cx - gx, cz + gz, y);
        flat(shell, cx + gx, cz - gz, out[2], cz + gz, y);
        flat(kit.of(paneMat), cx - gx, cz - gz, cx + gx, cz + gz, y + 0.12);
        const nx = Math.round((gx * 2) / 1.45);
        const nz = Math.round((gz * 2) / 1.45);
        const bars = kit.of(corniceMat);
        for (let i = 0; i <= nx; i++) {
            const t = i % nx === 0 ? 0.07 : 0.028;
            const x = cx - gx + (gx * 2 * i) / nx;
            bars.box(x - t, y - (t > 0.05 ? 0.07 : 0.02), cz - gz, x + t, y + 0.12, cz + gz, 0.9);
        }
        for (let i = 0; i <= nz; i++) {
            const t = i % nz === 0 ? 0.07 : 0.028;
            const z = cz - gz + (gz * 2 * i) / nz;
            bars.box(cx - gx, y - (t > 0.05 ? 0.07 : 0.02), z - t, cx + gx, y + 0.12, z + t, 0.9);
        }
        for (const [side, a, b, face] of [['N', cx - gx - 0.6, cx + gx + 0.6, cz - gz - 0.6], ['S', cx - gx - 0.6, cx + gx + 0.6, cz + gz + 0.6], ['W', cz - gz - 0.6, cz + gz + 0.6, cx - gx - 0.6], ['E', cz - gz - 0.6, cz + gz + 0.6, cx + gx + 0.6]]) {
            C.run(kit.of(giltMat), C.sideFrame(side, face), [[0, 0], [0, -0.035], [0.05, -0.05], [0.09, -0.035], [0.09, 0]], a, b, y);
        }
        const pools = Math.max(1, Math.round((z2 - z1) / 14));
        for (let i = 0; i < pools; i++) room.lights.push({ x: cx, z: z1 + ((z2 - z1) * (i + 0.5)) / pools, r: 9 });
    }

    // --- The rotunda -------------------------------------------------------
    {
        kit.in('home');
        const { x: ox, z: oz, ring: R, r: eye } = OCULUS;
        const [x1, z1, x2, z2] = ROOM_BY_ID.home.rect;
        const M = new THREE.Matrix4();
        const place = (y) => M.makeTranslation(ox, y, oz).clone();
        // The aisle ceiling round the dome: coffered strips would never line up
        // with the circle, so it is a plain field with a moulded edge.
        const shape = new THREE.Shape([[x1, z1], [x2, z1], [x2, z2], [x1, z2]].map(([x, z]) => new THREE.Vector2(x - ox, z - oz)));
        const hole = new THREE.Path();
        hole.absarc(0, 0, R + 0.35, 0, Math.PI * 2, true);
        shape.holes.push(hole);
        const aisle = new THREE.ShapeGeometry(shape, 64);
        aisle.rotateX(Math.PI / 2);
        kit.of(shellMat).add(aisle, place(LOBBY_H), 0.9);
        // Eight columns carry a ring entablature; the drum and the dome stand on it.
        const under = LOBBY_H - 0.95;
        const ringOf = (o) => R - 0.36 + o;
        kit.of(corniceMat).add(C.revolve([
            [ringOf(0.82), LOBBY_H], [ringOf(0.82), under], [ringOf(0), under], [ringOf(0), under + 0.1], [ringOf(-0.03), under + 0.1], [ringOf(-0.03), under + 0.22],
            [ringOf(-0.08), under + 0.26], [ringOf(-0.02), under + 0.28], [ringOf(-0.02), under + 0.55], [ringOf(-0.1), under + 0.62], [ringOf(-0.1), under + 0.7],
            [ringOf(-0.34), under + 0.74], [ringOf(-0.34), under + 0.84], [ringOf(-0.42), under + 0.95], [ringOf(-0.42), under + 1.0], [R, under + 1.02]
        ].map(([r, y]) => [r, y]), 96, { inside: true, shade: (y) => (y < under + 0.02 ? 0.7 : 0.95) }), place(0));
        kit.of(giltMat).add(C.revolve([[ringOf(-0.025), under + 0.29], [ringOf(-0.05), under + 0.31], [ringOf(-0.025), under + 0.33]], 96, { inside: true }), place(0));
        for (let i = 0; i < 96; i++) {
            const a = (i / 96) * Math.PI * 2;
            const m = new THREE.Matrix4().makeRotationY(-a).setPosition(ox + Math.cos(a) * ringOf(-0.18), under + 0.68, oz + Math.sin(a) * ringOf(-0.18));
            kit.of(corniceMat).add(dentil, m, 0.92);
        }
        const drumTop = LOBBY_H + 1;
        kit.of(shellMat).add(C.revolve([[R, LOBBY_H], [R, drumTop]], 96, { inside: true, shade: () => 0.92 }), place(0));
        kit.of(giltMat).add(C.revolve([[R, drumTop - 0.1], [R - 0.1, drumTop - 0.05], [R - 0.12, drumTop], [R, drumTop + 0.02]], 96, { inside: true }), place(0));
        const rise = (OCULUS.y - drumTop) / Math.sin(Math.acos(eye / R));
        const dome = (u, v, d) => {
            const k = 1 + d / R;
            return [ox + Math.cos(u) * Math.cos(v) * R * k, drumTop + Math.sin(v) * rise * k, oz + Math.sin(u) * Math.cos(v) * R * k];
        };
        const us = Array.from({ length: 29 }, (_, i) => (i / 28) * Math.PI * 2);
        C.coffers(kit.of(shellMat), kit.of(cofferMat), kit.of(giltMat), dome, us, C.ellipseSteps(R, rise, 0, Math.acos(eye / R), 6), { rim: 0.13, depth: 0.26, rosette: 0.11 });
        // The oculus: a gilded ring, glazing bars and the open sky.
        const sky = new THREE.Mesh(new THREE.CircleGeometry(eye + 0.02, 72), skyMat);
        sky.rotation.x = Math.PI / 2;
        sky.position.set(ox, OCULUS.y + 0.5, oz);
        kit.group.add(sky);
        kit.of(shellMat).add(C.revolve([[eye, OCULUS.y - 0.05], [eye, OCULUS.y + 0.5]], 72, { inside: true }), place(0));
        const lip = new THREE.TorusGeometry(eye + 0.08, 0.13, 10, 72);
        lip.rotateX(Math.PI / 2);
        kit.of(giltMat).add(lip, place(OCULUS.y));
        for (let i = 0; i < 6; i++) {
            const bar = new THREE.BoxGeometry(eye * 2, 0.06, 0.06);
            bar.rotateY((i * Math.PI) / 6);
            kit.of(giltMat).add(bar, place(OCULUS.y + 0.3), 0.8);
        }
        const col = C.column(under, 0.44);
        col.setAttribute('uv', new THREE.BufferAttribute(C.metricUVs(col.attributes.position.array, col.attributes.normal.array), 2));
        for (let i = 0; i < 8; i++) {
            const a = Math.PI / 8 + (i * Math.PI) / 4;
            const x = ox + Math.cos(a) * (R + 0.05);
            const z = oz + Math.sin(a) * (R + 0.05);
            kit.of(columnMat).add(col, new THREE.Matrix4().makeRotationY(-a).setPosition(x, 0, z));
            colliders.push({ x, z, r: 0.66 });
        }
        ROOM_BY_ID.home.lights.push({ x: ox, z: oz, r: 11, power: 1.25 }, ...[[-49, -13], [-23, -13], [-49, 13], [-23, 13]].map(([x, z]) => ({ x, z, r: 6 })));
        // Lanterns in the corners of the aisle.
        for (const [x, z] of [[-49, -13], [-23, -13], [-49, 13], [-23, 13]]) lantern(x, z, LOBBY_H, 1.5);
        shaftOfLight(ox, oz);
    }

    /** A small hanging lantern: a gilded cage round four candles. */
    function lantern(x, z, top, drop) {
        const y = top - drop;
        const g = kit.of(giltMat);
        g.box(x - 0.012, y + 0.6, z - 0.012, x + 0.012, top, z + 0.012);
        for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2;
            const [px, pz] = [x + Math.cos(a) * 0.24, z + Math.sin(a) * 0.24];
            g.box(px - 0.012, y, pz - 0.012, px + 0.012, y + 0.55, pz + 0.012);
        }
        for (const [yy, r] of [[y, 0.25], [y + 0.55, 0.27]]) {
            const hoop = new THREE.TorusGeometry(r, 0.024, 6, 24);
            hoop.rotateX(Math.PI / 2);
            g.add(hoop, new THREE.Matrix4().makeTranslation(x, yy, z));
        }
        g.add(new THREE.ConeGeometry(0.26, 0.2, 6), new THREE.Matrix4().makeTranslation(x, y + 0.67, z));
        const f = new THREE.SphereGeometry(0.05, 10, 8);
        f.scale(1, 1.8, 1);
        for (const s of [-1, 1]) kit.of(flameMat).add(f, new THREE.Matrix4().makeTranslation(x + s * 0.09, y + 0.26, z));
    }

    // --- The Grand Hall ----------------------------------------------------
    {
        kit.in('hall');
        const hall = ROOM_BY_ID.hall;
        const [hx1, , hx2] = hall.rect;
        const half = 8 - SKIN;
        const vault = (u, v, d) => [u, HALL_H + Math.sin(v) * (VAULT_RISE + d), Math.cos(v) * (half + d)];
        const rows = 9;
        const vs = C.ellipseSteps(half, VAULT_RISE, 0, Math.PI, rows);
        const fine = C.ellipseSteps(half, VAULT_RISE, 0, Math.PI, 36);
        // Pilasters either side of every door and at the end of every bay;
        // a rib springs from each and the coffers fill the space between.
        const lines = [];
        for (let b = 0; b < hall.bays; b++) {
            const cx = hx1 + 18 * (b + 0.5);
            lines.push(hx1 + 18 * b, cx - 3.1, cx + 3.1);
        }
        lines.push(hx2);
        const RIB = 0.42;
        lines.forEach((x, i) => {
            const a = i === 0 ? x : x - RIB;
            const b = i === lines.length - 1 ? x : x + RIB;
            C.vaultRib(kit.of(shellMat), vault, a, b, fine, 0.12);
            C.vaultRib(kit.of(giltMat), vault, (a + b) / 2 - 0.05, (a + b) / 2 + 0.05, fine, 0.135);
            if (i === lines.length - 1) return;
            const from = b;
            const to = lines[i + 1] - RIB;
            const n = Math.round((to - from) / 1.75);
            const us = Array.from({ length: n + 1 }, (_, k) => from + ((to - from) * k) / n);
            const mid = (rows - 1) / 2;
            C.coffers(kit.of(shellMat), kit.of(cofferMat), kit.of(giltMat), vault, us, vs, { rim: 0.13, depth: 0.2, rosette: 0.1, skip: (_, j) => j === mid });
            // The crown of the vault is glazed.
            const [va, vb] = [vs[mid], vs[mid + 1]];
            const down = [0, -1, 0];
            kit.of(paneMat).quad(vault(from, va, 0.1), vault(to, va, 0.1), vault(to, vb, 0.1), vault(from, vb, 0.1), down, 1);
            for (const x3 of us) kit.of(corniceMat).box(x3 - 0.03, HALL_H + VAULT_RISE - 0.04, vault(0, vb, 0)[2], x3 + 0.03, HALL_H + VAULT_RISE + 0.1, vault(0, va, 0)[2], 0.9);
            for (const v of [va, vb]) {
                const [, y, z] = vault(0, v, 0);
                kit.of(giltMat).box(from, y - 0.05, z - 0.06, to, y + 0.03, z + 0.06);
            }
        });
        const pil = C.pilaster(hall.springing, 0.72);
        pil.setAttribute('uv', new THREE.BufferAttribute(C.metricUVs(pil.attributes.position.array, pil.attributes.normal.array), 2));
        for (const x of lines) {
            const px = Math.min(hx2 - 0.5, Math.max(hx1 + 0.5, x));
            for (const side of [-1, 1]) {
                const m = new THREE.Matrix4().makeRotationY(side < 0 ? 0 : Math.PI).setPosition(px, 0, side * (8 - SKIN));
                kit.of(pilasterMat).add(pil, m);
                colliders.push({ x1: px - 0.45, x2: px + 0.45, z1: side < 0 ? -8 : 7.6, z2: side < 0 ? -7.6 : 8, wall: true });
            }
        }
        // The half-round walls that close the vault, with a fan window in the east one.
        for (const [side, x] of [['W', hx1], ['E', hx2]]) {
            const f = C.sideFrame(side, x + (side === 'W' ? SKIN : -SKIN));
            const wall = kit.of(paintFor(hall.paint, false));
            for (let i = 0; i < fine.length - 1; i++) {
                const p = (v) => { const [, y, z] = vault(0, v, 0.1); return f.at(z, y, 0); };
                wall.tri(f.at(0, HALL_H - 0.02, 0), p(fine[i]), p(fine[i + 1]), f.out, 1);
            }
            const y0 = HALL_H + 1.75;
            const r = 1.75;
            const line = C.archOutline(0, r, y0, 20, y0);
            C.surround(kit.of(corniceMat), f, line, C.archivolt(0.2, 0.12));
            kit.of(corniceMat).box(...C.boxOn(f, -r - 0.25, r + 0.25, y0 - 0.14, y0, 0, 0.16));
            for (let i = 1; i < line.length; i++) kit.of(paneMat).tri(f.at(0, y0, 0.012), f.at(line[i - 1][0], line[i - 1][1], 0.012), f.at(line[i][0], line[i][1], 0.012), f.out);
            for (let i = 1; i < 6; i++) {
                const a = (i / 6) * Math.PI;
                const [c, s] = [Math.cos(a), Math.sin(a)];
                const q = (rr, k) => f.at(c * rr - s * k, y0 + s * rr + c * k, 0.03);
                kit.of(corniceMat).quad(q(0.5, -0.025), q(r, -0.025), q(r, 0.025), q(0.5, 0.025), f.out, 0.9);
            }
            C.surround(kit.of(corniceMat), f, C.archOutline(0, 0.5, y0, 12, y0), [[0, 0], [0, 0.04], [0.06, 0.04], [0.06, 0]]);
        }
        // The columns of the screens at both ends stand under the wall between hall and room.
        const col = C.column(SCREEN.spring, 0.27);
        col.setAttribute('uv', new THREE.BufferAttribute(C.metricUVs(col.attributes.position.array, col.attributes.normal.array), 2));
        for (const x of [hx1, hx2]) {
            for (const z of [-SCREEN.arch - 0.34, SCREEN.arch + 0.34]) {
                kit.of(columnMat).add(col, new THREE.Matrix4().makeTranslation(x, 0, z));
                colliders.push({ x, z, r: 0.44 });
            }
        }
        for (let b = 0; b < hall.bays; b++) {
            const x = hx1 + 18 * (b + 0.5);
            C.chandelier(kit.of(giltMat), kit.of(crystalMat), kit.of(flameMat), x, 6.3, 0, HALL_H + VAULT_RISE);
            hall.lights.push({ x, z: 0, r: 9 }, { x: x + 9 > hx2 - 2 ? x : x + 9, z: 0, r: 7 });
        }
        // A crimson runner down the middle.
        const wool = surfaces.wool || {};
        const rugMat = std({
            color: wool.color ? '#c13a45' : '#6b1f24', map: wool.color || null, normalMap: wool.normal || null,
            roughnessMap: wool.rough || null, roughness: 1, envMapIntensity: 0.2
        });
        const borderMat = std({ color: '#c9a25a', roughness: 0.8, map: wool.color || null });
        const rug = (m, za, zb, y) => m.box(hx1 + 2.2, 0, za, hx2 - 2.2, y, zb);
        rug(kit.of(rugMat), -1.7, 1.7, 0.012);
        for (const z of [-1.55, 1.55]) rug(kit.of(borderMat), z - 0.05, z + 0.05, 0.014);
    }

    // --- The contact room: an orangery ------------------------------------
    {
        kit.in('contact');
        const room = ROOM_BY_ID.contact;
        const [x1, z1, x2, z2] = room.rect;
        const y = room.height;
        const cx = (x1 + x2) / 2;
        // A flat ceiling in large sunk panels.
        const nx = 4;
        const nz = 5;
        const us = Array.from({ length: nx + 1 }, (_, i) => x1 + ((x2 - x1) * i) / nx);
        const vs = Array.from({ length: nz + 1 }, (_, i) => z1 + ((z2 - z1) * i) / nz);
        C.coffers(kit.of(shellMat), kit.of(cofferMat), kit.of(giltMat), (u, v, d) => [u, y + d, v], us, vs, { rim: 0.1, depth: 0.4, rosette: 0.3 });
        C.chandelier(kit.of(giltMat), kit.of(crystalMat), kit.of(flameMat), cx - 3, 5.0, 0, y + 0.3, 1);
        room.lights.push({ x: cx, z: 0, r: 9 }, { x: x2 - 3, z: -6, r: 5 }, { x: x2 - 3, z: 6, r: 5 });
        // Tall windows on to the garden, each with its patch of sun on the floor.
        const sunMat = new THREE.MeshBasicMaterial({ color: '#ffe9bd', transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, map: new THREE.CanvasTexture(paintSunPatch()) });
        sunMat.userData.day = 0.3;
        themed.sun.push(sunMat);
        for (const z of [-7.3, 7.3]) {
            const w = 2.3;
            const h = 5.2;
            const pane = new C.Mesher();
            C.archedWindow(kit.of(stoneMat), kit.of(corniceMat), pane, room.sides.E.frame, z, 0.75, w, h);
            const geo = pane.build();
            const pos = geo.attributes.position;
            const uv = geo.attributes.uv;
            for (let i = 0; i < pos.count; i++) uv.setXY(i, 0.5 - (pos.getZ(i) - z) / (w * 1.25), (pos.getY(i) - 0.75) / h * 0.98);
            kit.mesh(geo, windowMat);
            const patch = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.1, 5), sunMat);
            patch.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
            patch.position.set(x2 - 3.6, 0.006, z * 0.96);
            patch.userData.noPick = true;
            patch.layers.set(1);
            kit.group.add(patch);
            // An orange tree in a tub beside it.
            orangeTree(x2 - 1.1, z - Math.sign(z) * 2.1);
        }
    }

    function orangeTree(x, z) {
        const pot = kit.of(terracotta);
        pot.add(C.revolve([[0.001, 0], [0.24, 0], [0.27, 0.05], [0.25, 0.08], [0.33, 0.48], [0.38, 0.5], [0.38, 0.58], [0.32, 0.58], [0.3, 0.52], [0.001, 0.52]], 24), new THREE.Matrix4().makeTranslation(x, 0, z));
        kit.of(barkMat).add(new THREE.CylinderGeometry(0.03, 0.04, 0.9, 8), new THREE.Matrix4().makeTranslation(x, 0.95, z));
        const crown = leafBall(0.47, 3);
        kit.of(leafMat).add(crown, new THREE.Matrix4().makeTranslation(x, 1.75, z), 0.7);
        const leaves = new Foliage(9);
        leaves.ball(new THREE.Vector3(x, 1.75, z), 0.5, 330, 0.24, [1.0, 1.05, 0.85], { spread: 0.6, lit: (p, out) => 0.7 + 0.35 * (out.y * 0.5 + 0.5) });
        leaves.build(kit);
        const fruit = new THREE.SphereGeometry(0.045, 8, 6);
        for (let i = 0; i < 16; i++) {
            const a = i * 2.4;
            const b = -0.7 + ((i * 0.618) % 1) * 1.6;
            kit.of(orangeMat).add(fruit, new THREE.Matrix4().makeTranslation(x + Math.cos(a) * Math.cos(b) * 0.51, 1.75 + Math.sin(b) * 0.51, z + Math.sin(a) * Math.cos(b) * 0.51));
        }
        colliders.push({ x, z, r: 0.42 });
    }

    // --- Floors ------------------------------------------------------------
    for (const room of ROOMS.filter((r) => !r.outdoors)) {
        kit.in(room.id);
        const [x1, z1, x2, z2] = room.rect;
        const stone = room.floor === 'stone';
        const set = surfaces.parquet || {};
        const mat = stone
            ? new THREE.MeshStandardMaterial({ color: '#cdc6ba', map: surfaces.veined || null, vertexColors: true, roughness: 0.3, envMapIntensity: 0.8 })
            : new THREE.MeshStandardMaterial({
                color: set.color ? '#ffffff' : '#9c7048', map: set.color || null, normalMap: set.normal || null, normalScale: v2(0.55),
                // Parquet's map is near-black (varnish); scale it to a satin finish.
                roughnessMap: set.rough || null, roughness: set.rough ? 5.5 : 0.55, envMapIntensity: 0.45
            });
        mat.userData.base = mat.color.clone();
        themed.floors.push(mat);
        let geo;
        if (stone) geo = C.pavement(room.rect, room.id === 'home' ? rotundaPattern(room.rect) : cabochonPattern(room.rect));
        else {
            geo = new THREE.PlaneGeometry(x2 - x1, z2 - z1);
            geo.setAttribute('uv1', geo.attributes.uv.clone());
            geo.rotateX(-Math.PI / 2);
            geo.translate((x1 + x2) / 2, 0, (z1 + z2) / 2);
        }
        const floor = new THREE.Mesh(geo, mat);
        if (!stone) worldUVs(floor);
        floor.userData.floor = room.id;
        floor.userData.room = room;
        floor.receiveShadow = true;
        kit.group.add(floor);
        floors.push(floor);
    }
    kit.in('hall');
    for (const room of ROOMS.filter((r) => r.door)) kit.box(DOOR.half * 2, 0.02, 0.34, bronzeRun, room.door.x, 0.004, room.door.z);

    // --- Benches -----------------------------------------------------------
    const grain = surfaces.grain || null;
    const benchWood = std({ color: '#7d5230', map: grain, roughness: 0.42 }, true);
    const velvet = std({ color: '#7c2430', roughness: 0.92 }, true);
    const benches = [];
    /** A gallery bench: turned legs, a carved rail and a buttoned velvet seat. */
    const bench = (id, x, z, len = 3.2) => {
        kit.in(id);
        benches.push({ x, z, len, seat: 0.535 });
        const T = (tx, ty, tz) => new THREE.Matrix4().makeTranslation(tx, ty, tz);
        kit.of(benchWood).add(new RoundedBoxGeometry(len, 0.11, 0.78, 2, 0.02), T(x, 0.38, z));
        kit.of(velvet).add(new RoundedBoxGeometry(len - 0.08, 0.13, 0.72, 4, 0.06), T(x, 0.47, z));
        kit.box(len + 0.01, 0.018, 0.79, giltMat, x, 0.425, z);
        const leg = C.revolve([[0.028, 0], [0.034, 0.03], [0.022, 0.05], [0.036, 0.26], [0.05, 0.29], [0.034, 0.31], [0.052, 0.33]], 14);
        const n = Math.max(2, Math.round(len / 1.1));
        for (let i = 0; i < n; i++) for (const s of [-1, 1]) kit.of(benchWood).add(leg, T(x - len / 2 + 0.12 + ((len - 0.24) * i) / (n - 1), 0, z + s * 0.31));
        colliders.push({ x1: x - len / 2, z1: z - 0.45, x2: x + len / 2, z2: z + 0.45 });
    };
    const hallRect = ROOM_BY_ID.hall.rect;
    for (let x = hallRect[0] + 18; x < hallRect[2] - 4; x += 18) bench('hall', x, 0);
    for (const room of ROOMS.filter((r) => ['education', 'experience', 'skills'].includes(r.id) || r.extra)) {
        const n = Math.max(1, Math.floor(room.depth / 14));
        for (let i = 0; i < n; i++) {
            const p = galleryPoint(room, 0, (room.depth * (i + 0.5)) / n);
            bench(room.id, p.x, p.z, 3);
        }
    }

    // --- Outdoors, and the front doors -------------------------------------
    const forecourt = buildForecourt({ kit, surfaces, themed, colliders, animators, std, glowing, canvasTexture, leafBall, giltMat, windowMat, grain });

    // By night the oculus opens on the same sky as the garden's.
    kit.in('home');
    const pane = forecourt.sky.pane(new THREE.CircleGeometry(OCULUS.r + 0.02, 72));
    pane.rotation.x = Math.PI / 2;
    pane.position.set(OCULUS.x, OCULUS.y + 0.46, OCULUS.z);
    kit.group.add(pane);

    // --- Lights ------------------------------------------------------------
    // Artworks are unlit (they glow evenly); these light the building. A
    // skylight key from almost straight above casts the shadows; the
    // hemisphere and environment give the soft bounce.
    const hemi = new THREE.HemisphereLight('#fff7ec', '#7a6a56', 1.0);
    const key = new THREE.DirectionalLight('#fff1dc', 1.3);
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 70 });
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.03;
    const fill = new THREE.DirectionalLight('#dce8ff', 0.25);
    fill.position.set(-20, 12, -14);
    scene.add(hemi, key, key.target, fill);

    kit.finish();
    kit.root.traverse((o) => { if (o.isMesh) o.matrixAutoUpdate = o.userData.moves === true || !!o.parent?.userData.moves; o.updateMatrix(); });
    return {
        group: kit.root, rooms: kit.rooms, colliders, floors, themed, surfaces, benches, animators, forecourt,
        lights: { hemi, key, fill },
        materials: { trimMat, bronzeMat, columnMat, corniceMat, railMat, giltMat, stoneMat, tabletMat },
        /**
         * Keep the shadow map centred on the visitor; outdoors the sun stands
         * lower, in the south-west. True when it moved and must be drawn again.
         */
        followShadow(x, z) {
            const out = THREE.MathUtils.smoothstep(-x, 51, 57);
            this.outside = out;
            // It moves in strides of four metres, a whole number of its texels,
            // so shadows neither crawl nor need drawing at every step.
            const step = (205 * 40) / 2048;
            const ahead = out * 6;
            const sx = Math.round((x + ahead) / step) * step;
            const sz = Math.round(z / step) * step;
            const stamp = `${sx},${sz},${out.toFixed(3)}`;
            if (stamp === this.shadowAt) return false;
            this.shadowAt = stamp;
            key.position.set(sx + 5 - 23 * out, 26 - 2 * out, sz + 4 + 12 * out);
            key.target.position.set(sx, 0, sz);
            key.target.updateMatrixWorld();
            return true;
        }
    };

    // -----------------------------------------------------------------------

    /** A shaft of daylight from the oculus, and the bright pool where it lands. */
    function shaftOfLight(x, z) {
        const mat = new THREE.MeshBasicMaterial({
            map: new THREE.CanvasTexture(art.paintBeam()), color: '#fff3dc', transparent: true, opacity: 0.08, side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
        });
        mat.userData.day = 0.07;
        mat.userData.night = 0.015;
        themed.glows.push(mat);
        const h = OCULUS.y;
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(OCULUS.r - 0.1, OCULUS.r + 2.6, h, 48, 1, true), mat);
        shaft.position.set(x, h / 2, z);
        shaft.userData.noPick = true;
        shaft.renderOrder = 2;
        kit.group.add(shaft);
    }
}

// Shared small pieces, made once.
const dentil = new THREE.BoxGeometry(0.16, 0.1, 0.17);
const plain = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
const dadoMat = plain({ color: '#8d5a4a', roughness: 0.34 });       // red Verona marble
const terracotta = plain({ color: '#b5653f', roughness: 0.85 });
const barkMat = plain({ color: '#5b4330', roughness: 0.95 });
const leafMat = plain({ color: '#4c7038', roughness: 0.9 });
const orangeMat = plain({ color: '#ee8a1d', roughness: 0.55 });
for (const m of [terracotta, barkMat, leafMat]) m.userData.cast = true;

/** A clipped crown of leaves: a ball with a rough skin and darker hollows. */
export function leafBall(r, detail = 3, rough = 0.12) {
    const g = new THREE.IcosahedronGeometry(r, detail);
    const pos = g.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
        const [x, y, z] = [pos.getX(i) / r, pos.getY(i) / r, pos.getZ(i) / r];
        const n = Math.sin(x * 17 + y * 11) * Math.sin(y * 19 - z * 13) * Math.sin(z * 23 + x * 7);
        const k = 1 + rough * n;
        pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k);
        col.fill((0.78 + 0.5 * n) * (0.72 + 0.28 * (y * 0.5 + 0.5)), i * 3, i * 3 + 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    // Rounded shading: the triangles do not share corners, so take each
    // normal from the ball itself, roughened a little like the leaves.
    const nor = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
        const [x, y, z] = [pos.getX(i) / r, pos.getY(i) / r, pos.getZ(i) / r];
        const v = new THREE.Vector3(x + 0.35 * Math.sin(y * 31 + z * 23), y + 0.35 * Math.sin(z * 29 + x * 19), z + 0.35 * Math.sin(x * 27 + y * 21)).normalize();
        nor.setXYZ(i, v.x, v.y, v.z);
    }
    return g;
}

const STONES = { cream: '#e9dcc3', pale: '#f3ecdd', dark: '#4b4642', rosso: '#a4583f', verde: '#5f7a68', giallo: '#d2a765' };

/** Octagons with small dark squares set in their corners: the classic museum floor. */
function cabochonPattern([x1, z1, x2, z2]) {
    return (add) => {
        const edge = 0.62;
        const strip = (a, b, c, d, hex) => add([[a, b], [c, b], [c, d], [a, d]], hex);
        // A dark border all round, cut into lengths.
        for (let x = x1; x < x2 - 0.01; x += 2) for (const [a, b] of [[z1, z1 + edge], [z2 - edge, z2]]) strip(x, a, Math.min(x + 2, x2), b, STONES.dark);
        for (let z = z1 + edge; z < z2 - edge - 0.01; z += 2) for (const [a, b] of [[x1, x1 + edge], [x2 - edge, x2]]) strip(a, z, b, Math.min(z + 2, z2 - edge), STONES.dark);
        const nx = Math.round((x2 - x1 - edge * 2) / 1.5);
        const nz = Math.round((z2 - z1 - edge * 2) / 1.5);
        const sx = (x2 - x1 - edge * 2) / nx;
        const sz = (z2 - z1 - edge * 2) / nz;
        const c = 0.27;
        for (let i = 0; i < nx; i++) {
            for (let j = 0; j < nz; j++) {
                const [a, b] = [x1 + edge + i * sx, z1 + edge + j * sz];
                const [d, e] = [a + sx, b + sz];
                add([[a + c, b], [d - c, b], [d, b + c], [d, e - c], [d - c, e], [a + c, e], [a, e - c], [a, b + c]], (i + j) % 2 ? STONES.cream : STONES.pale);
                add([[a, b - c], [a + c, b], [a, b + c], [a - c, b]].map(([x, z]) => [Math.max(x, x1 + edge), Math.max(z, z1 + edge)]), i && j ? STONES.rosso : STONES.dark);
            }
        }
        for (let i = 0; i <= nx; i++) add([[x1 + edge + i * sx - c, z2 - edge], [x1 + edge + i * sx, z2 - edge - c], [x1 + edge + i * sx + c, z2 - edge]].map(([x, z]) => [Math.min(Math.max(x, x1 + edge), x2 - edge), z]), STONES.dark);
        for (let j = 0; j <= nz; j++) add([[x2 - edge, z1 + edge + j * sz - c], [x2 - edge - c, z1 + edge + j * sz], [x2 - edge, z1 + edge + j * sz + c]].map(([x, z]) => [x, Math.min(Math.max(z, z1 + edge), z2 - edge)]), STONES.dark);
    };
}

/** Rings and a many-pointed star under the dome, in a field of large slabs. */
function rotundaPattern([x1, z1, x2, z2]) {
    return (add) => {
        const { x: ox, z: oz } = OCULUS;
        const p = (r, a) => [ox + Math.cos(a) * r, oz + Math.sin(a) * r];
        const T = Math.PI * 2;
        const band = (r1, r2, n, hex) => {
            for (let i = 0; i < n; i++) add([p(r1, (i / n) * T), p(r2, (i / n) * T), p(r2, ((i + 1) / n) * T), p(r1, ((i + 1) / n) * T)], typeof hex === 'string' ? hex : hex[i % hex.length]);
        };
        band(0.01, 2.2, 32, STONES.dark);
        band(2.2, 3.4, 32, [STONES.pale, STONES.cream]);
        band(3.4, 3.65, 64, STONES.rosso);
        const n = 32;
        const star = (r1, r2, tip, ground) => {
            for (let i = 0; i < n; i++) {
                const [a, b, c] = [(i / n) * T, ((i + 0.5) / n) * T, ((i + 1) / n) * T];
                add([p(r1, a), p(r2, b), p(r1, c)], tip[i % tip.length]);
                add([p(r1, a), p(r2, a), p(r2, b)], ground);
                add([p(r1, c), p(r2, b), p(r2, c)], ground);
            }
        };
        star(3.65, 6.4, [STONES.dark, STONES.giallo], STONES.pale);
        band(6.4, 6.65, 64, STONES.verde);
        star(6.65, 9.2, [STONES.rosso, STONES.verde], STONES.cream);
        band(9.2, 9.5, 64, STONES.dark);
        band(9.5, 10.2, 64, [STONES.pale, STONES.cream]);
        band(10.2, 12, 64, [STONES.cream, STONES.pale]);
        band(12, 12.3, 96, STONES.dark);
        // From the ring out to the walls: slabs that follow the circle, cut by the room.
        for (let r = 12.3; r < 23; r += 1.8) band(r, r + 1.8, 48, [STONES.pale, STONES.cream]);
    };
}

/** Sunlight through a window: the pattern of its panes, thrown long on the floor. */
function paintSunPatch() {
    const c = makeCanvas(256, 512, 1);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 256, 512);
    ctx.filter = 'blur(5px)';
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 7; j++) {
        const w = 44;
        if (j === 0 && (i === 0 || i === 3)) continue;
        ctx.fillRect(28 + i * 51, 24 + j * 67, w, 58);
    }
    ctx.filter = 'none';
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, 'rgba(0,0,0,0.65)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 512);
    return c;
}

/**
 * Bake an occlusion map for each floor once the furniture is placed: soft
 * darkening along the walls and under every pedestal, bench and column.
 */
export function bakeFloorOcclusion(world) {
    for (const floor of world.floors) {
        const room = floor.userData.room;
        const [x1, z1, x2, z2] = room.rect;
        const w = x2 - x1;
        const d = z2 - z1;
        const s = Math.min(28, 1536 / Math.max(w, d));
        const canvas = makeCanvas(w * s, d * s, 1);
        const ctx = canvas.getContext('2d');
        // Dim between the lights, brighter in a pool under each of them.
        ctx.fillStyle = 'rgb(196,196,196)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.globalCompositeOperation = 'lighter';
        for (const light of room.lights || []) {
            const lx = (light.x - x1) * s;
            const lz = (light.z - z1) * s;
            const r = light.r * s;
            const v = Math.round(52 * (light.power || 1));
            const m = Math.round(v * 0.6);
            const grad = ctx.createRadialGradient(lx, lz, 0, lx, lz, r);
            grad.addColorStop(0, `rgb(${v},${v},${v})`);
            grad.addColorStop(0.45, `rgb(${m},${m},${m})`);
            grad.addColorStop(1, 'rgb(0,0,0)');
            ctx.fillStyle = grad;
            ctx.fillRect(lx - r, lz - r, r * 2, r * 2);
        }
        ctx.globalCompositeOperation = 'source-over';
        const reach = 1.1 * s;
        for (const piece of room.solid) {
            const a = (piece.a - (piece.side === 'N' || piece.side === 'S' ? x1 : z1)) * s;
            const len = (piece.b - piece.a) * s;
            let grad;
            if (piece.side === 'N') grad = ctx.createLinearGradient(0, 0, 0, reach);
            else if (piece.side === 'S') grad = ctx.createLinearGradient(0, d * s, 0, d * s - reach);
            else if (piece.side === 'W') grad = ctx.createLinearGradient(0, 0, reach, 0);
            else grad = ctx.createLinearGradient(w * s, 0, w * s - reach, 0);
            grad.addColorStop(0, 'rgba(0,0,0,0.5)');
            grad.addColorStop(0.25, 'rgba(0,0,0,0.2)');
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = grad;
            if (piece.side === 'N') ctx.fillRect(a, 0, len, reach);
            else if (piece.side === 'S') ctx.fillRect(a, d * s - reach, len, reach);
            else if (piece.side === 'W') ctx.fillRect(0, a, reach, len);
            else ctx.fillRect(w * s - reach, a, reach, len);
        }
        for (const c of world.colliders) {
            if (c.wall) continue;
            if (c.r !== undefined) {
                if (c.x + c.r < x1 || c.x - c.r > x2 || c.z + c.r < z1 || c.z - c.r > z2) continue;
                const cx = (c.x - x1) * s;
                const cz = (c.z - z1) * s;
                const r = (c.r + 0.45) * s;
                const grad = ctx.createRadialGradient(cx, cz, 0, cx, cz, r);
                grad.addColorStop(0, 'rgba(0,0,0,0.5)');
                grad.addColorStop(0.6, 'rgba(0,0,0,0.3)');
                grad.addColorStop(1, 'rgba(0,0,0,0)');
                ctx.fillStyle = grad;
                ctx.fillRect(cx - r, cz - r, r * 2, r * 2);
            } else {
                if (c.x2 < x1 || c.x1 > x2 || c.z2 < z1 || c.z1 > z2) continue;
                // A blurred rectangle: draw it far off-canvas and keep only its shadow.
                ctx.save();
                ctx.shadowColor = 'rgba(0,0,0,0.42)';
                ctx.shadowBlur = 0.5 * s;
                ctx.shadowOffsetX = 10000;
                ctx.fillStyle = '#000';
                ctx.fillRect((c.x1 - x1) * s - 10000, (c.z1 - z1) * s, (c.x2 - c.x1) * s, (c.z2 - c.z1) * s);
                ctx.restore();
            }
        }
        const tex = new THREE.CanvasTexture(canvas);
        tex.channel = 1;
        floor.material.aoMap = tex;
        floor.material.aoMapIntensity = 1;
        floor.material.needsUpdate = true;
    }
}

export function canvasTexture(canvas, anisotropy = 8) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = anisotropy;
    return tex;
}

const HEMI_SKY = new THREE.Color('#fff7ec');
const HEMI_GROUND = new THREE.Color('#7a6a56');
const KEY_SUN = new THREE.Color('#fff1dc');
const MOONLIGHT = new THREE.Color('#9db8f2');
const MOON_GROUND = new THREE.Color('#2a3350');
const DAY_BG = new THREE.Color('#ece6db');
const NIGHT_BG = new THREE.Color('#050608');

/**
 * Day and night lighting moods. `mood` is 'light' / 'dark', or a number from
 * 0 (day) to 1 (night) so the change can be eased over a second or two:
 * the skylight fades, the architectural lights take over, and the sky in the
 * oculus dims before it changes to stars.
 */
export function applyWorldTheme(world, scene, mood) {
    const n = typeof mood === 'number' ? mood : mood === 'dark' ? 1 : 0;
    const mixf = (a, b) => a + (b - a) * n;
    const { hemi, key, fill } = world.lights;
    hemi.intensity = mixf(1.1, 0.16);
    key.intensity = mixf(1.3, 0.12);
    // Out in the garden the night is lit by the Moon: cooler, and a little brighter.
    const moonlit = n * (world.outside || 0);
    hemi.color.copy(HEMI_SKY).lerp(MOONLIGHT, moonlit);
    hemi.groundColor.copy(HEMI_GROUND).lerp(MOON_GROUND, moonlit);
    key.color.copy(KEY_SUN).lerp(MOONLIGHT, moonlit);
    hemi.intensity += moonlit * 0.12;
    key.intensity += moonlit * 0.34;
    fill.intensity = mixf(0.22, 0.04);
    scene.environmentIntensity = mixf(0.5, 0.12);
    if (!scene.background?.isColor) scene.background = new THREE.Color();
    scene.background.copy(DAY_BG).lerp(NIGHT_BG, n);
    if (!scene.fog) scene.fog = new THREE.Fog(0, 60, 140);
    scene.fog.color.copy(scene.background);
    scene.fog.near = mixf(60, 30);
    scene.fog.far = mixf(140, 90);
    for (const mat of world.themed.paints) mat.color.copy(mat.userData.base).multiplyScalar(mixf(1, 0.6));
    for (const mat of world.themed.floors) mat.color.copy(mat.userData.base).multiplyScalar(mixf(1, 0.55));
    for (const mat of world.themed.emissive) mat.color.copy(mat.userData.day).lerp(mat.userData.night, n);
    for (const mat of world.themed.washes) {
        mat.userData.level = mixf(mat.userData.day ?? 0.42, 0.95);
        mat.opacity = mat.userData.level * (1 + 0.45 * (mat.userData.lift || 0));
    }
    for (const mat of world.themed.glows) mat.opacity = mixf(mat.userData.day, mat.userData.night);
    for (const mat of world.themed.bounce || []) mat.emissive.copy(mat.userData.day).lerp(mat.userData.night, n);
    for (const step of world.themed.steps || []) step(n);
    for (const sun of world.themed.sun || []) sun.opacity = sun.userData.day * Math.pow(1 - n, 1.5);
    const sky = world.themed.sky;
    if (sky) {
        const map = n < 0.5 ? sky.day : sky.night;
        if (sky.mat.map !== map) {
            sky.mat.map = map;
            sky.mat.needsUpdate = true;
        }
        // Dim towards the switch so the change of sky is not seen.
        sky.mat.color.setScalar(mixf(1.3, 1) * (0.25 + 0.75 * Math.abs(2 * n - 1)));
    }
}
