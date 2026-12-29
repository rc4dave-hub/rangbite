import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import QRCode from "qrcode";
import { ArrowLeft, Volume2, VolumeX } from "lucide-react";
import { P2PRoom } from "@/lib/multiplayer";
import { CupLink, peerId } from "@/game/lan";
import { hasNativeLan, nativeLan, onNativeGone, onNativeMessage, onNativeStatus } from "@/game/native-lan";
import { Match, type Hud } from "@/game/match";
import { screenToWorld } from "@/game/draw";
import { SNACKS } from "@/game/sim";

interface Props {
  mode: "local" | "host" | "client";
  name: string;
  snack: number;
  bots: number;
  code?: string;
  selfId: string;
  /** Already-open phone link for a guest who scanned a pass. */
  link?: CupLink | null;
  /** Set when the Android app found this table on the Wi-Fi. */
  lanHost?: string;
  lanPort?: number;
  onLeave: () => void;
}

export function PlayField({ mode, name, snack, bots, code, selfId, link, lanHost, lanPort, onLeave }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const matchRef = useRef<Match | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [muted, setMuted] = useState(false);
  const [board, setBoard] = useState<"unknown" | "up" | "down">("unknown");
  const [passOpen, setPassOpen] = useState(false);
  const [offer, setOffer] = useState<string | null>(null);
  const [passError, setPassError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [lanDown, setLanDown] = useState(false);
  const links = useRef(new Map<string, CupLink>());
  const roomRef = useRef<P2PRoom | null>(null);
  const hudRef = useRef<Hud | null>(null);
  hudRef.current = hud;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const match = new Match({ mode, name, snack, bots });
    matchRef.current = match;
    match.onHud = setHud;

    const lan = nativeLan();
    const useLan = !!lan && !link && (mode === "host" || mode === "client");

    match.onNet = (msg, reliable, to) => {
      if (useLan && lan) {
        lan.send(to ?? "", JSON.stringify(msg));
        return;
      }
      const room = roomRef.current;
      if (link) {
        link.send(msg, reliable);
        return;
      }
      if (to) {
        links.current.get(to)?.send(msg, true);
        room?.send(msg, to);
        return;
      }
      for (const cup of links.current.values()) cup.send(msg, reliable);
      if (!room) return;
      if (reliable) room.send(msg);
      else room.broadcast(msg);
    };

    if (link) {
      link.setHandler((data) => match.ingest("table", data));
      const hello = () => link.send({ t: "hello", name, snack }, true);
      hello();
      const helloTimer = window.setInterval(() => {
        if (match.mySlot < 0 || match.waiting) hello();
      }, 700);
      match.start(canvas);
      return () => {
        window.clearInterval(helloTimer);
        match.stop();
        link.close();
      };
    }

    const offMsg = useLan ? onNativeMessage((from, data) => match.ingest(from, data)) : () => {};
    const offGone = useLan ? onNativeGone((from) => match.dropPeer(from)) : () => {};
    const offStatus = useLan
      ? onNativeStatus((status) => {
          if (status === "joined" && mode === "client" && lan) {
            lan.send("", JSON.stringify({ t: "hello", name, snack }));
          }
          if (status === "failed") setLanDown(true);
        })
      : () => {};

    if (useLan && lan) {
      if (mode === "host" && code) lan.host(code, name, snack);
      else if (mode === "client" && lanHost && lanPort) lan.join(lanHost, lanPort);
      else if (mode === "client") setLanDown(true);
    }

    let room: P2PRoom | null = null;
    let helloTimer = 0;
    if (!useLan && (mode === "host" || mode === "client") && code) {
      room = new P2PRoom({
        room: code,
        selfId,
        name,
        onMessage: (from, data) => match.ingest(from, data),
        onPeersChanged: (peers) => {
          if (mode !== "host" || !match.sim) return;
          const alive = new Set(peers.map((p) => p.id));
          for (const id of [...match.sim.peerSlot.keys()]) {
            if (!alive.has(id) && !links.current.has(id)) match.dropPeer(id);
          }
        },
      });
      roomRef.current = room;
      void room.join();
      if (mode === "client") {
        const hello = () => room?.send({ t: "hello", name, snack });
        hello();
        helloTimer = window.setInterval(() => {
          if (match.mySlot < 0 || match.waiting) hello();
        }, 700);
      }
    }

    let beat = 0;
    if (mode === "host" && code) {
      if (useLan && lan) {
        const pulse = () => lan.setRoster(Math.max(1, hudRef.current?.players.length ?? 1));
        pulse();
        beat = window.setInterval(pulse, 2000);
        setBoard("up");
      } else {
        const pulse = () => {
          const players = hudRef.current?.players.length ?? 1;
          void fetch("/api/beacons", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ op: "up", code, name, snack, players: Math.max(1, players), max: 6 }),
          })
            .then((r) => setBoard(r.ok ? "up" : "down"))
            .catch(() => setBoard("down"));
        };
        pulse();
        beat = window.setInterval(pulse, 2000);
      }
    }

    if (useLan && lan && mode === "client") {
      const hello = () => lan.send("", JSON.stringify({ t: "hello", name, snack }));
      helloTimer = window.setInterval(() => {
        if (match.mySlot < 0 || match.waiting) hello();
      }, 700);
    }

    match.start(canvas);
    const onContext = (e: Event) => e.preventDefault();
    canvas.addEventListener("contextmenu", onContext);
    return () => {
      window.clearInterval(helloTimer);
      window.clearInterval(beat);
      canvas.removeEventListener("contextmenu", onContext);
      room?.close();
      roomRef.current = null;
      for (const cup of links.current.values()) cup.close();
      links.current.clear();
      offMsg();
      offGone();
      offStatus();
      if (useLan) lan?.leave();
      match.stop();
      if (!useLan && mode === "host" && code) {
        void fetch("/api/beacons", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ op: "down", code }),
          keepalive: true,
        }).catch(() => {});
      }
    };
    // Mount once per table. The parent keys this view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    matchRef.current?.setMuted(muted);
  }, [muted]);

  function aimFrom(e: ReactPointerEvent<HTMLCanvasElement>) {
    const match = matchRef.current;
    const canvas = canvasRef.current;
    if (!match || !canvas || !window.matchMedia("(pointer: fine)").matches) return;
    const rect = canvas.getBoundingClientRect();
    const world = screenToWorld(e.clientX, e.clientY, rect, match.camera());
    const p = match.pos();
    match.setAim(Math.atan2(world.y - p.y, world.x - p.x));
  }

  async function makePass() {
    setPassOpen(true);
    setPassError(null);
    setScanning(false);
    const cup = new CupLink(peerId("g"), true);
    links.current.set(cup.id, cup);
    cup.setHandler((data) => matchRef.current?.ingest(cup.id, data));
    try {
      const text = await cup.offerText();
      setOffer(text);
    } catch {
      setPassError("Could not build a pass. Use the table code if you have a connection.");
      cup.close();
      links.current.delete(cup.id);
    }
  }

  async function acceptReply(text: string) {
    const cup = [...links.current.values()].find((c) => c.pc.signalingState !== "stable" || !c.pc.remoteDescription);
    const target = cup ?? [...links.current.values()].at(-1);
    if (!target) return;
    try {
      await target.takeAnswer(text.trim());
      setScanning(false);
      setPassError(null);
      setOffer(null);
    } catch (err) {
      setPassError(err instanceof Error ? err.message : "Could not read that reply.");
    }
  }

  const phase = hud?.phase ?? "lobby";
  const showLobby = mode === "host" && phase === "lobby";

  return (
    <div className="flex h-dvh min-h-0 flex-col bg-ink text-cream">
      <div className="relative min-h-0 flex-1">
        <canvas
          ref={canvasRef}
          className="h-full w-full touch-none"
          onPointerDown={(e) => {
            matchRef.current?.unlock();
            if (e.button === 0) matchRef.current?.setThrow(true);
            if (e.button === 2) matchRef.current?.tapSlash();
            aimFrom(e);
          }}
          onPointerMove={aimFrom}
          onPointerUp={(e) => {
            if (e.button === 0) matchRef.current?.setThrow(false);
          }}
          onPointerLeave={() => {
            matchRef.current?.setAim(null);
            matchRef.current?.setThrow(false);
          }}
        />
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-end gap-2 p-3">
          <button
            type="button"
            className="pointer-events-auto grid size-11 place-items-center rounded-full bg-ink/80 text-cream"
            onClick={() => {
              matchRef.current?.unlock();
              setMuted((m) => !m);
            }}
            aria-label={muted ? "Unmute" : "Mute"}
          >
            {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
          </button>
          <button
            type="button"
            className="pointer-events-auto grid size-11 place-items-center rounded-full bg-ink/80 text-cream"
            onClick={onLeave}
            aria-label="Leave table"
          >
            <ArrowLeft className="size-5" />
          </button>
        </div>

        {showLobby && (
          <div className="absolute inset-x-0 bottom-0 flex justify-center p-3">
            <div className="max-h-[62%] w-full max-w-md overflow-y-auto rounded-3xl bg-ink/88 px-4 py-4 text-cream backdrop-blur-sm">
              <p className="font-display text-3xl tracking-wide">{code}</p>
              <p className="mt-1 text-sm text-cream/80">
                {hasNativeLan()
                  ? "Phones on this Wi-Fi with Rangbite open will see this table. No internet."
                  : board === "down"
                    ? "The match board is unreachable. Show a pass and it stays on this Wi-Fi."
                    : "Open tables show up for anyone in Rangbite. After the hello, throws go phone to phone."}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="rounded-full bg-chili px-4 py-3 font-display text-lg text-cream"
                  onClick={() => {
                    matchRef.current?.unlock();
                    matchRef.current?.startFight();
                  }}
                >
                  Start tossing
                </button>
                {hasNativeLan() ? null : (
                  <button
                    type="button"
                    className="rounded-full bg-cream/10 px-4 py-3 text-cream"
                    onClick={() => void makePass()}
                  >
                    Offline pass
                  </button>
                )}
              </div>
              <ul className="mt-3 flex flex-col gap-1 text-sm">
                {(hud?.players ?? []).map((p) => (
                  <li key={p.slot} className="flex items-center gap-2">
                    <span className="size-2.5 rounded-full" style={{ background: SNACKS[p.snack]?.fill ?? "#fff" }} />
                    {p.name}
                    {p.bot ? <span className="text-cream/60">bot</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {mode === "client" && (hud?.waiting || hud?.full || !hud || lanDown) && (
          <div className="absolute inset-x-0 top-16 flex justify-center px-4">
            <p className="rounded-full bg-ink/80 px-4 py-2 text-sm text-cream">
              {hud?.full
                ? "That table is full."
                : lanDown
                  ? "Can't reach that phone. Same Wi-Fi?"
                  : hud?.waiting
                    ? "You're in for the next toss."
                    : "Finding the host…"}
            </p>
          </div>
        )}

        {phase === "match" && mode !== "client" && (
          <div className="absolute inset-x-0 bottom-24 flex justify-center">
            <button
              type="button"
              className="rounded-full bg-chili px-5 py-3 font-display text-lg text-cream"
              onClick={() => matchRef.current?.rematch()}
            >
              Toss again
            </button>
          </div>
        )}

        {passOpen && (
          <div className="absolute inset-0 z-10 flex items-end justify-center bg-ink/70 p-4 sm:items-center">
            <div className="w-full max-w-sm rounded-3xl bg-cream p-4 text-ink">
              <h2 className="font-display text-2xl">Wi-Fi pass</h2>
              <p className="mt-1 text-sm text-ink/80">
                Guest scans this, then you scan their reply. No internet after the page is open. Browsers can't beacon on their own.
              </p>
              {offer ? <Qr text={offer} /> : <p className="mt-3 text-sm">Building pass…</p>}
              {passError ? <p className="mt-2 text-sm text-chili">{passError}</p> : null}
              {scanning ? (
                <Scanner
                  onResult={(text) => {
                    void acceptReply(text);
                  }}
                />
              ) : (
                <div className="mt-3 flex gap-2">
                  <button type="button" className="rounded-full bg-ink px-4 py-3 text-cream" onClick={() => setScanning(true)}>
                    Scan reply
                  </button>
                  <button type="button" className="rounded-full px-4 py-3 text-ink" onClick={() => setPassOpen(false)}>
                    Close
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-end justify-between gap-3 px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] [@media(orientation:landscape)]:pointer-events-none [@media(orientation:landscape)]:absolute [@media(orientation:landscape)]:inset-x-0 [@media(orientation:landscape)]:bottom-0">
        <Stick
          onChange={(x, y) => {
            matchRef.current?.unlock();
            matchRef.current?.setStick(x, y);
          }}
        />
        <div className="pointer-events-auto flex items-end gap-2">
          <Action
            label="Dash"
            onDown={() => {
              matchRef.current?.unlock();
              matchRef.current?.tapDash();
            }}
          />
          <Action
            label="Slash"
            onDown={() => {
              matchRef.current?.unlock();
              matchRef.current?.tapSlash();
            }}
          />
          <Action
            label="Throw"
            primary
            onDown={() => {
              matchRef.current?.unlock();
              matchRef.current?.setThrow(true);
            }}
            onUp={() => matchRef.current?.setThrow(false)}
          />
        </div>
      </div>
    </div>
  );
}

function Stick({ onChange }: { onChange: (x: number, y: number) => void }) {
  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLSpanElement>(null);
  const pointer = useRef<number | null>(null);

  function place(dx: number, dy: number) {
    const knob = knobRef.current;
    if (!knob) return;
    knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }

  function update(clientX: number, clientY: number) {
    const el = baseRef.current;
    const knob = knobRef.current;
    if (!el || !knob) return;
    const r = el.getBoundingClientRect();
    const max = (r.width - knob.offsetWidth) / 2;
    if (max <= 0) return;
    let dx = clientX - (r.left + r.width / 2);
    let dy = clientY - (r.top + r.height / 2);
    const l = Math.hypot(dx, dy);
    if (l > max) {
      dx = (dx / l) * max;
      dy = (dy / l) * max;
    }
    place(dx, dy);
    onChange(dx / max, dy / max);
  }

  function end(e: ReactPointerEvent<HTMLDivElement>) {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    place(0, 0);
    onChange(0, 0);
  }

  return (
    <div
      ref={baseRef}
      className="pointer-events-auto relative size-28 shrink-0 touch-none rounded-full border border-cream/30 bg-ink/70"
      onPointerDown={(e) => {
        e.preventDefault();
        pointer.current = e.pointerId;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* tracking still follows this pointer id */
        }
        update(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (pointer.current !== e.pointerId) return;
        update(e.clientX, e.clientY);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      aria-label="Move"
      role="slider"
      aria-valuemin={-1}
      aria-valuemax={1}
      aria-valuenow={0}
    >
      <span
        ref={knobRef}
        className="pointer-events-none absolute top-1/2 left-1/2 size-12 rounded-full bg-cream"
        style={{ transform: "translate(-50%, -50%)" }}
      />
    </div>
  );
}

function Action({
  label,
  primary,
  onDown,
  onUp,
}: {
  label: string;
  primary?: boolean;
  onDown: () => void;
  onUp?: () => void;
}) {
  return (
    <button
      type="button"
      className={
        "grid place-items-center rounded-full font-display text-sm " +
        (primary ? "size-20 bg-chili text-cream" : "size-16 bg-cream text-ink")
      }
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        onDown();
      }}
      onPointerUp={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        onUp?.();
      }}
      onPointerCancel={() => onUp?.()}
    >
      {label}
    </button>
  );
}

export function Qr({ text }: { text: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancel = false;
    QRCode.toDataURL(text, {
      errorCorrectionLevel: "L",
      margin: 1,
      width: 320,
      color: { dark: "#1c1410", light: "#f6edd9" },
    })
      .then((value) => {
        if (!cancel) setUrl(value);
      })
      .catch(() => {
        if (!cancel) setFailed(true);
      });
    return () => {
      cancel = true;
    };
  }, [text]);
  if (failed) {
    return <p className="mt-3 text-xs break-all text-ink/70">Pass is too dense to draw. Read it aloud only if you must.</p>;
  }
  if (!url) return <p className="mt-3 text-sm">Drawing pass…</p>;
  return <img src={url} alt="Join pass" className="mx-auto mt-3 w-56 rounded-2xl bg-cream" />;
}

export function Scanner({ onResult }: { onResult: (text: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [note, setNote] = useState("Point at the pass.");
  const [paste, setPaste] = useState("");
  const done = useRef(false);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  useEffect(() => {
    let stop = false;
    let stream: MediaStream | null = null;
    const Detector = (
      window as unknown as {
        BarcodeDetector?: new (opts?: { formats?: string[] }) => {
          detect: (src: CanvasImageSource) => Promise<Array<{ rawValue?: string }>>;
        };
      }
    ).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      setNote("Camera scan isn't available here. Paste the pass instead.");
      return;
    }
    const detector = new Detector({ formats: ["qr_code"] });
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" } })
      .then(async (s) => {
        stream = s;
        const video = videoRef.current;
        if (!video || stop) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        video.srcObject = s;
        await video.play();
        const tick = async () => {
          if (stop || done.current || !videoRef.current) return;
          try {
            const codes = await detector.detect(video);
            const value = codes[0]?.rawValue;
            if (value) {
              done.current = true;
              onResultRef.current(value);
              return;
            }
          } catch {
            /* keep looking */
          }
          requestAnimationFrame(() => void tick());
        };
        void tick();
      })
      .catch(() => setNote("Camera blocked. Paste the pass."));
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="mt-3">
      <video ref={videoRef} className="h-40 w-full rounded-2xl bg-ink object-cover" muted playsInline />
      <p className="mt-2 text-sm text-ink/70">{note}</p>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (paste.trim()) onResult(paste.trim());
        }}
      >
        <input
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
          placeholder="Paste pass"
          className="min-w-0 flex-1 rounded-full border border-ink/20 bg-cream px-3 py-2 text-sm text-ink"
        />
        <button type="submit" className="rounded-full bg-ink px-3 py-2 text-sm text-cream">
          Use
        </button>
      </form>
    </div>
  );
}
