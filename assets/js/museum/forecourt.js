// The garden in front of the museum and the front of the building itself:
// a hexastyle portico with a pediment, arched windows, a balustraded roof and
// the dome behind it; a fountain, clipped hedges, cypresses and lamps; a sky
// with drifting clouds by day and stars by night; and the front doors, which
// swing open as the visitor comes near.
//
// The ground out here lies 0.9 m below the floors; layout.js groundAt() is
// the slope of the front steps, and the eye follows it.

import * as THREE from 'three';
import * as art from './art.js';
import * as C from './classical.js';
import { createSky } from './sky.js';
import { ROOM_BY_ID, OCULUS, ENTRANCE, FACADE_X, STEPS, LOBBY_H } from './layout.js';

const GROUND = -STEPS.rise;
const WIDE = 19;                 // half the width of the front
const PORTICO = { x: -57.4, half: 9, h: 7.6, r: 0.46 };
const WALL_H = 9.2;

export function buildForecourt({ kit, surfaces, themed, colliders, animators, std, glowing, canvasTexture, leafBall, leafMat, giltMat, windowMat, grain }) {
    kit.in('forecourt');
    const room = ROOM_BY_ID.forecourt;
    const [gx1, gz1, , gz2] = room.rect;
    const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);

    const block = surfaces.marble || {};
    const tile = (canvas, size, high = size) => { const t = canvasTexture(canvas); t.repeat.set(1 / size, 1 / high); return t; };
    const blocks = tile(art.paintAshlar(), 2.4, 1.2);
    const ashlar = std({ color: '#d9cba9', map: blocks, roughness: 0.85 }, true);
    const stone = std({ color: '#e2d8c5', roughness: 0.75 }, true);
    const treads = std({ color: '#bfb49f', roughness: 0.85 }, true);
    const paving = std({ color: '#b9ab91', map: blocks, normalMap: block.normal || null, roughness: 0.9 });
    const lawn = std({ color: '#ffffff', map: tile(art.paintGround('#6d8b45', '#88a65a', '#557335', 2.2, 4), 2.2), roughness: 1 });
    const gravel = std({ color: '#ffffff', map: tile(art.paintGround('#b3a382', '#cbbd9c', '#8f7d5b', 2.6, 9), 1.6), roughness: 1 });
    const hedge = std({ color: '#ffffff', map: tile(art.paintGround('#3f5f2f', '#5b7f41', '#2a431f', 5, 6), 1.1), roughness: 1 }, true);
    const copper = std({ color: '#7fa596', roughness: 0.62, metalness: 0.15 });
    const iron = std({ color: '#1f2422', roughness: 0.5, metalness: 0.6 }, true);
    const lampMat = glowing([1.0, 0.98, 0.92], [3.6, 2.8, 1.7]);

    // --- Ground --------------------------------------------------------------
    // Three meshes that can be walked on: the court, the steps, the porch.
    const ground = (geo, mat) => {
        const mesh = kit.mesh(geo, mat);
        mesh.userData.floor = 'forecourt';
        mesh.userData.room = room;
        return mesh;
    };
    const flat = (x1, z1, x2, z2, y) => {
        const m = new C.Mesher();
        m.quad([x1, y, z1], [x2, y, z1], [x2, y, z2], [x1, y, z2], [0, 1, 0]);
        return m.build();
    };
    ground(flat(gx1 - 4, gz1 - 2, STEPS.foot, gz2 + 2, GROUND), gravel);
    ground(flat(STEPS.top, -PORTICO.half - 1, FACADE_X + 0.9, PORTICO.half + 1, 0), paving);
    const steps = new C.Mesher();
    const n = 6;
    const tread = (STEPS.top - STEPS.foot) / n;
    for (let i = 0; i < n; i++) steps.box(STEPS.foot + tread * i, GROUND - 0.2, -PORTICO.half - 1, STEPS.top + 0.02, GROUND + (STEPS.rise * (i + 1)) / n, PORTICO.half + 1, 0.97);
    ground(steps.build(), treads);
    // Meadow out to the horizon, for the view past the hedges.
    const far = new THREE.CircleGeometry(150, 48);
    far.rotateX(-Math.PI / 2);
    kit.of(lawn).add(far, T(-72, GROUND - 0.04, 0), 0.8);

    // --- The front -----------------------------------------------------------
    const front = C.sideFrame('E', FACADE_X);      // facing west: projection runs to -x
    const wall = kit.of(ashlar);
    const y0 = GROUND - 0.3;
    const plane = (a, b, lo, hi, shade = 1) => wall.quad(front.at(a, lo, 0), front.at(b, lo, 0), front.at(b, hi, 0), front.at(a, hi, 0), front.out, shade);
    plane(-WIDE, -ENTRANCE.half, y0, WALL_H);
    plane(ENTRANCE.half, WIDE, y0, WALL_H);
    plane(-ENTRANCE.half, ENTRANCE.half, ENTRANCE.height, WALL_H, 0.95);
    // The thickness of the front wall, seen in the doorway and at the corners.
    for (const s of [-1, 1]) {
        const z = s * ENTRANCE.half;
        wall.quad([FACADE_X, 0, z], [-52, 0, z], [-52, ENTRANCE.height, z], [FACADE_X, ENTRANCE.height, z], [0, 0, -s], 0.8);
        wall.quad([FACADE_X, y0, s * WIDE], [-40, y0, s * WIDE], [-40, WALL_H, s * WIDE], [FACADE_X, WALL_H, s * WIDE], [0, 0, s], 0.85);
    }
    wall.quad([FACADE_X, ENTRANCE.height, -ENTRANCE.half], [-52, ENTRANCE.height, -ENTRANCE.half], [-52, ENTRANCE.height, ENTRANCE.half], [FACADE_X, ENTRANCE.height, ENTRANCE.half], [0, -1, 0], 0.6);
    kit.box(1, 0.02, ENTRANCE.half * 2, stone, -52.45, -0.005, 0);
    const carve = kit.of(stone);
    C.surround(carve, front, C.rectOutline(0, ENTRANCE.half, ENTRANCE.height), C.archivolt(0.42, 0.2));
    C.run(carve, front, C.corniceProfile(0.36, 0.42), -ENTRANCE.half - 0.6, ENTRANCE.half + 0.6, ENTRANCE.height + 0.5, { caps: true });
    // Plinth, cornice and a balustraded roof along the whole front.
    C.run(carve, front, [[0.18, 0], [0.18, 1.5], ...[[0.14, 1.58], [0, 1.62]]], -WIDE, -PORTICO.half - 1, GROUND, { caps: true });
    C.run(carve, front, [[0.18, 0], [0.18, 1.5], ...[[0.14, 1.58], [0, 1.62]]], PORTICO.half + 1, WIDE, GROUND, { caps: true });
    C.run(carve, front, C.architraveProfile(0.42, 0.2), -WIDE, WIDE, PORTICO.h, { caps: true });
    C.run(carve, front, C.corniceProfile(0.62, 0.75), -WIDE, WIDE, WALL_H - 0.62, { caps: true });
    C.dentils(carve, front, -WIDE, WIDE, WALL_H - 0.34, 0.13, 0.22, 0.42, 0.36);
    for (const s of [-1, 1]) C.balustrade(carve, FACADE_X + 0.1, s * (PORTICO.half + 0.8), FACADE_X + 0.1, s * (WIDE - 0.2), WALL_H, { pier: 3.2 });
    // Windows, with pilasters between them.
    const pane = new C.Mesher();
    const bars = kit.of(stone);
    for (const z of [-16.9, -13.9, -10.9, 10.9, 13.9, 16.9]) C.archedWindow(carve, bars, pane, front, z, 1.1, 1.6, 4.6);
    for (const z of [-5.4, 5.4]) C.archedWindow(carve, bars, pane, front, z, 1.0, 1.6, 4.4);
    const glassGeo = pane.build();
    {
        const { position: pos, uv } = glassGeo.attributes;
        for (let i = 0; i < pos.count; i++) uv.setXY(i, ((pos.getZ(i) * 0.31) % 1 + 1) % 1, (pos.getY(i) - 1) / 5);
    }
    const glass = facadeGlass(windowMat.map);
    kit.mesh(glassGeo, glass);
    const pil = C.pilaster(PORTICO.h - 0.7, 0.66, 0.16);
    pil.setAttribute('uv', new THREE.BufferAttribute(C.metricUVs(pil.attributes.position.array, pil.attributes.normal.array), 2));
    for (const z of [-18.4, -15.4, -12.4, 12.4, 15.4, 18.4]) carve.add(pil, new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(FACADE_X - 0.0, 0.7, z));
    colliders.push(
        { x1: FACADE_X, x2: -52, z1: -WIDE, z2: -ENTRANCE.half, wall: true },
        { x1: FACADE_X, x2: -52, z1: ENTRANCE.half, z2: WIDE, wall: true }
    );

    // --- The portico -----------------------------------------------------------
    const col = C.column(PORTICO.h, PORTICO.r);
    const zs = [-8.1, -4.95, -1.85, 1.85, 4.95, 8.1];
    for (const z of zs) {
        carve.add(col, T(PORTICO.x, 0, z));
        colliders.push({ x: PORTICO.x, z, r: 0.68 });
    }
    const { half } = PORTICO;
    const beam = { x1: PORTICO.x - 0.5, x2: PORTICO.x + 0.5, y: PORTICO.h, h: 1.05 };
    carve.box(beam.x1, beam.y, -half + 0.35, beam.x2, beam.y + beam.h, half - 0.35);
    for (const s of [-1, 1]) carve.box(beam.x2, beam.y, s > 0 ? half - 1.35 : -half + 0.35, FACADE_X, beam.y + beam.h, s > 0 ? half - 0.35 : -half + 1.35);
    const face = C.sideFrame('E', beam.x1);
    C.run(carve, face, C.architraveProfile(0.4, 0.12), -half + 0.3, half - 0.3, beam.y, { caps: true });
    const sill = beam.y + beam.h;
    const cor = C.corniceProfile(0.5, 0.62);
    C.run(carve, face, cor, -half - 0.05, half + 0.05, sill, { caps: true });
    C.dentils(carve, face, -half + 0.3, half - 0.3, sill + 0.22, 0.12, 0.18, 0.36, 0.34);
    for (const [side, z] of [['S', -half + 0.35], ['N', half - 0.35]]) C.run(carve, C.sideFrame(side, z), cor, beam.x1 - 0.2, FACADE_X, sill, { caps: true });
    // Ceiling of the porch, in sunk panels.
    const us = [beam.x2, (beam.x2 + FACADE_X) / 2, FACADE_X];
    const vs = Array.from({ length: 11 }, (_, i) => -half + 1.35 + (i * (half * 2 - 2.7)) / 10);
    C.coffers(carve, kit.of(stone), kit.of(giltMat), (u, v, d) => [u, beam.y + 0.35 + d, v], us, vs, { rim: 0.1, depth: 0.25, rosette: 0.16 });
    // The pediment: a recessed triangle under two raking cornices, and the roof behind.
    const base = sill + 0.5;
    const rise = 2.75;
    const apex = base + rise;
    const w = half + 0.62;
    const tx = beam.x1 + 0.12;
    carve.tri([tx, base, -w + 0.5], [tx, base, w - 0.5], [tx, apex - 0.15, 0], [-1, 0, 0], 0.9);
    const slope = Math.hypot(w, rise);
    for (const s of [-1, 1]) {
        const at = (t, y, o) => {
            // t runs up the slope; y stands square to it.
            const k = t / slope;
            const [nz, ny] = [(s * rise) / slope, w / slope];
            return [beam.x1 - o, base + rise * k + (y - 0.4) * ny, s * w * (1 - k) + (y - 0.4) * nz];
        };
        const frame = { at, out: [-1, 0, 0] };
        for (let i = 1; i < cor.length; i++) {
            const [o1, h1] = cor[i - 1];
            const [o2, h2] = cor[i];
            const lie = h1 === h2 ? (o2 > o1 ? -1 : 1) : 0;
            carve.quad(frame.at(0, h1, o1), frame.at(slope, h1, o1), frame.at(slope, h2, o2), frame.at(0, h2, o2), lie ? [0, lie, 0] : [-1, (o1 - o2) * 2, 0], lie < 0 ? 0.72 : 1);
        }
        kit.of(copper).quad([beam.x1 - 0.62, base + 0.1, s * w], [FACADE_X + 6, base + 0.1, s * w], [FACADE_X + 6, apex + 0.12, 0], [beam.x1 - 0.62, apex + 0.12, 0], [0, 1, s * 0.3], 1);
    }
    // In its field, a wreath and laurel sprays in relief.
    const relief = kit.of(giltMat);
    const cy = base + 1.02;
    const ring = new THREE.TorusGeometry(0.62, 0.05, 8, 40);
    ring.rotateY(Math.PI / 2);
    relief.add(ring, T(tx - 0.03, cy, 0));
    const leafGeo = new THREE.SphereGeometry(0.1, 8, 6);
    leafGeo.scale(0.3, 1.5, 0.62);
    const spray = (z, y, a, k = 1) => relief.add(leafGeo, new THREE.Matrix4().compose(new THREE.Vector3(tx - 0.03, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a), new THREE.Vector3(1, k, k)));
    for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2;
        spray(Math.sin(a) * 0.62, cy + Math.cos(a) * 0.62, a + (i % 2 ? 0.9 : 1.9), 0.95);
    }
    for (const s of [-1, 1]) for (let i = 0; i < 18; i++) {
        const t = i / 17;
        spray(s * (1.1 + t * 4.3), base + 0.62 - t * 0.28 + Math.sin(t * 7) * 0.09 + (i % 2 ? 0.1 : -0.06), s * (1.1 + (i % 2 ? 0.6 : -0.5)), 1.35 - t * 0.7);
    }
    const temple = kit.of(giltMat);    // a small temple inside the wreath
    temple.box(tx - 0.07, cy - 0.3, -0.33, tx, cy - 0.23, 0.33);
    for (const z of [-0.25, -0.083, 0.083, 0.25]) temple.box(tx - 0.06, cy - 0.23, z - 0.03, tx, cy + 0.1, z + 0.03);
    temple.box(tx - 0.07, cy + 0.1, -0.33, tx, cy + 0.15, 0.33);
    temple.tri([tx - 0.07, cy + 0.17, -0.35], [tx - 0.07, cy + 0.17, 0.35], [tx - 0.07, cy + 0.36, 0], [-1, 0, 0]);
    // Urns on the corners of the pediment.
    const urn = C.revolve([[0.001, 0], [0.26, 0], [0.26, 0.12], [0.1, 0.2], [0.12, 0.32], [0.34, 0.62], [0.36, 0.86], [0.24, 0.98], [0.3, 1.06], [0.2, 1.12], [0.08, 1.3], [0.001, 1.36]], 20);
    for (const [y, z] of [[apex + 0.1, 0], [base + 0.3, -w + 0.5], [base + 0.3, w - 0.5]]) carve.add(urn, T(beam.x1 + 0.2, y, z));

    // --- The dome, from outside ----------------------------------------------
    const R = OCULUS.ring + 1;
    const drum = LOBBY_H + 1.2;
    const dome = [];
    for (let i = 0; i <= 18; i++) {
        const a = (i / 18) * 1.36;
        dome.push([Math.cos(a) * R, drum + 4.6 + Math.sin(a) * 8.6]);
    }
    carve.add(C.revolve([[R + 0.3, drum - 1], [R + 0.3, drum + 0.6], [R, drum + 0.7], [R, drum + 3.7], [R + 0.2, drum + 3.8], [R + 0.6, drum + 4.2], [R + 0.6, drum + 4.4], [R, drum + 4.6]], 72), T(OCULUS.x, 0, 0));
    kit.of(copper).add(C.revolve(dome, 72), T(OCULUS.x, 0, 0));
    for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const rib = new THREE.CatmullRomCurve3(dome.map(([r, y]) => new THREE.Vector3(Math.cos(a) * (r + 0.03), y, Math.sin(a) * (r + 0.03))));
        kit.of(copper).add(new THREE.TubeGeometry(rib, 16, 0.09, 5), T(OCULUS.x, 0, 0), 0.85);
        const p = new THREE.BoxGeometry(0.4, 3, 0.7);
        carve.add(p, new THREE.Matrix4().makeRotationY(-a).setPosition(OCULUS.x + Math.cos(a) * R, drum + 2.2, Math.sin(a) * R));
    }
    const top = dome.at(-1)[1];
    carve.add(C.revolve([[2.7, top - 0.3], [2.7, top + 0.3], [1.9, top + 0.4], [1.9, top + 2.6], [2.2, top + 2.8], [2.2, top + 3]], 32), T(OCULUS.x, 0, 0));
    kit.of(copper).add(C.revolve([[2.1, top + 3], [1.9, top + 3.8], [1.2, top + 4.5], [0.3, top + 4.9], [0.2, top + 5.6], [0.001, top + 6]], 32), T(OCULUS.x, 0, 0));

    // --- The garden --------------------------------------------------------------
    const shrub = kit.of(hedge);
    const box = (x1, z1, x2, z2, h, collide = true) => {
        shrub.box(x1, GROUND, z1, x2, GROUND + h, z2, 1);
        if (collide) colliders.push({ x1, z1, x2, z2, wall: true });
    };
    // Tall hedges close the court; the balustrade and gate piers stand at the west end.
    box(gx1, gz1, STEPS.top + 2, gz1 + 1, 2.3);
    box(gx1, gz2 - 1, STEPS.top + 2, gz2, 2.3);
    for (const s of [-1, 1]) {
        C.balustrade(carve, gx1 + 0.4, s * 3.4, gx1 + 0.4, s * (WIDE - 1), GROUND, { pier: 3 });
        colliders.push({ x1: gx1, x2: gx1 + 0.7, z1: Math.min(s * 3.2, s * WIDE), z2: Math.max(s * 3.2, s * WIDE), wall: true });
        carve.box(gx1 + 0.02, GROUND, s * 3.1 - 0.4, gx1 + 0.82, GROUND + 2.6, s * 3.1 + 0.4, 1);
        carve.box(gx1 - 0.08, GROUND + 2.6, s * 3.1 - 0.5, gx1 + 0.92, GROUND + 2.76, s * 3.1 + 0.5, 0.9);
        carve.add(leafBall(0.36, 3, 0), T(gx1 + 0.42, GROUND + 3.1, s * 3.1));
        // Beds beside the portico.
        box(STEPS.foot, s > 0 ? PORTICO.half + 1.2 : -WIDE + 1, FACADE_X - 0.3, s > 0 ? WIDE - 1 : -PORTICO.half - 1.2, 0.55);
        // Lawns edged with low box, a cypress or a clipped ball at each corner.
        for (const [x1, x2] of [[-89, -80.4], [-71.6, -64.4]]) {
            const [z1, z2] = s > 0 ? [4.6, 16.4] : [-16.4, -4.6];
            kit.box(x2 - x1, 0.1, z2 - z1, lawn, (x1 + x2) / 2, GROUND + 0.03, (z1 + z2) / 2);
            const t = 0.42;
            for (const [a, b, c, d] of [[x1, z1, x2, z1 + t], [x1, z2 - t, x2, z2], [x1, z1 + t, x1 + t, z2 - t], [x2 - t, z1 + t, x2, z2 - t]]) box(a, b, c, d, 0.5, false);
            colliders.push({ x1, z1, x2, z2, wall: true });
            for (const x of [x1 + 1.3, x2 - 1.3]) {
                cypress(x, s * 14.6, 5.4 + (x % 3) * 0.12);
                const g = leafBall(0.6, 3, 0.09);
                kit.of(leafMat).add(g, T(x, GROUND + 0.95, s * 6.2));
            }
            cypress((x1 + x2) / 2, s * 14.8, 6.2);
        }
        for (const x of [-79, -73]) lampPost(x, s * 8.2);
        lampPost(-63.4, s * 7.4);
    }
    // Woods beyond the hedges.
    for (let i = 0; i < 26; i++) {
        const s = i % 2 ? 1 : -1;
        const x = -98 + ((i * 7.3) % 44);
        const r = 2.6 + ((i * 1.7) % 2.2);
        kit.of(leafMat).add(leafBall(r, 3, 0.2), T(x, GROUND + 2.4 + r * 0.8, s * (24 + ((i * 3.1) % 9))), 0.8);
    }

    function cypress(x, z, h) {
        const g = new THREE.SphereGeometry(1, 18, 22);
        const pos = g.attributes.position;
        const c = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) {
            const t = (pos.getY(i) + 1) / 2;
            const a = Math.atan2(pos.getZ(i), pos.getX(i));
            const f = 1 + 0.13 * Math.sin(a * 9 + t * 34) * Math.sin(t * 21);
            const r = 0.72 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.62)), 0.8) * (1 - t * 0.35) * f;
            pos.setXYZ(i, Math.cos(a) * r, t * h, Math.sin(a) * r);
            c.fill(0.62 + 0.42 * (f - 0.87) / 0.26, i * 3, i * 3 + 3);
        }
        g.setAttribute('color', new THREE.BufferAttribute(c, 3));
        g.computeVertexNormals();
        kit.of(leafMat).add(g, T(x, GROUND, z), 0.72);
    }

    function lampPost(x, z) {
        const g = C.revolve([[0.19, 0], [0.19, 0.12], [0.12, 0.2], [0.14, 0.5], [0.07, 0.62], [0.05, 2.6], [0.09, 2.68], [0.05, 2.76], [0.12, 2.86], [0.16, 2.9]], 16);
        kit.of(iron).add(g, T(x, GROUND, z));
        kit.of(lampMat).add(new THREE.SphereGeometry(0.2, 18, 14), T(x, GROUND + 3.08, z));
        kit.of(iron).add(new THREE.ConeGeometry(0.12, 0.16, 12), T(x, GROUND + 3.33, z));
        colliders.push({ x, z, r: 0.22 });
    }

    // Lamps at the foot of the wall, that wash the front with light after dark.
    const uplight = new THREE.MeshBasicMaterial({ map: canvasTexture(art.paintWash()), color: '#ffc98a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    Object.assign(uplight.userData, { day: 0, night: 0.62 });
    themed.glows.push(uplight);
    const beams = new C.Mesher();
    for (const z of [-15.4, -12.4, -8.1, -3.4, 3.4, 8.1, 12.4, 15.4]) {
        const w = 1.7;
        const lift = Math.abs(z) > 9 ? 0.17 : 0.03;
        const x = FACADE_X - lift;
        beams.quad([x, 0.05, z - w], [x, 0.05, z + w], [x, 7.6, z + w], [x, 7.6, z - w], [-1, 0, 0]);
    }
    const beamGeo = beams.build();
    {
        const { position: pos, uv } = beamGeo.attributes;
        const centres = [-15.4, -12.4, -8.1, -3.4, 3.4, 8.1, 12.4, 15.4];
        for (let i = 0; i < pos.count; i++) {
            const z = pos.getZ(i);
            const c = centres[Math.floor(i / (pos.count / centres.length))];
            uv.setXY(i, z > c ? 1 : 0, pos.getY(i) < 1 ? 1 : 0);
        }
    }
    const wash = kit.mesh(beamGeo, uplight);
    wash.userData.noPick = true;
    wash.userData.noShadow = true;

    // --- The fountain ---------------------------------------------------------------
    const fx = -76;
    const bowl = C.revolve([[3.25, 0], [3.25, 0.14], [3.1, 0.18], [3.1, 0.42], [3.3, 0.5], [3.3, 0.6], [3.0, 0.6], [2.9, 0.5], [2.9, 0.1], [0.001, 0.1]], 64);
    carve.add(bowl, T(fx, GROUND, 0));
    const stem = [[0.62, 0.1], [0.5, 0.3], [0.26, 0.5], [0.3, 0.95], [0.2, 1.2], [0.42, 1.36], [1.1, 1.52], [1.24, 1.62], [1.18, 1.64], [0.4, 1.5], [0.14, 1.52], [0.13, 1.95], [0.22, 2.02], [0.56, 2.14], [0.52, 2.16], [0.1, 2.08], [0.06, 2.3], [0.001, 2.36]];
    carve.add(C.revolve(stem, 40), T(fx, GROUND, 0));
    colliders.push({ x: fx, z: 0, r: 3.35 });
    const water = waterMaterial();
    for (const [r, y] of [[2.92, 0.46], [1.16, 1.6]]) {
        const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 56), water);
        disc.rotation.x = -Math.PI / 2;
        disc.position.set(fx, GROUND + y, 0);
        disc.userData.noPick = true;
        kit.group.add(disc);
    }
    const jets = jetPoints();
    jets.position.set(fx, GROUND, 0);
    kit.group.add(jets);

    // --- Sky -----------------------------------------------------------------------------
    const sky = createSky();
    kit.group.add(sky.group);
    themed.steps = [(night) => {
        sky.uniforms.uNight.value = night;
        glass.uniforms.uNight.value = night;
        water.uniforms.uNight.value = night;
        jets.material.uniforms.uGain.value = 1 - 0.55 * night;
    }];

    // --- The front doors ----------------------------------------------------------------
    const oak = std({ color: '#5d3b22', map: grain, roughness: 0.45 }, true);
    const leaves = [-1, 1].map((s) => {
        const w2 = ENTRANCE.half - 0.01;
        const m = new C.Mesher();
        const metal = new C.Mesher();
        // Built hanging from its hinge at the origin, running towards the middle of the doorway.
        const dir = -s;
        const slab = (a, b, y1, y2, t, into = m, shade = 1) => into.box(-t, y1, Math.min(dir * a, dir * b), t, y2, Math.max(dir * a, dir * b), shade);
        slab(0, w2, 0.02, ENTRANCE.height - 0.02, 0.035, m, 0.82);
        for (const [a, b] of [[0, 0.17], [w2 - 0.17, w2]]) slab(a, b, 0.02, ENTRANCE.height - 0.02, 0.05);
        for (const [a, b] of [[0.02, 0.32], [1.36, 1.56], [3.0, 3.18], [ENTRANCE.height - 0.22, ENTRANCE.height - 0.02]]) slab(0.17, w2 - 0.17, a, b, 0.05);
        for (const [a, b] of [[0.32, 1.36], [1.56, 3.0], [3.18, ENTRANCE.height - 0.22]]) {
            slab(0.3, w2 - 0.3, a + 0.13, b - 0.13, 0.048);
            slab(0.17, w2 - 0.17, a, a + 0.02, 0.054, metal);
            slab(0.17, w2 - 0.17, b - 0.02, b, 0.054, metal);
        }
        const pull = new THREE.TorusGeometry(0.1, 0.017, 8, 24);
        pull.rotateY(Math.PI / 2);
        const boss = new THREE.SphereGeometry(0.05, 14, 10);
        for (const x of [-0.075, 0.075]) {
            metal.add(pull, T(x, 1.62, dir * (w2 - 0.085)));
            metal.add(boss, T(x * 0.85, 1.74, dir * (w2 - 0.085)));
        }
        const pivot = new THREE.Group();
        pivot.userData.moves = true;
        pivot.position.set(-52.06, 0, s * ENTRANCE.half);
        for (const [mesher, mat] of [[m, oak], [metal, giltMat]]) {
            const mesh = new THREE.Mesh(mesher.build(), mat);
            mesh.castShadow = mesh.receiveShadow = true;
            pivot.add(mesh);
        }
        // Seen from both the garden and the rotunda, so in neither one's group.
        kit.root.add(pivot);
        return { pivot, s };
    });
    const doors = { open: 0, leaves };
    const turnDoors = () => {
        const k = doors.open * doors.open * (3 - 2 * doors.open);
        for (const { pivot, s } of leaves) pivot.rotation.y = s * k * 1.62;
    };
    turnDoors();
    animators.push({
        x: -52, z: 0, radius: 60,
        update: (t, dt, x, z) => {
            const d = Math.hypot(x + 52, z);
            const want = d < 9.5 ? 1 : d > 12 ? 0 : doors.want || 0;
            doors.want = want;
            if (want === doors.open) return false;
            doors.open = want > doors.open ? Math.min(1, doors.open + dt / 1.7) : Math.max(0, doors.open - dt / 2.4);
            turnDoors();
            return true;
        }
    }, {
        // Clouds, water and spray, while the visitor can see them.
        x: -72, z: 0, radius: 26,
        update: (t) => {
            sky.uniforms.uTime.value = t;
            water.uniforms.uTime.value = t;
            jets.material.uniforms.uTime.value = t;
            return true;
        }
    });
    return { doors, sky, jets };

}

/** The front windows: the garden mirrored in them by day, lamplight behind them by night. */
function facadeGlass(garden) {
    return new THREE.ShaderMaterial({
        toneMapped: false, uniforms: { uMap: { value: garden }, uNight: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
            uniform sampler2D uMap; uniform float uNight; varying vec2 vUv;
            void main() {
                vec3 day = texture2D(uMap, vUv).rgb * vec3(0.42, 0.5, 0.58);
                float up = clamp(vUv.y, 0.0, 1.0);
                float glow = 0.42 + 0.75 * exp(-pow((up - 0.62) / 0.34, 2.0));
                vec3 night = vec3(1.0, 0.60, 0.26) * glow;
                gl_FragColor = vec4(mix(day, night, uNight), 1.0);
                #include <colorspace_fragment>
            }`
    });
}

const NOISE = /* glsl */ `
    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }`;

function waterMaterial() {
    return new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uNight: { value: 0 } },
        vertexShader: /* glsl */ `
            varying vec3 vW;
            void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: /* glsl */ `
            uniform float uTime; uniform float uNight; varying vec3 vW;
            ${NOISE}
            float wave(vec2 p) {
                float r = length(p - vec2(-76.0, 0.0));
                return 0.35 * sin(r * 9.0 - uTime * 5.0) * exp(-r * 0.45) + noise(p * 5.0 + uTime * 0.8) + 0.5 * noise(p * 11.0 - uTime * 1.1);
            }
            void main() {
                vec2 e = vec2(0.03, 0.0);
                float h = wave(vW.xz);
                vec3 n = normalize(vec3(h - wave(vW.xz + e.xy), 1.1, h - wave(vW.xz + e.yx)));
                vec3 v = normalize(cameraPosition - vW);
                vec3 r = reflect(-v, n);
                float f = 0.06 + 0.94 * pow(1.0 - max(dot(n, v), 0.0), 4.0);
                vec3 sky = mix(vec3(0.80, 0.87, 0.92), vec3(0.24, 0.44, 0.72), clamp(r.y, 0.0, 1.0));
                float glint = pow(max(dot(r, normalize(vec3(-0.62, 0.62, 0.48))), 0.0), 180.0);
                vec3 c = mix(vec3(0.07, 0.20, 0.20), sky * 0.8, f) + glint * 0.8;
                c = mix(c, vec3(0.012, 0.022, 0.035) + f * vec3(0.05, 0.055, 0.075), uNight);
                gl_FragColor = vec4(c, 1.0);
                #include <colorspace_fragment>
            }`
    });
}

/** The fountain's spray: drops on ballistic arcs, computed on the GPU. */
function jetPoints() {
    const N = 1500;
    const seed = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
        seed[i * 4] = (i * 0.61803) % 1;                    // phase
        seed[i * 4 + 1] = (i * 0.7548) % 1;                 // spread
        seed[i * 4 + 2] = i % 12;                           // which jet
        seed[i * 4 + 3] = i < 420 ? 0 : i < 960 ? 1 : 2;    // centre plume, ring of jets, overflow
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { uTime: { value: 0 }, uGain: { value: 1 }, uScale: { value: 700 } },
        vertexShader: /* glsl */ `
            uniform float uTime; uniform float uScale; attribute vec4 aSeed; varying float vA;
            void main() {
                float a, v, up, y0, r0, life;
                float jitter = (aSeed.y - 0.5);
                if (aSeed.w < 0.5) { a = aSeed.y * 6.283; v = 0.28 + 0.12 * jitter; up = 3.7; y0 = 2.3; r0 = 0.02; life = 1.0; }
                else if (aSeed.w < 1.5) { a = aSeed.z / 12.0 * 6.283 + jitter * 0.05; v = -2.05 + jitter * 0.1; up = 4.3; y0 = 0.5; r0 = 2.7; life = 0.86; }
                else { a = aSeed.y * 6.283; v = 0.35; up = 0.0; y0 = 1.62; r0 = 1.22; life = 0.5; }
                float t = fract(aSeed.x + uTime / life) * life;
                float r = r0 + v * t;
                vec3 p = vec3(cos(a) * r, y0 + up * t - 4.9 * t * t, sin(a) * r);
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_Position = projectionMatrix * mv;
                gl_PointSize = clamp(uScale * (0.022 + 0.02 * aSeed.y) / max(0.3, -mv.z), 1.0, 14.0);
                vA = (0.35 + 0.4 * aSeed.x) * smoothstep(0.0, 0.08, t) * smoothstep(life, life * 0.8, t);
            }`,
        fragmentShader: /* glsl */ `
            uniform float uGain; varying float vA;
            void main() {
                float a = smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5)) * vA;
                if (a < 0.01) discard;
                gl_FragColor = vec4(vec3(0.93, 0.97, 1.0) * uGain, a);
                #include <colorspace_fragment>
            }`
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.userData.noPick = true;
    return points;
}
