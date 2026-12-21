package com.watervein.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * 水脉 · 故事脉络（Android 壳）
 *
 * 把打包好的前端 dist 放进 assets/www，用虚拟 https 源（appassets.androidplatform.net）
 * 提供页面，保证 localStorage / ES Module / fetch 等行为与线上网页一致，
 * 且完全离线可用（不需要访问外网）。
 */
public class MainActivity extends Activity {

    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://appassets.androidplatform.net/index.html";

    private static final int COLOR_LIGHT_BG = 0xFFEEF2F3;
    private static final int COLOR_DARK_BG = 0xFF101518;

    private WebView webView;
    private FrameLayout rootView;

    /** 与网页端主题保持同步：把状态栏 / 导航栏颜色更新为当前主题底色 */
    private static final String THEME_BRIDGE_JS =
            "(function(){"
                    + "if(window.__wvBridge)return;window.__wvBridge=true;"
                    + "var mq=window.matchMedia('(prefers-color-scheme: dark)');"
                    + "function isDark(){"
                    + "var t=document.documentElement.getAttribute('data-theme');"
                    + "if(t==='dark')return true;if(t==='light')return false;"
                    + "return mq.matches;}"
                    + "var last=null;"
                    + "function push(){var d=isDark();if(d===last)return;last=d;"
                    + "try{window.AndroidShell.setDark(d);}catch(e){}}"
                    + "new MutationObserver(push).observe(document.documentElement,"
                    + "{attributes:true,attributeFilter:['data-theme','style']});"
                    + "if(mq.addEventListener)mq.addEventListener('change',push);"
                    + "push();"
                    + "})();";

    /** 供页面脚本调用；类与方��都必须是 public，WebView 反射桥才能访问 */
    public final class ShellBridge {
        @JavascriptInterface
        public void setDark(final boolean dark) {
            runOnUiThread(() -> applySystemBars(dark));
        }
    }

    private final class AssetWebViewClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (uri == null || !ASSET_HOST.equals(uri.getHost())) return null;

            String path = uri.getPath();
            if (path == null || path.isEmpty() || "/".equals(path)) path = "/index.html";
            if (path.contains("..")) return notFound();

            String assetPath = "www" + path;
            try {
                InputStream stream = getAssets().open(assetPath);
                String mime = guessMime(assetPath);
                String encoding = isTextMime(mime) ? "utf-8" : null;
                Map<String, String> headers = new HashMap<>();
                // 本地资源随时随 APK 更新，不做强缓存，避免升级后仍读旧文件
                headers.put("Cache-Control", "no-cache");
                return new WebResourceResponse(mime, encoding, 200, "OK", headers, stream);
            } catch (IOException e) {
                return notFound();
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            // 只允许留在本地页面内，禁止跳转到外部地址
            return uri == null || !ASSET_HOST.equals(uri.getHost());
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            view.evaluateJavascript(THEME_BRIDGE_JS, null);
        }

        private WebResourceResponse notFound() {
            return new WebResourceResponse(
                    "text/plain",
                    "utf-8",
                    404,
                    "Not Found",
                    new HashMap<>(),
                    new ByteArrayInputStream(new byte[0]));
        }
    }

    @Override
    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        final boolean systemDark = isSystemNight();

        webView = new WebView(this);
        webView.setBackgroundColor(systemDark ? COLOR_DARK_BG : COLOR_LIGHT_BG);

        rootView = new FrameLayout(this);
        rootView.setBackgroundColor(systemDark ? COLOR_DARK_BG : COLOR_LIGHT_BG);
        rootView.addView(
                webView,
                new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(rootView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        // 缩放由页面内的双指手势逻辑接管，禁用 WebView 自带缩放，避免互相打架
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(false);
        s.setTextZoom(100);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        if (Build.VERSION.SDK_INT >= 33) {
            // 页面自带日/夜间配色，禁止 WebView 再做算法压暗，避免双重变暗
            s.setAlgorithmicDarkeningAllowed(false);
        }

        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        // 关闭系统长按（文字选择 / 图片菜单等），长按手势全部交给页面逻辑
        webView.setLongClickable(false);
        webView.setOnLongClickListener(v -> true);
        webView.setHapticFeedbackEnabled(false);

        webView.setWebViewClient(new AssetWebViewClient());
        webView.setWebChromeClient(new WebChromeClient());
        webView.addJavascriptInterface(new ShellBridge(), "AndroidShell");
        webView.loadUrl(START_URL);

        applySystemBars(systemDark);
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // 深浅色切换由页面主题脚本负责：它会在 prefers-color-scheme 变化（跟随系统）或
        // 用户点开关（data-theme 变化）时通过 ShellBridge 回调 applySystemBars，
        // 这里不要擅自按系统值覆盖，否则手动主题下列状态栏颜色会出错。
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private boolean isSystemNight() {
        int mode = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES;
    }

    @SuppressWarnings("deprecation")
    private void applySystemBars(boolean dark) {
        final int bg = dark ? COLOR_DARK_BG : COLOR_LIGHT_BG;
        Window window = getWindow();
        window.setStatusBarColor(bg);
        window.setNavigationBarColor(bg);

        if (rootView != null) rootView.setBackgroundColor(bg);
        if (webView != null) webView.setBackgroundColor(bg);

        View decor = window.getDecorView();
        int flags = decor.getSystemUiVisibility();
        if (dark) {
            flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        } else {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        decor.setSystemUiVisibility(flags);
    }

    private static String guessMime(String path) {
        String p = path.toLowerCase(Locale.ROOT);
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".gif")) return "image/gif";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        if (p.endsWith(".ttf")) return "font/ttf";
        if (p.endsWith(".txt") || p.endsWith(".md")) return "text/plain";
        return "application/octet-stream";
    }

    private static boolean isTextMime(String mime) {
        return mime.startsWith("text/")
                || "application/javascript".equals(mime)
                || "application/json".equals(mime)
                || "image/svg+xml".equals(mime);
    }
}
