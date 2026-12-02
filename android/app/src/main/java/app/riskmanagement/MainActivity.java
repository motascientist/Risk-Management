package app.riskmanagement;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Android shell for Risk Management: a WebView on the published web app, and nothing else.
 *
 * The app and its data live at one public address and the data changes every trading session, so the APK
 * carries neither: screens and numbers always come from the same build, and an improvement to the app reaches
 * the phone without a new APK. The portfolio stays in this WebView's own storage, on the device.
 *
 * What the shell adds to a plain WebView:
 *  - only the app's address opens inside it; any other link goes to the browser;
 *  - a screen for when there is no connection, with a retry button;
 *  - the phone's back button goes back a screen before leaving the app.
 * No JavaScript bridge is exposed: the page has no access to the device beyond its own storage.
 */
public class MainActivity extends Activity {
    private static final String HOST = "motascientist.github.io";
    private static final String PATH = "/Risk-Management/";
    private static final String HOME = "https://" + HOST + PATH;
    private static final String OFFLINE = "file:///android_asset/offline.html";

    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.background)); // no white flash before the page paints
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);    // localStorage: the portfolio and the theme
        s.setAllowFileAccess(false);     // the bundled offline page is an asset and still loads
        s.setAllowContentAccess(false);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (isApp(u)) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (ActivityNotFoundException e) {
                    // nothing on the phone opens that link: stay on the current screen
                }
                return true;
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError error) {
                if (req.isForMainFrame() && isApp(req.getUrl())) v.loadUrl(OFFLINE);
            }
        });

        web.loadUrl(HOME);
    }

    /** True for the app's own address, the only one that opens inside the shell. */
    private static boolean isApp(Uri u) {
        String path = u.getPath();
        return "https".equals(u.getScheme()) && HOST.equals(u.getHost()) && path != null && path.startsWith(PATH);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}
