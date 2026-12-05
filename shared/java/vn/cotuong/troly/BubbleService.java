package vn.cotuong.troly;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

public class BubbleService extends Service implements ScreenWatcher.Listener {

    static final String ACTION_STOP = "vn.cotuong.troly.STOP";
    static final String ACTION_CAPTURE = "vn.cotuong.troly.CAPTURE";
    private static final String CHANNEL = "bubble";

    private final Handler main = new Handler(Looper.getMainLooper());
    private WindowManager wm;
    private TextView bubble;
    private TextView goBtn, autoBtn;
    private boolean hasSuggestion = false, autoOn = false;
    private WindowManager.LayoutParams autoLp;
    private LinearLayout panel;
    private WebView web;
    private WindowManager.LayoutParams bubbleLp, panelLp;
    private boolean expanded = false;
    private float density;
    private final float[] heights = {0.5f, 0.7f, 0.9f};
    private int heightIdx = 1;
    private ScreenWatcher watcher;
    private PikafishEngine pikafish;
    private float[] grid;
    private Notification notification;
    private boolean fmMode = false;
    private ScreenReader reader;
    private volatile Bitmap readBitmap;
    private boolean pendingRead = false;
    private final float[] widths = {0.5f, 0.7f, 1f};
    private int widthIdx = 0;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        density = getResources().getDisplayMetrics().density;
        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        watcher = new ScreenWatcher(this);
        int fmId = getResources().getIdentifier("fm_mode", "bool", getPackageName());
        fmMode = fmId != 0 && getResources().getBoolean(fmId);
        if (fmMode) {
            watcher.scale = 1f;
            heights[0] = 0.6f;
            heights[1] = 0.8f;
            heights[2] = 0.95f;
            heightIdx = 2;
            try {
                reader = (ScreenReader) Class.forName("vn.cotuong.troly.FmReader").getDeclaredConstructor().newInstance();
            } catch (Throwable t) {
                reader = null;
            }
        }
        pikafish = new PikafishEngine(this, json -> main.post(() -> {
            if (web != null) web.evaluateJavascript("window.onPikafish&&window.onPikafish(" + json + ")", null);
        }));
        grid = parseGrid(prefs().getString("grid", ""));
        autoOn = prefs().getBoolean("auto_play", false);
        watcher.grid = grid;
        startAsForeground(false);
        createBubble();
        createPanel();
        wm.addView(bubble, bubbleLp);
        createGoButton();
        showGo(false);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent != null && ACTION_CAPTURE.equals(intent.getAction())) {
            handleCaptureResult(intent);
        }
        return START_STICKY;
    }

    private SharedPreferences prefs() {
        return getSharedPreferences("troly", MODE_PRIVATE);
    }

    private int dp(float v) {
        return (int) (v * density + 0.5f);
    }

    private int overlayType() {
        return Build.VERSION.SDK_INT >= 26
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;
    }

    private DisplayMetrics realMetrics() {
        DisplayMetrics m = new DisplayMetrics();
        wm.getDefaultDisplay().getRealMetrics(m);
        return m;
    }

    // ---------------- Foreground notification ----------------
    private void startAsForeground(boolean capture) {
        if (notification == null) {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "Bong bóng trợ lý", NotificationManager.IMPORTANCE_LOW);
                nm.createNotificationChannel(ch);
            }
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
            PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), piFlags);
            Intent stop = new Intent(this, BubbleService.class).setAction(ACTION_STOP);
            PendingIntent stopPi = PendingIntent.getService(this, 1, stop, piFlags);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
            b.setSmallIcon(R.drawable.ic_stat)
                    .setContentTitle(getString(R.string.app_name) + " đang bật")
                    .setContentText("Chạm bong bóng để mở bảng phân tích")
                    .setContentIntent(open)
                    .setOngoing(true)
                    .addAction(new Notification.Action.Builder(null, "Tắt", stopPi).build());
            notification = b.build();
        }
        if (Build.VERSION.SDK_INT >= 34) {
            int type = ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE;
            if (capture) type |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION;
            startForeground(1, notification, type);
        } else if (Build.VERSION.SDK_INT >= 29 && capture) {
            startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        } else {
            startForeground(1, notification);
        }
    }

    // ---------------- Screen capture ----------------
    private void handleCaptureResult(Intent intent) {
        int code = intent.getIntExtra("code", Activity.RESULT_CANCELED);
        Intent data = intent.getParcelableExtra("data");
        if (code != Activity.RESULT_OK || data == null) {
            Toast.makeText(this, "Bạn chưa cho phép ghi màn hình", Toast.LENGTH_SHORT).show();
            notifyCapture(false);
            return;
        }
        try {
            startAsForeground(true);
            MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
            MediaProjection mp = mpm.getMediaProjection(code, data);
            if (mp == null) throw new IllegalStateException("projection null");
            DisplayMetrics m = realMetrics();
            if (fmMode) watcher.autoRead = prefs().getBoolean("auto_read", false);
            watcher.start(mp, m.widthPixels, m.heightPixels, m.densityDpi);
            updateWatchRegions();
            Toast.makeText(this, "Đã bật theo dõi màn hình", Toast.LENGTH_SHORT).show();
            notifyCapture(true);
            main.postDelayed(this::expand, 400);
        } catch (Exception e) {
            Toast.makeText(this, "Không bật được ghi màn hình: " + e.getMessage(), Toast.LENGTH_LONG).show();
            notifyCapture(false);
        }
    }

    private void notifyCapture(boolean on) {
        if (web != null) web.evaluateJavascript("window.onCaptureState&&window.onCaptureState(" + on + ")", null);
    }

    @Override
    public void onFeatures(String json) {
        main.post(() -> {
            if (web != null) web.evaluateJavascript("window.onScreenFeatures&&window.onScreenFeatures(" + json + ")", null);
        });
    }

    @Override
    public void onSnapshot(String b64) {
        if (fmMode) {
            runReader(watcher.snapshotBitmap(), false);
            return;
        }
        main.post(() -> {
            expand();
            if (web != null) web.evaluateJavascript("window.onSnapshot&&window.onSnapshot('" + b64 + "')", null);
        });
    }

    @Override
    public void onAutoFrame(Bitmap frame) {
        if (fmMode) runReader(frame, true);
    }

    /** Text recognition on a captured frame; results go to the page as window.onOcr(json, auto). */
    private void runReader(Bitmap bm, boolean auto) {
        if (reader == null || bm == null) {
            main.post(() -> {
                if (!auto) expand();
                if (web != null) web.evaluateJavascript("window.onOcr&&window.onOcr(null," + auto + ")", null);
            });
            return;
        }
        reader.read(bm, json -> main.post(() -> {
            readBitmap = bm;
            if (!auto) expand();
            if (web != null) web.evaluateJavascript("window.onOcr&&window.onOcr(" + json + "," + auto + ")", null);
        }));
    }

    @Override
    public void onStopped() {
        main.post(() -> {
            notifyCapture(false);
            try {
                startAsForeground(false);
            } catch (Exception ignored) {
            }
        });
    }

    private static float[] parseGrid(String s) {
        if (s == null || s.isEmpty()) return null;
        try {
            String[] p = s.split(",");
            if (p.length != 4 && p.length != 6 && p.length != 7) return null;
            float[] g = new float[p.length];
            for (int i = 0; i < p.length; i++) g[i] = Float.parseFloat(p[i].trim());
            return g;
        } catch (Exception e) {
            return null;
        }
    }

    /** Tells the watcher which part of the screen it may read, so our own windows never confuse it. */
    private void updateWatchRegions() {
        if (watcher == null) return;
        DisplayMetrics m = realMetrics();
        float W = m.widthPixels, H = m.heightPixels;
        if (expanded) {
            watcher.exclude = null;
            if (grid == null) {
                watcher.processAllowed = false;
                return;
            }
            float rows = grid.length >= 6 ? grid[5] : 10f;
            float cellY = Math.abs(grid[3] - grid[1]) / (rows - 1f);
            float top = Math.min(grid[1], grid[3]) - cellY, bottom = Math.max(grid[1], grid[3]) + cellY;
            float pTop = panelLp.y / H, pBottom = (panelLp.y + panelLp.height) / H;
            watcher.processAllowed = pBottom < top || pTop > bottom;
        } else {
            watcher.processAllowed = true;
            int size = bubbleLp.width, pad = dp(10);
            float l = bubbleLp.x - pad, t = bubbleLp.y - pad, r = bubbleLp.x + size + pad, b = bubbleLp.y + size + pad;
            if (goBtn != null && goBtn.isAttachedToWindow()) {
                l = Math.min(l, goLp.x - pad);
                r = Math.max(r, goLp.x + goLp.width + pad);
            }
            if (autoBtn != null && autoBtn.isAttachedToWindow()) {
                l = Math.min(l, autoLp.x - pad);
                r = Math.max(r, autoLp.x + autoLp.width + pad);
                b = Math.max(b, autoLp.y + autoLp.height + pad);
            }
            watcher.exclude = new float[]{l / W, t / H, r / W, b / H};
        }
    }

    // ---------------- JS bridge ----------------
    public class Bridge {
        @JavascriptInterface
        public boolean hasPikafish() {
            return pikafish != null && pikafish.available();
        }

        @JavascriptInterface
        public String engineName() {
            return pikafish != null ? pikafish.name() : "";
        }

        @JavascriptInterface
        public void pikafishGo(int id, String position, String go) {
            if (pikafish != null) pikafish.analyze(id, position, go);
        }

        @JavascriptInterface
        public void pikafishStop() {
            if (pikafish != null) pikafish.cancel();
        }

        @JavascriptInterface
        public boolean hasReader() {
            return reader != null;
        }

        /** Collapses the panel, waits for the game screen to show, then reads it. */
        @JavascriptInterface
        public void readScreen() {
            main.post(() -> {
                if (!watcher.isRunning()) return;
                collapse();
                watcher.requestSnapshot(900);
            });
        }

        @JavascriptInterface
        public void setAutoRead(boolean on) {
            watcher.autoRead = on;
            watcher.resetAuto();
            prefs().edit().putBoolean("auto_read", on).apply();
        }

        @JavascriptInterface
        public boolean isAutoRead() {
            return watcher.autoRead;
        }

        /** Colour statistics of the last frame that was read. */
        @JavascriptInterface
        public String sample(String rectsJson) {
            Bitmap bm = readBitmap;
            if (reader == null || bm == null) return "[]";
            try {
                return reader.sample(bm, rectsJson);
            } catch (Throwable t) {
                return "[]";
            }
        }

        @JavascriptInterface
        public boolean hasCapture() {
            return true;
        }

        @JavascriptInterface
        public boolean isCapturing() {
            return watcher.isRunning();
        }

        @JavascriptInterface
        public void startCapture() {
            main.post(() -> {
                collapse();
                Intent i = new Intent(BubbleService.this, CaptureActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            });
        }

        @JavascriptInterface
        public void stopCapture() {
            main.post(() -> {
                watcher.stop();
                onStopped();
            });
        }

        @JavascriptInterface
        public void requestSnapshot() {
            main.post(() -> {
                if (!watcher.isRunning()) return;
                collapse();
                watcher.requestSnapshot(1300);
            });
        }

        @JavascriptInterface
        public String snapshotFeatures(String g) {
            float[] gg = parseGrid(g);
            return gg == null ? "null" : watcher.featuresForSnapshot(gg);
        }

        @JavascriptInterface
        public void setGrid(String g) {
            grid = parseGrid(g);
            watcher.grid = grid;
            prefs().edit().putString("grid", grid == null ? "" : g).apply();
            main.post(() -> showGo(hasSuggestion));
        }

        @JavascriptInterface
        public boolean isFm() {
            return fmMode;
        }

        @JavascriptInterface
        public void setBubbleText(String t) {
            main.post(() -> applyBubbleText(t));
        }

        @JavascriptInterface
        public void collapse() {
            main.post(BubbleService.this::collapse);
        }

        /** Short label beside the collapsed bubble ("Đã đọc: …"), hidden after a few seconds. */
        @JavascriptInterface
        public void showNote(String msg) {
            main.post(() -> showNoteNow(msg));
        }

        /** Native toast, visible even when the panel is collapsed to the bubble. */
        @JavascriptInterface
        public void toast(String msg) {
            main.post(() -> Toast.makeText(BubbleService.this, msg, Toast.LENGTH_LONG).show());
        }

        @JavascriptInterface
        public boolean isAutoPlay() {
            return autoOn;
        }

        @JavascriptInterface
        public void setAutoPlay(boolean on) {
            main.post(() -> setAuto(on));
        }

        @JavascriptInterface
        public boolean canAutoPlay() {
            return MoveAccessibilityService.instance != null;
        }

        @JavascriptInterface
        public void openAccessibilitySettings() {
            main.post(() -> {
                collapse();
                Toast.makeText(BubbleService.this, "Chọn \"" + getString(R.string.a11y_label) + "\" và bật lên", Toast.LENGTH_LONG).show();
                Intent i = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            });
        }

        @JavascriptInterface
        public void playMove(float fx, float fy, float tx, float ty, int id) {
            main.post(() -> doPlay(new float[]{fx, fy, tx, ty}, id));
        }

        /** Taps given as "x,y;x,y;..." in normalised screen coordinates. */
        @JavascriptInterface
        public void playTaps(String csv, int id) {
            try {
                String[] parts = csv.split(";");
                float[] pts = new float[parts.length * 2];
                for (int i = 0; i < parts.length; i++) {
                    String[] xy = parts[i].split(",");
                    pts[2 * i] = Float.parseFloat(xy[0]);
                    pts[2 * i + 1] = Float.parseFloat(xy[1]);
                }
                main.post(() -> doPlay(pts, id));
            } catch (Exception e) {
                played(id, false);
            }
        }
    }

    // ---------------- Auto play (taps in the chess app) ----------------
    private void doPlay(float[] pts, int id) {
        MoveAccessibilityService svc = MoveAccessibilityService.instance;
        if (svc == null || pts.length < 4) {
            played(id, false);
            return;
        }
        collapse();
        showGo(false);
        DisplayMetrics m = realMetrics();
        main.postDelayed(() -> tapSeq(svc, pts, 0, m.widthPixels, m.heightPixels, id), 380);
    }

    private void tapSeq(MoveAccessibilityService svc, float[] pts, int i, float W, float H, int id) {
        if (i >= pts.length) {
            played(id, true);
            return;
        }
        svc.tap(pts[i] * W, pts[i + 1] * H,
                () -> main.postDelayed(() -> tapSeq(svc, pts, i + 2, W, H, id), 320),
                () -> played(id, false));
    }

    private void played(int id, boolean ok) {
        main.post(() -> {
            if (web != null) web.evaluateJavascript("window.onPlayed&&window.onPlayed(" + id + "," + ok + ")", null);
        });
    }

    private WindowManager.LayoutParams goLp;

    private void createGoButton() {
        goBtn = new TextView(this);
        goBtn.setText("▶ Đi");
        goBtn.setTextSize(15);
        goBtn.setTypeface(Typeface.DEFAULT_BOLD);
        goBtn.setTextColor(Color.WHITE);
        goBtn.setGravity(Gravity.CENTER);
        GradientDrawable g = new GradientDrawable();
        g.setColor(Color.parseColor("#1F9D55"));
        g.setCornerRadius(dp(20));
        goBtn.setBackground(g);
        goBtn.setElevation(dp(6));
        goBtn.setOnClickListener(v -> {
            if (web != null) web.evaluateJavascript("window.playSuggested&&window.playSuggested()", null);
        });
        goLp = new WindowManager.LayoutParams(dp(66), dp(40), overlayType(),
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        goLp.gravity = Gravity.TOP | Gravity.START;

        autoBtn = new TextView(this);
        autoBtn.setTextSize(13);
        autoBtn.setTypeface(Typeface.DEFAULT_BOLD);
        autoBtn.setGravity(Gravity.CENTER);
        autoBtn.setElevation(dp(6));
        autoBtn.setOnClickListener(v -> setAuto(!autoOn));
        autoLp = new WindowManager.LayoutParams(dp(66), dp(34), overlayType(),
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        autoLp.gravity = Gravity.TOP | Gravity.START;
        styleAuto();
    }

    private void styleAuto() {
        if (autoBtn == null) return;
        autoBtn.setText(autoOn ? "AUTO ✓" : "AUTO");
        autoBtn.setTextColor(autoOn ? Color.WHITE : Color.parseColor("#2B2520"));
        GradientDrawable g = new GradientDrawable();
        g.setColor(Color.parseColor(autoOn ? "#1F7A4D" : "#FDF3DC"));
        g.setStroke(dp(2), Color.parseColor(autoOn ? "#1F7A4D" : "#A8803F"));
        g.setCornerRadius(dp(17));
        autoBtn.setBackground(g);
    }

    private void setAuto(boolean on) {
        autoOn = on;
        prefs().edit().putBoolean("auto_play", on).apply();
        styleAuto();
        showGo(hasSuggestion);
        Toast.makeText(this, on ? "Auto: tự đi nước đề xuất" : "Auto tắt: bấm ▶ Đi để đi", Toast.LENGTH_SHORT).show();
        if (web != null) web.evaluateJavascript("window.onAutoPlay&&window.onAutoPlay(" + on + ")", null);
    }

    private void positionGo() {
        if (goLp == null) return;
        DisplayMetrics dm = getResources().getDisplayMetrics();
        boolean right = bubbleLp.x + bubbleLp.width / 2 > dm.widthPixels / 2;
        goLp.x = right ? bubbleLp.x - goLp.width - dp(6) : bubbleLp.x + bubbleLp.width + dp(6);
        goLp.y = bubbleLp.y + (bubbleLp.height - goLp.height) / 2;
        if (autoLp != null) {
            autoLp.x = goLp.x;
            autoLp.y = goLp.y + goLp.height + dp(6);
        }
    }

    private void showGo(boolean show) {
        if (goBtn == null) return;
        if (fmMode) {
            safeRemove(goBtn);
            safeRemove(autoBtn);
            updateWatchRegions();
            return;
        }
        positionGo();
        placeOverlay(goBtn, goLp, show && !expanded && hasSuggestion && !autoOn);
        placeOverlay(autoBtn, autoLp, !expanded && grid != null);
        updateWatchRegions();
    }

    private void placeOverlay(View v, WindowManager.LayoutParams lp, boolean visible) {
        if (v == null) return;
        if (visible) {
            if (v.isAttachedToWindow()) safeUpdate(v, lp);
            else try {
                wm.addView(v, lp);
            } catch (Exception ignored) {
            }
        } else {
            safeRemove(v);
        }
    }

    // ---------------- Note beside the bubble ----------------
    private TextView note;
    private WindowManager.LayoutParams noteLp;
    private final Runnable hideNote = () -> safeRemove(note);

    private void showNoteNow(String msg) {
        if (msg == null || msg.isEmpty() || expanded || bubble == null || !bubble.isAttachedToWindow()) return;
        if (note == null) {
            note = new TextView(this);
            note.setTextColor(Color.WHITE);
            note.setTextSize(13);
            note.setMaxLines(2);
            note.setPadding(dp(10), dp(6), dp(10), dp(6));
            GradientDrawable g = new GradientDrawable();
            g.setCornerRadius(dp(14));
            g.setColor(Color.parseColor("#E6143D2A"));
            note.setBackground(g);
            note.setElevation(dp(6));
            note.setOnClickListener(v -> { safeRemove(note); expand(); });
            noteLp = new WindowManager.LayoutParams(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT, overlayType(),
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                            | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                    PixelFormat.TRANSLUCENT);
            noteLp.gravity = Gravity.TOP | Gravity.START;
        }
        note.setText(msg);
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int maxW = Math.min(dp(260), dm.widthPixels / 2);
        note.setMaxWidth(maxW);
        note.measure(View.MeasureSpec.makeMeasureSpec(maxW, View.MeasureSpec.AT_MOST), View.MeasureSpec.UNSPECIFIED);
        int bw = bubble.getWidth() > 0 ? bubble.getWidth() : dp(58);
        boolean bubbleRight = bubbleLp.x + bw / 2 > dm.widthPixels / 2;
        noteLp.x = bubbleRight ? bubbleLp.x - note.getMeasuredWidth() - dp(6) : bubbleLp.x + bw + dp(6);
        noteLp.y = bubbleLp.y + (bw - note.getMeasuredHeight()) / 2;
        placeOverlay(note, noteLp, true);
        main.removeCallbacks(hideNote);
        main.postDelayed(hideNote, 4500);
    }

    // ---------------- Bubble ----------------
    private void applyBubbleText(String t) {
        if (bubble == null) return;
        GradientDrawable g = (GradientDrawable) bubble.getBackground();
        hasSuggestion = t != null && !t.isEmpty() && !"…".equals(t);
        showGo(hasSuggestion);
        if (t == null || t.isEmpty()) {
            bubble.setText(getString(R.string.bubble_glyph));
            bubble.setTextSize(24);
            bubble.setTextColor(Color.parseColor("#B8322A"));
            g.setStroke(dp(3), Color.parseColor("#B8322A"));
        } else {
            bubble.setText(t);
            bubble.setTextSize(t.length() > 4 ? 13 : 15);
            bubble.setTextColor(Color.parseColor("#14532D"));
            g.setStroke(dp(4), Color.parseColor("#1F9D55"));
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private void createBubble() {
        bubble = new TextView(this);
        bubble.setTypeface(Typeface.DEFAULT_BOLD);
        bubble.setGravity(Gravity.CENTER);
        bubble.setSingleLine(true);
        GradientDrawable g = new GradientDrawable();
        g.setShape(GradientDrawable.OVAL);
        g.setColor(Color.parseColor("#FDF3DC"));
        bubble.setBackground(g);
        bubble.setElevation(dp(6));
        applyBubbleText("");

        int size = dp(58);
        bubbleLp = new WindowManager.LayoutParams(size, size, overlayType(),
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        bubbleLp.gravity = Gravity.TOP | Gravity.START;
        DisplayMetrics m = getResources().getDisplayMetrics();
        bubbleLp.x = m.widthPixels - size - dp(4);
        bubbleLp.y = m.heightPixels / 6;

        final int slop = ViewConfiguration.get(this).getScaledTouchSlop();
        bubble.setOnTouchListener(new View.OnTouchListener() {
            float downX, downY;
            int startX, startY;
            boolean dragging;

            @Override
            public boolean onTouch(View v, MotionEvent e) {
                switch (e.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        downX = e.getRawX();
                        downY = e.getRawY();
                        startX = bubbleLp.x;
                        startY = bubbleLp.y;
                        dragging = false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx = e.getRawX() - downX, dy = e.getRawY() - downY;
                        if (!dragging && (Math.abs(dx) > slop || Math.abs(dy) > slop)) dragging = true;
                        if (dragging) {
                            safeRemove(goBtn);
                            safeRemove(autoBtn);
                            safeRemove(note);
                            bubbleLp.x = startX + (int) dx;
                            bubbleLp.y = Math.max(0, startY + (int) dy);
                            safeUpdate(bubble, bubbleLp);
                        }
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (dragging) {
                            DisplayMetrics dm = getResources().getDisplayMetrics();
                            int w = bubble.getWidth();
                            bubbleLp.x = (bubbleLp.x + w / 2 < dm.widthPixels / 2) ? dp(4) : dm.widthPixels - w - dp(4);
                            safeUpdate(bubble, bubbleLp);
                            showGo(hasSuggestion);
                        } else {
                            expand();
                        }
                        return true;
                }
                return false;
            }
        });
    }

    // ---------------- Panel ----------------
    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility", "JavascriptInterface"})
    private void createPanel() {
        panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setBackgroundColor(Color.parseColor("#F6F1E7"));
        panel.setElevation(dp(10));

        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setBackgroundColor(Color.parseColor("#2B2520"));
        header.setPadding(dp(12), 0, dp(4), 0);

        TextView title = new TextView(this);
        title.setText("☰  " + getString(R.string.app_name) + "  (kéo để di chuyển)");
        title.setTextColor(Color.parseColor("#EFE8DC"));
        title.setTextSize(13);
        title.setSingleLine(true);
        title.setGravity(Gravity.CENTER_VERTICAL);
        header.addView(title, new LinearLayout.LayoutParams(0, -1, 1f));

        header.addView(headerBtn(fmMode ? "⇔" : "⇕", v -> {
            if (fmMode) {
                widthIdx = (widthIdx + 1) % widths.length;
                layoutFmPanel();
            } else {
                heightIdx = (heightIdx + 1) % heights.length;
                panelLp.height = (int) (getResources().getDisplayMetrics().heightPixels * heights[heightIdx]);
            }
            safeUpdate(panel, panelLp);
            updateWatchRegions();
        }));
        header.addView(headerBtn("—", v -> collapse()));
        header.addView(headerBtn("✕", v -> stopSelf()));
        panel.addView(header, new LinearLayout.LayoutParams(-1, dp(44)));

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        web.setWebViewClient(new WebViewClient());
        web.setBackgroundColor(Color.parseColor("#F6F1E7"));
        web.addJavascriptInterface(new Bridge(), "Android");
        web.loadDataWithBaseURL("https://troly-cotuong.local/", readAsset("index.html"), "text/html", "UTF-8", null);
        FrameLayout holder = new FrameLayout(this);
        holder.addView(web, new FrameLayout.LayoutParams(-1, -1));
        TextView mini = new TextView(this);
        mini.setText("—");
        mini.setTextSize(22);
        mini.setTypeface(Typeface.DEFAULT_BOLD);
        mini.setTextColor(Color.WHITE);
        mini.setGravity(Gravity.CENTER);
        GradientDrawable mg = new GradientDrawable();
        mg.setShape(GradientDrawable.OVAL);
        mg.setColor(Color.parseColor("#2B2520"));
        mini.setBackground(mg);
        mini.setElevation(dp(8));
        mini.setAlpha(0.88f);
        mini.setContentDescription("Thu nhỏ");
        mini.setOnClickListener(v -> collapse());
        FrameLayout.LayoutParams mlp = new FrameLayout.LayoutParams(dp(52), dp(52), Gravity.BOTTOM | Gravity.END);
        mlp.setMargins(0, 0, dp(14), dp(14));
        holder.addView(mini, mlp);
        panel.addView(holder, new LinearLayout.LayoutParams(-1, 0, 1f));

        DisplayMetrics m = getResources().getDisplayMetrics();
        panelLp = new WindowManager.LayoutParams(WindowManager.LayoutParams.MATCH_PARENT,
                (int) (m.heightPixels * heights[heightIdx]), overlayType(),
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        panelLp.gravity = Gravity.TOP | Gravity.START;
        panelLp.y = dp(24);
        if (fmMode) layoutFmPanel();

        header.setOnTouchListener(new View.OnTouchListener() {
            float downY;
            int startY;

            @Override
            public boolean onTouch(View v, MotionEvent e) {
                switch (e.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        downY = e.getRawY();
                        startY = panelLp.y;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        int maxY = getResources().getDisplayMetrics().heightPixels - dp(60);
                        panelLp.y = Math.max(0, Math.min(maxY, startY + (int) (e.getRawY() - downY)));
                        safeUpdate(panel, panelLp);
                        return true;
                    case MotionEvent.ACTION_UP:
                        updateWatchRegions();
                        return true;
                }
                return false;
            }
        });
    }

    /** FM: the game is landscape, so the panel is a column on the right that can be widened. */
    private void layoutFmPanel() {
        DisplayMetrics m = getResources().getDisplayMetrics();
        boolean land = m.widthPixels > m.heightPixels;
        float wf = land ? widths[widthIdx] : 1f;
        panelLp.width = wf >= 1f ? WindowManager.LayoutParams.MATCH_PARENT : (int) (m.widthPixels * wf);
        panelLp.x = wf >= 1f ? 0 : m.widthPixels - panelLp.width;
        panelLp.height = (int) (m.heightPixels * (land ? 0.94f : heights[heightIdx]));
        panelLp.y = land ? (int) (m.heightPixels * 0.03f) : dp(24);
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        if (fmMode && panelLp != null) {
            layoutFmPanel();
            safeUpdate(panel, panelLp);
        }
    }

    private TextView headerBtn(String label, View.OnClickListener l) {
        TextView b = new TextView(this);
        b.setText(label);
        b.setTextSize(20);
        b.setTextColor(Color.parseColor("#EFE8DC"));
        b.setGravity(Gravity.CENTER);
        b.setOnClickListener(l);
        b.setLayoutParams(new LinearLayout.LayoutParams(dp(46), -1));
        return b;
    }

    private void expand() {
        if (expanded) return;
        expanded = true;
        safeRemove(note);
        safeRemove(bubble);
        safeRemove(goBtn);
        safeRemove(autoBtn);
        try {
            wm.addView(panel, panelLp);
        } catch (Exception ignored) {
        }
        web.onResume();
        updateWatchRegions();
    }

    private void collapse() {
        if (!expanded) return;
        expanded = false;
        safeRemove(panel);
        try {
            wm.addView(bubble, bubbleLp);
        } catch (Exception ignored) {
        }
        showGo(hasSuggestion);
    }

    private void safeUpdate(View v, WindowManager.LayoutParams lp) {
        try {
            if (v.isAttachedToWindow()) wm.updateViewLayout(v, lp);
        } catch (Exception ignored) {
        }
    }

    private void safeRemove(View v) {
        try {
            if (v != null && v.isAttachedToWindow()) wm.removeView(v);
        } catch (Exception ignored) {
        }
    }

    private String readAsset(String name) {
        try (InputStream in = getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } catch (Exception e) {
            return "<h3>Không đọc được giao diện: " + e + "</h3>";
        }
    }

    @Override
    public void onDestroy() {
        if (watcher != null) watcher.stop();
        if (pikafish != null) pikafish.destroy();
        safeRemove(bubble);
        safeRemove(goBtn);
        safeRemove(autoBtn);
        main.removeCallbacks(hideNote);
        safeRemove(note);
        safeRemove(panel);
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
