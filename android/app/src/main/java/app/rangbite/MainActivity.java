package app.rangbite;

import android.app.Activity;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.webkit.WebViewAssetLoader;

/** Full-screen shell. The game is packed in assets; Wi-Fi play is native. */
public final class MainActivity extends Activity {
    private WebView web;
    private LanHub hub;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        web.setKeepScreenOn(true);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setBackgroundColor(0xFF1C1410);
        setContentView(web);

        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);

        hub = new LanHub(this, web);
        web.addJavascriptInterface(hub, "RangbiteAndroid");

        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WebResourceResponse res = loader.shouldInterceptRequest(request.getUrl());
                if (res == null) return null;
                String path = request.getUrl().getPath();
                if (path == null) return res;
                if (path.endsWith(".js") || path.endsWith(".mjs")) res.setMimeType("text/javascript");
                else if (path.endsWith(".css")) res.setMimeType("text/css");
                else if (path.endsWith(".woff2")) res.setMimeType("font/woff2");
                else if (path.endsWith(".svg")) res.setMimeType("image/svg+xml");
                else if (path.endsWith(".html")) res.setMimeType("text/html");
                return res;
            }
        });

        hideBars();
        web.loadUrl("https://appassets.androidplatform.net/assets/www/index.html");
    }

    private void hideBars() {
        WindowInsetsController controller = getWindow().getInsetsController();
        if (controller == null) return;
        controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
        controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideBars();
    }

    @Override
    protected void onDestroy() {
        if (hub != null) hub.leave();
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
