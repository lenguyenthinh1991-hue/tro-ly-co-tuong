package vn.cotuong.troly;

import android.graphics.Bitmap;

import java.util.function.Consumer;

/** Optional text recogniser, present only in apps that bundle one (looked up by class name). */
interface ScreenReader {
    /** Recognises text; calls back with JSON {w,h,lines:[{t,b:[x0,y0,x1,y1],w:[{t,b}]}]} (normalised boxes). */
    void read(Bitmap bm, Consumer<String> done);

    /** Colour statistics for normalised rects given as JSON [[x0,y0,x1,y1],...]. */
    String sample(Bitmap bm, String rectsJson);
}
