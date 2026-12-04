package vn.cotuong.troly;

import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.util.Base64;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

/**
 * Captures the screen at reduced resolution, and for a calibrated 9x10 grid
 * extracts simple colour features around each intersection.
 */
class ScreenWatcher {

    interface Listener {
        void onFeatures(String json);

        void onSnapshot(String base64Jpeg);

        void onStopped();

        /** Auto-read mode: the screen changed and settled; a cropped copy of the frame. */
        default void onAutoFrame(Bitmap frame) {
        }
    }

    private static final float SCALE_DEFAULT = 0.5f;
    float scale = SCALE_DEFAULT;
    volatile boolean autoRead = false;
    private int[] sigPrev, sigStable;
    private long lastAuto = 0;
    private static final long AUTO_MIN_MS = 2500;
    private static final long INTERVAL_MS = 450;

    private final Listener listener;
    private HandlerThread thread;
    private Handler handler;
    private MediaProjection projection;
    private VirtualDisplay display;
    private ImageReader reader;
    private int imgW, imgH;

    private final Object lock = new Object();
    private Image held;
    private boolean fresh;
    private Bitmap last;
    private Bitmap snapshot;

    volatile float[] grid;          // x1,y1,x2,y2,cols,rows (normalised centres of the top-left and bottom-right points)
    volatile float[] exclude;       // normalised rect to ignore (the bubble), or null
    volatile boolean processAllowed = true;
    private volatile long snapshotAt = 0;
    private long lastSent = 0;
    private static final long RESEND_MS = 900;
    private volatile boolean running = false;

    ScreenWatcher(Listener l) {
        listener = l;
    }

    boolean isRunning() {
        return running;
    }

    void start(MediaProjection mp, int realW, int realH, int dpi) {
        stop();
        projection = mp;
        imgW = Math.max(1, (int) (realW * scale));
        imgH = Math.max(1, (int) (realH * scale));
        thread = new HandlerThread("screen-watch");
        thread.start();
        handler = new Handler(thread.getLooper());

        projection.registerCallback(new MediaProjection.Callback() {
            @Override
            public void onStop() {
                stop();
                listener.onStopped();
            }
        }, handler);

        reader = ImageReader.newInstance(imgW, imgH, PixelFormat.RGBA_8888, 3);
        reader.setOnImageAvailableListener(r -> {
            Image im = null;
            try {
                im = r.acquireLatestImage();
            } catch (Exception ignored) {
            }
            if (im == null) return;
            synchronized (lock) {
                if (held != null) held.close();
                held = im;
                fresh = true;
            }
        }, handler);
        display = projection.createVirtualDisplay("troly-cotuong", imgW, imgH, Math.max(1, (int) (dpi * scale)),
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.getSurface(), null, handler);
        running = true;
        handler.postDelayed(tick, INTERVAL_MS);
    }

    void stop() {
        running = false;
        if (handler != null) handler.removeCallbacksAndMessages(null);
        try {
            if (display != null) display.release();
        } catch (Exception ignored) {
        }
        display = null;
        synchronized (lock) {
            if (held != null) held.close();
            held = null;
        }
        try {
            if (reader != null) reader.close();
        } catch (Exception ignored) {
        }
        reader = null;
        MediaProjection p = projection;
        projection = null;
        try {
            if (p != null) p.stop();
        } catch (Exception ignored) {
        }
        if (thread != null) thread.quitSafely();
        thread = null;
        handler = null;
    }

    void requestSnapshot(long delayMs) {
        snapshotAt = SystemClock.uptimeMillis() + delayMs;
    }

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (!running) return;
            try {
                boolean got = convertHeld();
                long now = SystemClock.uptimeMillis();
                if (snapshotAt > 0 && now >= snapshotAt && last != null) {
                    snapshotAt = 0;
                    snapshot = cropped(last);
                    listener.onSnapshot(encodeJpeg(snapshot));
                } else if (last != null && grid != null && processAllowed && snapshotAt == 0
                        && (got || now - lastSent >= RESEND_MS)) {
                    // re-send even when the screen is static, so a move that ended an animation is confirmed
                    lastSent = now;
                    listener.onFeatures(computeFeatures(last, imgW, imgH, grid, exclude));
                } else if (autoRead && last != null && processAllowed && snapshotAt == 0) {
                    checkAuto(now);
                }
            } catch (Exception ignored) {
            }
            if (running && handler != null) handler.postDelayed(this, INTERVAL_MS);
        }
    };

    private boolean convertHeld() {
        Image im;
        synchronized (lock) {
            if (!fresh || held == null) return false;
            im = held;
            held = null;
            fresh = false;
        }
        try {
            Image.Plane plane = im.getPlanes()[0];
            ByteBuffer buf = plane.getBuffer();
            int pixelStride = plane.getPixelStride();
            int rowStride = plane.getRowStride();
            int fullW = rowStride / pixelStride;
            if (last == null || last.getWidth() != fullW || last.getHeight() != imgH) {
                last = Bitmap.createBitmap(fullW, imgH, Bitmap.Config.ARGB_8888);
            }
            buf.rewind();
            last.copyPixelsFromBuffer(buf);
            return true;
        } finally {
            im.close();
        }
    }

    /** Copy of the frame without the row padding some devices add. */
    private Bitmap cropped(Bitmap src) {
        int w = Math.min(imgW, src.getWidth()), h = Math.min(imgH, src.getHeight());
        return Bitmap.createBitmap(src, 0, 0, w, h).copy(Bitmap.Config.ARGB_8888, false);
    }

    Bitmap snapshotBitmap() {
        return snapshot;
    }

    /** Coarse 32x16 luminance signature; a frame is handed over once it changed and then stayed still. */
    private void checkAuto(long now) {
        int gw = 32, gh = 16;
        int w = Math.min(imgW, last.getWidth()), h = Math.min(imgH, last.getHeight());
        int[] sig = new int[gw * gh];
        for (int y = 0; y < gh; y++) {
            for (int x = 0; x < gw; x++) {
                int c = last.getPixel((int) ((x + 0.5f) * w / gw), (int) ((y + 0.5f) * h / gh));
                sig[y * gw + x] = (((c >> 16) & 255) * 299 + ((c >> 8) & 255) * 587 + (c & 255) * 114) / 1000;
            }
        }
        boolean still = sigPrev != null && diff(sig, sigPrev) < 3;
        sigPrev = sig;
        if (!still) return;
        if (sigStable != null && diff(sig, sigStable) < 6) return;
        if (now - lastAuto < AUTO_MIN_MS) return;
        sigStable = sig;
        lastAuto = now;
        listener.onAutoFrame(cropped(last));
    }

    private static int diff(int[] a, int[] b) {
        int n = 0;
        for (int i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 18) n++;
        return n;
    }

    void resetAuto() {
        sigStable = null;
    }

    private String encodeJpeg(Bitmap src) {
        Bitmap crop = Bitmap.createBitmap(src, 0, 0, Math.min(imgW, src.getWidth()), Math.min(imgH, src.getHeight()));
        int tw = Math.min(600, crop.getWidth());
        int th = Math.round(crop.getHeight() * (tw / (float) crop.getWidth()));
        Bitmap small = Bitmap.createScaledBitmap(crop, tw, th, true);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        small.compress(Bitmap.CompressFormat.JPEG, 75, out);
        return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
    }

    String featuresForSnapshot(float[] g) {
        Bitmap s = snapshot;
        if (s == null) return "null";
        return computeFeatures(s, imgW, imgH, g, null);
    }

    static String computeFeatures(Bitmap bm, int W, int H, float[] g, float[] excl) {
        if (g.length >= 7) return computePatches(bm, W, H, g, excl);
        int cols = g.length >= 6 ? (int) g[4] : 9, rows = g.length >= 6 ? (int) g[5] : 10;
        float x1 = g[0] * W, y1 = g[1] * H, x2 = g[2] * W, y2 = g[3] * H;
        float cw = (x2 - x1) / (cols - 1f), ch = (y2 - y1) / (rows - 1f);
        float cs = Math.min(Math.abs(cw), Math.abs(ch));
        int rad = Math.max(2, (int) (cs * 0.32f));
        int step = Math.max(1, rad / 7);
        int bw = Math.min(W, bm.getWidth()), bh = Math.min(H, bm.getHeight());
        StringBuilder sb = new StringBuilder(4096);
        sb.append('[');
        for (int dr = 0; dr < rows; dr++) {
            for (int dc = 0; dc < cols; dc++) {
                if (dr + dc > 0) sb.append(',');
                float cx = x1 + cw * dc, cy = y1 + ch * dr;
                if (excl != null) {
                    float nx = cx / W, ny = cy / H;
                    if (nx >= excl[0] && nx <= excl[2] && ny >= excl[1] && ny <= excl[3]) {
                        sb.append("null");
                        continue;
                    }
                }
                long sr = 0, sg = 0, sbl = 0;
                int n = 0, red = 0, dark = 0, bright = 0;
                double sl = 0, sl2 = 0;
                for (int yy = -rad; yy <= rad; yy += step) {
                    for (int xx = -rad; xx <= rad; xx += step) {
                        if (xx * xx + yy * yy > rad * rad) continue;
                        int px = (int) cx + xx, py = (int) cy + yy;
                        if (px < 0 || py < 0 || px >= bw || py >= bh) continue;
                        int c = bm.getPixel(px, py);
                        int r = (c >> 16) & 255, gg = (c >> 8) & 255, b = c & 255;
                        int lum = (r * 299 + gg * 587 + b * 114) / 1000;
                        sr += r;
                        sg += gg;
                        sbl += b;
                        if (r > gg + 50 && r > b + 50) red++;
                        if (lum < 90) dark++;
                        if (lum > 235) bright++;
                        sl += lum;
                        sl2 += (double) lum * lum;
                        n++;
                    }
                }
                if (n == 0) {
                    sb.append("null");
                    continue;
                }
                double ml = sl / n, sd = Math.sqrt(Math.max(0, sl2 / n - ml * ml));
                sb.append('[').append(sr / n).append(',').append(sg / n).append(',').append(sbl / n).append(',')
                        .append(Math.round(red * 1000f / n)).append(',').append(Math.round(dark * 1000f / n)).append(',')
                        .append(Math.round(sd)).append(',').append(Math.round(bright * 1000f / n)).append(']');
            }
        }
        sb.append(']');
        return sb.toString();
    }

    /**
     * Sudoku mode (grid has a 7th value P): for every cell a P x P greyscale patch of the cell's
     * inner 84%, box-filtered, returned as base64 strings (null for cells hidden by our own windows).
     */
    static String computePatches(Bitmap bm, int W, int H, float[] g, float[] excl) {
        int cols = (int) g[4], rows = (int) g[5], P = Math.max(8, Math.min(32, (int) g[6]));
        float x1 = g[0] * W, y1 = g[1] * H, x2 = g[2] * W, y2 = g[3] * H;
        float cw = (x2 - x1) / (cols - 1f), ch = (y2 - y1) / (rows - 1f);
        float half = Math.min(Math.abs(cw), Math.abs(ch)) * 0.42f;
        int bw = Math.min(W, bm.getWidth()), bh = Math.min(H, bm.getHeight());
        int side = Math.max(1, Math.round(half * 2));
        int[] px = new int[side * side];
        byte[] out = new byte[P * P];
        StringBuilder sb = new StringBuilder(cols * rows * (P * P * 4 / 3 + 4));
        sb.append('[');
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                if (r + c > 0) sb.append(',');
                float cx = x1 + cw * c, cy = y1 + ch * r;
                if (excl != null) {
                    float nx = cx / W, ny = cy / H;
                    if (nx >= excl[0] && nx <= excl[2] && ny >= excl[1] && ny <= excl[3]) {
                        sb.append("null");
                        continue;
                    }
                }
                int left = Math.round(cx - half), top = Math.round(cy - half);
                if (left < 0 || top < 0 || left + side > bw || top + side > bh) {
                    sb.append("null");
                    continue;
                }
                bm.getPixels(px, 0, side, left, top, side, side);
                for (int oy = 0; oy < P; oy++) {
                    int ya = oy * side / P, yb = Math.max(ya + 1, (oy + 1) * side / P);
                    for (int ox = 0; ox < P; ox++) {
                        int xa = ox * side / P, xb = Math.max(xa + 1, (ox + 1) * side / P);
                        long sum = 0;
                        int n = 0;
                        for (int yy = ya; yy < yb; yy++) {
                            for (int xx = xa; xx < xb; xx++) {
                                int col = px[yy * side + xx];
                                sum += (((col >> 16) & 255) * 299 + ((col >> 8) & 255) * 587 + (col & 255) * 114) / 1000;
                                n++;
                            }
                        }
                        out[oy * P + ox] = (byte) (n > 0 ? sum / n : 255);
                    }
                }
                sb.append('"').append(Base64.encodeToString(out, Base64.NO_WRAP)).append('"');
            }
        }
        sb.append(']');
        return sb.toString();
    }
}
