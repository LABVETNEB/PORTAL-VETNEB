type Rgb = readonly [number, number, number];

export type SpecimenInkPalette = { base: Rgb; light: Rgb; core: Rgb };

export const INK_DROP_COUNT = 8;

const VERTEX_SHADER = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
const FRAGMENT_SHADER = `precision highp float;uniform vec2 R;uniform float T,S,H;uniform vec3 A,B,C,D[8];
float h(vec2 p){p=fract(p*vec2(.1031,.1130));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*17.);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fb(vec2 p){float v=0.,a=.52;for(int i=0;i<4;i++){v+=a*n(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.3;a*=.46;}return v;}
void main(){vec2 u=gl_FragCoord.xy/R.y;float t=T*.045;vec2 p=u*S*vec2(1.25,.72);
 vec2 q=vec2(fb(p+vec2(0.,t)),fb(p+vec2(5.2,1.3-t*.8)));
 vec2 r=vec2(fb(p+2.6*q+vec2(1.7,9.2+t*1.3)),fb(p+2.6*q+vec2(8.3-t,2.8)));
 float f=fb(p+2.4*r+vec2(0.,t*.7));
 float drop=0.;for(int i=0;i<8;i++){vec3 d=D[i];if(d.z>=0.){vec2 v=u-d.xy+(r-.5)*(.10+d.z*.09);v.y+=d.z*.018;drop+=exp(-dot(v,v)/(.0025+d.z*.011))*exp(-d.z*.55)*smoothstep(0.,.35,d.z);}}
 float base=clamp(f*1.5-.38+H*(u.x*R.y/R.x-.35),0.,1.);
 float dye=smoothstep(.40,.86,length(r)*.72+f*.26);
 float veil=smoothstep(.30,.75,q.x)*.35;
 vec3 col=mix(A,B,base);col=mix(col,C,clamp(dye*.62+veil*dye+min(drop,1.)*.55,0.,.9));
 col+=(h(gl_FragCoord.xy+.5)-.5)/170.;
 gl_FragColor=vec4(col,1.);}`;

const CONTEXT: WebGLContextAttributes = { antialias: false, powerPreference: "low-power" };

const SOFTWARE_ENGINES = /swiftshader|llvmpipe|softpipe|software|basic render/i;

/**
 * Whether the stain can move on this canvas. Without a graphics card every
 * frame is computed by the processor and would take over the whole machine.
 */
export function canAnimateInk(canvas: HTMLCanvasElement): boolean {
  const gl = canvas.getContext("webgl", { ...CONTEXT, failIfMajorPerformanceCaveat: true });
  if (!gl) return false;

  // Not every browser reports software drawing as a caveat, but its engine has a name.
  // "WebKit WebGL" is the masked name; only then is the extension needed.
  let engine = String(gl.getParameter(gl.RENDERER));
  if (engine === "WebKit WebGL") {
    const names = gl.getExtension("WEBGL_debug_renderer_info");
    if (names) engine = String(gl.getParameter(names.UNMASKED_RENDERER_WEBGL));
  }

  return !SOFTWARE_ENGINES.test(engine);
}

/** Prepares the stain shader on a canvas; null when WebGL is unavailable. */
export function createInkPainter(canvas: HTMLCanvasElement, palette: SpecimenInkPalette, scale: number, spread: number) {
  const gl = canvas.getContext("webgl", CONTEXT);
  const program = gl?.createProgram();

  if (!gl || !program) return null;

  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX_SHADER],
    [gl.FRAGMENT_SHADER, FRAGMENT_SHADER],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }

  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const color = (name: string, value: Rgb) =>
    gl.uniform3f(uniform(name), value[0] / 255, value[1] / 255, value[2] / 255);
  color("A", palette.base);
  color("B", palette.light);
  color("C", palette.core);
  gl.uniform1f(uniform("S"), scale);
  gl.uniform1f(uniform("H"), spread);
  const resolution = uniform("R");
  const time = uniform("T");
  const drops = uniform("D[0]");

  return (requestedWidth: number, requestedHeight: number, seconds: number, dropValues: Float32Array) => {
    const width = Math.max(1, Math.floor(requestedWidth));
    const height = Math.max(1, Math.floor(requestedHeight));

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    gl.viewport(0, 0, width, height);
    gl.uniform2f(resolution, width, height);
    gl.uniform1f(time, seconds);
    gl.uniform3fv(drops, dropValues);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}

/** Frees the graphics memory of a canvas that will not be drawn again. */
export function releaseInk(canvas: HTMLCanvasElement) {
  canvas.getContext("webgl")?.getExtension("WEBGL_lose_context")?.loseContext();
}

type InkStill = { palette: SpecimenInkPalette; scale: number; spread?: number; seed: number };

/** Draws one motionless frame of a stain, then frees its WebGL context. */
export function drawInkStill(target: HTMLCanvasElement, ink: InkStill, width: number, height: number): boolean {
  const source = document.createElement("canvas");
  const paint = createInkPainter(source, ink.palette, ink.scale, ink.spread ?? 0.3);

  if (!paint) {
    releaseInk(source);
    return false;
  }

  paint(width, height, ink.seed, new Float32Array(INK_DROP_COUNT * 3).fill(-1));
  target.width = source.width;
  target.height = source.height;
  target.getContext("2d")?.drawImage(source, 0, 0);
  releaseInk(source);

  return true;
}
