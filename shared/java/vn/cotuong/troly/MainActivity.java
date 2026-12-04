package vn.cotuong.troly;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {

    private boolean wantStart = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        float d = getResources().getDisplayMetrics().density;

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setPadding((int) (24 * d), (int) (48 * d), (int) (24 * d), (int) (24 * d));
        root.setBackgroundColor(Color.parseColor("#F6F1E7"));

        TextView title = new TextView(this);
        title.setText(getString(R.string.app_name));
        title.setTextSize(26);
        title.setTextColor(Color.parseColor("#2B2520"));
        title.setGravity(Gravity.CENTER);
        root.addView(title);

        TextView info = new TextView(this);
        int fmId = getResources().getIdentifier("fm_mode", "bool", getPackageName());
        boolean fm = fmId != 0 && getResources().getBoolean(fmId);
        if (fm) info.setText("Bấm \"Bật bong bóng\" rồi mở Football Manager 26.\n\n"
                + "• Chạm bong bóng để mở bảng trợ lý, bấm \"Bật đọc màn hình\" và cho phép ghi màn hình.\n"
                + "• Ở màn hình nào trong game, chạm bong bóng → \"📷 Đọc màn hình này\" để nhận phân tích tiếng Việt.\n"
                + "• Bật \"Tự đọc\" để app tự đọc mỗi khi màn hình đổi và ghi nhớ dữ liệu đội bóng (bong bóng hiện dấu ! khi có lời khuyên mới).\n"
                + "• Mọi thứ chạy offline trên máy, app không chạm vào game.\n"
                + "• Nút ⇔ đổi độ rộng bảng, — thu lại, ✕ tắt.\n\n"
                + "Lần đầu, Android sẽ hỏi quyền \"Hiển thị trên ứng dụng khác\". Hãy bật quyền này rồi quay lại.");
        else info.setText("Bấm \"Bật bong bóng\" rồi mở " + getString(R.string.game_noun) + " bạn đang chơi.\n\n"
                + "• Chạm bong bóng để mở bảng phân tích.\n"
                + "• Kéo bong bóng để đổi chỗ.\n"
                + "• Nút — để thu lại thành bong bóng, nút ⇕ để đổi chiều cao bảng, nút ✕ để tắt.\n\n"
                + "• Nút ▶ Đi cạnh bong bóng: " + getString(R.string.go_desc) + "; bật AUTO để app tự làm mà không cần bấm (cần bật Trợ năng \"" + getString(R.string.a11y_label) + "\").\n\n"
                + "Lần đầu, Android sẽ hỏi quyền \"Hiển thị trên ứng dụng khác\". Hãy bật quyền này cho " + getString(R.string.app_name) + " rồi quay lại.");
        info.setTextSize(16);
        info.setTextColor(Color.parseColor("#4A4038"));
        info.setLineSpacing(0, 1.2f);
        LinearLayout.LayoutParams ip = new LinearLayout.LayoutParams(-1, -2);
        ip.topMargin = (int) (20 * d);
        ip.bottomMargin = (int) (28 * d);
        root.addView(info, ip);

        root.addView(makeButton("Bật bong bóng", "#1F7A4D", Color.WHITE, v -> startBubble()), btnParams(d));
        root.addView(makeButton("Tắt bong bóng", "#FFFDF8", Color.parseColor("#2B2520"), v -> {
            stopService(new Intent(this, BubbleService.class));
            Toast.makeText(this, "Đã tắt bong bóng", Toast.LENGTH_SHORT).show();
        }), btnParams(d));

        setContentView(root);

        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
    }

    private LinearLayout.LayoutParams btnParams(float d) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, (int) (52 * d));
        p.bottomMargin = (int) (12 * d);
        return p;
    }

    private Button makeButton(String text, String bg, int fg, android.view.View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextSize(17);
        b.setTextColor(fg);
        GradientDrawable g = new GradientDrawable();
        g.setColor(Color.parseColor(bg));
        g.setCornerRadius(14 * getResources().getDisplayMetrics().density);
        g.setStroke(2, Color.parseColor("#E4D9C6"));
        b.setBackground(g);
        b.setOnClickListener(l);
        return b;
    }

    private void startBubble() {
        if (!Settings.canDrawOverlays(this)) {
            wantStart = true;
            Toast.makeText(this, "Hãy bật quyền \"Hiển thị trên ứng dụng khác\"", Toast.LENGTH_LONG).show();
            Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName()));
            startActivity(i);
            return;
        }
        Intent s = new Intent(this, BubbleService.class);
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(s); else startService(s);
        Toast.makeText(this, "Đã bật. Mở " + getString(R.string.game_noun) + " của bạn nhé!", Toast.LENGTH_SHORT).show();
        moveTaskToBack(true);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (wantStart && Settings.canDrawOverlays(this)) {
            wantStart = false;
            startBubble();
        }
    }
}
