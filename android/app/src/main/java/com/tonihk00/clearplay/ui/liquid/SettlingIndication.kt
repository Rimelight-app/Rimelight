package com.tonihk00.clearplay.ui.liquid

import androidx.compose.foundation.IndicationNodeFactory
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.ui.graphics.drawscope.ContentDrawScope
import androidx.compose.ui.node.DelegatableNode
import androidx.compose.ui.node.DelegatingNode
import androidx.compose.ui.node.DrawModifierNode
import androidx.compose.ui.node.invalidateDraw
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * The theme's ripple, plus a re-record of the pressed element once its platform ripple has
 * finished. The platform ripple's animated draw op stays in the element's recorded display list
 * until something redraws it, and while it is there the render thread treats the whole page as
 * changed on every frame: every glass piece that samples the page re-renders with any animation
 * (the song menu, the tab lens). Drawing is unchanged; only a stale op is dropped.
 */
internal class SettlingIndication(private val ripple: IndicationNodeFactory) : IndicationNodeFactory {
    override fun create(interactionSource: InteractionSource): DelegatableNode =
        SettlingIndicationNode(interactionSource, ripple.create(interactionSource))

    override fun equals(other: Any?) = other is SettlingIndication && other.ripple == ripple
    override fun hashCode() = ripple.hashCode()
}

private class SettlingIndicationNode(
    private val source: InteractionSource,
    ripple: DelegatableNode,
) : DelegatingNode(), DrawModifierNode {
    init {
        delegate(ripple)
    }

    private var settle: Job? = null

    override fun onAttach() {
        coroutineScope.launch {
            source.interactions.collect { interaction ->
                if (interaction is PressInteraction.Release || interaction is PressInteraction.Cancel) {
                    settle?.cancel()
                    settle = coroutineScope.launch {
                        // After the platform ripple's exit (a few hundred ms), then once more late.
                        for (wait in RippleSettleMs) {
                            delay(wait)
                            invalidateDraw()
                        }
                    }
                }
            }
        }
    }

    override fun ContentDrawScope.draw() = drawContent()
}

private val RippleSettleMs = longArrayOf(700L, 800L)
