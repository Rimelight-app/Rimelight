package com.tonihk00.clearplay

import android.os.Looper
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.compose
import com.tonihk00.clearplay.widget.RimelightWidget
import com.tonihk00.clearplay.widget.WidgetModel
import com.tonihk00.clearplay.widget.WidgetRepo
import com.tonihk00.clearplay.widget.WidgetView
import kotlinx.coroutines.launch
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.util.Collections

/**
 * 1.6.6 soak on rl-normal (action 448): a pause reached all six widgets as Glance updates, but three
 * sessions were closing (Glance's idle timeout: "Closing session appWidget-1105 … events=[]" 50 ms later)
 * and drew nothing; their widgets showed Pause for 10 s, until the next redraw. A widget whose session
 * didn't draw the newest model is now updated once more (a new session, after the old one closed).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V166WidgetSessionTest {
    private val app get() = RuntimeEnvironment.getApplication() as ClearPlayApp
    private val again = Collections.synchronizedList(mutableListOf<Int>())

    @Before fun setUp() {
        WidgetRepo.resetForTests()
        WidgetRepo.placedIds = { listOf(1, 2, 3) }
        WidgetRepo.redrawOne = { _, id -> again += id }
    }

    @After fun tearDown() = WidgetRepo.resetForTests()

    private fun settle(ms: Long, until: () -> Boolean) {
        val end = System.currentTimeMillis() + ms
        while (!until() && System.currentTimeMillis() < end) { shadowOf(Looper.getMainLooper()).idle(); Thread.sleep(10) }
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Test fun aWidgetWhoseSessionMissedTheDrawIsUpdatedAgain() {
        // Widgets 1 and 2 draw it; widget 3's session was closing: its update was lost.
        WidgetRepo.pusher = { _, m -> WidgetRepo.composed(1, m); WidgetRepo.composed(2, m) }
        WidgetRepo.request(app, why = "test")
        settle(6_000) { again.isNotEmpty() }
        settle(1_000) { false }
        assertEquals(listOf(3), again.toList())
    }

    @Test fun noSecondUpdateWhenEverySessionDrewIt() {
        WidgetRepo.pusher = { _, m -> for (id in 1..3) WidgetRepo.composed(id, m) }
        WidgetRepo.request(app, why = "test")
        settle(4_000) { false }
        assertEquals(emptyList<Int>(), again.toList())
    }

    @Test fun aSessionRecordsWhatItComposed() {
        WidgetRepo.setForTests(WidgetModel(WidgetView.NothingYet, seq = 42))
        val job = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Default.limitedParallelism(1))
            .launch { RimelightWidget().compose(app, size = DpSize(320.dp, 180.dp)) }
        val end = System.currentTimeMillis() + 60_000
        while (!job.isCompleted && System.currentTimeMillis() < end) { shadowOf(Looper.getMainLooper()).idle(); Thread.sleep(5) }
        if (!job.isCompleted) job.cancel()
        assertTrue("composed: ${WidgetRepo.shownForTests()}", WidgetRepo.shownForTests().values.contains(42L))
    }
}
