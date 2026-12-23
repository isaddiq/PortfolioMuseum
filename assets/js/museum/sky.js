// The sky over the garden, all of it drawn by code: heaped cloud and a low
// sun by day, and two Earths colliding at any hour; by night the Milky Way with its dust lanes, nebulae, distant
// galaxies, several thousand stars and the Moon. It has the colours of the
// night sky on the classic site (navy, with blue, violet and rose cloud).
//
// The deep sky and the clouds take far too much arithmetic to repeat every
// frame, so each is worked out once, a tile at a time, into a cube of six pictures around the
// visitor. The brightest stars are points of their own, so they stay sharp
// and twinkle, and the Moon is a lit globe wearing NASA's colour and relief
// maps of the near side (Lunar Reconnaissance Orbiter, CGI Moon Kit).

import * as THREE from 'three';

/** Where the Moon stands: high above the dome's left shoulder as one arrives, clear of the roof, on a phone too. */
export const MOON_DIR = new THREE.Vector3(0.814, 0.545, -0.203).normalize();
/** Where the two Earths stand on a wide screen, to the right of the museum. */
const EARTHS_DIR = new THREE.Vector3(0.7127, 0.3987, 0.5771);
const EARTHS_DIR_TALL = new THREE.Vector3(0.815, 0.530, 0.215);      // on a phone held upright, beside the top of the dome
const asGlsl = (v) => `vec3(${v.toArray().map((x) => x.toFixed(4)).join(', ')})`;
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

/** The uniforms every part of the sky shares, as declared in a shader. */
const SKY_UNIFORMS = /* glsl */ `
    uniform float uTime; uniform float uNight; uniform float uReady; uniform float uPuffsReady;
    uniform vec3 uMoon; uniform samplerCube uDeep; uniform samplerCube uPuffs;`;

const SUNWARD = 'normalize(vec3(-0.62, 0.62, 0.48))';

/** The sky by day and by night, for the dome and for whatever is laid over it. */
const AIR = /* glsl */ `
    vec3 dayAir(vec3 d) {
        float h = max(d.y, 0.0);
        vec3 day = mix(vec3(0.50, 0.69, 0.87), vec3(0.105, 0.285, 0.66), smoothstep(0.0, 0.42, pow(h, 0.8)));
        day = mix(day, vec3(0.034, 0.125, 0.41), smoothstep(0.25, 1.0, h));
        day = mix(day, vec3(0.86, 0.85, 0.80), 0.62 * exp(-h * 15.0));      // haze on the horizon
        float sun = max(dot(d, ${SUNWARD}), 0.0);
        return day + vec3(1.0, 0.82, 0.55) * (0.16 * pow(sun, 6.0) + 0.5 * pow(sun, 90.0) + 6.0 * smoothstep(0.99955, 0.99985, sun));
    }
    /** Clouds, worked out once and carried slowly across: colour, and how much of the sky they hide. */
    vec4 cloudsAt(vec3 d) {
        if (uPuffsReady <= 0.0 || d.y <= 0.0) return vec4(0.0);
        float a = 0.15 * sin(uTime * 0.014), c = cos(a), s = sin(a);
        vec4 k = textureCube(uPuffs, vec3(c * d.x - s * d.z, d.y, s * d.x + c * d.z));
        return vec4(k.rgb * k.rgb * 1.25, k.a) * uPuffsReady;
    }
    vec3 nightAir(vec3 d) {
        vec3 night = mix(vec3(0.012, 0.022, 0.05), vec3(0.003, 0.006, 0.017), pow(max(d.y, 0.0), 0.5));
        if (uReady > 0.0) night = mix(night, textureCube(uDeep, d).rgb, uReady);
        // Moonlight scattered in the air drowns the faintest things near it.
        float m = max(dot(d, uMoon), 0.0);
        return night * (1.0 - 0.5 * pow(m, 60.0)) + vec3(0.030, 0.042, 0.075) * pow(m, 46.0) + vec3(0.010, 0.016, 0.032) * pow(m, 7.0);
    }
    vec3 skyAt(vec3 d) {
        vec3 day = vec3(0.0), night = vec3(0.0);
        if (uNight < 1.0) { vec4 k = cloudsAt(d); day = dayAir(d) * (1.0 - k.a) + k.rgb; }
        if (uNight > 0.0) night = nightAir(d);
        return mix(day, night, uNight);
    }`;

/**
 * For the Moon and the Earths, drawn over the dome. By day the clouds pass in
 * front of them. They are laid over the sky in linear light, whichever colour
 * space the frame is kept in: that is what makes High and Fast look alike.
 */
const LAID = /* glsl */ `
    vec4 laidOver(vec3 col, float alpha, vec3 d) {
        float clear = 1.0 - cloudsAt(d).a * (1.0 - uNight);
        col *= clear; alpha *= clear;
        vec3 behind = skyAt(d);
        return vec4(linearToOutputTexel(vec4(behind * (1.0 - alpha) + col, 1.0)).rgb - linearToOutputTexel(vec4(behind, 1.0)).rgb * (1.0 - alpha), alpha);
    }`;

/** Square to the screen, not to the line of sight, so that a globe is round even at the edge of a wide view. */
const IN_VIEW = /* glsl */ `
    vec3 inView(vec3 at) {
        vec3 c = mat3(viewMatrix) * modelMatrix[3].xyz;
        return c + at * length(modelMatrix[0].xyz) * max(-c.z, 0.0) * 0.1;
    }`;

const NOISE_SIZE = 64;

const NOISE3 = /* glsl */ `
    uniform mediump sampler3D uNoise;
    vec3 hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
    /** Smooth noise, read from a small block of random numbers (${NOISE_SIZE} to a side, repeating). */
    float noise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        return textureLod(uNoise, (i + f + 0.5) / ${NOISE_SIZE}.0, 0.0).r;
    }
    const mat3 TURN = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
    float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * noise(p); p = TURN * p * 2.04 + 11.3; a *= 0.5; } return s; }
    float ridge(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * (1.0 - abs(noise(p) * 2.0 - 1.0)); p = TURN * p * 2.11 + 5.7; a *= 0.5; } return s; }`;

/** The direction seen at a point of one face of a cube map. */
const FACE_DIR = /* glsl */ `
    vec3 faceDir(vec2 p) {
        return normalize(uFace == 0 ? vec3(1.0, -p.y, -p.x) : uFace == 1 ? vec3(-1.0, -p.y, p.x) : uFace == 2 ? vec3(p.x, 1.0, p.y)
            : uFace == 3 ? vec3(p.x, -1.0, -p.y) : uFace == 4 ? vec3(p.x, -p.y, 1.0) : vec3(-p.x, -p.y, -1.0));
    }`;

const DEEP_SKY = /* glsl */ `
    precision highp float;
    varying vec2 vP;
    uniform int uFace;
    uniform float uTexel;

    uniform vec3 uCloudAt[7];
    uniform vec3 uCloudTint[7];
    uniform vec2 uCloudShape[7];
    uniform vec3 uGalaxyAt[4];
    uniform vec3 uGalaxyUp[4];
    uniform vec3 uGalaxyShape[4];

    ${NOISE3}
    ${FACE_DIR}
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
        vec3 d = faceDir(vP);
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

/**
 * Fair-weather cumulus with flat bases and heaped tops, and thin cirrus far
 * above, followed ray by ray through the air and lit by the afternoon sun.
 */
const DAY_CLOUDS = /* glsl */ `
    precision highp float;
    varying vec2 vP;
    uniform int uFace;
    uniform float uTexel;
    ${NOISE3}
    ${FACE_DIR}
    const float EARTH = 46.0, BASE = 1.0, TOP = 1.95;         // the layer follows the curve of the ground
    float reach(vec3 d, float h) { float b = EARTH * d.y; return -b + sqrt(b * b + h * (h + 2.0 * EARTH)); }
    float fbm3(vec3 p) { return 0.57 * noise(p) + 0.29 * noise(TURN * p * 2.04 + 11.3) + 0.14 * noise(p * 4.2 + 3.7); }
    /** The sky is kept clearest where there is something to see. */
    float parting(vec3 d) { return 0.30 * smoothstep(0.90, 0.985, dot(d, ${asGlsl(MOON_DIR)})) + 0.30 * smoothstep(0.80, 0.955, dot(d, ${asGlsl(EARTHS_DIR)})); }
    float density(vec3 p, bool fine) {
        float h = (length(p + vec3(0.0, EARTH, 0.0)) - EARTH - BASE) / (TOP - BASE);
        if (h < 0.0 || h > 1.0) return 0.0;
        // Where clouds stand, and how high each has grown.
        float plan = 0.68 * noise(vec3(p.x * 0.95 + 5.3, 7.3, p.z * 0.95 + 21.0)) + 0.32 * noise(vec3(p.x * 2.3 + 9.0, 31.0, p.z * 2.3 + 2.0));
        float d = plan - mix(0.555, 0.88, pow(h, 0.85)) - parting(normalize(p));
        if (d < -0.24) return 0.0;
        float heap = fbm3(p * 4.6 + vec3(0.0, 2.0, 0.0));
        d += (heap - 0.5) * 0.52;
        if (fine) d += (fbm3(p * 17.0) - 0.5) * 0.17;
        return smoothstep(0.0, 0.10, d) * smoothstep(0.0, 0.07, h);
    }
    void main() {
        vec3 d = faceDir(vP);
        if (d.y < 0.004) { gl_FragColor = vec4(0.0); return; }
        vec3 sun = ${SUNWARD};
        vec3 far = mix(vec3(0.50, 0.69, 0.87), vec3(0.80, 0.82, 0.82), exp(-d.y * 9.0));
        vec3 col = vec3(0.0);
        float seen = 1.0;                                     // how much still shows through
        float t0 = reach(d, BASE), t1 = min(reach(d, TOP), t0 + 5.0);
        const int STEPS = 72;
        float dt = (t1 - t0) / float(STEPS);
        float t = t0 + dt * fract(sin(dot(vP + float(uFace), vec2(127.1, 311.7))) * 43758.5);
        for (int i = 0; i < STEPS && seen > 0.02; i++, t += dt) {
            vec3 p = d * t;
            float rho = density(p, true);
            if (rho <= 0.0) continue;
            // How much cloud lies between here and the sun.
            float shade = 0.0, s = 0.035;
            for (int k = 0; k < 5; k++) { shade += density(p + sun * s, k < 2) * s; s *= 1.75; }
            float h = clamp((length(p + vec3(0.0, EARTH, 0.0)) - EARTH - BASE) / (TOP - BASE), 0.0, 1.0);
            float light = 0.72 * exp(-shade * 11.0) + 0.28 * exp(-shade * 2.6);
            vec3 c = vec3(1.02, 0.965, 0.88) * light * 0.92 + mix(vec3(0.30, 0.37, 0.48), vec3(0.42, 0.53, 0.70), h) * 0.72;
            c = mix(c, far, 1.0 - exp(-t * 0.075));
            float keep = exp(-rho * dt * 24.0);
            col += c * seen * (1.0 - keep);
            seen *= keep;
        }
        float a = (1.0 - seen) * smoothstep(0.02, 0.13, d.y);
        col *= smoothstep(0.02, 0.13, d.y);
        // Cirrus: ice drawn out in long threads by the wind.
        vec2 q = d.xz * reach(d, 5.0) * 0.17;
        q = mat2(0.86, 0.51, -0.51, 0.86) * q;
        float bend = fbm(vec3(q * 0.8, 4.0));
        float veil = fbm(vec3(q.x * 0.8 + bend * 1.6, q.y * 3.6 + bend * 2.2, 9.0));
        float threads = fbm(vec3(q.x * 2.2 + bend * 3.0, q.y * 15.0 + bend * 5.0, 2.0));
        float ice = smoothstep(0.50, 0.78, veil * 0.72 + threads * 0.30) * 0.42 * smoothstep(0.08, 0.4, d.y);
        col += vec3(0.93, 0.95, 0.98) * ice * (1.0 - a);
        a += ice * (1.0 - a);
        gl_FragColor = vec4(sqrt(clamp(col / 1.25, 0.0, 1.0)), a);
    }`;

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
    const shared = { uTime: { value: 0 }, uNight: { value: 0 }, uDeep: { value: null }, uReady: { value: 0 }, uPuffs: { value: null }, uPuffsReady: { value: 0 }, uMoon: { value: MOON_DIR } };
    const group = new THREE.Group();
    group.name = 'sky';

    // --- The dome -------------------------------------------------------------------
    const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
        uniforms: shared,
        vertexShader: AT_INFINITY,
        fragmentShader: /* glsl */ `
            varying vec3 vDir;
            ${SKY_UNIFORMS}
            ${NOISE2}
            ${AIR}
            void main() {
                vec3 col = skyAt(normalize(vDir));
                col += (hash(gl_FragCoord.xy) - 0.5) * mix(0.006, 0.0022, uNight);
                gl_FragColor = vec4(max(col, 0.0), 1.0);
                #include <colorspace_fragment>
            }`
    }));
    dome.frustumCulled = false;
    dome.renderOrder = -10;
    group.add(dome);

    const bright = brightStars(shared);
    const moon = moonDisc(shared);
    const earths = twoEarths(shared);
    group.add(bright, moon, earths);
    group.traverse((o) => { o.userData.noPick = true; });

    // --- Working out the deep sky and the clouds ----------------------------------------
    const noise = { value: null };
    const bakes = {
        night: { map: 'uDeep', ready: 'uReady', shader: DEEP_SKY, type: THREE.HalfFloatType, things: deepThings },
        day: { map: 'uPuffs', ready: 'uPuffsReady', shader: DAY_CLOUDS, type: THREE.UnsignedByteType, things: () => ({}) }
    };
    for (const work of Object.values(bakes)) Object.assign(work, { done: 0, target: null, studio: null, compiled: false });
    const total = 6 * TILES * TILES;

    function open(work, size) {
        work.target = new THREE.WebGLCubeRenderTarget(size, { type: work.type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false });
        shared[work.map].value = work.target.texture;
        noise.value ||= noiseBlock();
        const material = new THREE.ShaderMaterial({
            uniforms: { uFace: { value: 0 }, uTexel: { value: 2 / size }, uNoise: noise, ...work.things() }, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
            vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
            fragmentShader: work.shader
        });
        const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
        quad.frustumCulled = false;
        const scene = new THREE.Scene();
        scene.add(quad);
        work.studio = { scene, quad, material, camera: new THREE.Camera(), size };
    }

    return {
        group,
        uniforms: shared,
        /** Is the sky for this time of day ('day' or 'night') worked out? */
        ready: (which) => bakes[which].done >= total,
        /** Work out the next few tiles of the sky for one time of day. True while there are more to come. */
        bake(renderer, which, tiles = 1, size = 1024) {
            const work = bakes[which];
            if (work.done >= total) return false;
            if (!work.target) {
                open(work, size);
                // A long shader: let the driver build it in its own time.
                const was = renderer.getRenderTarget();
                renderer.setRenderTarget(work.target, 0);
                renderer.compileAsync(work.studio.scene, work.studio.camera).catch(() => null).then(() => { work.compiled = true; });
                renderer.setRenderTarget(was);
            }
            if (!work.compiled) return true;
            const before = { target: renderer.getRenderTarget(), autoClear: renderer.autoClear, shadows: renderer.shadowMap.autoUpdate };
            renderer.autoClear = false;
            renderer.shadowMap.autoUpdate = false;
            const { target, studio } = work;
            const step = studio.size / TILES;
            for (let i = 0; i < tiles && work.done < total; i++, work.done++) {
                const face = Math.floor(work.done / (TILES * TILES));
                const k = work.done % (TILES * TILES);
                studio.material.uniforms.uFace.value = face;
                target.scissorTest = true;
                target.scissor.set((k % TILES) * step, Math.floor(k / TILES) * step, step, step);
                renderer.setRenderTarget(target, face);
                renderer.render(studio.scene, studio.camera);
            }
            renderer.setRenderTarget(before.target);
            renderer.autoClear = before.autoClear;
            renderer.shadowMap.autoUpdate = before.shadows;
            if (work.done >= total) {
                shared[work.ready].value = 1;
                studio.quad.geometry.dispose();
                studio.material.dispose();
                work.studio = null;
                if (Object.values(bakes).every((w) => w.done >= total)) noise.value.dispose();
            }
            return work.done < total;
        },
        setViewport(heightPx, aspect = 1.6) {
            bright.material.uniforms.uPx.value = heightPx;
            earths.userData.stand(aspect);
        },
        /** A pane through which the same sky is seen from indoors. */
        pane(geometry) {
            const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
                transparent: true, depthWrite: false, toneMapped: false, uniforms: shared,
                vertexShader: 'varying vec3 vDir; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vDir = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w; }',
                fragmentShader: /* glsl */ `
                    varying vec3 vDir;
                    ${SKY_UNIFORMS}
                    ${AIR}
                    void main() {
                        gl_FragColor = vec4(skyAt(normalize(vDir)), mix(uPuffsReady, uReady, uNight));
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
            varying vec2 vP; varying vec3 vDir;
            ${IN_VIEW}
            void main() {
                vP = position.xy;
                vec3 v = inView(position);
                vDir = v * mat3(viewMatrix);
                vec4 p = projectionMatrix * vec4(v, 1.0);
                gl_Position = p.xyww;
            }`,
        fragmentShader: /* glsl */ `
            uniform sampler2D uFaceMap; uniform sampler2D uRelief; uniform float uShown; varying vec2 vP; varying vec3 vDir;
            ${SKY_UNIFORMS}
            ${AIR}
            ${LAID}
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
                // By day it is still there: a pale face in the blue, its dark side lost in the air.
                vec3 pale = col * vec3(0.62, 0.61, 0.58) * disc;
                gl_FragColor = laidOver(mix(pale, col * disc + glow, uNight) * uShown, disc * mix(0.25, 1.0, uNight) * uShown, normalize(vDir));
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

/**
 * Across the sky from the Moon: an incursion. Our Earth and its double from
 * another universe have run into each other. Both are lit globes wearing
 * NASA's Blue Marble and its map of city lights under a turning layer of
 * cloud; the other Earth is a mirror image. From where they touch the crust
 * breaks into plates and lifts away from the molten rock beneath, waves run
 * round both worlds, and what is torn loose is flung out across the sky.
 *
 * Units: our Earth's radius. The point where they touch is the origin.
 */
const PAIR = /* glsl */ `
    const vec3 SUN = vec3(0.640, 0.440, 0.630);
    const vec2 AXIS = vec2(0.9336, 0.3584);       // from our Earth to the other
    const float RB = 0.86;
    const float SLANT = 0.31;                     // how far the sheet of debris leans towards us
    const float BEAT = 11.0;                      // seconds from one shock to the next
    vec2 ours(float t) { return -AXIS * (0.965 + 0.012 * sin(t * 0.23)); }
    vec2 theirs(float t) { return AXIS * (RB - 0.035 + 0.012 * sin(t * 0.23)); }`;

function twoEarths(shared) {
    const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    blank.needsUpdate = true;
    const shown = { value: 0 };
    const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, toneMapped: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: { ...shared, uDay: { value: blank }, uSky: { value: blank }, uShown: shown },
        vertexShader: /* glsl */ `
            varying vec2 vP; varying vec3 vDir;
            ${IN_VIEW}
            void main() {
                vP = position.xy;
                vec3 v = inView(position);
                vDir = v * mat3(viewMatrix);
                vec4 p = projectionMatrix * vec4(v, 1.0);
                gl_Position = p.xyww;
            }`,
        fragmentShader: /* glsl */ `
            uniform sampler2D uDay; uniform sampler2D uSky; uniform float uShown;
            varying vec2 vP; varying vec3 vDir;
            ${SKY_UNIFORMS}
            ${NOISE2}
            ${AIR}
            ${LAID}
            ${PAIR}
            vec3 hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
            /** The crust as broken plates: x = distance from the nearest seam, y = a number for each plate. */
            vec2 plates(vec3 x) {
                vec3 i = floor(x), f = fract(x);
                float d1 = 9.0, d2 = 9.0, id = 0.0;
                for (int k = 0; k < 27; k++) {
                    vec3 c = vec3(float(k % 3), float((k / 3) % 3), float(k / 9)) - 1.0;
                    vec3 h = hash3(i + c + 40.0);
                    vec3 r = c + h - f;
                    float d = dot(r, r);
                    if (d < d1) { d2 = d1; d1 = d; id = h.y; } else if (d < d2) d2 = d;
                }
                return vec2(sqrt(d2) - sqrt(d1), fract(id * 7.31));
            }
            /** Molten rock, from dull red to white. */
            vec3 molten(float heat) {
                return vec3(1.45, 0.20, 0.018) * smoothstep(0.02, 0.55, heat) + vec3(0.65, 0.62, 0.10) * smoothstep(0.42, 0.90, heat) + vec3(0.3, 0.55, 0.62) * smoothstep(0.82, 1.25, heat);
            }
            vec3 halo(vec2 p) {
                float r = length(p), air = max(r - 1.0, 0.0);
                float sunward = dot(p / max(r, 0.001), normalize(SUN.xy)) * 0.5 + 0.5;
                return vec3(0.22, 0.50, 1.0) * (0.50 * exp(-air * 26.0) + 0.07 * exp(-air * 7.0)) * (0.10 + 0.90 * sunward * sunward) * smoothstep(1.9, 1.3, r);
            }
            /** The living surface: ground, sea, cloud, dusk and city lights. */
            vec3 surface(vec3 n, float px, float spin, float tilt, float side, float hurt) {
                float c = cos(tilt), s = sin(tilt);
                vec3 g = vec3(c * n.x + s * n.y, -s * n.x + c * n.y, n.z);
                g = vec3(g.x, g.y * 0.94 + g.z * 0.342, g.z * 0.94 - g.y * 0.342);     // the north leans towards us
                vec2 uv = vec2(side * atan(g.x, g.z), asin(clamp(g.y, -1.0, 1.0))) / vec2(6.2831853, 3.14159265) + vec2(spin, 0.5);
                vec2 gx = vec2(px * 0.16, 0.0), gy = vec2(0.0, px * 0.32), half2 = vec2(1.0, 0.5);
                vec3 ground = textureGrad(uDay, uv, gx, gy).rgb;
                float cloud = textureGrad(uSky, vec2(uv.x + uTime * 0.0006, min(uv.y, 0.998) * 0.5 + 0.5), gx, gy * half2).r;
                float shade = textureGrad(uSky, vec2(uv.x + uTime * 0.0006 + 0.004 * side, min(uv.y + 0.004, 0.998) * 0.5 + 0.5), gx, gy * half2).r;
                float lights = textureGrad(uSky, vec2(uv.x, max(uv.y, 0.002) * 0.5), gx, gy * half2).r;
                float whole = 1.0 - smoothstep(0.12, 0.6, hurt);
                cloud *= whole; shade *= whole; lights *= whole;
                float sea = smoothstep(0.02, 0.10, ground.b - max(ground.r, ground.g) * 0.95 + 0.02) * step(ground.r, 0.12);
                ground = mix(ground * 1.45, vec3(0.012, 0.055, 0.150) + ground * 0.6, sea);
                ground = mix(ground, vec3(0.060, 0.040, 0.032), 0.88 * smoothstep(0.15, 0.75, hurt));     // scorched
                sea *= whole;
                float mu = dot(n, SUN);
                float day = smoothstep(-0.10, 0.30, mu);
                float lit = max(mu, 0.0) * 1.5;
                vec3 col = ground * lit * (1.0 - 0.45 * shade * (1.0 - cloud));
                col += vec3(1.0, 0.90, 0.74) * sea * (1.0 - cloud) * pow(max(dot(n, normalize(SUN + vec3(0.0, 0.0, 1.0))), 0.0), 60.0) * 0.45;
                col = mix(col, vec3(0.96, 0.98, 1.0) * (lit * 0.88 + 0.004), cloud * 0.86);
                col += vec3(0.42, 0.13, 0.04) * exp(-pow((mu - 0.05) / 0.09, 2.0)) * (0.10 + 0.25 * cloud);
                col += vec3(1.0, 0.68, 0.32) * lights * lights * 1.7 * (1.0 - day) * (1.0 - 0.75 * cloud);
                col += vec3(0.006, 0.011, 0.026);
                col += vec3(0.24, 0.52, 1.0) * pow(1.0 - n.z, 2.6) * (0.05 + smoothstep(-0.25, 0.6, mu)) * whole;
                return col;
            }
            /**
             * One globe in three shells, seen from the front: plates that have lifted off,
             * the crust with its cracks, and the molten rock below.
             */
            vec4 globe(vec2 p, float px, float spin, float tilt, float side, vec3 hot) {
                vec3 sum = vec3(0.0);
                float cover = 0.0;
                float beat = fract(uTime / BEAT);
                for (int k = 0; k < 3; k++) {
                    float R = k == 0 ? 1.075 : k == 1 ? 1.0 : 0.94;
                    vec2 q = p / R;
                    float r = length(q);
                    float disc = 1.0 - smoothstep(1.0 - px, 1.0 + px * 0.5, r);
                    if (disc <= 0.0 || cover > 0.99) continue;
                    q /= max(1.0, r + 0.0005);
                    vec3 n = vec3(q, sqrt(max(0.0, 1.0 - dot(q, q))));
                    float ang = acos(clamp(dot(n, hot), -1.0, 1.0));
                    float rough = fbm(n.xy * 3.1 + side * 7.0);
                    float hurt = 1.0 - smoothstep(0.10, 1.62, ang + 0.9 * (rough - 0.5));
                    if (k == 0 && hurt < 0.2) continue;
                    vec3 col;
                    float a = disc;
                    if (k == 2) {
                        float flow = fbm(n.xy * 7.0 + vec2(uTime * 0.05, -uTime * 0.03) + rough * 3.0);
                        float skin = smoothstep(0.34, 0.62, fbm(n.xy * 13.0 - flow * 2.0 + side));       // dark crust forming on it
                        col = molten(hurt * 0.80 + (flow - 0.5) * 1.0 + 0.06) * (0.45 + 0.55 * n.z) * mix(0.34, 1.0, skin);
                    } else {
                        vec2 plate = hurt > 0.02 ? plates(n * 4.6 + side * 3.7) : vec2(1.0);
                        vec2 chip = hurt > 0.02 ? plates(n * 11.0 + side * 1.9) : vec2(1.0);
                        float soft = px * 5.0;
                        float gone = hurt * 1.45 - 0.42;                       // plates numbered below this have left
                        float gap = 0.30 * hurt * hurt + 0.05 * smoothstep(0.04, 0.2, hurt);
                        float seam = min(plate.x, chip.x * 0.55 + 0.5 * (1.0 - smoothstep(0.1, 0.7, hurt)));
                        a *= smoothstep(gap - soft, gap + soft, seam);
                        if (k == 0) a *= step(plate.y, gone) * step(gone - 0.34, plate.y) * smoothstep(0.10, 0.10 + soft, plate.x);
                        else a *= 1.0 - step(plate.y, gone);
                        col = surface(n, px, spin, tilt, side, hurt);
                        // Lit from below along every seam, and by the blast itself.
                        col += molten(0.75 * hurt + 0.25) * exp(-max(seam - gap, 0.0) * 22.0) * smoothstep(0.03, 0.35, hurt) * 0.55;
                        col += vec3(1.0, 0.27, 0.07) * (0.50 * pow(max(dot(n, hot), 0.0), 5.0) + 0.05);
                        // A wave runs round the world from each shock.
                        float wave = (ang - beat * 3.0) * 11.0;
                        col += vec3(1.0, 0.62, 0.38) * (exp(-wave * wave) + 0.25 * exp(-abs(wave + 1.5) * 0.7)) * pow(1.0 - beat, 1.5) * 0.7;
                    }
                    sum += col * a * (1.0 - cover);
                    cover += a * (1.0 - cover);
                }
                return vec4(sum, cover);
            }
            void main() {
                float t = uTime, beat = fract(t / BEAT);
                float px = fwidth(vP.x) + fwidth(vP.y) * 0.5;
                vec2 a = ours(t), b = theirs(t);
                float along = dot(vP, AXIS), across = dot(vP, vec2(-AXIS.y, AXIS.x));
                // Where they meet they flatten each other: one plane divides the two.
                bool left = along < 0.03 * (noise(vec2(across * 9.0, t * 0.25)) - 0.5);
                vec2 p = left ? vP - a : (vP - b) / RB;
                vec4 world = globe(p, left ? px : px / RB, left ? 0.86 : 0.14, left ? 0.30 : -0.42, left ? 1.0 : -1.0, normalize(vec3(left ? AXIS : -AXIS, 0.42)));
                if (!left) world.rgb = mix(world.rgb, vec3(dot(world.rgb, vec3(0.30, 0.55, 0.15))) * vec3(1.18, 0.92, 0.86), 0.2);     // a slightly other light over there
                vec3 air = halo(vP - a) + halo((vP - b) / RB);

                // The sheet of fire and dust thrown out between them, a disc seen at a slant.
                // Its near half passes in front of our Earth, its far half behind the other.
                float rho = length(vec2(across, along / SLANT));
                float turn = atan(along / SLANT, across);
                float rays = fbm(vec2(turn * 5.0, rho * 1.3 - t * 0.16)) * 0.6 + 0.4 * noise(vec2(turn * 23.0, rho * 2.6 - t * 0.30));
                float sheet = smoothstep(0.36, 0.82, rays) * exp(-rho * 1.25) * smoothstep(3.3, 1.6, rho);
                float front = (rho - 0.25 - beat * 3.0) * 7.0;
                float shock = exp(-front * front) * pow(1.0 - beat, 1.6);
                vec3 fire = vec3(1.25, 0.33, 0.07) * sheet * 1.7 + vec3(1.0, 0.45, 0.22) * shock * 0.65;
                fire *= left ? 1.0 : 1.0 - world.a;
                // The place itself: white, and too bright to look into.
                float flare = 0.86 + 0.14 * sin(t * 2.3) * sin(t * 1.31) + 0.7 * pow(1.0 - beat, 9.0);
                float crawl = fbm(vec2(across * 4.0 - t * 0.2, t * 0.17));
                float line = abs(along + 0.10 * (crawl - 0.5));
                float reach = exp(-across * across * 2.1);
                fire += (vec3(1.5, 1.08, 0.72) * exp(-line * 30.0) + vec3(1.2, 0.30, 0.05) * exp(-line * 8.0) * 0.36) * reach * flare;
                fire += vec3(1.1, 0.42, 0.16) * exp(-dot(vP, vP) * 6.0) * 0.20 * flare;
                // Its light on the dust of that quarter of the sky.
                float far = length(vP);
                vec3 glow = vec3(0.21, 0.016, 0.012) * exp(-far * far * 0.36) * (0.25 + 1.1 * fbm(vP * 1.2 + vec2(t * 0.02, 3.0)));
                float edge = smoothstep(3.5, 2.3, far);

                float cover = world.a;
                vec3 col = world.rgb + (air + glow * edge) * (1.0 - cover) + fire * edge;
                // By day the air in front of them is blue too, and the fire has to be thick to show.
                vec3 d = normalize(vDir);
                float smoke = clamp(max(fire.r, max(fire.g, fire.b)) * 0.9, 0.0, 1.0) * edge * (1.0 - cover);
                vec3 byDay = mix(world.rgb * 1.1, dayAir(d) * cover, 0.22) + fire * edge * 0.95;
                gl_FragColor = laidOver(mix(byDay, col, uNight) * uShown, mix(cover + smoke, cover, uNight) * uShown, d);
            }`
    });
    const globes = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 7.2), mat);
    globes.renderOrder = -8;
    const rocks = flungRocks(shared, shown);
    const pair = new THREE.Group();
    pair.add(globes, rocks);
    // Out to the side of the museum on a wide screen; closer in, and smaller, on a phone held upright.
    pair.userData.stand = (aspect) => {
        const tall = aspect < 0.9;
        const at = tall ? EARTHS_DIR_TALL : EARTHS_DIR;
        for (const mesh of pair.children) {
            mesh.position.copy(at).normalize().multiplyScalar(10);
            mesh.scale.setScalar(10 * Math.tan(THREE.MathUtils.degToRad(tall ? 4.1 : 7.6)));
            mesh.lookAt(0, 0, 0);
            mesh.frustumCulled = false;
            mesh.updateMatrix();
            mesh.updateMatrixWorld(true);
        }
    };
    pair.userData.stand(1.6);
    const loader = new THREE.TextureLoader();
    Promise.all(['day', 'sky'].map((k) => loader.loadAsync(`assets/museum/textures/earth-${k}.webp`))).then(([day, sky]) => {
        day.colorSpace = THREE.SRGBColorSpace;
        for (const t of [day, sky]) {
            t.anisotropy = 4;
            t.wrapS = THREE.RepeatWrapping;
        }
        mat.uniforms.uDay.value = day;
        mat.uniforms.uSky.value = sky;
        shown.value = 1;
    }).catch((error) => console.warn('The other Earth stayed in its own universe', error));
    return pair;
}

/** Pieces of both worlds, flung out from where they touch: real rocks, tumbling, lit by the sun and by the fire. */
function flungRocks(shared, shown) {
    const COUNT = 420;
    const shape = new THREE.IcosahedronGeometry(1, 1);
    const pos = shape.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
        const k = 0.78 + 0.22 * Math.sin(x * 5.1 + y * 3.7) + 0.16 * Math.sin(z * 6.3 - x * 2.9);
        pos.setXYZ(i, x * k * 1.25, y * k * 0.85, z * k);
    }
    shape.computeVertexNormals();
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', pos);
    geo.setAttribute('normal', shape.attributes.normal);
    geo.instanceCount = COUNT;
    let seed = 7;
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (const name of ['aSeed', 'aMore']) geo.setAttribute(name, new THREE.InstancedBufferAttribute(Float32Array.from({ length: COUNT * 4 }, random), 4));
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, toneMapped: false,
        uniforms: { ...shared, uShown: shown },
        vertexShader: /* glsl */ `
            attribute vec4 aSeed; attribute vec4 aMore; uniform float uTime; varying vec3 vAt; varying vec3 vN; varying float vHeat;
            ${PAIR}
            ${IN_VIEW}
            vec3 spin(vec3 v, vec3 k, float a) { return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a)); }
            void main() {
                float life = fract(uTime * mix(0.018, 0.045, aSeed.z) + aSeed.w);
                float th = aSeed.x * 6.2831853;
                float lean = sqrt(1.0 - SLANT * SLANT);
                vec3 e1 = vec3(-AXIS.y, AXIS.x, 0.0), e2 = vec3(-AXIS * SLANT, lean), up = vec3(AXIS * lean, SLANT);
                float strew = aSeed.y - 0.5;
                vec3 dir = normalize(e1 * cos(th) + e2 * sin(th) + up * strew * abs(strew) * 2.4);
                float dist = mix(0.10, mix(0.7, 3.0, aMore.x * aMore.x), 1.0 - (1.0 - life) * (1.0 - life));
                float size = mix(0.010, 0.085, pow(aMore.y, 6.0)) * smoothstep(0.0, 0.06, life) * (1.0 - smoothstep(0.7, 1.0, life));
                vec3 k = normalize(aMore.xyz - 0.5);
                float a = uTime * mix(0.3, 1.6, aMore.w) + aSeed.x * 40.0;
                vN = spin(normal, k, a);
                vec3 at = dir * dist + spin(position, k, a) * size;
                vAt = at;
                vHeat = exp(-dist * 1.5) * (1.0 - 0.6 * life);
                vec4 p = projectionMatrix * vec4(inView(at), 1.0);
                gl_Position = p.xyww;
            }`,
        fragmentShader: /* glsl */ `
            uniform float uTime; uniform float uNight; uniform float uShown; varying vec3 vAt; varying vec3 vN; varying float vHeat;
            ${PAIR}
            bool hidden(vec2 p, float r) { float d = r * r - dot(p, p); return d > 0.0 && vAt.z < sqrt(d); }
            void main() {
                if (hidden(vAt.xy - ours(uTime), 1.0) || hidden(vAt.xy - theirs(uTime), RB)) discard;
                vec3 n = normalize(vN);
                vec3 col = vec3(0.23, 0.18, 0.15) * (max(dot(n, SUN), 0.0) * 1.3 + 0.02);
                float d2 = dot(vAt, vAt);
                col += vec3(1.0, 0.30, 0.08) * max(dot(n, normalize(-vAt)), 0.0) * 0.55 / (0.35 + d2);
                col += vec3(1.5, 0.38, 0.06) * smoothstep(0.25, 0.9, vHeat);
                col = mix(col * 1.1 + vec3(0.05, 0.09, 0.17), col, uNight);
                gl_FragColor = linearToOutputTexel(vec4(col, uShown));
            }`
    }));
    mesh.renderOrder = -7;
    return mesh;
}
