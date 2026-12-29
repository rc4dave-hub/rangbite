import { useEffect, useRef, useState } from "react";
import { Minus, Plus, Radio, Wifi } from "lucide-react";
import { drawWorld, frameCamera } from "@/game/draw";
import { CupLink } from "@/game/lan";
import { peerId, tableCode } from "@/game/lan";
import { hasNativeLan, nativeLan, onNativeStatus, onNativeTables } from "@/game/native-lan";
import { SNACKS, type Power, type View } from "@/game/sim";
import { PlayField, Qr, Scanner } from "@/components/play-field";

type Screen =
  | { name: "menu" }
  | { name: "listen" }
  | { name: "guest-pass" }
  | {
      name: "play";
      mode: "local" | "host" | "client";
      code?: string;
      selfId: string;
      link?: CupLink | null;
      key: string;
      lanHost?: string;
      lanPort?: number;
    };

interface TableRow {
  code: string;
  name: string;
  snack: number;
  players: number;
  max: number;
  host?: string;
  port?: number;
}

export function RangbiteApp() {
  const [screen, setScreen] = useState<Screen>({ name: "menu" });
  const [snack, setSnack] = useState(0);
  const [bots, setBots] = useState(3);
  const [who, setWho] = useState<string>(SNACKS[0].name);

  if (screen.name === "play") {
    return (
      <PlayField
        key={screen.key}
        mode={screen.mode}
        name={who.trim() || SNACKS[snack].name}
        snack={snack}
        bots={bots}
        code={screen.code}
        selfId={screen.selfId}
        link={screen.link}
        lanHost={screen.lanHost}
        lanPort={screen.lanPort}
        onLeave={() => setScreen({ name: "menu" })}
      />
    );
  }

  if (screen.name === "listen") {
    return (
      <Listen
        onBack={() => setScreen({ name: "menu" })}
        onJoin={(row) =>
          setScreen({
            name: "play",
            mode: "client",
            code: row.code,
            selfId: peerId("g"),
            lanHost: row.host,
            lanPort: row.port,
            key: "c" + row.code + (row.host ?? "") + peerId("g"),
          })
        }
        onScan={() => setScreen({ name: "guest-pass" })}
      />
    );
  }

  if (screen.name === "guest-pass") {
    return (
      <GuestPass
        onBack={() => setScreen({ name: "listen" })}
        onReady={(link) =>
          setScreen({
            name: "play",
            mode: "client",
            selfId: peerId("g"),
            link,
            key: "lan" + link.id,
          })
        }
      />
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-5 overflow-y-auto px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-8">
      <header>
        <p className="text-sm tracking-[0.18em] text-gold uppercase">One hit</p>
        <h1 className="font-display text-5xl leading-none text-cream">Rangbite</h1>
        <p className="mt-2 max-w-sm text-base text-cream/80">
          Throw the rang. If it sticks, yank it home. A clean slash swats one out of the air.
        </p>
      </header>
      <Poster />
      <label className="flex flex-col gap-1 text-sm text-cream/80">
        Your name
        <input
          value={who}
          maxLength={14}
          onChange={(e) => setWho(e.target.value)}
          className="rounded-full border border-cream/20 bg-cream/5 px-4 py-3 text-base text-cream"
        />
      </label>
      <div>
        <p className="mb-2 text-sm text-cream/80">Pick a snack</p>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {SNACKS.map((s, i) => (
            <button
              key={s.name}
              type="button"
              aria-pressed={snack === i}
              onClick={() => {
                setSnack(i);
                if (who === SNACKS[snack].name || who.trim() === "") setWho(s.name);
              }}
              className={
                "flex shrink-0 flex-col items-center gap-1 rounded-2xl px-3 py-2 " +
                (snack === i ? "bg-cream text-ink" : "bg-cream/10 text-cream")
              }
            >
              <span className="size-10 rounded-full" style={{ background: s.fill, boxShadow: `inset -5px -6px 0 ${s.cut}` }} />
              <span className="text-xs">{s.name}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center justify-between rounded-2xl bg-cream/10 px-4 py-3">
        <span className="text-sm">Kitchen rivals</span>
        <span className="flex items-center gap-3">
          <button type="button" className="grid size-11 place-items-center rounded-full bg-cream text-ink" onClick={() => setBots((n) => Math.max(0, n - 1))} aria-label="Fewer rivals">
            <Minus className="size-4" />
          </button>
          <span className="w-4 text-center font-display text-xl">{bots}</span>
          <button type="button" className="grid size-11 place-items-center rounded-full bg-cream text-ink" onClick={() => setBots((n) => Math.min(5, n + 1))} aria-label="More rivals">
            <Plus className="size-4" />
          </button>
        </span>
      </div>
      <button
        type="button"
        className="rounded-full bg-chili py-4 font-display text-2xl text-cream"
        onClick={() =>
          setScreen({
            name: "play",
            mode: "local",
            selfId: peerId("h"),
            key: "local" + Date.now(),
          })
        }
      >
        Toss now
      </button>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className="flex items-center justify-center gap-2 rounded-full bg-cream py-3 text-ink"
          onClick={() =>
            setScreen({
              name: "play",
              mode: "host",
              code: tableCode(),
              selfId: peerId("h"),
              key: "host" + Date.now(),
            })
          }
        >
          <Wifi className="size-4" />
          Host a table
        </button>
        <button
          type="button"
          className="flex items-center justify-center gap-2 rounded-full bg-cream/10 py-3 text-cream"
          onClick={() => setScreen({ name: "listen" })}
        >
          <Radio className="size-4" />
          Find a table
        </button>
      </div>
      {hasNativeLan() ? (
        <p className="text-center text-sm text-cream/70">
          Same Wi-Fi. The host beacons, the others join. Internet stays out of it.
        </p>
      ) : null}
    </main>
  );
}

function Poster() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    const view: View = {
      phase: "fight",
      banner: "",
      phaseT: 0,
      roundAge: 0,
      shrink: 1,
      winner: -1,
      players: [
        {
          slot: 0,
          name: "Mochi",
          snack: 0,
          bot: false,
          x: 230,
          y: 220,
          facing: 0.2,
          alive: true,
          shield: false,
          powers: [],
          slash: 0,
          dash: 0,
          charge: 0.55,
          flash: 0,
          burn: 0,
          score: 2,
        },
        {
          slot: 1,
          name: "Chili",
          snack: 1,
          bot: true,
          x: 430,
          y: 190,
          facing: Math.PI,
          alive: true,
          shield: true,
          powers: ["zip"] as Power[],
          slash: 0,
          dash: 0,
          charge: 0,
          flash: 0,
          burn: 0,
          score: 1,
        },
      ],
      rangs: [{ id: 1, owner: 0, x: 330, y: 170, state: "fly", spin: 0.4 }],
      books: [{ x: 360, y: 250, kind: "blast" }],
      fires: [],
    };
    const loop = (t: number) => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w > 2 && h > 2) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const bw = Math.round(w * dpr);
        const bh = Math.round(h * dpr);
        if (canvas.width !== bw || canvas.height !== bh) {
          canvas.width = bw;
          canvas.height = bh;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawWorld(ctx, view, frameCamera(w, h), w, h, [], -1, t / 1000, 0, 0, true);
        view.rangs[0].spin += 0.08;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="h-56 w-full rounded-3xl" aria-hidden />;
}

function Listen({
  onBack,
  onJoin,
  onScan,
}: {
  onBack: () => void;
  onJoin: (row: TableRow) => void;
  onScan: () => void;
}) {
  const [tables, setTables] = useState<TableRow[]>([]);
  const [down, setDown] = useState(false);
  const [code, setCode] = useState("");
  const [miss, setMiss] = useState(false);
  const wifi = hasNativeLan();

  useEffect(() => {
    let stop = false;
    if (wifi) {
      const offTables = onNativeTables((rows) => {
        if (stop) return;
        setTables(rows);
        setDown(false);
      });
      const offStatus = onNativeStatus((status) => {
        if (!stop && status === "failed") setDown(true);
      });
      nativeLan()?.listen();
      return () => {
        stop = true;
        offTables();
        offStatus();
        nativeLan()?.leave();
      };
    }
    const tick = async () => {
      try {
        const res = await fetch("/api/beacons");
        if (!res.ok) throw new Error("down");
        const body = (await res.json()) as { tables: TableRow[] };
        if (!stop) {
          setTables(body.tables ?? []);
          setDown(false);
        }
      } catch {
        if (!stop) setDown(true);
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 1500);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [wifi]);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-4 px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-8">
      <button type="button" className="self-start text-sm text-cream/80" onClick={onBack}>
        Back
      </button>
      <h1 className="font-display text-4xl">{wifi ? "On this Wi-Fi" : "Open tables"}</h1>
      <p className="text-sm text-cream/80">
        {wifi
          ? down
            ? "This phone can't hear the Wi-Fi beacon. Stay on the same network as the host."
            : "Tables nearby show up on their own. No internet, no code required."
          : down
            ? "The board is unreachable. Scan the host's pass — that part never leaves your Wi-Fi."
            : "Listening. A table on the same app shows up here. Gameplay itself is phone to phone."}
      </p>
      <ul className="flex flex-col gap-2">
        {tables.length === 0 ? (
          <li className="rounded-2xl bg-cream/10 px-4 py-4 text-sm text-cream/70">
            {down ? "Nothing to list yet." : wifi ? "Nobody is hosting on this Wi-Fi yet." : "Nobody is hosting yet."}
          </li>
        ) : (
          tables.map((t) => (
            <li key={t.code + (t.host ?? "")}>
              <button
                type="button"
                className="flex w-full items-center justify-between rounded-2xl bg-cream/10 px-4 py-3 text-left"
                onClick={() => onJoin(t)}
              >
                <span className="flex items-center gap-3">
                  <span className="size-8 rounded-full" style={{ background: SNACKS[t.snack]?.fill ?? "#fff" }} />
                  <span>
                    <span className="block font-display text-xl">{t.code}</span>
                    <span className="text-sm text-cream/70">{t.name}</span>
                  </span>
                </span>
                <span className="text-sm text-gold">
                  {t.players}/{t.max}
                </span>
              </button>
            </li>
          ))
        )}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const next = code.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 4);
          if (next.length !== 4) return;
          const found = tables.find((t) => t.code === next);
          if (wifi) {
            if (!found) {
              setMiss(true);
              return;
            }
            setMiss(false);
            onJoin(found);
            return;
          }
          onJoin({ code: next, name: "", snack: 0, players: 1, max: 6 });
        }}
      >
        <input
          value={code}
          onChange={(e) => {
            setMiss(false);
            setCode(e.target.value.toUpperCase());
          }}
          placeholder="CODE"
          maxLength={4}
          className="min-w-0 flex-1 rounded-full border border-cream/20 bg-cream/5 px-4 py-3 tracking-[0.3em] text-cream uppercase"
          aria-label="Table code"
        />
        <button type="submit" className="rounded-full bg-chili px-4 py-3 text-cream">
          Join
        </button>
      </form>
      {miss ? <p className="text-sm text-chili">That table isn't on this Wi-Fi yet.</p> : null}
      {wifi ? null : (
        <button type="button" className="rounded-full bg-cream py-3 text-ink" onClick={onScan}>
          Scan an offline pass
        </button>
      )}
    </main>
  );
}

function GuestPass({ onBack, onReady }: { onBack: () => void; onReady: (link: CupLink) => void }) {
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const linkRef = useRef<CupLink | null>(null);
  const readyOnce = useRef(false);

  async function onScan(text: string) {
    setError(null);
    const link = new CupLink(peerId("g"), false);
    linkRef.current = link;
    try {
      const reply = await link.takeOffer(text.trim());
      setAnswer(reply);
      void link.ready.then(() => {
        if (readyOnce.current) return;
        readyOnce.current = true;
        onReady(link);
      });
    } catch (err) {
      link.close();
      setError(err instanceof Error ? err.message : "Could not read that pass.");
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-3 px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-8">
      <button type="button" className="self-start text-sm text-cream/80" onClick={onBack}>
        Back
      </button>
      <h1 className="font-display text-4xl">{answer ? "Show this reply" : "Scan the host"}</h1>
      <p className="text-sm text-cream/80">
        {answer
          ? "The host scans this. You join when the phones shake hands on the Wi-Fi."
          : "This pass never touches the internet. Both phones just need Rangbite already open."}
      </p>
      {answer ? (
        <div className="rounded-3xl bg-cream p-3 text-ink">
          <Qr text={answer} />
        </div>
      ) : (
        <div className="rounded-3xl bg-cream p-3 text-ink">
          <Scanner onResult={(text) => void onScan(text)} />
        </div>
      )}
      {error ? <p className="text-sm text-chili">{error}</p> : null}
    </main>
  );
}
