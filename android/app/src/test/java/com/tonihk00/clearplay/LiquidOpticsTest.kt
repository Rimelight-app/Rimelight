package com.tonihk00.clearplay

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.liquid.LiquidTokens.Piece
import com.tonihk00.clearplay.ui.liquid.glassStyle
import org.junit.Assert.assertEquals
import org.junit.Test

class LiquidOpticsTest {
    @Test fun inverseKernelMatchesDesktopAtEachDensity() {
        for (d in listOf(.75f, 1f, 1.5f, 2.75f, 3f, 4f)) {
            for (p in Piece.entries) {
                val r = p.radius(d) * d
                assertEquals(p.sigma * d, .57735f * r + .5f * minOf(1f, r), .00001f)
                glassStyle(p, RoundedCornerShape(24.dp), d)
            }
        }
    }

    @Test fun desktopMaterials() {
        assertEquals(listOf(12, 14, 18, 18, 26, 24), Piece.entries.map { it.bezel })
        assertEquals(listOf(24, 28, 44, 36, 62, 52), Piece.entries.map { it.displacement })
        assertEquals(listOf(0f, 2.4f, 3.5f, 0f, 8f, .6f), Piece.entries.map { it.sigma })
        assertEquals(listOf(.1f, .1f, .11f, .11f, .12f, .12f), Piece.entries.map { it.split })
    }
}
