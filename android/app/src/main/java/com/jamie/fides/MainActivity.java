package com.jamie.fides;

import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(FidesPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        // Follow the phone's large text setting in the WebView.
        if (getBridge() != null) {
            WebView webView = getBridge().getWebView();
            if (webView != null) {
                WebSettings settings = webView.getSettings();
                float fontScale = getResources().getConfiguration().fontScale;
                settings.setTextZoom(Math.round(fontScale * 100));
            }
        }
    }
}
