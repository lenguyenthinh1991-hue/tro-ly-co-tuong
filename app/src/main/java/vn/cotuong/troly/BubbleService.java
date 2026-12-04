package vn.cotuong.troly;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.IBinder;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

public class BubbleService extends Service {

    private static final String CHANNEL = "bubble";
    private static final String ACTION_STOP = "vn.cotuong.troly.STOP";

    private WindowManager wm;
    private TextView bubble;
    private LinearLayout panel;
    private WebView web;
    private WindowManager.LayoutParams bubbleLp, panelLp;
    private boolean expanded = false;
    private float density;
    private final float[] heights = {0.5f, 0.7f, 0.9f};
    private int heightIdx = 1;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        density = getResources().getDisplayMetrics().density;
        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        startAsForeground();
        createBubble();
        createPanel();
        wm.addView(bubble, bubbleLp);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        return START_STICKY;
    }

    private int dp(float v) {
        return (int) (v * density + 0.5f);
    }

    private int overlayType() {
        return Build.VERSION.SDK_INT >= 26
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;
    }

    private void startAsForeground() {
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
                .setContentTitle("Trợ lý Cờ Tướng đang bật")
                .setContentText("Chạm bong bóng để mở bảng phân tích")
                .setContentIntent(open)
                .setOngoing(true)
                .addAction(new Notification.Action.Builder(null, "Tắt", stopPi).build());
        Notification n = b.build();
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(1, n);
        }
    }

    // ---------------- Bubble ----------------
    @SuppressLint("ClickableViewAccessibility")
    private void createBubble() {
        bubble = new TextView(this);
        bubble.setText("帥");
        bubble.setTextSize(24);
        bubble.setTypeface(Typeface.DEFAULT_BOLD);
        bubble.setTextColor(Color.parseColor("#B8322A"));
        bubble.setGravity(Gravity.CENTER);
        GradientDrawable g = new GradientDrawable();
        g.setShape(GradientDrawable.OVAL);
        g.setColor(Color.parseColor("#FDF3DC"));
        g.setStroke(dp(3), Color.parseColor("#B8322A"));
        bubble.setBackground(g);
        bubble.setElevation(dp(6));

        int size = dp(58);
        bubbleLp = new WindowManager.LayoutParams(size, size, overlayType(),
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT);
        bubbleLp.gravity = Gravity.TOP | Gravity.START;
        DisplayMetrics m = getResources().getDisplayMetrics();
        bubbleLp.x = m.widthPixels - size - dp(8);
        bubbleLp.y = m.heightPixels / 3;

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
    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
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
        title.setText("☰  Trợ lý Cờ Tướng  (kéo để di chuyển)");
        title.setTextColor(Color.parseColor("#EFE8DC"));
        title.setTextSize(13);
        title.setSingleLine(true);
        header.addView(title, new LinearLayout.LayoutParams(0, -1, 1f));
        title.setGravity(Gravity.CENTER_VERTICAL);

        header.addView(headerBtn("⇕", v -> {
            heightIdx = (heightIdx + 1) % heights.length;
            panelLp.height = (int) (getResources().getDisplayMetrics().heightPixels * heights[heightIdx]);
            safeUpdate(panel, panelLp);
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
        web.loadDataWithBaseURL("https://troly-cotuong.local/", readAsset("index.html"), "text/html", "UTF-8", null);
        FrameLayout holder = new FrameLayout(this);
        holder.addView(web, new FrameLayout.LayoutParams(-1, -1));
        panel.addView(holder, new LinearLayout.LayoutParams(-1, 0, 1f));

        DisplayMetrics m = getResources().getDisplayMetrics();
        panelLp = new WindowManager.LayoutParams(WindowManager.LayoutParams.MATCH_PARENT,
                (int) (m.heightPixels * heights[heightIdx]), overlayType(),
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                PixelFormat.TRANSLUCENT);
        panelLp.gravity = Gravity.TOP | Gravity.START;
        panelLp.y = dp(24);

        // drag the header to move the panel up/down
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
                }
                return false;
            }
        });
    }

    private TextView headerBtn(String label, View.OnClickListener l) {
        TextView b = new TextView(this);
        b.setText(label);
        b.setTextSize(20);
        b.setTextColor(Color.parseColor("#EFE8DC"));
        b.setGravity(Gravity.CENTER);
        b.setOnClickListener(l);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(dp(46), -1);
        b.setLayoutParams(p);
        return b;
    }

    private void expand() {
        if (expanded) return;
        expanded = true;
        safeRemove(bubble);
        wm.addView(panel, panelLp);
        web.onResume();
    }

    private void collapse() {
        if (!expanded) return;
        expanded = false;
        safeRemove(panel);
        wm.addView(bubble, bubbleLp);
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
        safeRemove(bubble);
        safeRemove(panel);
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
