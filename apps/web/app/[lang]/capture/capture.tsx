import { useCallback, useEffect, useRef, useState } from "react";
import { Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { ApiError, api } from "@/lib/api";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";

interface Made {
  id: string;
  kind: "photo" | "video";
}
interface Asked {
  type: string;
  code: string;
  expiresAt: string;
  photos: number;
  mostPhotos: number;
  seconds: number;
  files: Made[];
}

const position = () =>
  new Promise<GeolocationPosition>((done, fail) =>
    navigator.geolocation.getCurrentPosition(done, fail, {
      enableHighAccuracy: true,
      timeout: 20_000,
      maximumAge: 5000,
    }),
  );

/**
 * Photos and a video at the property, by whoever is there: the token after "#" in the link is the proof. Only the
 * camera is offered, because a file from the gallery says nothing about today.
 */
export function Capture({ lang }: { lang: Language }) {
  const t = pick(lang);
  const [token, setToken] = useState<string | null>(null);
  const [data, setData] = useState<Asked | null>(null);
  const [sent, setSent] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [live, setLive] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const { busy, error, run } = useAction();

  const open = useCallback(
    (key: string) =>
      run(async () => setData(await api<Asked>("/capture/open", { method: "POST", body: { token: key } }))),
    [run],
  );
  useEffect(() => {
    const key = location.hash.slice(1);
    setToken(key);
    if (key) void open(key);
  }, [open]);
  useEffect(() => {
    if (video.current && stream) video.current.srcObject = stream;
    return () => {
      for (const track of stream?.getTracks() ?? []) track.stop();
    };
  }, [stream]);

  async function start() {
    setNote(null);
    try {
      await position();
      setStream(
        await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
        }),
      );
    } catch {
      setNote(
        t(
          "The camera, microphone and location are needed. Allow them in the settings of the browser and try again.",
          "कैमरा, माइक और लोकेशन की ज़रूरत है। ब्राउज़र की सेटिंग में अनुमति दें और फिर कोशिश करें।",
        ),
      );
    }
  }

  const upload = (kind: Made["kind"], file: Blob) =>
    run(async () => {
      let at: GeolocationPosition;
      try {
        at = await position();
      } catch {
        throw new ApiError(0, {
          code: "NO_POSITION",
          message: t(
            "Your position was not found. Go into the open and try again.",
            "आपकी जगह नहीं मिली। खुले में जाकर फिर कोशिश करें।",
          ),
        });
      }
      const { latitude, longitude, accuracy } = at.coords;
      const reply = await fetch("/v1/capture/files", {
        method: "POST",
        headers: {
          "content-type": "application/octet-stream",
          "accept-language": lang,
          "x-capture": JSON.stringify({ token, kind, latitude, longitude, accuracyM: accuracy }),
        },
        body: file,
      }).catch(() => null);
      const body = await reply?.json().catch(() => null);
      if (!reply?.ok) {
        throw new ApiError(
          reply?.status ?? 0,
          body ?? { message: t("Not sent. Check your connection.", "नहीं भेजा गया। अपना इंटरनेट देखें।") },
        );
      }
      setData((old) => old && { ...old, files: body.files });
    });

  async function photo() {
    const shown = video.current;
    if (!shown?.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = shown.videoWidth;
    canvas.height = shown.videoHeight;
    canvas.getContext("2d")!.drawImage(shown, 0, 0);
    const file = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.88));
    if (file) await upload("photo", file);
  }

  function film() {
    if (!stream || !data) return;
    const type = ["video/mp4", "video/webm"].find((name) => MediaRecorder.isTypeSupported(name));
    const recorder = new MediaRecorder(stream, { ...(type && { mimeType: type }), videoBitsPerSecond: 2_500_000 });
    const parts: Blob[] = [];
    recorder.ondataavailable = (event) => parts.push(event.data);
    recorder.start();
    let rest = data.seconds;
    setLeft(rest);
    const timer = setInterval(() => {
      rest -= 1;
      setLeft(rest > 0 ? rest : null);
      if (rest <= 0 || recorder.state !== "recording") {
        clearInterval(timer);
        if (recorder.state === "recording") recorder.stop();
      }
    }, 1000);
    recorder.onstop = () => {
      setLeft(null);
      void upload("video", new Blob(parts, { type: recorder.mimeType }));
    };
  }

  if (sent) {
    return (
      <>
        <h1>{t("Thank you", "धन्यवाद")}</h1>
        <p className={`${ui.note} ${ui.good}`} role="status">
          {t("Everything arrived. You can close this page.", "सब कुछ पहुँच गया। आप यह पेज बंद कर सकते हैं।")}
        </p>
      </>
    );
  }
  const photos = data?.files.filter((file) => file.kind === "photo").length ?? 0;
  const filmed = data?.files.some((file) => file.kind === "video") ?? false;
  const ready = data !== null && photos >= data.photos && filmed;
  return (
    <>
      <h1>{t("Photos at the property", "संपत्ति पर फ़ोटो")}</h1>
      {token === "" && <p>{t("This link is not complete.", "यह लिंक अधूरा है।")}</p>}
      <Problem error={error} lang={lang} />
      {note && (
        <p className={ui.note} role="alert">
          {note}
        </p>
      )}
      {data && (
        <>
          <p className={ui.lead}>
            {t(
              `Stand at the property (${typeName(lang, data.type)}). Only our staff see these pictures and where they were made. They are deleted after 90 days.`,
              `संपत्ति (${typeName(lang, data.type)}) पर खड़े हों। ये तस्वीरें और जगह केवल हमारे कर्मचारी देखते हैं। वे 90 दिन बाद हटा दी जाती हैं।`,
            )}
          </p>
          <ol className={ui.stack}>
            <li>
              {t(`At least ${data.photos} photos from different sides:`, `अलग-अलग ओर से कम से कम ${data.photos} फ़ोटो:`)}{" "}
              <strong>
                {photos}/{data.photos}
              </strong>
            </li>
            <li>
              {t(
                `One video of ${data.seconds} seconds. Turn around slowly and say this number aloud:`,
                `${data.seconds} सेकंड का एक वीडियो। धीरे-धीरे घूमें और यह नंबर ज़ोर से बोलें:`,
              )}{" "}
              <strong>{data.code.split("").join(" ")}</strong> {filmed && t("Done.", "हो गया।")}
            </li>
          </ol>
          {stream ? (
            <>
              <video
                ref={video}
                onLoadedData={() => setLive(true)}
                autoPlay
                playsInline
                muted
                style={{ width: "100%", background: "#000" }}
              />
              <div className={ui.row}>
                <button
                  type="button"
                  className={ui.button}
                  disabled={busy || !live || left !== null || photos >= data.mostPhotos}
                  onClick={photo}
                >
                  {t("Take a photo", "फ़ोटो लें")}
                </button>
                <button
                  type="button"
                  className={ui.button}
                  disabled={busy || !live || left !== null || filmed}
                  onClick={film}
                >
                  {left === null
                    ? t("Start the video", "वीडियो शुरू करें")
                    : t(`Recording, ${left}`, `रिकॉर्ड हो रहा है, ${left}`)}
                </button>
              </div>
              <p role="status" className={ui.help}>
                {busy && t("Sending", "भेजा जा रहा है")}
              </p>
            </>
          ) : (
            <button type="button" className={ui.button} onClick={start}>
              {t("Open the camera", "कैमरा खोलें")}
            </button>
          )}
          <div className={ui.section}>
            <button
              type="button"
              className={ui.button}
              disabled={busy || !ready}
              onClick={() =>
                run(async () => {
                  await api("/capture/send", { method: "POST", body: { token } });
                  setStream(null);
                  setSent(true);
                })
              }
            >
              {t("Finish", "पूरा करें")}
            </button>
            <p className={ui.help}>
              {t("The link works until", "लिंक तब तक चलेगा:")} {dayTime(data.expiresAt, lang)}
            </p>
          </div>
        </>
      )}
    </>
  );
}
