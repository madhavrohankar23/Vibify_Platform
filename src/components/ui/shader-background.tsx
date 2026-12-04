import { useRef, useEffect } from 'react';
import { useReducedMotion } from '@/hooks/useReducedMotion';

const defaultShaderSource = `#version 300 es
precision highp float;
out vec4 O;
uniform vec2 resolution;
uniform float time;
#define FC gl_FragCoord.xy
#define T time
#define R resolution
#define MN min(R.x,R.y)
float rnd(vec2 p) {
  p=fract(p*vec2(12.9898,78.233));
  p+=dot(p,p+34.56);
  return fract(p.x*p.y);
}
float noise(in vec2 p) {
  vec2 i=floor(p), f=fract(p), u=f*f*(3.-2.*f);
  float
  a=rnd(i),
  b=rnd(i+vec2(1,0)),
  c=rnd(i+vec2(0,1)),
  d=rnd(i+1.);
  return mix(mix(a,b,u.x),mix(c,d,u.x),u.y);
}
float fbm(vec2 p) {
  float t=.0, a=1.; mat2 m=mat2(1.,-.5,.2,1.2);
  for (int i=0; i<5; i++) {
    t+=a*noise(p);
    p*=2.*m;
    a*=.5;
  }
  return t;
}
float clouds(vec2 p) {
  float d=1., t=.0;
  for (float i=.0; i<3.; i++) {
    float a=d*fbm(i*10.+p.x*.2+.2*(1.+i)*p.y+d+i*i+p);
    t=mix(t,d,a);
    d=a;
    p*=2./(i+1.);
  }
  return t;
}
void main(void) {
  vec2 uv=(FC-.5*R)/MN,st=uv*vec2(2,1);
  vec3 col=vec3(0);
  float bg=clouds(vec2(st.x+T*.5,-st.y));
  uv*=1.-.3*(sin(T*.2)*.5+.5);
  for (float i=1.; i<12.; i++) {
    uv+=.1*cos(i*vec2(.1+.01*i, .8)+i*i+T*.5+.1*uv.x);
    vec2 p=uv;
    float d=length(p);
    col+=.00125/d*(cos(sin(i)*vec3(1,2,3))+1.);
    float b=noise(i+p+bg*1.731);
    col+=.002*b/length(max(p,vec2(b*p.x*.02,p.y)));
    col=mix(col,vec3(bg*.25,bg*.137,bg*.05),d);
  }
  O=vec4(col,1);
}`;

class WebGLRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram | null = null;
  private shaders: WebGLShader[] = [];
  private buffer: WebGLBuffer | null = null;
  private resolution: WebGLUniformLocation | null = null;
  private time: WebGLUniformLocation | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('WebGL unavailable');
    this.gl = gl;
    try {
      this.program = gl.createProgram();
      if (!this.program) throw new Error('WebGL program unavailable');
      for (const [kind, source] of [
        [gl.VERTEX_SHADER, '#version 300 es\nin vec4 position; void main() { gl_Position = position; }'],
        [gl.FRAGMENT_SHADER, defaultShaderSource],
      ] as const) {
        const shader = gl.createShader(kind);
        if (!shader) throw new Error('WebGL shader unavailable');
        this.shaders.push(shader);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error('WebGL shader unsupported');
        gl.attachShader(this.program, shader);
      }
      gl.linkProgram(this.program);
      if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) throw new Error('WebGL program unsupported');
      this.buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, 1, -1, -1, 1, 1, 1, -1]), gl.STATIC_DRAW);
      const position = gl.getAttribLocation(this.program, 'position');
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      this.resolution = gl.getUniformLocation(this.program, 'resolution');
      this.time = gl.getUniformLocation(this.program, 'time');
    } catch (error) { this.dispose(); throw error; }
  }

  render(elapsed: number) {
    const gl = this.gl;
    if (!this.program || gl.isContextLost()) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.program);
    gl.uniform2f(this.resolution, this.canvas.width, this.canvas.height);
    gl.uniform1f(this.time, elapsed * 0.00035);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose() {
    this.shaders.forEach(shader => this.gl.deleteShader(shader));
    if (this.buffer) this.gl.deleteBuffer(this.buffer);
    if (this.program) this.gl.deleteProgram(this.program);
    this.program = null;
  }
}

export const useShaderBackground = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: WebGLRenderer;
    try { renderer = new WebGLRenderer(canvas); }
    catch { return; } // The CSS atmosphere remains visible without WebGL.

    let frame = 0, elapsed = 0, previous = 0, lastDraw = 0;
    const resize = () => {
      // An atmospheric layer needs fewer pixels than foreground UI. Keep its
      // GPU cost bounded on high-density phones and large desktop displays.
      const scale = Math.min(0.75, 840 / Math.max(window.innerWidth, window.innerHeight));
      canvas.width = Math.max(1, Math.round(window.innerWidth * scale));
      canvas.height = Math.max(1, Math.round(window.innerHeight * scale));
      renderer.render(elapsed);
    };
    const loop = (now: number) => {
      elapsed += previous ? Math.min(now - previous, 64) : 0;
      previous = now;
      if (now - lastDraw >= 1000 / 30) { renderer.render(elapsed); lastDraw = now; }
      frame = window.requestAnimationFrame(loop);
    };
    const syncVisibility = () => {
      window.cancelAnimationFrame(frame);
      previous = 0;
      if (!document.hidden && !reducedMotion) frame = window.requestAnimationFrame(loop);
    };
    resize();
    syncVisibility();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', syncVisibility);
      renderer.dispose();
    };
  }, [reducedMotion]);

  return canvasRef;
};

interface ShaderBackgroundProps { className?: string; opacity?: number; }
const ShaderBackground = ({ className = '', opacity = 0.6 }: ShaderBackgroundProps) => {
  const canvasRef = useShaderBackground();
  return <canvas ref={canvasRef} aria-hidden="true" className={`fixed inset-0 w-full h-full pointer-events-none ${className}`}
    style={{ opacity, zIndex: 0, background: 'radial-gradient(ellipse at 50% 30%, #392b1c, #101012 75%)' }} />;
};

export default ShaderBackground;
