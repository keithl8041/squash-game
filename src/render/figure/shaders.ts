import { ARM_OUT, BONES, MAT, SOCK_TOP } from './anatomy';

const ROWS = BONES * 3;
const f = (n: number) => n.toFixed(4);

/** Skinning, shared by the picture and the shadow map. */
const SKIN = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aLocal;
layout(location=2) in vec3 aNormal;
layout(location=3) in uvec4 aBone;
layout(location=4) in vec4 aWeight;
layout(location=5) in uvec4 aMat;
uniform vec4 uBones[${ROWS}];
uniform mat4 uView;
uniform vec3 uSway;
/** -1 for the reflection in the floor. */
uniform float uUp;
/** Belly, bust, jowls, and 1 in trousers. */
uniform vec4 uShape;
/** Jaw, chin, nose, nostrils; and lips, cheekbones, brows, age. */
uniform vec4 uFaceA, uFaceB;
/** What this body adds to the standard one, before it's posed. */
vec3 shaped(vec3 v, int mat) {
  if (mat == ${MAT.shirt} || mat == ${MAT.shorts} || mat == ${MAT.skirt}) {
    float ax = abs(v.x), front = smoothstep(.07, -.09, v.z);
    float up = (v.y - 1.04) / (v.y > 1.04 ? .17 : .15);
    float b = uShape.x * exp(-up * up) * (1. - smoothstep(.2, .27, ax));
    vec2 c = vec2(ax - .072, v.y - 1.27) / vec2(.058, .068);
    v.z -= b * .1 * front * (1. - .6 * smoothstep(.06, .2, ax)) + uShape.y * .05 * exp(-dot(c, c)) * front;
    v.x *= 1. + .13 * b;
  } else if (mat == ${MAT.face} || mat == ${MAT.hair} || mat == ${MAT.beard}) {
    float y = v.y - 1.67, z = v.z + .03, ax = abs(v.x);
    float front = smoothstep(-.02, -.065, z);
    float jaw = smoothstep(-.02, -.062, y) * smoothstep(-.14, -.112, y) * smoothstep(.03, -.0, z);
    v.x *= 1. + .1 * uFaceA.x * jaw;
    v.y -= .014 * uFaceA.y * smoothstep(-.055, -.1, y) * front;
    v.z -= .005 * uFaceA.y * smoothstep(-.075, -.1, y) * front;
    // The nose: how far it comes out and down, then how wide it is.
    float tip = smoothstep(-.086, -.1, z);
    float n = tip * exp(-ax * ax / .0003 - (y + .016) * (y + .016) / .0006);
    v.z -= .0085 * uFaceA.z * n;
    v.y -= .004 * uFaceA.z * n;
    v.x *= 1. + .32 * uFaceA.w * tip * smoothstep(.028, .018, ax) * exp(-(y + .027) * (y + .027) / .00018);
    v.z -= .0035 * uFaceB.x * front * exp(-ax * ax / .0004 - (y + .0585) * (y + .0585) / .00009);
    vec3 c = (vec3(ax, y, z) - vec3(.05, -.016, -.058)) / .021;
    float ch = uFaceB.y * exp(-dot(c, c));
    v.x += sign(v.x) * .0055 * ch;
    v.z -= .003 * ch;
    float j = uShape.z * smoothstep(0., -.065, y) * smoothstep(-.2, -.13, y);
    v.x *= 1. + .17 * j;
  }
  return v;
}
void place(out vec3 p, out vec3 n) {
  vec4 a = vec4(0.), b = vec4(0.), c = vec4(0.);
  for (int i = 0; i < 4; i++) {
    int k = int(aBone[i]) * 3;
    a += uBones[k] * aWeight[i];
    b += uBones[k + 1] * aWeight[i];
    c += uBones[k + 2] * aWeight[i];
  }
  int mat = int(aMat.x);
  vec4 v = vec4(shaped(aPos, mat), 1.);
  // Trousers hang off the leg, and break over the shoe.
  if (mat == ${MAT.leg}) v.xyz += aNormal * uShape.w * (.026 + .012 * smoothstep(.2, .08, aPos.y) - .014 * exp(-pow((aPos.y - .34) / .09, 2.)));
  vec3 m = aNormal;
  // The surface leans with it, where there's anything to lean with.
  if (mat == ${MAT.shirt} || mat == ${MAT.shorts} || mat == ${MAT.skirt} || mat == ${MAT.face} || mat == ${MAT.hair} || mat == ${MAT.beard}) {
  vec3 t1 = normalize(cross(aNormal, abs(aNormal.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.))), t2 = cross(aNormal, t1);
  const float E = .004;
  vec3 q = shaped(aPos, mat);
  m = normalize(cross(shaped(aPos + t1 * E, mat) - q, shaped(aPos + t2 * E, mat) - q));
  }
  p = vec3(dot(a, v), dot(b, v), dot(c, v)) + uSway * (float(aMat.z) / 85.);
  n = normalize(vec3(dot(a.xyz, m), dot(b.xyz, m), dot(c.xyz, m)));
}
`;

export const BODY_VS = `${SKIN}
uniform mat4 uLight;
uniform float uNearer;
out vec3 vWorld, vNormal, vLocal, vRest, vLight;
out float vOpen;
flat out int vMat;
void main() {
  vec3 p, n;
  place(p, n);
  vWorld = p; vNormal = n; vRest = aPos;
  vLocal = aLocal.xyz * 32767. / 16383.;
  vOpen = float(aMat.y) / 255.;
  vMat = int(aMat.x);
  vLight = (uLight * vec4(p + n * .012, 1.)).xyz * .5 + .5;
  gl_Position = uView * vec4(p.x, p.y * uUp, p.z, 1.);
  // A shirt hangs outside the shorts, and a skirt over them, however the hips bend.
  float over = vMat == ${MAT.shirt} ? smoothstep(1.12, .98, aPos.y) * .055 : vMat == ${MAT.skirt} ? .035 : 0.;
  gl_Position.z -= over * uNearer * gl_Position.w;
}`;

export const DEPTH_VS = `${SKIN}
void main() {
  vec3 p, n;
  place(p, n);
  gl_Position = uView * vec4(p, 1.);
}`;
export const DEPTH_FS = `#version 300 es
precision mediump float;
void main() {}`;

const NOISE = `
float hash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
vec2 spiral(int i, int n, float a) { float r = sqrt((float(i) + .5) / float(n)); float t = float(i) * 2.39996 + a; return r * vec2(cos(t), sin(t)); }
`;

/** The same from a small picture of random numbers: far less work for each point. */
const NOISE_LITE = `
uniform sampler2D uNoise;
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3. - 2. * f);
  vec2 v = textureLod(uNoise, (i.xy + vec2(37., 17.) * i.z + f.xy + .5) / 256., 0.).yx;
  return mix(v.x, v.y, f.z);
}
vec2 spiral(int i, int n, float a) { float r = sqrt((float(i) + .5) / float(n)); float t = float(i) * 2.39996 + a; return r * vec2(cos(t), sin(t)); }
`;

/**
 * Lit like a court: a bright panel overhead and a little behind us, white
 * walls all round, and warm light coming back up off the wooden floor.
 */
const bodyFs = (lite: boolean) => `#version 300 es
${lite ? '#define LITE' : ''}
precision highp float;
precision highp sampler2D;
in vec3 vWorld, vNormal, vLocal, vRest, vLight;
in float vOpen;
flat in int vMat;
uniform vec3 uSkin, uHair, uShirt, uTrim, uShorts, uShoe, uBand, uFrame, uAccent, uStrings, uGripA, uGripB;
uniform vec3 uToLight, uEye;
uniform float uBrows, uStubble, uPixel, uCurl, uSkirt, uKit, uMouth, uBlink;
uniform vec4 uFaceA, uFaceB;
uniform vec3 uEyes;
/** Nape, side and temples (as in HAIRLINE), and how much hair there is. */
uniform vec4 uLine;
uniform float uFade, uBeard;
uniform int uCrowd, uUpper;
uniform sampler2D uDepth;
out vec4 frag;
${lite ? NOISE_LITE : NOISE}
vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
float ell(vec3 p, vec3 c, vec3 r) { p = (p - c) / r; float k = length(p); return k * (k - 1.) / max(length(p / r), 1e-4); }
float smin2(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
/** Distance (m) outside the line hair grows to: below 0 where there is hair. edge leaves out hair that hangs clear of the skin. */
float hairline(vec3 l, bool edge) {
  vec3 a = vec3(abs(l.x), l.yz);
  float brow = smin2(ell(l, vec3(0., -.052, -.094), vec3(.079, .112, .081)), ell(l, vec3(0., -.03, -.066), vec3(.12, .06, .05)), .03);
  float front = -smin2(brow, ell(a, vec3(.043, .056, -.072), vec3(.024, .026, .034)) + .03 * (1. - uLine.z), .02);
  if (edge && uLine.x < -.09) return front;
  return max(front, uLine.y + (uLine.x - uLine.y) * smoothstep(.012, .06, l.z) - l.y);
}
/** Strands crossing an edge, 0..1. */
float wisps(vec3 l) {
#ifdef LITE
  return noise(vec3(atan(l.x, -l.z) * 62., l.y * 210., 3.));
#else
  return .65 * noise(vec3(atan(l.x, -l.z) * 62., l.y * 210., 3.)) + .35 * noise(l * 520.);
#endif
}
float shadow() {
  if (uCrowd > 0) return .75;
#ifdef LITE
  float t = 0.;
  for (int i = 0; i < 5; i++) t += step(vLight.z - .003, texture(uDepth, vLight.xy + spiral(i, 5, .6) * .005).r);
  return t / 5.;
#else
  float a = grain(gl_FragCoord.xy) * 6.283, s = 0.;
  for (int i = 0; i < 12; i++) s += step(vLight.z - .003, texture(uDepth, vLight.xy + spiral(i, 12, a) * .0065).r);
  return s / 12.;
#endif
}
/** Soft-edged stripe: 1 inside. */
float band(float v, float lo, float hi, float w) { return smoothstep(lo - w, lo + w, v) * (1. - smoothstep(hi - w, hi + w, v)); }
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uEye);
  if (dot(N, V) < -.2 && vMat != ${MAT.strings}) N = -N;
  vec3 col = vec3(.5);
  float rough = .8, spec = .04, skin = 0., cloth = 0., open = vOpen, alpha = 1.;
  vec3 l = vLocal, r = vRest;
  float w = max(.0008, uPixel * .6);
  float fine = smoothstep(.006, .002, uPixel);
  if (vMat == ${MAT.skin} || vMat == ${MAT.racquetArm} || vMat == ${MAT.leg} || vMat == ${MAT.face}) {
    col = lin(uSkin); skin = 1.; rough = .5;
    // Blood near the surface: knuckles, knees, elbows, cheeks, nose and ears.
    float mott = noise(r * 26.) * .6 + noise(r * 70.) * .4;
    col *= .93 + .14 * mott;
    vec3 flush = col * vec3(1.16, .84, .8);
    if (vMat == ${MAT.leg}) {
      col = mix(col, flush, .6 * smoothstep(.07, .0, distance(l, vec3(0., -.47, -.05))));
      float sock = smoothstep(${f(SOCK_TOP)} + w, ${f(SOCK_TOP)} - w, l.y);
      float rib = .5 + .5 * sin(atan(l.z, l.x) * 46.);
      vec3 white = lin(vec3(.93)) * (.9 + .1 * mix(.7, rib, fine));
      white = mix(white, lin(uTrim), band(l.y, ${f(SOCK_TOP)} - .044, ${f(SOCK_TOP)} - .026, w));
      col = mix(col, white, sock); skin = 1. - sock; cloth = sock; rough = mix(rough, .95, sock);
    } else if (vMat == ${MAT.racquetArm}) {
      float sb = band(l.y, -.545, -.487, w);
      col = mix(col, lin(uGripA) * (.8 + .2 * noise(r * 300.)), sb); skin = 1. - sb; cloth = sb; rough = mix(rough, 1., sb);
    }
    if (vMat == ${MAT.skin} || vMat == ${MAT.racquetArm}) col = mix(col, flush, .5 * smoothstep(.05, .0, distance(l, vec3(0., -.3, .03))) * skin);
    if (vMat == ${MAT.face}) {
      float ax = abs(l.x);
      vec3 c = vec3(ax, l.yz);
      col = mix(col, flush, .32 * smoothstep(.04, .004, distance(c, vec3(.043, -.026, -.075))));
      col = mix(col, flush, .75 * smoothstep(.02, .004, distance(c, vec3(0., -.027, -.114))));
      col = mix(col, flush, .6 * smoothstep(.03, .01, distance(c, vec3(.084, 0., .016))));
      // Lips, with a darker line between them.
      float lip = smoothstep(1.12, .8, length(vec2(l.x / .0215, (l.y + .0585 + l.x * l.x * 6.) / (.0098 * (1. + .28 * uFaceB.x))))) * step(l.z, -.07);
      col = mix(col, col * vec3(.92, .55, .53), lip * .8);
      col *= 1. - .6 * lip * smoothstep(.0022, .0004, abs(l.y + .0585 + l.x * l.x * 7.));
      rough = mix(rough, .38, lip);
      // Open: dark inside, with teeth along the top.
      vec2 mo = vec2(l.x / (.0145 + .003 * uMouth), (l.y + .0605 + .004 * uMouth) / (.0005 + .0135 * uMouth));
      float gape = smoothstep(1.1, .85, length(mo)) * step(l.z, -.07) * step(.06, uMouth);
      col = mix(col, mix(vec3(.05, .008, .008), vec3(.72, .69, .62), smoothstep(.35, .5, mo.y)), gape);
      skin *= 1. - gape;
      // Brows.
      float by = l.y - (.0305 + .004 * smoothstep(.012, .034, ax) - .009 * smoothstep(.034, .054, ax));
      float brow = band(ax, .0125, .05, .003) * smoothstep(.0052 * uBrows, .0018 * uBrows, abs(by) + .0022 * smoothstep(.03, .052, ax)) * step(l.z, -.045);
      col = mix(col, lin(uHair) * .8, brow * min(uBrows, 1.) * (.7 + .3 * noise(l * vec3(900., 300., 300.))));
      // A shaved chin and head still show where the hair would be.
      float jaw = smoothstep(-.03, -.05, l.y) * smoothstep(-.12, -.1, l.y) * smoothstep(.02, -.02, l.z) * (1. - lip) * smoothstep(-.015, .005, .02 - abs(l.y + .062) + .02 * step(.03, ax));
      col = mix(col, col * vec3(.74, .76, .8), jaw * uStubble);
      // Years: folds from nose to mouth, lines across the forehead, bags under the eyes.
      vec2 s0 = vec2(ax, l.y) - vec2(.0165, -.031), s1 = vec2(.0125, -.031);
      float fold = length(s0 - s1 * clamp(dot(s0, s1) / dot(s1, s1), 0., 1.));
      float age = uFaceB.w, ahead = step(l.z, -.05);
      col *= 1. - (.1 + .3 * age) * smoothstep(.0045, .0005, fold) * ahead;
      float wave = l.y + .0025 * sin(l.x * 90.) + 12. * l.x * l.x * .08;
      float lines = smoothstep(.0016, .0003, abs(mod(wave - .0465, .0095) - .0047)) * band(wave, .047, .073, .003) * smoothstep(.042, .02, ax);
      col *= 1. - .24 * age * lines * ahead;
      col *= 1. - (.05 + .2 * age) * smoothstep(.004, .0008, abs(length(vec2(ax - .0315, (l.y - .008) * 1.1)) - .0215)) * step(l.y, -.004) * ahead;
      // Hair thins out over the last centimetre before it stops, instead of ending in a hard edge.
      float strand = wisps(l);
      float root = smoothstep(.0065, -.0025, hairline(l, false) + (strand - .5) * .009);
      root = max(root, .42 * smoothstep(.015, .0, hairline(l, false)));
      root *= smoothstep(-.002, .005, ell(vec3(ax, l.yz), vec3(.082, -.002, .014), vec3(.013, .036, .024))) * uLine.w;
      col = mix(col, lin(uHair) * (.6 + .5 * strand), root); rough = mix(rough, .8, root); skin *= 1. - .8 * root;
      // The same round a beard.
      float grows = smoothstep(-.004, -.012, l.y + .024 - .034 * smoothstep(.043, .066, ax) + (strand - .5) * .014) * smoothstep(-.135, -.115, l.y) * smoothstep(.03, .01, l.z) * smoothstep(.95, 1.25, length(vec2(l.x / .0235, (l.y + .0585) / .0095)));
      col = mix(col, lin(uHair) * (.6 + .5 * strand), grows * uBeard);
    }
  } else if (vMat == ${MAT.shirt}) {
    // Dyed cloth is never as bright as a screen colour.
    col = lin(uShirt) * .8 + .012; cloth = 1.;
    vec3 dark = mix(col * .42, lin(uTrim) * .8, uKit);
    // Side panels, a collar and cuffs in a darker shade, and a stripe across the shoulders.
    float ang = abs(atan(r.x, -r.z + .004) / 3.14159);
    vec3 a = vec3(abs(r.x), r.yz);
    float down = dot(a - vec3(.19, 1.42, 0.), vec3(${f(Math.sin(ARM_OUT))}, ${f(-Math.cos(ARM_OUT))}, 0.));
    float out_ = length(a - vec3(.19, 1.42, 0.) - down * vec3(${f(Math.sin(ARM_OUT))}, ${f(-Math.cos(ARM_OUT))}, 0.));
    float sleeve = smoothstep(.105, .095, out_) * step(.2, abs(r.x));
    float cuff = smoothstep(.168 - w, .168 + w, down) * sleeve;
    float side = band(ang, .44, .56, .006) * smoothstep(1.3, 1.28, r.y) * (1. - sleeve);
    float neck = smoothstep(1.505 - w, 1.505 + w, r.y);
    float yoke = band(r.y + .12 * abs(r.x), 1.405, 1.417, w) * step(0., r.z) * smoothstep(.2, .18, abs(r.x));
    col = mix(col, dark, max(side * .85, max(cuff, neck)));
    col = mix(col, mix(vec3(.9), lin(uTrim) * .8, uKit), yoke * .85);
    float seam = max(band(r.y, .851, .853, w), band(down, .158, .16, w) * sleeve) * fine;
    col *= 1. - .3 * seam;
  } else if (vMat == ${MAT.shorts}) {
    // Short ones, under a skirt.
    if (uSkirt > .5 && dot(vec3(abs(r.x), r.yz) - vec3(.1, .95, 0.), vec3(.1593, -.9872, 0.)) > .215) discard;
    col = lin(uShorts); cloth = 1.;
    float s = band(abs(atan(r.x, -r.z) / 3.14159 ), .47, .53, .008) * step(r.y, .98) * step(.12, abs(r.x));
    col = mix(col, lin(uTrim), s * .8);
    col *= 1. - .35 * band(r.y, 1.0, 1.004, w) * fine;
  } else if (vMat == ${MAT.skirt}) {
    col = lin(vec3(.93)); cloth = 1.;
    col *= .82 + .18 * smoothstep(-.8, .6, sin(atan(r.z, r.x) * 22.));
    col = mix(col, lin(uTrim), band(r.y, .735, .747, w));
  } else if (vMat == ${MAT.shoe}) {
    vec3 up = lin(uShoe);
    float knit = noise(l * vec3(420., 420., 300.));
    col = up * (.82 + .3 * knit * fine);
    float toe = smoothstep(-.125, -.15, l.z + .3 * l.y);
    col = mix(col, up * .5, toe * smoothstep(-.012, -.03, l.y));
    float heel = smoothstep(.045, .06, l.z);
    col = mix(col, vec3(.85), heel * .8);
    // Laces up the front, and a swoosh of white down the side.
    float lace = band(abs(l.x), -.1, .017, .002) * band(l.z, -.098, -.025, .004) * smoothstep(-.02, -.005, l.y + .18 * -l.z);
    col = mix(col, mix(vec3(.85), up * .35, smoothstep(.2, .5, abs(fract(l.z * 72.) - .5))), lace);
    float dash = band(l.y + .55 * l.z + .02 * sin(l.z * 30.), -.052, -.036, .002) * step(.024, abs(l.x)) * band(l.z, -.07, .03, .003);
    col = mix(col, vec3(.88), dash);
    float sole = smoothstep(-.036 + w, -.036 - w, l.y);
    col = mix(col, mix(lin(vec3(.95)), lin(vec3(.62, .4, .22)), smoothstep(-.053, -.056, l.y)), sole);
    rough = mix(.75, .55, sole); cloth = .3 * (1. - sole);
  } else if (vMat == ${MAT.hair} || vMat == ${MAT.tail} || vMat == ${MAT.beard}) {
    if (uPixel < .012) {
      float strand = wisps(l);
      if (vMat == ${MAT.hair}) {
        if (hairline(l, true) > -.0055 * strand) discard;
        // Clippered shorter down the sides: more and more skin shows through.
        if (uFade > 0. && strand > .25 + 1.1 * smoothstep(-.05, .035, l.y)) discard;
      } else if (vMat == ${MAT.beard} && l.y + .028 - .03 * smoothstep(.045, .066, abs(l.x)) > -.006 * strand) discard;
    }
    vec3 h = lin(uHair);
    vec3 q = vMat == ${MAT.tail} ? l * vec3(260., 26., 260.) : vec3(atan(l.x, l.z) * 34., l.y * 34., length(l) * 130.);
    float st = noise(q) * .6 + noise(q * 2.3) * .4;
    col = h * (.55 + .8 * mix(.5, st, .4 + .6 * fine));
    // Curls are dark between the coils.
    float coil = noise(l * 62.) + .5 * noise(l * 130. + 5.);
    col *= mix(1., smoothstep(.35, 1.05, coil) * 1.1 + .22, vMat == ${MAT.beard} ? .35 : uCurl);
    rough = .5; spec = .025 + .03 * st;
    N = normalize(N + (st - .5) * .5 * vec3(N.z, .3, -N.x));
  } else if (vMat == ${MAT.band}) { col = lin(uBand) * (.8 + .2 * noise(r * 260.)); cloth = 1.; }
  else if (vMat == ${MAT.frame}) {
    col = lin(uFrame);
    float tip = max(smoothstep(.572 - w, .572 + w, r.y), band(r.y, .255, .33, w));
    col = mix(col, lin(uAccent), tip);
    rough = .28; spec = .06;
  } else if (vMat == ${MAT.grip}) {
    float t = fract(r.y * 36. + atan(r.x, r.z) / 6.2832);
    col = mix(lin(uGripA), lin(uGripB), band(t, .06, .42, .05)); rough = .9;
    col *= .75 + .25 * smoothstep(.0, .06, abs(t - .5));
  } else if (vMat == ${MAT.strings}) {
    // Gaps of 9 mm: drawn as strings close up, as a haze from further off.
    vec2 g = abs(fract(r.xy / .0115 + .5) - .5) * .0115;
    float t = .0008 + uPixel * .35;
    float s = max(1. - smoothstep(t * .5, t * 1.4, g.x), 1. - smoothstep(t * .5, t * 1.4, g.y));
    alpha = mix(.3, s * clamp(.0021 / t, .3, .95), smoothstep(.009, .004, uPixel));
    col = lin(uStrings); rough = .4;
  } else if (vMat == ${MAT.glasses}) { col = vec3(.02); rough = .25; spec = .06; }
  else if (vMat == ${MAT.felt}) { col = lin(vec3(.78, .1, .13)); cloth = 1.; }
  else if (vMat == ${MAT.fur}) { col = vec3(.88) * (.8 + .25 * noise(r * 240.)); cloth = 1.; }
  else if (vMat == ${MAT.bottle}) { col = mix(lin(vec3(.28, .72, .98)), vec3(.88), step(.085, r.y)); rough = .22; spec = .06; }
  else if (vMat == ${MAT.towel}) { col = vec3(.84) * (.8 + .2 * noise(r * 320.)); col = mix(col, lin(uShirt), band(r.y, -.29, -.25, w)); cloth = 1.; }
  else if (vMat == ${MAT.eye}) {
    vec3 e = normalize(l);
    float a = length(vec2(e.x * .97, e.y));
    col = mix(vec3(.74, .7, .67), mix(lin(uEyes), vec3(.008), smoothstep(.27, .23, a)), smoothstep(.52, .47, a));
    col *= mix(.4, 1., smoothstep(.5, .1, e.y)); rough = .1; spec = .05;
    // Lids: skin over the ball, but for an almond opening, with lashes along the top.
    float gap = (e.y > 0. ? .4 : .34) - .62 * e.x * e.x - (e.y > 0. ? .05 * e.x : 0.);
    float shut = abs(e.y + .1 * uBlink) - gap * (1. - uBlink);
    if (e.z > -.12) shut = 1.;
    float lid = smoothstep(-.03, .03, shut);
    col = mix(col, lin(uSkin) * vec3(.95, .82, .78), lid);
    col = mix(col, vec3(.02, .013, .01), smoothstep(.13, .03, abs(shut - (e.y > 0. ? .02 : .0))) * (e.y > 0. ? .95 : .35));
    rough = mix(rough, .5, lid); skin = lid; spec = .04;
  }
  if (uCrowd > 0) {
    if (uUpper == 1 && (vMat == ${MAT.leg} || vMat == ${MAT.shorts} || vMat == ${MAT.shoe})) discard;
    // Street clothes: trousers, dark shoes, some in long sleeves; none of the kit's stripes.
    if (vMat == ${MAT.leg} || vMat == ${MAT.shorts}) { col = lin(uShorts); cloth = 1.; skin = 0.; rough = .9; }
    else if (vMat == ${MAT.shoe}) { col = mix(vec3(.03, .024, .02), vec3(.16), smoothstep(-.036, -.04, l.y)); rough = .6; }
    else if (vMat == ${MAT.shirt}) { col = lin(uShirt) * .8; }
    else if ((vMat == ${MAT.skin} || vMat == ${MAT.racquetArm}) && length(l) > .05) {
      if (uCrowd == 2 && l.y > -.55 && l.y < -.05) { col = lin(uShirt) * .8; cloth = 1.; skin = 0.; rough = .9; }
      else if (vMat == ${MAT.racquetArm}) { col = lin(uSkin); skin = 1.; cloth = 0.; rough = .5; }
    }
  }
  // Weave and creases, faded out with distance so they never shimmer.
  if (cloth > .5) {
    // Creases run down from the shoulders and pull round the waist; ridged, so they read as folds and not stains.
    float turn_ = atan(r.x, r.z);
    vec3 q = vec3(turn_ * 5.5 + r.y * 3.5 * sign(r.x), r.y * 4.5, 1.7);
    float e = .045;
    vec2 at0 = q.xy;
    float h0 = 1. - abs(2. * noise(vec3(at0, 1.7)) - 1.);
    float hx = 1. - abs(2. * noise(vec3(at0 + vec2(e * 3., 0.), 1.7)) - 1.);
    float hy = 1. - abs(2. * noise(vec3(at0 + vec2(0., e * 3.), 1.7)) - 1.);
    vec3 T = normalize(cross(vec3(0., 1., 0.), N) + vec3(1e-4));
    float deep = (.35 + .65 * smoothstep(1.4, 1.05, r.y)) * cloth;
    N = normalize(N - (T * (hx - h0) * 1.1 + vec3(0., 1., 0.) * (hy - h0) * .5) * deep);
    col *= 1. - .1 * deep * smoothstep(.5, .1, h0);
#ifndef LITE
    col *= mix(1., .9 + .2 * hash(floor(r * 900.)), fine * .5);
#endif
    spec = .03;
  }

  vec3 L = uToLight;
  float nl = dot(N, L);
  float sh = shadow();
  // Skin lets light through: the edge of the shade is soft and red.
  vec3 wrap = mix(vec3(.06 + .14 * cloth), vec3(.42, .2, .14), skin);
  vec3 lit = clamp((vec3(nl) + wrap) / (1. + wrap), 0., 1.) * mix(vec3(sh), pow(vec3(sh), vec3(.62, 1.05, 1.15)), skin);
  open *= mix(1., .72 + .28 * smoothstep(0., .55, vWorld.y), 1.);
  vec3 sky = vec3(.8, .86, .95), walls = vec3(.62, .62, .62), wood = vec3(.56, .43, .3);
  vec3 amb = mix(walls, N.y > 0. ? sky : wood, abs(N.y)) * (.35 + .65 * open);
  vec3 warm = mix(vec3(1.), mix(col / max(max(col.r, col.g), .02), vec3(1.), .55), 1. - open);
  vec3 light = vec3(1.82, 1.75, 1.62) * lit + amb * .58 * warm;
  vec3 H = normalize(L + V);
  float nh = max(dot(N, H), 0.), nv = max(dot(N, V), .02);
  float a2 = rough * rough * rough * rough;
  float D = a2 / (3.1416 * pow(nh * nh * (a2 - 1.) + 1., 2.));
  float F = spec + (1. - spec) * pow(1. - max(dot(H, V), 0.), 5.);
  float fres = spec + (1. - spec) * pow(1. - nv, 5.) * (1. - rough) * .9;
  vec3 shine = vec3(1.5) * D * F * .25 * max(nl, 0.) * sh / mix(nv, 1., .5) + amb * fres * open;
  if (vMat == ${MAT.hair} || vMat == ${MAT.tail} || vMat == ${MAT.beard}) shine *= .55;
  if (cloth > .5) shine += col * pow(1. - nv, 3.) * .35 * open;
  vec3 c = col * light * .8 + shine;
  if (uCrowd > 0) c *= vec3(.66, .61, .58);
  // Film-like shoulder, so white kit keeps its folds.
  c = c * (1. + c * .12) / (1. + c * .42);
  frag = vec4(pow(c * 1.17, vec3(1. / 2.2)) * alpha, alpha);
}`;

export const BODY_FS = bodyFs(false);
/** For the crowd, reflections and phones: at that size the difference hardly shows. */
export const BODY_FS_LITE = bodyFs(true);

export const FLOOR_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aAt;
uniform mat4 uView, uLight;
uniform vec4 uArea;
out vec3 vLight;
out vec2 vAt;
void main() {
  vec3 p = vec3(uArea.x + aAt.x * uArea.z, 0., uArea.y + aAt.y * uArea.z);
  vAt = aAt;
  vLight = (uLight * vec4(p, 1.)).xyz * .5 + .5;
  gl_Position = uView * vec4(p, 1.);
}`;

/** The shadow on the floor: sharp where a foot stands, softer the higher the thing casting it. */
export const FLOOR_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec3 vLight;
in vec2 vAt;
uniform sampler2D uDepth;
uniform float uDeep;
out vec4 frag;
${NOISE}
void main() {
  float a = grain(gl_FragCoord.xy) * 6.283, near = 0., n = 0.;
  for (int i = 0; i < 16; i++) {
    float d = texture(uDepth, vLight.xy + spiral(i, 16, a) * .075).r;
    if (d < vLight.z - .002) { near += vLight.z - d; n += 1.; }
  }
  float dark = 0.;
  if (n > 0.) {
    float high = near / n * uDeep;
    float r = .004 + .034 * high;
    for (int i = 0; i < 28; i++) dark += step(texture(uDepth, vLight.xy + spiral(i, 28, a) * r).r, vLight.z - .002);
    dark /= 28.;
    dark *= mix(.62, .3, smoothstep(0., 1.5, high));
  }
  // The panel is wide: a broad, faint pool of shade under the whole body.
  dark = 1. - (1. - dark) * (1. - .16 * smoothstep(.45, .0, length(vAt)));
  frag = vec4(vec3(.1, .055, .02) * dark, dark);
}`;

export const COURT_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aAt;
uniform mat4 uView;
uniform vec3 uFrom, uAlongX, uAlongY;
out vec3 vWorld;
void main() {
  vWorld = uFrom + uAlongX * (aAt.x * .5 + .5) + uAlongY * (aAt.y * .5 + .5);
  gl_Position = uView * vec4(vWorld, 1.);
}`;

/** The floor and front wall under six ceiling panels. The floor is varnished, so the wall and lamps show in it. */
export const COURT_FS = `#version 300 es
precision highp float;
in vec3 vWorld;
uniform vec3 uCam, uSize;
uniform int uWall;
out vec4 frag;
${NOISE}
const float LAMP_Y = 5.9;
vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
vec3 lampAt(int i) { return vec3(i % 2 == 0 ? 1.65 : 4.75, LAMP_Y, 1.4 + float(i / 2) * 3.1); }
/** Light from the panels on a surface facing n. */
float panels(vec3 p, vec3 n) {
  float s = 0.;
  for (int i = 0; i < 6; i++) {
    vec3 d = lampAt(i) - p;
    float r2 = dot(d, d);
    d /= sqrt(r2);
    s += max(dot(n, d), 0.) * max(d.y, 0.) / (r2 + 1.);
  }
  return s;
}
/** Darker where surfaces meet. */
float corner(float d, float r) { return 1. - .42 * exp(-d / r); }
void main() {
  vec3 p = vWorld, V = normalize(uCam - p), col;
  if (uWall == 1) {
    float l = panels(p + vec3(0., 0., .05), vec3(0., 0., 1.)) * 9.5;
    col = lin(vec3(.955, .945, .92)) * (.5 + .5 * clamp(l, 0., 1.25));
    col *= corner(p.x, .3) * corner(uSize.x - p.x, .3) * corner(p.y, .22);
    // Plaster is never quite flat, and the floor warms the bottom of it.
    col *= .985 + .03 * noise(vec3(p.xy * 2.2, 1.)) ;
    col += vec3(.05, .028, .01) * exp(-p.y / .7);
    // Years of ball marks, thickest at drive height.
    float scuff = smoothstep(.63, .85, noise(vec3(p.xy * vec2(8., 9.), 4.))) * exp(-pow((p.y - 1.25) / .75, 2.)) * .05;
    col *= 1. - scuff;
  } else {
    // Pale maple strips, 68 mm wide, end to end down the court in random lengths.
    float strip = floor(p.x / .068);
    float jog = hash(vec3(strip, 3., 7.)) * 5.;
    float len = .75 + .5 * hash(vec3(strip, 9., 1.));
    float board = floor((p.z + jog) / len);
    float tone = hash(vec3(strip, board, 2.));
    vec3 a = vec3(.755, .625, .475), b = vec3(.90, .785, .635);
    col = lin(mix(a, b, tone * .5 + .26));
    float g = noise(vec3(p.x * 160. + tone * 40., p.z * 3.5, tone * 9.)) * .6 + noise(vec3(p.x * 420., p.z * 9., 3.)) * .4;
    col *= .9 + .2 * g;
    vec2 px = fwidth(p.xz);
    float gapX = abs(fract(p.x / .068 + .5) - .5) * .068;
    float gapZ = abs(fract((p.z + jog) / len + .5) - .5) * len;
    float seam = (1. - smoothstep(.0006, .0012 + px.x, gapX)) * clamp(.0018 / px.x, 0., 1.) * .5 + (1. - smoothstep(.0006, .0012 + px.y, gapZ)) * clamp(.0018 / px.y, 0., 1.) * .4;
    col *= 1. - .55 * seam;
    // Worn dull and a shade darker where everyone stands.
    float worn = exp(-dot((p.xz - vec2(uSize.x * .5, 5.75)) * vec2(.75, .55), (p.xz - vec2(uSize.x * .5, 5.75)) * vec2(.75, .55)));
    col *= 1. - .07 * worn;
    float l = panels(p, vec3(0., 1., 0.)) * 5.2;
    col *= .5 + .62 * clamp(l, 0., 1.3);
    col *= corner(p.x, .28) * corner(uSize.x - p.x, .28) * corner(p.z, .3);
    // What the varnish shows: the white wall, its tin, and the lamps.
    vec3 R = reflect(-V, normalize(vec3((noise(p * 5.) - .5) * .012, 1., (noise(p * 5. + 9.) - .5) * .02)));
    float F = .035 + .965 * pow(1. - max(V.y, 0.), 5.);
    float gloss = mix(1., .55, worn);
    vec3 seen = vec3(.1, .11, .13);
    float t = p.z / max(-R.z, 1e-3), y = R.y * t, x = p.x + R.x * t, soft = .1 + .05 * t;
    if (R.z < 0.) {
      vec3 wall = mix(vec3(.13, .05, .12), vec3(.85, .84, .8), smoothstep(.48 - soft, .48 + soft, y));
      wall = mix(wall, vec3(.55, .05, .08), .5 * exp(-pow((y - 1.78) / (.05 + soft), 2.)) * .08 / (soft + .05));
      seen = mix(seen, wall, smoothstep(5.64 + soft * 2., 5.64 - soft * 2., y));
    }
    float up = (LAMP_Y - p.y) / max(R.y, 1e-3);
    vec3 c = p + R * up;
    float lamps = 0., sf = .05 + .045 * up;
    if (c.z > -.4) for (int i = 0; i < 6; i++) {
      vec2 q = abs(c.xz - lampAt(i).xz) - vec2(.62, .2);
      lamps += smoothstep(sf, -sf, max(q.x, q.y));
    }
    col += (seen * .85 + lamps * vec3(7., 6.8, 6.3)) * F * gloss;
  }
  col = col * (1. + col * .12) / (1. + col * .42);
  frag = vec4(pow(col * 1.2, vec3(1. / 2.2)), 1.);
}`;
