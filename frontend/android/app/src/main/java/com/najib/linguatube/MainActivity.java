package com.najib.linguatube;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LinguaNativePlugin.class);
        Updates.checkAtStart(this); // before the page is chosen
        super.onCreate(savedInstanceState);
        if (Updates.onTrial(this)) watchTrial();
        getBridge().getWebView().setWebChromeClient(new VideoChromeClient(getBridge()));

        // keep the page clear of the status bar, the navigation bar, the camera hole and the keyboard
        View content = findViewById(android.R.id.content);
        content.setBackgroundColor(Color.WHITE);
        ViewCompat.setOnApplyWindowInsetsListener(content, (v, insets) -> {
            Insets i = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime()
            );
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), content);
        bars.setAppearanceLightStatusBars(true);
        bars.setAppearanceLightNavigationBars(true);

        // Back goes back inside the app first, and leaves it only from the first screen
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView web = getBridge().getWebView();
                if (web.canGoBack()) web.goBack();
                else moveTaskToBack(true);
            }
        });
    }

    /** An update that does not start within this time is dropped, without waiting for a restart. */
    void watchTrial() {
        View content = findViewById(android.R.id.content);
        content.removeCallbacks(giveUp);
        content.postDelayed(giveUp, 45_000);
    }

    private final Runnable giveUp = () -> {
        if (Updates.onTrial(this) && getBridge() != null) Updates.rollBack(getBridge());
    };
}
