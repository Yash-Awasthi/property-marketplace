"use client";

import { useEffect, useRef, useState } from "react";
import { pick } from "@/lib/pick";
import { farFirst, fillCells, mostSpots, ROW, reachOf, SPOT } from "@/lib/scan";
import type { Language } from "@/lib/site";
import { Icon } from "./icon";
import styles from "./viewer.module.css";

const VERTEX = `#version 300 es
precision highp float;precision highp int;
uniform highp usampler2D cells;uniform mat4 view,projection;uniform vec2 focal,size;
in vec2 corner;in uint index;out vec4 colour;out vec2 at;
void main(){
  ivec2 cell=ivec2(int(index&1023u)<<1,int(index>>10u));
  uvec4 a=texelFetch(cells,cell,0);
  vec4 seen=view*vec4(uintBitsToFloat(a.xyz),1.);
  vec4 clip=projection*seen;
  float edge=1.3*clip.w;
  gl_Position=vec4(0.,0.,2.,1.);
  if(clip.w<=0.||abs(clip.x)>edge||abs(clip.y)>edge)return;
  uvec4 b=texelFetch(cells,cell+ivec2(1,0),0);
  vec2 p=unpackHalf2x16(b.x),q=unpackHalf2x16(b.y),r=unpackHalf2x16(b.z);
  mat3 shape=mat3(p.x,p.y,q.x,p.y,q.y,r.x,q.x,r.x,r.y);
  float z=seen.z;
  mat3 j=mat3(-focal.x/z,0.,0.,0.,-focal.y/z,0.,focal.x*seen.x/(z*z),focal.y*seen.y/(z*z),0.);
  mat3 m=j*mat3(view);
  mat3 flat2=m*shape*transpose(m);
  float middle=.5*(flat2[0][0]+flat2[1][1]);
  float spread=length(vec2(.5*(flat2[0][0]-flat2[1][1]),flat2[0][1]));
  float l1=middle+spread,l2=max(middle-spread,.05);
  vec2 way=abs(flat2[0][1])<1e-6?(flat2[0][0]>=flat2[1][1]?vec2(1.,0.):vec2(0.,1.)):normalize(vec2(flat2[0][1],l1-flat2[0][0]));
  vec2 major=min(sqrt(2.*l1),1024.)*way,minor=min(sqrt(2.*l2),1024.)*vec2(way.y,-way.x);
  at=corner;
  colour=vec4(float(b.w&255u),float(b.w>>8u&255u),float(b.w>>16u&255u),float(b.w>>24u))/255.;
  gl_Position=vec4(clip.xy/clip.w+(corner.x*major+corner.y*minor)*2./size,0.,1.);
}`;
const FRAGMENT = `#version 300 es
precision highp float;in vec4 colour;in vec2 at;out vec4 seen;
void main(){float d=dot(at,at);if(d>4.)discard;float a=exp(-d)*colour.a;seen=vec4(colour.rgb*a,a);}`;

const WIDE = (60 * Math.PI) / 180;

function programOf(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  for (const [kind, text] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  // biome-ignore lint/correctness/useHookAtTopLevel: a call of WebGL, not a hook
  gl.useProgram(program);
  return program;
}

/** Shows a scan of a room. It loads in steps, and the first look needs only a small part of the file. */
export function ScanViewer({
  src,
  label,
  lang,
  done,
  fail,
}: {
  src: string;
  label: string;
  lang: Language;
  done: () => void;
  fail: () => void;
}) {
  const t = pick(lang);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef({ yaw: 0.6, pitch: 0.25, far: 1.8 });
  const redraw = useRef(() => {});
  const [share, setShare] = useState(0);

  useEffect(() => {
    const element = canvas.current!;
    const gl = element.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power" });
    const program = gl && programOf(gl);
    if (!gl || !program) return fail();
    const device = navigator as { deviceMemory?: number; connection?: { saveData?: boolean; effectiveType?: string } };
    const slow = !!device.connection?.saveData || /2g/.test(device.connection?.effectiveType ?? "");
    const most = mostSpots(device.deviceMemory, slow);
    const stop = new AbortController();
    const gone = new AbortController();
    const file = new ArrayBuffer(most * SPOT);
    const bytes = new Uint8Array(file);
    const numbers = new Float32Array(file);
    const cells = new Uint32Array(Math.ceil(most / ROW) * ROW * 8);
    const order = new Uint32Array(most);
    let [count, room, frame, sorted, sortedAt] = [
      0,
      { middle: [0, 0, 0], radius: 1 } as ReturnType<typeof reachOf>,
      0,
      "",
      0,
    ];

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0.13, 0.06, 0.09, 1);
    gl.activeTexture(gl.TEXTURE0);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, name, gl.NEAREST);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, ROW * 2, Math.ceil(most / ROW));
    const place = (name: string) => gl.getUniformLocation(program, name);
    const corner = gl.getAttribLocation(program, "corner");
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-2, -2, 2, -2, 2, 2, -2, 2]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    const index = gl.getAttribLocation(program, "index");
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, order.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(index);
    gl.vertexAttribIPointer(index, 1, gl.UNSIGNED_INT, 0, 0);
    gl.vertexAttribDivisor(index, 1);

    const draw = () => {
      frame = 0;
      if (!count) return;
      const [width, height] = [element.clientWidth, element.clientHeight];
      // A finer picture than this only makes a phone warm.
      const fine = Math.min(devicePixelRatio, 1.5);
      const [w, h] = [Math.max(1, Math.round(width * fine)), Math.max(1, Math.round(height * fine))];
      if (element.width !== w || element.height !== h) [element.width, element.height] = [w, h];
      const { yaw, pitch, far } = view.current;
      const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), -Math.sin(pitch)];
      // The three axes of the camera. It looks along the third, backwards, and from above when the pitch is positive.
      const [x, y, z] = [
        [cy, 0, -sy],
        [sy * sp, cp, cy * sp],
        [sy * cp, -sp, cy * cp],
      ] as const;
      const { middle, radius } = room;
      const eye = middle.map((value, i) => value + z[i]! * far * radius);
      const dot = (axis: readonly number[]) => -(axis[0]! * eye[0]! + axis[1]! * eye[1]! + axis[2]! * eye[2]!);
      const matrix = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, dot(x), dot(y), dot(z), 1];
      const f = 1 / Math.tan(WIDE / 2);
      const [near, end] = [radius * 0.01, radius * 100];
      const lens = [
        (f * h) / w,
        0,
        0,
        0,
        0,
        f,
        0,
        0,
        0,
        0,
        (end + near) / (near - end),
        -1,
        0,
        0,
        (2 * end * near) / (near - end),
        0,
      ];
      const now = `${count}|${yaw.toFixed(2)}|${pitch.toFixed(2)}`;
      if (now !== sorted) {
        if (performance.now() - sortedAt > 80) {
          farFirst(numbers, count, [-z[0], -z[1], -z[2]], order);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, order, 0, count);
          [sorted, sortedAt] = [now, performance.now()];
        } else ask();
      }
      gl.viewport(0, 0, w, h);
      gl.uniformMatrix4fv(place("view"), false, matrix);
      gl.uniformMatrix4fv(place("projection"), false, lens);
      gl.uniform2f(place("focal"), (f * h) / 2, (f * h) / 2);
      gl.uniform2f(place("size"), w, h);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArraysInstanced(gl.TRIANGLE_FAN, 0, 4, count);
    };
    const ask = () => {
      frame ||= requestAnimationFrame(draw);
    };
    redraw.current = ask;

    /** Shows what has arrived. Whole rows of the texture are sent again. */
    const take = (read: number) => {
      const next = Math.floor(read / SPOT);
      if (next <= count) return;
      const first = !count;
      fillCells(file, count, next, cells);
      const [from, to] = [Math.floor(count / ROW), Math.ceil(next / ROW)];
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        from,
        ROW * 2,
        to - from,
        gl.RGBA_INTEGER,
        gl.UNSIGNED_INT,
        cells,
        from * ROW * 8,
      );
      count = next;
      if (first || count < 20_000) room = reachOf(numbers, count);
      if (first) done();
      ask();
    };
    const load = async () => {
      const answer = await fetch(src, { headers: { range: `bytes=0-${file.byteLength - 1}` }, signal: stop.signal });
      if (!answer.ok || !answer.body) throw new Error("no file");
      const whole = Math.min(file.byteLength, Number(answer.headers.get("content-length")) || file.byteLength);
      const reader = answer.body.getReader();
      let [read, shown] = [0, 0];
      for (;;) {
        const { value, done: ended } = await reader.read();
        const part = value?.subarray(0, file.byteLength - read);
        if (part) bytes.set(part, read);
        read += part?.length ?? 0;
        const finished = ended || read >= file.byteLength;
        if (finished || (read >= 5000 * SPOT && performance.now() - shown > 400)) {
          take(read);
          shown = performance.now();
          setShare(finished ? 1 : read / whole);
        }
        if (finished) break;
      }
      if (!count) throw new Error("empty");
      stop.abort();
    };
    load().catch(() => {
      // Half a room is worth more than a message.
      if (stop.signal.aborted) return;
      if (count) setShare(1);
      else fail();
    });

    const fingers = new Map<number, [number, number]>();
    const spread = () => {
      const [a, b] = [...fingers.values()];
      return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0;
    };
    const zoom = (by: number) => {
      view.current.far = Math.min(4, Math.max(0.02, view.current.far * by));
      ask();
    };
    const listen = <K extends keyof HTMLElementEventMap>(name: K, work: (event: HTMLElementEventMap[K]) => void) =>
      element.addEventListener(name, work, { signal: gone.signal, passive: false });
    listen("pointerdown", (event) => {
      element.setPointerCapture(event.pointerId);
      fingers.set(event.pointerId, [event.clientX, event.clientY]);
    });
    listen("pointermove", (event) => {
      const last = fingers.get(event.pointerId);
      if (!last) return;
      const before = spread();
      fingers.set(event.pointerId, [event.clientX, event.clientY]);
      if (fingers.size > 1) return before && zoom(before / Math.max(1, spread()));
      view.current.yaw -= (event.clientX - last[0]) * 0.006;
      view.current.pitch = Math.max(-1.5, Math.min(1.5, view.current.pitch + (event.clientY - last[1]) * 0.006));
      ask();
    });
    for (const name of ["pointerup", "pointercancel"] as const)
      listen(name, (event) => fingers.delete(event.pointerId));
    listen("wheel", (event) => {
      event.preventDefault();
      zoom(Math.exp(event.deltaY * 0.001));
    });
    listen("webglcontextlost" as keyof HTMLElementEventMap, fail);
    const watch = new ResizeObserver(ask);
    watch.observe(element);
    return () => {
      stop.abort();
      gone.abort();
      watch.disconnect();
      cancelAnimationFrame(frame);
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
    };
  }, [src, done, fail]);

  const turn = (yaw: number, pitch: number, by = 1) => {
    const now = view.current;
    now.yaw += yaw;
    now.pitch = Math.max(-1.5, Math.min(1.5, now.pitch + pitch));
    now.far = Math.min(4, Math.max(0.02, now.far * by));
    redraw.current();
  };
  const KEYS: Record<string, () => void> = {
    ArrowLeft: () => turn(0.15, 0),
    ArrowRight: () => turn(-0.15, 0),
    ArrowUp: () => turn(0, 0.1),
    ArrowDown: () => turn(0, -0.1),
    "+": () => turn(0, 0, 0.85),
    "-": () => turn(0, 0, 1.18),
  };
  return (
    <div className={`${styles.view} ${styles.panorama}`}>
      <canvas
        ref={canvas}
        role="img"
        tabIndex={0}
        aria-label={t(
          `${label}. Drag or use the arrow keys to turn, + and - to move closer.`,
          `${label}। घुमाने के लिए खींचें या तीर वाली कुंजियाँ दबाएँ, पास जाने के लिए + और -।`,
        )}
        onKeyDown={(event) => {
          const act = KEYS[event.key];
          if (!act) return;
          event.preventDefault();
          event.stopPropagation();
          act();
        }}
      />
      <div className={styles.tools}>
        <button type="button" aria-label={t("Closer", "पास")} onClick={() => turn(0, 0, 0.8)}>
          <Icon name="plus" />
        </button>
        <button type="button" aria-label={t("Farther", "दूर")} onClick={() => turn(0, 0, 1.25)}>
          <Icon name="minus" />
        </button>
      </div>
      {share > 0 && share < 1 && (
        <p role="status">{t(`${Math.round(share * 100)}% loaded`, `${Math.round(share * 100)}% लोड हुआ`)}</p>
      )}
    </div>
  );
}
