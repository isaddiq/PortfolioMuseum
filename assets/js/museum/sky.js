// The sky over the garden, all of it drawn by code: drifting cloud and a low
// sun by day; by night the Milky Way with its dust lanes, nebulae, distant
// galaxies, several thousand stars and the Moon. It has the colours of the
// night sky on the classic site (navy, with blue, violet and rose cloud).
//
// The deep sky takes far too much arithmetic to repeat every frame, so it is
// worked out once, a tile at a time, into a cube of six pictures around the
// visitor. The brightest stars are points of their own, so they stay sharp
// and twinkle, and the Moon is a lit globe wearing NASA's colour and relief
// maps of the near side (Lunar Reconnaissance Orbiter, CGI Moon Kit).

import * as THREE from 'three';

/** Where the Moon stands: over the left wing as one arrives. */
export const MOON_DIR = new THREE.Vector3(0.83, 0.4, -0.4).normalize();
const MOON_SIZE = Math.tan(THREE.MathUtils.degToRad(2.9));    // larger than life, as it feels
const TILES = 4;                                              // per side of a cube face

const NOISE2 = /* glsl */ `
    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }`;

const NOISE_SIZE = 64;

const DEEP_SKY = /* glsl */ `
    precision highp float;
    varying vec2 vP;
    uniform int uFace;
    uniform float uTexel;

    uniform mediump sampler3D uNoise;
    uniform vec3 uCloudAt[7];
    uniform vec3 uCloudTint[7];
    uniform vec2 uCloudShape[7];
    uniform vec3 uGalaxyAt[4];
    uniform vec3 uGalaxyUp[4];
    uniform vec3 uGalaxyShape[4];

    vec3 hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
    /** Smooth noise, read from a small block of random numbers (${NOISE_SIZE} to a side, repeating). */
    float noise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        return textureLod(uNoise, (i + f + 0.5) / ${NOISE_SIZE}.0, 0.0).r;
    }
    const mat3 TURN = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
    float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * noise(p); p = TURN * p * 2.04 + 11.3; a *= 0.5; } return s; }
    float ridge(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * (1.0 - abs(noise(p) * 2.0 - 1.0)); p = TURN * p * 2.11 + 5.7; a *= 0.5; } return s; }

    const vec3 CORE = vec3(0.795, 0.365, 0.484);              // towards the heart of the galaxy
    const vec3 POLE = vec3(-0.505, -0.082, 0.859);            // square to the Milky Way

    /** A spiral galaxy seen at a slant. */
    vec3 galaxy(vec3 d, vec3 c, vec3 up, float size, float tilt, float wind) {
        const vec3 tint = vec3(0.64, 0.77, 1.0);
        vec3 u = normalize(cross(up, c)), v = cross(c, u);
        vec2 p = vec2(dot(d, u), dot(d, v) / tilt) / size;
        float r = length(p);
        float a = atan(p.y, p.x);
        float arm = pow(0.5 + 0.5 * cos(2.0 * (a - wind * log(r + 0.03))), 2.4);
        float clump = 0.55 + 0.9 * fbm(vec3(p * 9.0, size * 90.0));
        float disc = exp(-r * 3.4) * smoothstep(1.6, 0.4, r);
        float core = exp(-dot(p, p) * 90.0) * 1.5 + exp(-r * 13.0) * 0.55;
        return step(0.98, dot(d, c)) * (tint * disc * (0.16 + 1.05 * arm) * clump * 0.62 + vec3(1.0, 0.86, 0.66) * core * 0.72);
    }

    /** Stars on a lattice of random places; the denser the lattice, the fainter they are. */
    vec3 stars(vec3 d, float cells, float chance, float gain, float seed) {
        vec3 id = floor(d * cells);
        vec3 r = hash3(id + seed);
        if (r.x > chance) return vec3(0.0);
        vec3 at = normalize(id + 0.25 + 0.5 * hash3(id + seed + 19.7));
        float off = length(cross(d, at)) / uTexel;
        float mag = pow(r.y, 9.0);
        float light = exp(-off * off * 1.35) * (0.13 + 1.6 * mag);
        vec3 tint = r.z < 0.2 ? vec3(1.0, 0.76, 0.56) : r.z < 0.5 ? vec3(1.0, 0.95, 0.86) : vec3(0.72, 0.84, 1.0);
        return tint * light * gain;
    }

    void main() {
        vec2 p = vP;
        vec3 d = uFace == 0 ? vec3(1.0, -p.y, -p.x) : uFace == 1 ? vec3(-1.0, -p.y, p.x) : uFace == 2 ? vec3(p.x, 1.0, p.y)
            : uFace == 3 ? vec3(p.x, -1.0, -p.y) : uFace == 4 ? vec3(p.x, -p.y, 1.0) : vec3(-p.x, -p.y, -1.0);
        d = normalize(d);
        if (d.y < -0.25) { gl_FragColor = vec4(0.012, 0.02, 0.04, 1.0); return; }

        // Two rounds of folding turn plain noise into drawn-out filaments.
        vec3 w = vec3(fbm(d * 2.1 + 3.1), fbm(d * 2.1 + 17.4), fbm(d * 2.1 + 41.9)) - 0.5;
        vec3 fold = vec3(fbm(d * 3.0 + w * 3.4 + 7.0), fbm(d * 3.0 + w * 3.4 + 29.0), fbm(d * 3.0 + w * 3.4 + 53.0)) - 0.5;

        float h = max(d.y, 0.0);
        vec3 col = mix(vec3(0.0085, 0.0165, 0.042), vec3(0.0026, 0.0058, 0.0165), pow(h, 0.6));

        // The Milky Way: a band of unresolved stars, brighter and warmer at the core.
        float b = dot(d, normalize(POLE)) + 0.09 * w.x + 0.05 * fold.y;
        float toCore = max(dot(d, normalize(CORE)), 0.0);
        float width = 0.16 + 0.11 * pow(toCore, 6.0);
        float band = exp(-b * b / (width * width));
        float grain = fbm(d * 7.0 + fold * 2.2);
        float river = band * smoothstep(0.26, 0.84, grain + 0.10);
        // Dust: dark lanes down the middle, torn into threads.
        float lane = exp(-pow((b + 0.018 + 0.10 * fold.z) / 0.062, 2.0));
        float threads = ridge(d * 5.2 + fold * 3.0);
        float fine = ridge(d * 11.0 + fold * 4.5 + 9.0);
        float dust = clamp(lane * smoothstep(0.46, 0.86, threads * 0.72 + fine * 0.34) * 1.05 + band * smoothstep(0.66, 0.95, threads * 0.5 + fine * 0.5) * 0.75, 0.0, 0.84);
        vec3 milk = mix(vec3(0.050, 0.078, 0.150), vec3(0.205, 0.140, 0.098), pow(toCore, 7.0));
        milk = mix(milk, vec3(0.115, 0.066, 0.140), 0.55 * smoothstep(0.45, 0.72, fbm(d * 3.3 + 71.0)));
        col += milk * river * (0.62 + 1.5 * pow(toCore, 9.0));

        // Nebulae, in the colours of the classic site.
        // Each is a patch of sky filled with drawn-out, folded cloud.
        vec3 neb = vec3(0.0);
        for (int i = 0; i < 7; i++) {
            // The patch itself is pulled out of shape, so none of them looks round.
            float reach = 1.0 - smoothstep(0.0, uCloudShape[i].x * 1.25, length(d - uCloudAt[i] + fold * 1.5 + w * 0.9));
            vec3 q = d * 2.6 + fold * 0.95 + uCloudShape[i].y;
            float body = fbm(q);
            float wisps = ridge(q * 1.7 + fold * 1.3);
            neb += uCloudTint[i] * reach * reach * (3.0 - 2.0 * reach) * smoothstep(0.50, 0.98, body * 0.80 + wisps * 0.46 + reach * 0.10);
        }
        col += neb * 0.62;
        col *= 1.0 - dust;

        // Stars: a fine dust of them in the band, and brighter ones everywhere.
        float clear = 1.0 - dust * 0.85;
        vec3 s = stars(d, 210.0, 0.05 + 0.50 * river, 0.24, 3.0) + stars(d, 120.0, 0.07 + 0.20 * river, 0.46, 71.0) + stars(d, 58.0, 0.11, 0.85, 137.0);
        col += s * clear;

        // Galaxies far beyond.
        for (int i = 0; i < 4; i++) col += galaxy(d, uGalaxyAt[i], uGalaxyUp[i], uGalaxyShape[i].x, uGalaxyShape[i].y, uGalaxyShape[i].z);

        // The air: stars fade into the glow along the horizon.
        float low = exp(-h * 7.5);
        col = mix(col, vec3(0.015, 0.027, 0.058), low * 0.88);
        gl_FragColor = vec4(col, 1.0);
    }`;

/** Nebulae (the classic site's colours) and far galaxies: where they are, how large, and their tint. */
function deepThings() {
    const v = (x, y, z) => new THREE.Vector3(x, y, z);
    const clouds = [
        [v(0.55, 0.72, -0.12), v(0.026, 0.076, 0.205), 0.72, 1.7],
        [v(0.62, 0.34, 0.86), v(0.105, 0.046, 0.150), 0.62, 23.1],
        [v(0.90, 0.30, 0.13), v(0.150, 0.040, 0.082), 0.40, 9.4],
        [v(0.28, 0.30, 0.95), v(0.130, 0.074, 0.058), 0.52, 37.0],
        [v(0.35, 0.42, -0.90), v(0.016, 0.076, 0.090), 0.60, 51.2],
        [v(-0.75, 0.50, 0.30), v(0.040, 0.050, 0.165), 0.80, 14.8],
        [v(-0.60, 0.55, -0.55), v(0.120, 0.038, 0.095), 0.50, 57.7]
    ];
    const galaxies = [
        [v(0.80, 0.47, -0.02), v(0.4, 0.8, 0.5), v(0.046, 0.42, 2.6)],
        [v(0.55, 0.33, -0.72), v(-0.5, 0.7, -0.1), v(0.036, 0.62, -2.9)],
        [v(-0.70, 0.45, -0.20), v(0.2, 0.8, 0.6), v(0.055, 0.30, 2.3)],
        [v(0.12, 0.96, -0.16), v(0.7, 0.1, 0.6), v(0.050, 0.66, 2.7)]
    ];
    return {
        uCloudAt: { value: clouds.map((c) => c[0].normalize()) },
        uCloudTint: { value: clouds.map((c) => c[1]) },
        uCloudShape: { value: clouds.map((c) => new THREE.Vector2(c[2], c[3])) },
        uGalaxyAt: { value: galaxies.map((g) => g[0].normalize()) },
        uGalaxyUp: { value: galaxies.map((g) => g[1]) },
        uGalaxyShape: { value: galaxies.map((g) => g[2]) }
    };
}

/** A repeating block of random numbers for the shader to read its noise from. */
function noiseBlock() {
    const data = new Uint8Array(NOISE_SIZE ** 3);
    let seed = 4111;
    for (let i = 0; i < data.length; i++) data[i] = (seed = (seed * 16807) % 2147483647) >> 16;
    const tex = new THREE.Data3DTexture(data, NOISE_SIZE, NOISE_SIZE, NOISE_SIZE);
    tex.format = THREE.RedFormat;
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
    tex.unpackAlignment = 1;
    tex.needsUpdate = true;
    return tex;
}

/** A shader that follows the eye: the sky is always as far away as can be. */
const AT_INFINITY = /* glsl */ `
    varying vec3 vDir;
    void main() {
        vDir = position;
        vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
        gl_Position = p.xyww;
    }`;

export function createSky() {
    const shared = { uTime: { value: 0 }, uNight: { value: 0 }, uDeep: { value: null }, uReady: { value: 0 } };
    const group = new THREE.Group();
    group.name = 'sky';

    // --- The dome -------------------------------------------------------------------
    const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
        uniforms: { ...shared, uMoon: { value: MOON_DIR } },
        vertexShader: AT_INFINITY,
        fragmentShader: /* glsl */ `
            uniform float uTime; uniform float uNight; uniform float uReady; uniform vec3 uMoon;
            uniform samplerCube uDeep; varying vec3 vDir;
            ${NOISE2}
            void main() {
                vec3 d = normalize(vDir);
                float h = max(d.y, 0.0);
                vec3 day = vec3(0.0), night = vec3(0.0);
                if (uNight < 1.0) {
                    day = mix(vec3(0.80, 0.86, 0.90), vec3(0.17, 0.37, 0.70), pow(h, 0.55));
                    vec3 sunDir = normalize(vec3(-0.62, 0.62, 0.48));
                    float sun = max(dot(d, sunDir), 0.0);
                    day += vec3(1.0, 0.82, 0.55) * (0.22 * pow(sun, 6.0) + 0.5 * pow(sun, 90.0));
                    vec2 uv = d.xz / (h + 0.22);
                    vec2 drift = uTime * vec2(0.006, 0.0025);
                    float c = fbm(uv * 1.15 + drift);
                    float lit = fbm(uv * 1.15 + drift + sunDir.xz * 0.12);
                    float cloud = smoothstep(0.48, 0.78, c) * smoothstep(0.0, 0.22, h);
                    day = mix(day, mix(vec3(0.74, 0.78, 0.84), vec3(1.0, 0.98, 0.94), clamp(0.6 + (c - lit) * 3.0, 0.0, 1.0)), cloud * 0.88);
                }
                if (uNight > 0.0) {
                    night = mix(vec3(0.012, 0.022, 0.05), vec3(0.003, 0.006, 0.017), pow(h, 0.5));
                    if (uReady > 0.0) night = mix(night, textureCube(uDeep, d).rgb, uReady);
                    // Moonlight scattered in the air drowns the faintest things near it.
                    float m = max(dot(d, uMoon), 0.0);
                    night = night * (1.0 - 0.5 * pow(m, 60.0)) + vec3(0.030, 0.042, 0.075) * pow(m, 46.0) + vec3(0.010, 0.016, 0.032) * pow(m, 7.0);
                }
                vec3 col = mix(day, night, uNight);
                col += (hash(gl_FragCoord.xy) - 0.5) * 0.0022;
                gl_FragColor = vec4(max(col, 0.0), 1.0);
                #include <colorspace_fragment>
            }`
    }));
    dome.frustumCulled = false;
    dome.renderOrder = -10;
    group.add(dome);

    const bright = brightStars(shared);
    const moon = moonDisc(shared);
    group.add(bright, moon);
    group.traverse((o) => { o.userData.noPick = true; });

    // --- Working out the deep sky ------------------------------------------------------
    let target = null;
    let done = 0;
    let studio = null;
    let compiled = false;
    const total = 6 * TILES * TILES;

    function open(size) {
        target = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false });
        shared.uDeep.value = target.texture;
        const material = new THREE.ShaderMaterial({
            uniforms: { uFace: { value: 0 }, uTexel: { value: 2 / size }, uNoise: { value: noiseBlock() }, ...deepThings() }, depthTest: false, depthWrite: false, toneMapped: false,
            vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
            fragmentShader: DEEP_SKY
        });
        const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
        quad.frustumCulled = false;
        const scene = new THREE.Scene();
        scene.add(quad);
        studio = { scene, quad, material, camera: new THREE.Camera(), size };
    }

    return {
        group,
        uniforms: shared,
        get ready() { return done >= total; },
        /** Work out the next few tiles. True while there are more to come. */
        bake(renderer, tiles = 1, size = 1024) {
            if (done >= total) return false;
            if (!target) {
                open(size);
                // A long shader: let the driver build it in its own time.
                const was = renderer.getRenderTarget();
                renderer.setRenderTarget(target, 0);
                renderer.compileAsync(studio.scene, studio.camera).catch(() => null).then(() => { compiled = true; });
                renderer.setRenderTarget(was);
            }
            if (!compiled) return true;
            const before = { target: renderer.getRenderTarget(), autoClear: renderer.autoClear, shadows: renderer.shadowMap.autoUpdate };
            renderer.autoClear = false;
            renderer.shadowMap.autoUpdate = false;
            const step = studio.size / TILES;
            for (let i = 0; i < tiles && done < total; i++, done++) {
                const face = Math.floor(done / (TILES * TILES));
                const k = done % (TILES * TILES);
                studio.material.uniforms.uFace.value = face;
                target.scissorTest = true;
                target.scissor.set((k % TILES) * step, Math.floor(k / TILES) * step, step, step);
                renderer.setRenderTarget(target, face);
                renderer.render(studio.scene, studio.camera);
            }
            renderer.setRenderTarget(before.target);
            renderer.autoClear = before.autoClear;
            renderer.shadowMap.autoUpdate = before.shadows;
            if (done >= total) {
                shared.uReady.value = 1;
                studio.quad.geometry.dispose();
                studio.material.uniforms.uNoise.value.dispose();
                studio.material.dispose();
                studio = null;
            }
            return done < total;
        },
        setViewport(heightPx) { bright.material.uniforms.uPx.value = heightPx; },
        /** A pane through which the same sky is seen from indoors. */
        pane(geometry) {
            const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
                transparent: true, depthWrite: false, toneMapped: false, uniforms: shared,
                vertexShader: 'varying vec3 vDir; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vDir = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w; }',
                fragmentShader: /* glsl */ `
                    uniform samplerCube uDeep; uniform float uNight; uniform float uReady; varying vec3 vDir;
                    void main() {
                        gl_FragColor = vec4(textureCube(uDeep, normalize(vDir)).rgb, uNight * uReady);
                        #include <colorspace_fragment>
                    }`
            }));
            mesh.userData.noPick = true;
            return mesh;
        }
    };
}

/** The stars one could name: sharp points with a little colour, twinkling low down. */
function brightStars(shared) {
    const N = 620;
    const place = new Float32Array(N * 3);
    const look = new Float32Array(N * 4);
    let seed = 20117;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const colours = [[0.66, 0.78, 1], [0.82, 0.9, 1], [1, 0.98, 0.94], [1, 0.9, 0.72], [1, 0.74, 0.5]];
    const tint = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
        const y = -0.02 + rand() * 1.02;
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(Math.max(0, 1 - y * y));
        const v = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
        if (v.dot(MOON_DIR) > 0.993) v.negate().setY(Math.abs(v.y));
        v.toArray(place, i * 3);
        const m = Math.pow(1 - i / N, 5);                 // few bright, many faint
        look.set([0.3 + 1.9 * m, rand() * 6.283, 0.7 + rand() * 1.6, i < 9 ? 1 : 0], i * 4);
        tint.set(colours[Math.floor(rand() * colours.length)], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(place, 3));
    geo.setAttribute('aLook', new THREE.BufferAttribute(look, 4));
    geo.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
    const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
        uniforms: { ...shared, uPx: { value: 720 } },
        vertexShader: /* glsl */ `
            uniform float uTime; uniform float uPx; attribute vec4 aLook; attribute vec3 aTint; varying vec3 vC; varying float vSpike;
            void main() {
                vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position * 10.0, 1.0);
                gl_Position = p.xyww;
                float low = 1.0 - smoothstep(0.0, 0.55, position.y);
                float twinkle = 1.0 - (0.10 + 0.34 * low) * (0.5 + 0.5 * sin(uTime * aLook.z * 3.1 + aLook.y) * sin(uTime * aLook.z * 1.7 + aLook.y * 2.3));
                vC = aTint * aLook.x * twinkle * smoothstep(-0.01, 0.16, position.y);
                vSpike = aLook.w;
                gl_PointSize = uPx / 720.0 * (3.6 + 3.4 * aLook.x + aLook.w * 16.0);
            }`,
        fragmentShader: /* glsl */ `
            uniform float uNight; varying vec3 vC; varying float vSpike;
            void main() {
                vec2 p = gl_PointCoord * 2.0 - 1.0;
                float r2 = dot(p, p);
                if (r2 > 1.0) discard;
                float edge = 1.0 - r2;
                float k = vSpike > 0.5 ? 70.0 : 9.0;
                float light = exp(-r2 * k) * 1.5 + 0.10 * exp(-r2 * k * 0.18) * edge;
                // The very brightest show a fine cross, as they do through a telescope.
                light += vSpike * 0.30 * edge * edge * (exp(-abs(p.x) * 34.0) + exp(-abs(p.y) * 34.0)) * exp(-r2 * 3.2);
                gl_FragColor = vec4(vC * light * uNight, 1.0);
                #include <colorspace_fragment>
            }`
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = -9;
    return points;
}

/** The Moon, a few days short of full, so its craters stand out along one edge. */
function moonDisc(shared) {
    const blank = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    blank.needsUpdate = true;
    const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, toneMapped: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: { ...shared, uFaceMap: { value: blank }, uRelief: { value: blank }, uShown: { value: 0 } },
        vertexShader: /* glsl */ `
            varying vec2 vP;
            void main() {
                vP = position.xy;
                vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(mat3(modelMatrix) * position + modelMatrix[3].xyz, 1.0);
                gl_Position = p.xyww;
            }`,
        fragmentShader: /* glsl */ `
            uniform sampler2D uFaceMap; uniform sampler2D uRelief; uniform float uNight; uniform float uShown; varying vec2 vP;
            void main() {
                float r = length(vP);
                float px = fwidth(r);
                float disc = 1.0 - smoothstep(1.0 - px, 1.0 + px * 0.5, r);
                vec3 col = vec3(0.0);
                if (disc > 0.0) {
                    vec2 q = vP / max(1.0, r + 0.0005);
                    // Tipped as it looks when rising.
                    vec2 t = mat2(0.906, -0.423, 0.423, 0.906) * q;
                    vec3 n = vec3(t, sqrt(max(0.0, 1.0 - dot(t, t))));
                    vec2 uv = vec2(atan(n.x, n.z), asin(clamp(n.y, -1.0, 1.0))) / 3.14159265 + 0.5;
                    vec2 gx = vec2(dFdx(vP.x), 0.0) * 0.32, gy = vec2(0.0, dFdy(vP.y)) * 0.32;
                    vec3 albedo = textureGrad(uFaceMap, uv, gx, gy).rgb;
                    vec3 rel = textureGrad(uRelief, uv, gx, gy).xyz * 2.0 - 1.0;
                    vec3 east = normalize(vec3(n.z, 0.0, -n.x) + vec3(1e-4, 0.0, 0.0));
                    vec3 north = cross(n, east);
                    vec3 bumped = normalize(east * rel.x + north * rel.y + n * max(rel.z, 0.05));
                    vec3 sun = normalize(vec3(0.60, 0.26, 0.76));
                    float mu0 = max(dot(bumped, sun), 0.0) * smoothstep(-0.02, 0.10, dot(n, sun));
                    // Lunar soil sends light back the way it came, so the full disc looks flat, not round.
                    float light = 2.0 * mu0 / (mu0 + max(n.z, 0.0) + 0.06);
                    albedo = pow(albedo, vec3(1.45)) * vec3(1.02, 1.0, 0.95);
                    col = albedo * light * 1.75 + albedo * vec3(0.012, 0.017, 0.028);
                    // The night air in front of it, which its dark side shows as well.
                    col += vec3(0.036, 0.052, 0.098) * (1.0 - min(light, 1.0));
                }
                float halo = max(r - 0.92, 0.0);
                vec3 glow = vec3(0.62, 0.74, 1.0) * (0.085 * exp(-halo * 3.4) + 0.03 * exp(-halo * 0.95)) * smoothstep(6.0, 3.0, r) * (1.0 - disc);
                gl_FragColor = vec4((col * disc + glow) * uNight * uShown, disc * uNight * uShown);
                #include <colorspace_fragment>
            }`
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), mat);
    mesh.position.copy(MOON_DIR).multiplyScalar(10);
    mesh.scale.setScalar(10 * MOON_SIZE);
    mesh.lookAt(0, 0, 0);
    mesh.frustumCulled = false;
    mesh.renderOrder = -8;
    const loader = new THREE.TextureLoader();
    Promise.all(['color', 'normal'].map((k) => loader.loadAsync(`assets/museum/textures/moon-${k}.webp`))).then(([color, relief]) => {
        color.colorSpace = THREE.SRGBColorSpace;
        for (const t of [color, relief]) t.anisotropy = 4;
        mat.uniforms.uFaceMap.value = color;
        mat.uniforms.uRelief.value = relief;
        mat.uniforms.uShown.value = 1;
    }).catch((error) => console.warn('The Moon is behind a cloud', error));
    return mesh;
}
