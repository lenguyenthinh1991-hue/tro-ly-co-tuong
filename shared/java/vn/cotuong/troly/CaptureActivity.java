package vn.cotuong.troly;

import android.app.Activity;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.os.Bundle;
import android.widget.Toast;

/** Invisible activity that asks the user for screen-capture permission and hands the result to the service. */
public class CaptureActivity extends Activity {

    private static final int REQ = 77;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
        try {
            startActivityForResult(mpm.createScreenCaptureIntent(), REQ);
        } catch (Exception e) {
            Toast.makeText(this, "Máy không hỗ trợ ghi màn hình", Toast.LENGTH_LONG).show();
            finish();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ) {
            Intent s = new Intent(this, BubbleService.class).setAction(BubbleService.ACTION_CAPTURE);
            s.putExtra("code", resultCode);
            if (resultCode == RESULT_OK && data != null) s.putExtra("data", data);
            startService(s);
        }
        finish();
    }
}
