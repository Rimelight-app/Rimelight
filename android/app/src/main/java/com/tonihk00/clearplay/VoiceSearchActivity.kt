package com.tonihk00.clearplay

import android.os.Bundle
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.ComponentActivity
import com.tonihk00.clearplay.player.VoiceSearch
import kotlinx.coroutines.launch

/**
 * MEDIA_PLAY_FROM_SEARCH ("Play … on Rimelight" from the assistant): no screen of its own. The
 * request goes to the player service ([VoiceSearch]), which resolves it as it resolves a car's
 * voice request; the activity stays (invisible, not touchable) only until playback has started,
 * so the service may come to the foreground, then closes.
 */
class VoiceSearchActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE)
        val request = if (savedInstanceState == null) VoiceSearch.request(intent) else null
        if (request == null) {
            finish()
            return
        }
        val app = ClearPlayApp.instance
        app.appScope.launch {
            try {
                VoiceSearch.play(app, request)?.let { Toast.makeText(app, it, Toast.LENGTH_SHORT).show() }
            } finally {
                finish()
            }
        }
    }
}
