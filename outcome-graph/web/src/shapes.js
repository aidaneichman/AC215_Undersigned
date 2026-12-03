// Node shapes for the outcome map: commenters are squares, rule sections diamonds, asks stay circles.
// Same vertex data as sigma's circle program; only the triangle is drawn larger and the fragment
// shader cuts a square or diamond of the same area as the circle would have.
import { NodeCircleProgram } from "sigma/rendering";

const VERT = /* glsl */ `
attribute vec4 a_id;
attribute vec4 a_color;
attribute vec2 a_position;
attribute float a_size;
attribute float a_angle;
uniform mat3 u_matrix;
uniform float u_sizeRatio;
uniform float u_correctionRatio;
varying vec4 v_color;
varying vec2 v_diffVector;
varying float v_radius;
const float bias = 255.0 / 254.0;
void main() {
  float size = a_size * u_correctionRatio / u_sizeRatio * 4.0;
  vec2 diffVector = 1.6 * size * vec2(cos(a_angle), sin(a_angle));  // room for corners
  gl_Position = vec4((u_matrix * vec3(a_position + diffVector, 1)).xy, 0, 1);
  v_diffVector = diffVector;
  v_radius = size / 2.0;
  #ifdef PICKING_MODE
  v_color = a_id;
  #else
  v_color = a_color;
  #endif
  v_color.a *= bias;
}`;

const frag = (dist, glyph = "") => /* glsl */ `
precision highp float;
varying vec4 v_color;
varying vec2 v_diffVector;
varying float v_radius;
uniform float u_correctionRatio;
const vec4 transparent = vec4(0.0);
void main(void) {
  vec2 p = abs(v_diffVector);
  float aa = u_correctionRatio * 2.0;
  float dist = ${dist} + aa;
  #ifdef PICKING_MODE
  gl_FragColor = dist > aa ? transparent : v_color;
  #else
  float t = dist > aa ? 1.0 : dist > 0.0 ? dist / aa : 0.0;
  vec4 col = v_color;
  ${glyph}
  gl_FragColor = mix(col, transparent, t);
  #endif
}`;

function shapeProgram(fragment) {
  return class extends NodeCircleProgram {
    getDefinition() { return { ...super.getDefinition(), VERTEX_SHADER_SOURCE: VERT, FRAGMENT_SHADER_SOURCE: fragment }; }
  };
}
// equal area to a circle of radius r: square half-side 0.886 r, diamond half-diagonal 1.253 r
// a small person cut into each commenter square: head and shoulders, in a dark tint of the fill
const PERSON = `
  vec2 q = v_diffVector / v_radius;
  float head = length(q - vec2(0.0, 0.28)) - 0.24;
  float body = max(length(q - vec2(0.0, -0.62)) - 0.5, -q.y - 0.86);
  float g = min(head, body) * v_radius;
  float ga = clamp(1.0 - g / aa, 0.0, 1.0);
  col = mix(col, vec4(col.rgb * 0.22, col.a), ga * 0.9);`;
export const NodeSquareProgram = shapeProgram(frag("max(p.x, p.y) - 0.886 * v_radius", PERSON));
export const NodeDiamondProgram = shapeProgram(frag("(p.x + p.y - 1.253 * v_radius) * 0.7071"));
