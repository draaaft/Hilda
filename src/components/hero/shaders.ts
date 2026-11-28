export const vertexShader = `#version 300 es
out vec2 vUv;

void main() {
  const vec2 vertices[3] = vec2[3](vec2(-1, -1), vec2(3, -1), vec2(-1, 3));
  vec2 p = vertices[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0, 1);
}`;

export const layerShader = `#version 300 es
precision highp float;

uniform sampler2D uLayer;
uniform vec4 uCrop;
uniform float uZoom;
uniform vec2 uLook;
uniform vec2 uShift;
uniform float uPivot;
uniform vec4 uBounds;
uniform float uInvZ;
uniform vec4 uPlane; // y0, y1, 1/z0, 1/z1
uniform vec4 uTint;
uniform float uTime;
uniform float uWater;
uniform int uKind; // 0 = rigid, 1 = reflection, 2 = lilies

in vec2 vUv;
out vec4 outColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}

void main() {
  vec2 s = vec2(vUv.x, 1.0 - vUv.y);
  vec2 origin = uCrop.xy + (0.5 + (s - 0.5) / uZoom) * uCrop.zw + uLook;
  vec2 uv = origin;
  if (uInvZ > 0.0) {
    uv -= uShift * (1.0 - uPivot * uInvZ);
  } else {
    for (int i = 0; i < 2; i++) {
      float t = clamp((uv.y - uPlane.x) / (uPlane.y - uPlane.x), 0.0, 1.0);
      float invZ = mix(uPlane.z, uPlane.w, t);
      uv = origin - uShift * (1.0 - uPivot * invZ);
    }
  }

  bool water = uKind != 0 && uWater > 0.0;
  vec2 offset = vec2(0.0);
  if (water && uKind == 1) {
    float t = clamp((uv.y - 0.50) / 0.50, 0.0, 1.0);
    float freq = mix(260.0, 70.0, t);
    float phase = uv.y * freq + uTime * 1.3
                + noise(vec2(uv.x * 3.0, uv.y * 25.0) + uTime * 0.08) * 4.0;
    offset.x = 0.0016 * mix(0.5, 1.0, t) * sin(phase) * smoothstep(0.50, 0.53, uv.y);
  } else if (water && uKind == 2) {
    float k = uv.y * 6.0;
    offset = 0.0005 * vec2(sin(uTime * 0.55 + k * 1.7 + 0.3),
                           0.6 * sin(uTime * 0.41 + k * 2.3 + 1.9));
  }

  vec2 displaced = uv + offset * uWater;
  vec2 size = uBounds.zw - uBounds.xy;
  vec2 local = (uv - uBounds.xy) / size;
  if (any(lessThan(local, vec2(0))) || any(greaterThan(local, vec2(1)))) discard;
  if (water) local = (clamp(displaced, uBounds.xy, uBounds.zw) - uBounds.xy) / size;
  vec4 color = textureLod(uLayer, local, 0.0);
  outColor = vec4(mix(color.rgb, uTint.rgb * color.a, uTint.a), color.a);
}`;

export const finalShader = `#version 300 es
precision highp float;

uniform sampler2D uScene;
uniform sampler2D uTitle;
uniform bool uReadingLayer;
uniform bool uTitleWindow;
in vec2 vUv;
out vec4 outColor;

const vec3 TINT = vec3(31, 20, 14) / 255.0;

void main() {
  vec3 color = textureLod(uScene, vUv, 0.0).rgb;
  float title = 0.0;
  if (uTitleWindow) title = texture(uTitle, vec2(vUv.x, 1.0 - vUv.y)).r;
  if (uReadingLayer) {
    float y = 1.0 - vUv.y;
    float w = smoothstep(0.62, 1.0, y);
    if (uTitleWindow) w *= 1.0 - title;
    if (w > 0.0) {
      color = mix(color, textureLod(uScene, vUv, 3.0).rgb, w * (uTitleWindow ? 0.35 : 0.85));
      color = mix(color, TINT, w * (uTitleWindow ? 0.18 : 0.45));
    }
    color = mix(color, TINT, (1.0 - smoothstep(0.0, 0.14, y)) * 0.30);
  }
  if (uTitleWindow) color *= 1.0 + 0.06 * title;
  outColor = vec4(color, 1.0);
}`;
