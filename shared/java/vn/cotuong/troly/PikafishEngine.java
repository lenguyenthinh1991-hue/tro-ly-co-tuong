package vn.cotuong.troly;

import android.content.Context;
import android.util.Log;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Runs a bundled UCI engine in a child process: Pikafish (xiangqi app, lib/arm64-v8a/libpikafish.so
 * + libpikafish_nnue.so) or Stockfish (chess app, libstockfish.so + libstockfish_nnue.so).
 * One search at a time; a newer request stops the running one and its result is dropped.
 */
public class PikafishEngine {
    public interface Listener {
        void onResult(String json);
    }

    private static final String TAG = "Pikafish";
    private final Listener listener;
    private final File exe, net;
    private final String name;
    private Process proc;
    private OutputStream in;
    private volatile boolean ready = false, dead = false, closing = false;
    private int crashes = 0;

    // search state (guarded by this)
    private int runningId = -1;
    private boolean busy = false, drop = false;
    private int pendingId = -1;
    private String pendingPos, pendingGo;
    private long startedAt;
    private String lastInfo = "", longPv = "";

    public PikafishEngine(Context ctx, Listener l) {
        listener = l;
        String dir = ctx.getApplicationInfo().nativeLibraryDir;
        String base = new File(dir, "libstockfish.so").exists() ? "stockfish" : "pikafish";
        name = "stockfish".equals(base) ? "Stockfish" : "Pikafish";
        exe = new File(dir, "lib" + base + ".so");
        net = new File(dir, "lib" + base + "_nnue.so");
    }

    public boolean available() {
        // Stockfish embeds its net in the executable; Pikafish needs the separate net file
        return !dead && exe.exists() && (net.exists() || "Stockfish".equals(name));
    }

    public String name() {
        return name;
    }

    private synchronized void ensureStarted() throws Exception {
        if (proc != null) return;
        ProcessBuilder pb = new ProcessBuilder(exe.getAbsolutePath());
        pb.redirectErrorStream(true);
        pb.directory(exe.getParentFile());
        proc = pb.start();
        in = proc.getOutputStream();
        Thread t = new Thread(this::readLoop, "pikafish-out");
        t.setDaemon(true);
        t.start();
        int cores = Runtime.getRuntime().availableProcessors();
        int threads = Math.max(1, Math.min(4, cores - 2));
        send("uci");
        if (net.exists()) send("setoption name EvalFile value " + net.getAbsolutePath());
        send("setoption name Threads value " + threads);
        send("setoption name Hash value 128");
        send("isready");
    }

    private void send(String cmd) throws Exception {
        in.write((cmd + "\n").getBytes(StandardCharsets.UTF_8));
        in.flush();
    }

    /** position: full "position fen ... moves ..." line; go: full "go ..." line. */
    public synchronized void analyze(int id, String position, String go) {
        if (!available()) {
            fail(id, "unavailable");
            return;
        }
        try {
            ensureStarted();
            if (busy) {
                if (pendingId >= 0) fail(pendingId, "superseded");
                pendingId = id;
                pendingPos = position;
                pendingGo = go;
                drop = true;
                send("stop");
                return;
            }
            start(id, position, go);
        } catch (Exception e) {
            Log.e(TAG, "analyze", e);
            dead = true;
            fail(id, "error");
        }
    }

    public synchronized void cancel() {
        if (pendingId >= 0) {
            fail(pendingId, "cancelled");
            pendingId = -1;
        }
        if (busy) try {
            drop = true;
            send("stop");
        } catch (Exception ignored) {
        }
    }

    private void start(int id, String position, String go) throws Exception {
        runningId = id;
        busy = true;
        drop = false;
        lastInfo = "";
        longPv = "";
        startedAt = System.currentTimeMillis();
        send(position);
        send(go);
    }

    private void readLoop() {
        try (BufferedReader r = new BufferedReader(new InputStreamReader(proc.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) {
                if (line.startsWith("readyok")) {
                    ready = true;
                } else if (line.startsWith("info ") && line.contains(" pv ") && line.contains(" score ")) {
                    synchronized (this) {
                        lastInfo = line;
                        String pv = line.substring(line.indexOf(" pv ") + 4).trim();
                        String[] a = pv.split("\\s+"), o = longPv.split("\\s+");
                        // a final "stopped" info line often carries a truncated PV: keep the longer one for the same move
                        if (longPv.isEmpty() || !a[0].equals(o[0]) || a.length >= Math.min(o.length, 8)) longPv = pv;
                    }
                } else if (line.startsWith("bestmove")) {
                    onBestMove(line);
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "read", e);
        }
        synchronized (this) {
            if (!closing && ++crashes >= 3) dead = true; // restart on next request, give up after 3 crashes
            proc = null;
            in = null;
            if (busy && !drop) fail(runningId, "crashed");
            busy = false;
            if (pendingId >= 0) fail(pendingId, "crashed");
            runningId = -1;
            pendingId = -1;
        }
    }

    private void onBestMove(String line) {
        String json = null;
        synchronized (this) {
            int id = runningId;
            long ms = System.currentTimeMillis() - startedAt;
            if (busy && !drop) {
                String info = lastInfo;
                if (!longPv.isEmpty() && info.contains(" pv ")) info = info.substring(0, info.indexOf(" pv ")) + " pv " + longPv;
                json = toJson(id, line, info, ms);
            }
            busy = false;
            drop = false;
            runningId = -1;
            if (pendingId >= 0) {
                int pid = pendingId;
                pendingId = -1;
                try {
                    start(pid, pendingPos, pendingGo);
                } catch (Exception e) {
                    fail(pid, "error");
                }
            }
        }
        if (json != null) listener.onResult(json);
    }

    private void fail(int id, String why) {
        listener.onResult("{\"id\":" + id + ",\"error\":\"" + why + "\"}");
    }

    static String toJson(int id, String best, String info, long ms) {
        String[] b = best.trim().split("\\s+");
        String move = b.length > 1 ? b[1] : "(none)";
        StringBuilder sb = new StringBuilder();
        sb.append("{\"id\":").append(id).append(",\"move\":\"").append(move).append("\",\"ms\":").append(ms);
        String[] t = info.trim().split("\\s+");
        StringBuilder pv = new StringBuilder();
        for (int i = 0; i < t.length; i++) {
            switch (t[i]) {
                case "depth":
                    if (i + 1 < t.length) sb.append(",\"depth\":").append(num(t[i + 1]));
                    break;
                case "seldepth":
                    if (i + 1 < t.length) sb.append(",\"seldepth\":").append(num(t[i + 1]));
                    break;
                case "nodes":
                    if (i + 1 < t.length) sb.append(",\"nodes\":").append(num(t[i + 1]));
                    break;
                case "score":
                    if (i + 2 < t.length) sb.append(",\"").append("mate".equals(t[i + 1]) ? "mate" : "cp").append("\":").append(num(t[i + 2]));
                    break;
                case "pv":
                    for (int j = i + 1; j < t.length; j++) {
                        if (!t[j].matches("[a-i][0-9][a-i][0-9][qrbn]?")) break;
                        if (pv.length() > 0) pv.append(',');
                        pv.append('"').append(t[j]).append('"');
                    }
                    i = t.length;
                    break;
            }
        }
        sb.append(",\"pv\":[").append(pv).append("]}");
        return sb.toString();
    }

    private static String num(String s) {
        try {
            return String.valueOf(Long.parseLong(s));
        } catch (Exception e) {
            return "0";
        }
    }

    public synchronized void destroy() {
        closing = true;
        try {
            if (in != null) send("quit");
        } catch (Exception ignored) {
        }
        if (proc != null) proc.destroy();
        proc = null;
        dead = true;
    }
}
