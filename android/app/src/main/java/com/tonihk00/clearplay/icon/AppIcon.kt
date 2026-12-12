package com.tonihk00.clearplay.icon

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager

/**
 * The app icon (1.6.6 §8): each preset is an <activity-alias> of MainActivity with the LAUNCHER
 * filter and its own icon (tools/icons/gen.py); exactly one is enabled. MainActivity itself has no
 * LAUNCHER filter, and every intent of the app (widget, notification, shortcuts) still targets
 * MainActivity, which is always enabled.
 *
 * Switching enables the new alias first, then disables the others, both with DONT_KILL_APP, so the
 * launcher never sees zero entries and playback goes on. Then the dynamic shortcuts are published
 * again for the new alias ([onChanged]). The enabled alias is the truth (read back at start); the
 * app's settings keep a copy only to show it before PackageManager is asked.
 */
class AppIcon(
    private val packageName: String,
    private val components: Components,
) {
    /** PackageManager's component switches (tests: a fake that records the order). */
    interface Components {
        fun state(component: ComponentName): Int
        fun set(component: ComponentName, state: Int)
    }

    class Platform(private val pm: PackageManager) : Components {
        override fun state(component: ComponentName) = pm.getComponentEnabledSetting(component)
        override fun set(component: ComponentName, state: Int) = pm.setComponentEnabledSetting(component, state, PackageManager.DONT_KILL_APP)
    }

    constructor(context: Context) : this(context.packageName, Platform(context.packageManager))

    fun component(p: IconPreset) = ComponentName(packageName, "$CLASS_PREFIX${p.alias}")

    private fun enabled(p: IconPreset): Boolean = when (components.state(component(p))) {
        PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
        // As the manifest says: only "original" is enabled there.
        PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> p.id == IconPresets.DEFAULT
        else -> false
    }

    /** The preset whose alias is enabled (the first one if, against the rules, several are). */
    fun current(): IconPreset = IconPresets.ALL.firstOrNull(::enabled) ?: IconPresets.byId(IconPresets.DEFAULT)

    /** Switches to [to]: enable it, then disable every other enabled alias. Returns the new one. */
    fun switchTo(to: IconPreset): IconPreset {
        components.set(component(to), PackageManager.COMPONENT_ENABLED_STATE_ENABLED)
        for (p in IconPresets.ALL) {
            if (p.id != to.id && enabled(p)) components.set(component(p), PackageManager.COMPONENT_ENABLED_STATE_DISABLED)
        }
        return to
    }

    companion object {
        /** The aliases' class names: android:name=".icon.<Alias>" in the manifest (the namespace's package). */
        const val CLASS_PREFIX = "com.tonihk00.clearplay.icon."
    }
}
