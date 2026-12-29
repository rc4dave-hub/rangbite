/**
 * Phone-to-phone link with no signaling server.
 * The offer and answer ride in QR passes. ICE is host-only, so it stays on the LAN.
 */

export type LanHandler = (data: unknown, reliable: boolean) => void;

function waitIce(pc: RTCPeerConnection) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, 1800);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        window.clearTimeout(timer);
        resolve();
      }
    });
  });
}

export async function packPass(obj: unknown) {
  const json = JSON.stringify(obj);
  if (typeof CompressionStream === "undefined") return btoa(json);
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("deflate"));
  const buf = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = "";
  for (const b of buf) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function unpackPass(text: string): Promise<{ t: string; sdp: string }> {
  const pad = text.replace(/-/g, "+").replace(/_/g, "/");
  const b64 = pad + "=".repeat((4 - (pad.length % 4)) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  let json = "";
  if (typeof DecompressionStream !== "undefined") {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
      json = await new Response(stream).text();
    } catch {
      json = new TextDecoder().decode(bytes);
    }
  } else json = new TextDecoder().decode(bytes);
  const data = JSON.parse(json) as { t: string; sdp: string };
  if (!data?.sdp || (data.t !== "offer" && data.t !== "answer")) throw new Error("That pass is not a Rangbite table.");
  return data;
}

export class CupLink {
  readonly id: string;
  readonly pc: RTCPeerConnection;
  private stateCh: RTCDataChannel | null = null;
  private relCh: RTCDataChannel | null = null;
  private queue: { data: unknown; reliable: boolean }[] = [];
  private handler: LanHandler | null = null;
  private opened = false;
  private resolveReady: (() => void) | null = null;
  readonly ready: Promise<void>;

  constructor(id: string, initiator: boolean) {
    this.id = id;
    this.pc = new RTCPeerConnection({ iceServers: [] });
    this.ready = new Promise((resolve) => {
      this.resolveReady = resolve;
    });
    this.pc.ondatachannel = (e) => this.bind(e.channel);
    if (initiator) {
      this.bind(this.pc.createDataChannel("state", { ordered: false, maxRetransmits: 0 }));
      this.bind(this.pc.createDataChannel("reliable", { ordered: true }));
    }
  }

  setHandler(fn: LanHandler) {
    this.handler = fn;
    for (const m of this.queue) fn(m.data, m.reliable);
    this.queue = [];
  }

  async offerText() {
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    await waitIce(this.pc);
    return packPass({ t: "offer", sdp: this.pc.localDescription?.sdp ?? "" });
  }

  async takeOffer(text: string) {
    const msg = await unpackPass(text);
    if (msg.t !== "offer") throw new Error("Scan the host's pass first.");
    await this.pc.setRemoteDescription({ type: "offer", sdp: msg.sdp });
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await waitIce(this.pc);
    return packPass({ t: "answer", sdp: this.pc.localDescription?.sdp ?? "" });
  }

  async takeAnswer(text: string) {
    const msg = await unpackPass(text);
    if (msg.t !== "answer") throw new Error("That pass is not a reply.");
    await this.pc.setRemoteDescription({ type: "answer", sdp: msg.sdp });
  }

  send(data: unknown, reliable: boolean) {
    const ch = reliable ? this.relCh : this.stateCh;
    const wire = JSON.stringify(data);
    if (ch?.readyState === "open") ch.send(wire);
    else if (reliable && this.stateCh?.readyState === "open") this.stateCh.send(wire);
  }

  close() {
    this.pc.close();
  }

  private bind(ch: RTCDataChannel) {
    if (ch.label === "state") this.stateCh = ch;
    else this.relCh = ch;
    ch.onopen = () => {
      if (this.opened) return;
      if (this.relCh?.readyState === "open" || this.stateCh?.readyState === "open") {
        this.opened = true;
        this.resolveReady?.();
      }
    };
    ch.onmessage = (e) => {
      let data: unknown;
      try {
        data = JSON.parse(String(e.data));
      } catch {
        return;
      }
      const reliable = ch.label !== "state";
      if (this.handler) this.handler(data, reliable);
      else this.queue.push({ data, reliable });
    };
  }
}

export function peerId(prefix: "h" | "g") {
  const raw = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  return prefix + raw;
}

export function tableCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 4; i++) s += abc[Math.floor(Math.random() * abc.length)];
  return s;
}
