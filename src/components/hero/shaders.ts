export const vertexShader = `#version 300 es
void main() {
  const vec2 vertices[3] = vec2[3](vec2(-1, -1), vec2(3, -1), vec2(-1, 3));
  gl_Position = vec4(vertices[gl_VertexID], 0, 1);
}`;

export const fragmentShader = `#version 300 es
precision highp float;

uniform sampler2D uPaint;
uniform sampler2D uSoft;
uniform sampler2D uDepth;
uniform sampler2D uMask;
uniform vec2 uRes;
uniform vec4 uCrop;
uniform float uZoom;
uniform vec2 uView;
uniform int uDebug;

out vec4 outColor;

const float PIVOT = 0.45;
const vec2 PARALLAX = vec2(0.030, 0.020);
const vec3 TINT = vec3(31, 20, 14) / 255.0;

void main() {
  vec2 s = gl_FragCoord.xy / uRes;
  s.y = 1.0 - s.y;
  vec2 base = uCrop.xy + (0.5 + (s - 0.5) / uZoom) * uCrop.zw;
  if (uDebug == 3) {
    outColor = vec4(texture(uPaint, base).rgb, 1.0);
    return;
  }

  vec2 uv = base;
  vec2 shift = uView * PARALLAX * uCrop.zw / uZoom;
  for (int i = 0; i < 5; i++) {
    float d = texture(uDepth, uv).r;
    uv = clamp(base + shift * (d - PIVOT), 0.0, 1.0);
  }

  if (uDebug == 1) {
    outColor = vec4(vec3(texture(uDepth, uv).r), 1.0);
    return;
  }
  vec3 color = texture(uPaint, uv).rgb;
  if (uDebug == 2) {
    vec3 mask = texture(uMask, uv).rgb;
    outColor = vec4(color * (1.0 - 0.5 * (mask.r + mask.g)) + 0.5 * mask, 1.0);
    return;
  }

  float bottom = smoothstep(0.62, 1.0, s.y);
  color = mix(color, texture(uSoft, uv).rgb, bottom * 0.85);
  color = mix(color, TINT, bottom * 0.45);
  color = mix(color, TINT, (1.0 - smoothstep(0.0, 0.14, s.y)) * 0.30);
  outColor = vec4(color, 1.0);
}`;
