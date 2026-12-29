package app.rangbite;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * One phone hosts a table: it shouts on the Wi-Fi (UDP broadcast and mDNS)
 * and accepts TCP connections. Guests only send inputs. The page never
 * needs a server for this path.
 */
public final class LanHub {
    static final int BEACON_PORT = 47821;
    static final String SERVICE = "_rangbite._tcp.";
    private static final String SELF = UUID.randomUUID().toString();

    private final Context context;
    private final WebView web;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Object life = new Object();
    private final Map<String, Peer> peers = new ConcurrentHashMap<>();
    private final Map<String, Seen> tables = new ConcurrentHashMap<>();

    private volatile int generation;
    private volatile boolean hosting;
    private volatile boolean listening;
    private volatile String code = "";
    private volatile String tableName = "";
    private volatile int snack;
    private volatile int players = 1;
    private volatile int tcpPort;
    private int seq;

    private ServerSocket server;
    private Socket clientSock;
    private WifiManager.MulticastLock multicastLock;
    private NsdManager nsd;
    private NsdManager.RegistrationListener registration;
    private NsdManager.DiscoveryListener discovery;
    private volatile boolean registered;
    private volatile boolean discovering;

    LanHub(Context context, WebView web) {
        this.context = context.getApplicationContext();
        this.web = web;
    }

    @JavascriptInterface
    public void host(String nextCode, String nextName, int nextSnack) {
        reset();
        final int gen;
        synchronized (life) {
            code = clipCode(nextCode);
            tableName = clip(nextName, 18);
            snack = Math.max(0, Math.min(5, nextSnack));
            players = 1;
            hosting = true;
            gen = generation;
            try {
                server = new ServerSocket(0);
                server.setReuseAddress(true);
                tcpPort = server.getLocalPort();
            } catch (IOException e) {
                emitStatus("failed");
                return;
            }
        }
        acquireMulticast();
        startNsdRegister(gen);
        new Thread(() -> acceptLoop(gen), "rang-accept").start();
        new Thread(() -> beaconLoop(gen), "rang-beacon").start();
    }

    @JavascriptInterface
    public void setRoster(int count) {
        players = Math.max(1, Math.min(6, count));
    }

    @JavascriptInterface
    public void listen() {
        reset();
        final int gen;
        synchronized (life) {
            listening = true;
            gen = generation;
        }
        acquireMulticast();
        startNsdDiscover(gen);
        new Thread(() -> receiveLoop(gen), "rang-listen").start();
    }

    @JavascriptInterface
    public void join(String host, int port) {
        reset();
        final int gen;
        synchronized (life) {
            gen = generation;
        }
        new Thread(() -> connectLoop(gen, host, port), "rang-join").start();
    }

    @JavascriptInterface
    public void send(String to, String json) {
        if (json == null || json.isEmpty()) return;
        byte[] bytes = (json.replace("\n", "") + "\n").getBytes(StandardCharsets.UTF_8);
        List<Socket> targets = new ArrayList<>();
        synchronized (life) {
            if (clientSock != null) {
                targets.add(clientSock);
            } else if (to == null || to.isEmpty()) {
                for (Peer peer : peers.values()) targets.add(peer.socket);
            } else {
                Peer peer = peers.get(to);
                if (peer != null) targets.add(peer.socket);
            }
        }
        for (Socket socket : targets) write(socket, bytes);
    }

    @JavascriptInterface
    public void leave() {
        reset();
    }

    private void reset() {
        ServerSocket doomedServer;
        Socket doomedClient;
        synchronized (life) {
            generation++;
            hosting = false;
            listening = false;
            doomedServer = server;
            server = null;
            doomedClient = clientSock;
            clientSock = null;
        }
        closeQuiet(doomedServer);
        closeQuiet(doomedClient);
        for (Peer peer : peers.values()) closeQuiet(peer.socket);
        peers.clear();
        tables.clear();
        stopNsd();
    }

    private void stopNsd() {
        NsdManager manager = nsd();
        NsdManager.RegistrationListener reg;
        NsdManager.DiscoveryListener disc;
        boolean wasRegistered;
        boolean wasDiscovering;
        synchronized (life) {
            reg = registration;
            disc = discovery;
            wasRegistered = registered;
            wasDiscovering = discovering;
            registration = null;
            discovery = null;
            registered = false;
            discovering = false;
        }
        main.post(() -> {
            if (manager == null) return;
            if (reg != null && wasRegistered) {
                try {
                    manager.unregisterService(reg);
                } catch (Exception ignored) {
                }
            }
            if (disc != null && wasDiscovering) {
                try {
                    manager.stopServiceDiscovery(disc);
                } catch (Exception ignored) {
                }
            }
        });
    }

    private void acceptLoop(int gen) {
        ServerSocket ss;
        synchronized (life) {
            ss = server;
        }
        if (ss == null) return;
        while (gen == generation) {
            try {
                Socket socket = ss.accept();
                socket.setTcpNoDelay(true);
                socket.setKeepAlive(true);
                String id = "n" + (++seq);
                if (gen != generation) {
                    closeQuiet(socket);
                    return;
                }
                peers.put(id, new Peer(id, socket));
                new Thread(() -> readLoop(gen, socket, id, true), "rang-peer").start();
            } catch (IOException e) {
                return;
            }
        }
    }

    private void connectLoop(int gen, String host, int port) {
        try {
            Socket socket = new Socket();
            socket.connect(new InetSocketAddress(host, port), 5000);
            socket.setTcpNoDelay(true);
            socket.setKeepAlive(true);
            synchronized (life) {
                if (gen != generation) {
                    closeQuiet(socket);
                    return;
                }
                clientSock = socket;
            }
            emitStatus("joined");
            readLoop(gen, socket, "table", false);
        } catch (Exception e) {
            if (gen == generation) emitStatus("failed");
        }
    }

    private void readLoop(int gen, Socket socket, String from, boolean peer) {
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while (gen == generation && (line = reader.readLine()) != null) {
                if (line.isEmpty() || line.length() > 200_000) continue;
                emitMessage(from, line);
            }
        } catch (IOException ignored) {
        } finally {
            if (peer) peers.remove(from);
            closeQuiet(socket);
            if (peer && gen == generation) emitPeer(from);
        }
    }

    private void beaconLoop(int gen) {
        try (DatagramSocket out = new DatagramSocket()) {
            out.setBroadcast(true);
            while (gen == generation && hosting) {
                byte[] data = beaconJson().getBytes(StandardCharsets.UTF_8);
                for (InetAddress dest : broadcasts()) {
                    try {
                        out.send(new DatagramPacket(data, data.length, dest, BEACON_PORT));
                    } catch (IOException ignored) {
                    }
                }
                try {
                    Thread.sleep(1000);
                } catch (InterruptedException e) {
                    return;
                }
            }
        } catch (IOException ignored) {
        }
    }

    private void receiveLoop(int gen) {
        DatagramSocket sock = null;
        try {
            sock = new DatagramSocket(null);
            sock.setReuseAddress(true);
            sock.setBroadcast(true);
            sock.bind(new InetSocketAddress(BEACON_PORT));
            sock.setSoTimeout(1000);
            while (gen == generation && listening) {
                try {
                    DatagramPacket packet = new DatagramPacket(new byte[1200], 1200);
                    sock.receive(packet);
                    if (!(packet.getAddress() instanceof Inet4Address)) continue;
                    String text = new String(packet.getData(), 0, packet.getLength(), StandardCharsets.UTF_8);
                    JSONObject row = new JSONObject(text);
                    if (!"rangbite".equals(row.optString("k"))) continue;
                    if (SELF.equals(row.optString("id"))) continue;
                    Seen seen = new Seen();
                    seen.code = clipCode(row.optString("code"));
                    seen.name = clip(row.optString("name"), 18);
                    seen.snack = row.optInt("snack");
                    seen.players = row.optInt("players", 1);
                    seen.max = row.optInt("max", 6);
                    seen.port = row.optInt("port");
                    seen.host = packet.getAddress().getHostAddress();
                    seen.at = System.currentTimeMillis();
                    seen.udp = true;
                    if (seen.port > 0 && seen.host != null) tables.put(seen.code, seen);
                } catch (SocketTimeoutException ignored) {
                } catch (Exception ignored) {
                }
                long now = System.currentTimeMillis();
                tables.entrySet().removeIf(e -> e.getValue().udp && now - e.getValue().at > 4000);
                emitTables();
            }
        } catch (IOException e) {
            if (gen == generation) emitStatus("failed");
        } finally {
            if (sock != null) sock.close();
        }
    }

    private String beaconJson() {
        try {
            JSONObject o = new JSONObject();
            o.put("k", "rangbite");
            o.put("id", SELF);
            o.put("code", code);
            o.put("port", tcpPort);
            o.put("name", tableName);
            o.put("snack", snack);
            o.put("players", players);
            o.put("max", 6);
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    private void startNsdRegister(int gen) {
        main.post(() -> {
            if (gen != generation || !hosting) return;
            NsdManager manager = nsd();
            if (manager == null) return;
            NsdServiceInfo info = new NsdServiceInfo();
            info.setServiceName("Rangbite-" + code);
            info.setServiceType(SERVICE);
            info.setPort(tcpPort);
            info.setAttribute("id", SELF);
            info.setAttribute("code", code);
            info.setAttribute("name", tableName);
            info.setAttribute("snack", Integer.toString(snack));
            NsdManager.RegistrationListener listener = new NsdManager.RegistrationListener() {
                public void onServiceRegistered(NsdServiceInfo serviceInfo) {}
                public void onRegistrationFailed(NsdServiceInfo serviceInfo, int errorCode) {}
                public void onServiceUnregistered(NsdServiceInfo serviceInfo) {}
                public void onUnregistrationFailed(NsdServiceInfo serviceInfo, int errorCode) {}
            };
            synchronized (life) {
                if (gen != generation) return;
                registration = listener;
                registered = true;
            }
            try {
                manager.registerService(info, NsdManager.PROTOCOL_DNS_SD, listener);
            } catch (Exception ignored) {
                synchronized (life) {
                    registered = false;
                }
            }
        });
    }

    private void startNsdDiscover(int gen) {
        main.post(() -> {
            if (gen != generation || !listening) return;
            NsdManager manager = nsd();
            if (manager == null) return;
            NsdManager.DiscoveryListener listener = new NsdManager.DiscoveryListener() {
                public void onStartDiscoveryFailed(String serviceType, int errorCode) {}
                public void onStopDiscoveryFailed(String serviceType, int errorCode) {}
                public void onDiscoveryStarted(String serviceType) {}
                public void onDiscoveryStopped(String serviceType) {}

                public void onServiceFound(NsdServiceInfo serviceInfo) {
                    try {
                        manager.resolveService(serviceInfo, new NsdManager.ResolveListener() {
                            public void onResolveFailed(NsdServiceInfo info, int errorCode) {}

                            public void onServiceResolved(NsdServiceInfo info) {
                                if (SELF.equals(attr(info, "id"))) return;
                                if (info.getHost() == null) return;
                                Seen seen = new Seen();
                                seen.code = attr(info, "code");
                                if (seen.code.length() < 4) return;
                                seen.name = attr(info, "name");
                                if (seen.name.isEmpty()) seen.name = seen.code;
                                try {
                                    seen.snack = Integer.parseInt(attr(info, "snack"));
                                } catch (NumberFormatException e) {
                                    seen.snack = 0;
                                }
                                seen.players = 1;
                                seen.max = 6;
                                seen.port = info.getPort();
                                seen.host = info.getHost().getHostAddress();
                                seen.serviceName = info.getServiceName();
                                seen.at = System.currentTimeMillis();
                                seen.udp = false;
                                if (seen.port > 0 && seen.host != null) {
                                    tables.put(seen.code, seen);
                                    emitTables();
                                }
                            }
                        });
                    } catch (Exception ignored) {
                    }
                }

                public void onServiceLost(NsdServiceInfo serviceInfo) {
                    String name = serviceInfo.getServiceName();
                    if (name == null) return;
                    tables.entrySet().removeIf(e -> name.equals(e.getValue().serviceName));
                    emitTables();
                }
            };
            synchronized (life) {
                if (gen != generation) return;
                discovery = listener;
                discovering = true;
            }
            try {
                manager.discoverServices(SERVICE, NsdManager.PROTOCOL_DNS_SD, listener);
            } catch (Exception ignored) {
                synchronized (life) {
                    discovering = false;
                }
            }
        });
    }

    private static String attr(NsdServiceInfo info, String key) {
        if (info.getAttributes() == null) return "";
        byte[] raw = info.getAttributes().get(key);
        if (raw == null) return "";
        int max = "id".equals(key) ? 48 : 18;
        String text = new String(raw, StandardCharsets.UTF_8).replaceAll("[\\p{Cntrl}]", "").trim();
        return text.length() <= max ? text : text.substring(0, max);
    }

    private NsdManager nsd() {
        if (nsd == null) {
            nsd = (NsdManager) context.getSystemService(Context.NSD_SERVICE);
        }
        return nsd;
    }

    private void acquireMulticast() {
        if (multicastLock != null) return;
        try {
            WifiManager wifi = (WifiManager) context.getSystemService(Context.WIFI_SERVICE);
            if (wifi == null) return;
            multicastLock = wifi.createMulticastLock("rangbite");
            multicastLock.setReferenceCounted(false);
            multicastLock.acquire();
        } catch (Exception ignored) {
        }
    }

    private static List<InetAddress> broadcasts() {
        List<InetAddress> out = new ArrayList<>();
        try {
            Enumeration<NetworkInterface> ifs = NetworkInterface.getNetworkInterfaces();
            while (ifs.hasMoreElements()) {
                NetworkInterface nif = ifs.nextElement();
                if (!nif.isUp() || nif.isLoopback()) continue;
                for (InterfaceAddress ia : nif.getInterfaceAddresses()) {
                    InetAddress b = ia.getBroadcast();
                    if (b != null) out.add(b);
                }
            }
            out.add(InetAddress.getByName("255.255.255.255"));
        } catch (Exception ignored) {
        }
        return out;
    }

    private void emitTables() {
        JSONArray arr = new JSONArray();
        for (Seen seen : tables.values()) {
            if (seen.host == null || seen.port <= 0) continue;
            try {
                JSONObject row = new JSONObject();
                row.put("code", seen.code);
                row.put("name", seen.name);
                row.put("snack", seen.snack);
                row.put("players", seen.players);
                row.put("max", seen.max);
                row.put("host", seen.host);
                row.put("port", seen.port);
                arr.put(row);
            } catch (Exception ignored) {
            }
        }
        eval("window.__rangbite&&window.__rangbite.onTables(" + JSONObject.quote(arr.toString()) + ")");
    }

    private void emitMessage(String from, String json) {
        eval("window.__rangbite&&window.__rangbite.onMessage("
                + JSONObject.quote(from) + "," + JSONObject.quote(json) + ")");
    }

    private void emitPeer(String from) {
        eval("window.__rangbite&&window.__rangbite.onPeer(" + JSONObject.quote(from) + ",true)");
    }

    private void emitStatus(String status) {
        eval("window.__rangbite&&window.__rangbite.onStatus(" + JSONObject.quote(status) + ")");
    }

    private void eval(String js) {
        web.post(() -> {
            try {
                web.evaluateJavascript(js, null);
            } catch (Exception ignored) {
            }
        });
    }

    private static void write(Socket socket, byte[] bytes) {
        try {
            OutputStream out = socket.getOutputStream();
            out.write(bytes);
            out.flush();
        } catch (IOException e) {
            closeQuiet(socket);
        }
    }

    private static void closeQuiet(ServerSocket socket) {
        if (socket == null) return;
        try {
            socket.close();
        } catch (IOException ignored) {
        }
    }

    private static void closeQuiet(Socket socket) {
        if (socket == null) return;
        try {
            socket.close();
        } catch (IOException ignored) {
        }
    }

    private static String clip(String value, int max) {
        if (value == null) return "";
        String text = value.replaceAll("[\\p{Cntrl}]", "").trim();
        return text.length() <= max ? text : text.substring(0, max);
    }

    private static String clipCode(String value) {
        String text = clip(value, 12).toUpperCase().replaceAll("[^A-Z0-9]", "");
        if (text.length() >= 4) return text.substring(0, 4);
        return text.isEmpty() ? "TABLE" : text;
    }

    private static final class Peer {
        final String id;
        final Socket socket;

        Peer(String id, Socket socket) {
            this.id = id;
            this.socket = socket;
        }
    }

    private static final class Seen {
        String code;
        String name;
        String host;
        String serviceName;
        int snack;
        int players;
        int max;
        int port;
        long at;
        boolean udp;
    }
}
