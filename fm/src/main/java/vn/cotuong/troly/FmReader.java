package vn.cotuong.troly;

import android.graphics.Bitmap;
import android.graphics.Rect;

import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.function.Consumer;

/** ML Kit offline text recognition plus simple colour statistics, for the FM assistant. */
public class FmReader implements ScreenReader {

    private final TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);

    public FmReader() {
    }

    @Override
    public void read(Bitmap bm, Consumer<String> done) {
        final int w = bm.getWidth(), h = bm.getHeight();
        try {
            recognizer.process(InputImage.fromBitmap(bm, 0))
                    .addOnSuccessListener(text -> done.accept(toJson(text, w, h)))
                    .addOnFailureListener(e -> done.accept("{\"error\":" + JSONObject.quote(String.valueOf(e)) + "}"));
        } catch (Throwable t) {
            done.accept("{\"error\":" + JSONObject.quote(String.valueOf(t)) + "}");
        }
    }

    private static void box(StringBuilder sb, Rect r, int w, int h) {
        sb.append("[").append(r.left / (float) w).append(',').append(r.top / (float) h).append(',')
                .append(r.right / (float) w).append(',').append(r.bottom / (float) h).append(']');
    }

    private static String toJson(Text text, int w, int h) {
        StringBuilder sb = new StringBuilder(16384);
        sb.append("{\"w\":").append(w).append(",\"h\":").append(h).append(",\"lines\":[");
        boolean first = true;
        for (Text.TextBlock block : text.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
                Rect r = line.getBoundingBox();
                if (r == null) continue;
                if (!first) sb.append(',');
                first = false;
                sb.append("{\"t\":").append(JSONObject.quote(line.getText())).append(",\"b\":");
                box(sb, r, w, h);
                sb.append(",\"w\":[");
                boolean fe = true;
                for (Text.Element el : line.getElements()) {
                    Rect er = el.getBoundingBox();
                    if (er == null) continue;
                    if (!fe) sb.append(',');
                    fe = false;
                    sb.append("{\"t\":").append(JSONObject.quote(el.getText())).append(",\"b\":");
                    box(sb, er, w, h);
                    sb.append('}');
                }
                sb.append("]}");
            }
        }
        sb.append("]}");
        return sb.toString();
    }

    /**
     * For each rect: [r,g,b, purple, orange, grey, red, green, white] where the last six are
     * per-mille counts of pixels in that colour class.
     */
    @Override
    public String sample(Bitmap bm, String rectsJson) {
        StringBuilder sb = new StringBuilder("[");
        try {
            JSONArray arr = new JSONArray(rectsJson);
            int W = bm.getWidth(), H = bm.getHeight();
            for (int i = 0; i < arr.length(); i++) {
                if (i > 0) sb.append(',');
                JSONArray q = arr.getJSONArray(i);
                int x0 = clamp((int) (q.getDouble(0) * W), W), y0 = clamp((int) (q.getDouble(1) * H), H);
                int x1 = clamp((int) (q.getDouble(2) * W), W), y1 = clamp((int) (q.getDouble(3) * H), H);
                int step = Math.max(1, Math.max(x1 - x0, y1 - y0) / 60);
                long sr = 0, sg = 0, sbl = 0;
                int n = 0, purple = 0, orange = 0, grey = 0, red = 0, green = 0, white = 0;
                for (int y = y0; y < y1; y += step) {
                    for (int x = x0; x < x1; x += step) {
                        int c = bm.getPixel(x, y);
                        int r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
                        sr += r;
                        sg += g;
                        sbl += b;
                        n++;
                        int mx = Math.max(r, Math.max(g, b)), mn = Math.min(r, Math.min(g, b));
                        int lum = (r * 299 + g * 587 + b * 114) / 1000;
                        if (b > 150 && r > 70 && g < 90 && b > r + 30) purple++;
                        else if (r > 190 && g > 100 && g < 205 && b < 100 && r > g + 30) orange++;
                        else if (r > 170 && g < 100 && b < 100) red++;
                        else if (g > 140 && g > r + 40 && g > b + 30) green++;
                        else if (mn > 215) white++;
                        else if (mx - mn < 28 && lum > 75 && lum < 175) grey++;
                    }
                }
                if (n == 0) n = 1;
                sb.append('[').append(sr / n).append(',').append(sg / n).append(',').append(sbl / n).append(',')
                        .append(purple * 1000 / n).append(',').append(orange * 1000 / n).append(',')
                        .append(grey * 1000 / n).append(',').append(red * 1000 / n).append(',')
                        .append(green * 1000 / n).append(',').append(white * 1000 / n).append(']');
            }
        } catch (Exception e) {
            return "[]";
        }
        return sb.append(']').toString();
    }

    private static int clamp(int v, int max) {
        return Math.max(0, Math.min(max - 1, v));
    }
}
