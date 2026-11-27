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

in vec2 vUv;
out vec4 outColor;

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

  vec2 local = (uv - uBounds.xy) / (uBounds.zw - uBounds.xy);
  if (any(lessThan(local, vec2(0))) || any(greaterThan(local, vec2(1)))) discard;
  vec4 color = textureLod(uLayer, local, 0.0);
  outColor = vec4(mix(color.rgb, uTint.rgb * color.a, uTint.a), color.a);
}`;

export const finalShader = `#version 300 es
precision highp float;

uniform sampler2D uScene;
uniform bool uReadingLayer;
in vec2 vUv;
out vec4 outColor;

const vec3 TINT = vec3(31, 20, 14) / 255.0;

void main() {
  vec3 color = textureLod(uScene, vUv, 0.0).rgb;
  if (uReadingLayer) {
    float y = 1.0 - vUv.y;
    float w = smoothstep(0.62, 1.0, y);
    if (w > 0.0) {
      color = mix(color, textureLod(uScene, vUv, 3.0).rgb, w * 0.85);
      color = mix(color, TINT, w * 0.45);
    }
    color = mix(color, TINT, (1.0 - smoothstep(0.0, 0.14, y)) * 0.30);
  }
  outColor = vec4(color, 1.0);
}`;
