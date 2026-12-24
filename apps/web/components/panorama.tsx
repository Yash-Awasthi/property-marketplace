"use client";

import { useEffect, useRef, useState } from "react";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import styles from "./viewer.module.css";

const VERTEX = "attribute vec2 p;varying vec2 v;void main(){v=p;gl_Position=vec4(p,0.,1.);}";
const FRAGMENT = `precision highp float;
varying vec2 v;uniform sampler2D image;uniform float yaw,pitch,zoom,wide;
void main(){
  vec3 d=normalize(vec3(v.x*wide*zoom,v.y*zoom,1.));
  d=vec3(d.x,d.y*cos(pitch)+d.z*sin(pitch),d.z*cos(pitch)-d.y*sin(pitch));
  d=vec3(d.x*cos(yaw)+d.z*sin(yaw),d.y,d.z*cos(yaw)-d.x*sin(yaw));
  gl_FragColor=texture2D(image,vec2(atan(d.x,d.z)/6.2831853+.5,acos(clamp(d.y,-1.,1.))/3.1415927));
}`;

export interface Room {
  id: string;
  label: string;
  src: string;
  hotspots: { to: string; yaw: number; pitch: number }[];
}

const RADIANS = Math.PI / 180;

/** Shows a 360 photo or video. Drag, use the arrow keys, or open a room from the list. */
export function Panorama({ rooms, video, lang }: { rooms: Room[]; video?: boolean; lang: Language }) {
  const t = pick(lang);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [roomId, setRoomId] = useState(rooms[0]!.id);
  const [failed, setFailed] = useState(false);
  const view = useRef({ yaw: 0, pitch: 0, zoom: 0.8 });
  const redraw = useRef(() => {});
  const room = rooms.find((item) => item.id === roomId) ?? rooms[0]!;

  useEffect(() => {
    const element = canvas.current!;
    const gl = element.getContext("webgl", { antialias: false });
    if (!gl) {
      setFailed(true);
      return;
    }
    const program = gl.createProgram()!;
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      setFailed(true);
      return;
    }
    // biome-ignore lint/correctness/useHookAtTopLevel: a WebGL call, not a React hook
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.bindAttribLocation(program, 0, "p");
    gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ] as const) {
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    }
    const place = (name: string, value: number) => gl.uniform1f(gl.getUniformLocation(program, name), value);

    let frame = 0;
    let source: HTMLImageElement | HTMLVideoElement | null = null;
    const draw = () => {
      frame = 0;
      if (!source) return;
      const scale = Math.min(devicePixelRatio, 2);
      const [width, height] = [Math.round(element.clientWidth * scale), Math.round(element.clientHeight * scale)];
      if (element.width !== width || element.height !== height) {
        element.width = width;
        element.height = height;
      }
      gl.viewport(0, 0, width, height);
      if (source instanceof HTMLVideoElement) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
      }
      place("yaw", view.current.yaw * RADIANS);
      place("pitch", view.current.pitch * RADIANS);
      place("zoom", view.current.zoom);
      place("wide", width / height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (source instanceof HTMLVideoElement && !source.paused) ask();
    };
    const ask = () => {
      frame ||= requestAnimationFrame(draw);
    };
    redraw.current = ask;

    if (video) {
      const film = document.createElement("video");
      film.src = room.src;
      film.loop = true;
      film.muted = true;
      film.playsInline = true;
      film.oncanplay = () => {
        source = film;
        ask();
      };
      film.onerror = () => setFailed(true);
      film.play().catch(() => {});
    } else {
      const image = new Image();
      image.onload = () => {
        source = image;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
        ask();
      };
      image.onerror = () => setFailed(true);
      image.src = room.src;
    }
    const size = new ResizeObserver(ask);
    size.observe(element);
    return () => {
      size.disconnect();
      cancelAnimationFrame(frame);
      if (source instanceof HTMLVideoElement) source.pause();
    };
  }, [room.src, video]);

  const turn = (yaw: number, pitch: number) => {
    const now = view.current;
    now.yaw = ((now.yaw + yaw + 540) % 360) - 180;
    now.pitch = Math.max(-85, Math.min(85, now.pitch + pitch));
    redraw.current();
  };
  const zoom = (times: number) => {
    view.current.zoom = Math.max(0.3, Math.min(1.3, view.current.zoom * times));
    redraw.current();
  };

  if (failed) {
    return (
      <p>
        {t(
          "This browser cannot show the 360 view. Please use the photos.",
          "यह ब्राउज़र 360 व्यू नहीं दिखा सकता। कृपया फ़ोटो देखें।",
        )}
      </p>
    );
  }
  return (
    <div className={styles.panorama}>
      <canvas
        ref={canvas}
        tabIndex={0}
        role="img"
        aria-label={`${t("360 view", "360 व्यू")}: ${room.label}. ${t("Use the arrow keys to look around.", "चारों ओर देखने के लिए तीर वाले बटन दबाएँ।")}`}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const degrees = (90 * view.current.zoom) / event.currentTarget.clientHeight;
          turn(-event.movementX * degrees, event.movementY * degrees);
        }}
        onKeyDown={(event) => {
          const step = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, 6], ArrowDown: [0, -6] }[event.key];
          if (step) {
            event.preventDefault();
            turn(step[0]!, step[1]!);
          } else if (event.key === "+" || event.key === "=") zoom(0.85);
          else if (event.key === "-") zoom(1.18);
        }}
      />
      <div className={styles.tools}>
        <button type="button" onClick={() => zoom(0.85)} aria-label={t("Closer", "पास से")}>
          +
        </button>
        <button type="button" onClick={() => zoom(1.18)} aria-label={t("Wider", "दूर से")}>
          −
        </button>
      </div>
      {rooms.length > 1 && (
        <ul className={styles.rooms}>
          {[...rooms.filter((item) => room.hotspots.some((spot) => spot.to === item.id)), ...rooms]
            .filter((item, index, all) => item.id !== room.id && all.indexOf(item) === index)
            .map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => setRoomId(item.id)}>
                  {item.label}
                </button>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}
