package com.tonihk00.clearplay

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.liquid.LiquidTokens.Piece
import com.tonihk00.clearplay.ui.liquid.glassStyle
import org.junit.Assert.assertEquals
import org.junit.Test
import com.tonihk00.clearplay.ui.liquid.dim
import com.tonihk00.clearplay.ui.liquid.overlay
import com.tonihk00.clearplay.ui.liquid.playerFill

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
        assertEquals(listOf(12, 14, 18, 18, 26, 24, 14, 18, 18), Piece.entries.map { it.bezel })
        assertEquals(listOf(24, 28, 44, 36, 62, 52, 28, 36, 36), Piece.entries.map { it.displacement })
        assertEquals(listOf(0f, 2.4f, 3.5f, 0f, 8f, .6f, 2.4f, 0f, 0f), Piece.entries.map { it.sigma })
        assertEquals(listOf(.1f, .1f, .11f, .11f, .12f, .12f, .10f, .11f, .11f), Piece.entries.map { it.split })
    }

    @Test fun opticsAreIndependentOfTintAndBrightness() {
        assertEquals(listOf(Piece.TipClear, Piece.BarClear, Piece.ThickClear, Piece.MiniPlayerClear,
            Piece.HandoffClear), Piece.entries.filter { it.clear })
        assertEquals(listOf(Piece.TipClear, Piece.ThinRegular, Piece.LibraryThin), Piece.entries.filter { it.thin })
        for (full in listOf(true, false)) {
            for ((piece, alpha) in listOf(Piece.LibraryThin to .08f, Piece.MiniPlayerClear to .08f,
                Piece.HandoffClear to 0f)) {
                assertEquals(0f, piece.dim(full), 0f)
                assertEquals(alpha, piece.overlay(full, minFill = playerFill).alpha, .002f)
            }
            assertEquals(.38f, Piece.BarClear.dim(full), .001f)
            assertEquals(maxOf(playerFill, if (full) .30f else .32f),
                Piece.BarClear.overlay(full, minFill = playerFill).alpha, .002f)
            assertEquals(if (full) .32f else .56f, Piece.ThinRegular.overlay(full).alpha, .002f)
        }
    }
}
