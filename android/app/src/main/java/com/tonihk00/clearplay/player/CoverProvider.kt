package com.tonihk00.clearplay.player

import android.content.ContentProvider
import android.content.ContentValues
import android.content.pm.ApplicationInfo
import android.database.Cursor
import android.graphics.Bitmap
import android.net.Uri
import android.os.Binder
import android.os.ParcelFileDescriptor
import android.os.Process
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import coil3.SingletonImageLoader
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.toBitmap
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.Session
import com.tonihk00.clearplay.ui.components.coverRequest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.io.FileNotFoundException
import java.security.MessageDigest

/**
 * Covers for Android Auto (and the media notification), which only take content:// artwork:
 * [CoverUris] names the cover, this loads it through the app's own cover cache (Coil: works
 * offline, for downloads and for phone music) and hands out a read-only JPEG.
 *
 * Read by: this app, Android Auto, apps connected to the media session with full access
 * ([AutoAccess]; the system's media controls among them) and, in debug builds, the fake-Auto test
 * app. Everyone else is refused. Anything that isn't a cover this app would show is refused too.
 * Files: cacheDir/auto-covers/<sha-256>.jpg (no ids or addresses in the names), at most 30 MB,
 * oldest dropped first.
 */
@OptIn(UnstableApi::class)
class CoverProvider : ContentProvider() {
    override fun onCreate(): Boolean = true

    /** Debug builds: who read covers (logged once per package). */
    private val readers = java.util.Collections.newSetFromMap(java.util.concurrent.ConcurrentHashMap<String, Boolean>())

    override fun getType(uri: Uri): String = context?.let { ActiveArt.find(uri, it.packageName) }?.mime ?: "image/jpeg"

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        if (mode != "r") throw FileNotFoundException("Covers are read-only")
        val ctx = context ?: throw FileNotFoundException("No context")
        val app = ctx.applicationContext as? ClearPlayApp ?: throw FileNotFoundException("Not ready")
        val caller = callingPackage
        val debuggable = ctx.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
        if (!mayRead(caller, Binder.getCallingUid() == Process.myUid(), debuggable) && !trustedForMediaControl(ctx, caller)) {
            if (debuggable) Log.d(AutoAccess.TAG, "cover refused for $caller")
            throw SecurityException("Rimelight covers are for Android Auto and the system's media controls")
        }
        if (debuggable && readers.add(caller.orEmpty())) Log.d(AutoAccess.TAG, "covers read by $caller")
        ActiveArt.find(uri, ctx.packageName)?.let { return ParcelFileDescriptor.open(it.file, ParcelFileDescriptor.MODE_READ_ONLY) }
        val file = runBlocking(Dispatchers.IO) {
            // Right after the process starts, the signed-in account is still being read.
            withTimeoutOrNull(5_000) { app.session.first { it !is Session.Loading } }
            val req = CoverUris.parse(uri, ctx.packageName, app.client?.server?.baseUrl, knownDownloadBases(app))
                ?: throw FileNotFoundException("Not a cover")
            val dir = File(ctx.cacheDir, DIR).apply { mkdirs() }
            val out = File(dir, sha256("${req.bucket}|${req.coverArt}") + ".jpg")
            if (out.exists()) {
                out.setLastModified(System.currentTimeMillis())
            } else {
                val bitmap = withTimeoutOrNull(TIMEOUT_MS) { load(app, req) } ?: throw FileNotFoundException("No cover")
                val tmp = File(dir, out.name + ".tmp")
                tmp.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 90, it) }
                if (!tmp.renameTo(out)) { tmp.delete(); throw FileNotFoundException("Couldn't save the cover") }
                trim(dir, keep = out)
            }
            out
        }
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    private suspend fun load(app: ClearPlayApp, req: CoverUris.Request): Bitmap? {
        val request = coverRequest(app, app.client, req.coverArt, req.bucket)?.newBuilder()?.allowHardware(false)?.build() ?: return null
        val result = SingletonImageLoader.get(app).execute(request) as? SuccessResult ?: return null
        return result.image.toBitmap()
    }

    override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = throw UnsupportedOperationException("Read-only")
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = throw UnsupportedOperationException("Read-only")
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = throw UnsupportedOperationException("Read-only")

    companion object {
        const val DIR = "auto-covers"
        const val MAX_BYTES = 30L * 1024 * 1024
        const val TIMEOUT_MS = 8_000L
        private const val SHELL_UID = 2000 // AID_SHELL (Process.SHELL_UID is hidden)
        private const val ROOT_UID = 0

        /** Who may read: this app, Android Auto, full-access session controllers, the debug test app. */
        fun mayRead(caller: String?, ownUid: Boolean, debuggable: Boolean, connected: Set<String> = AutoAccess.fullAccessPackages()): Boolean =
            ownUid || caller != null && (
                caller == AutoAccess.AUTO_PACKAGE ||
                    caller in connected ||
                    (debuggable && caller == AutoAccess.TEST_APP_PACKAGE)
                )

        /**
         * Android's own test for who may control media sessions (Media3 calls such a controller
         * trusted): the system, holders of MEDIA_CONTENT_CONTROL (System UI's media controls), and
         * enabled notification listeners. System UI talks to the platform session directly, so it
         * never shows up among the connected controllers above.
         */
        fun trustedForMediaControl(ctx: android.content.Context, caller: String?): Boolean {
            val uid = Binder.getCallingUid()
            // adb's shell (and root) hold MEDIA_CONTENT_CONTROL too, but aren't media controls.
            if (uid == SHELL_UID || uid == ROOT_UID) return false
            if (uid == Process.SYSTEM_UID) return true
            if (ctx.checkCallingPermission("android.permission.MEDIA_CONTENT_CONTROL") == android.content.pm.PackageManager.PERMISSION_GRANTED) return true
            caller ?: return false
            val listeners = android.provider.Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners").orEmpty()
            return listeners.split(':').any { android.content.ComponentName.unflattenFromString(it)?.packageName == caller }
        }

        /** Servers that downloads came from (their covers may be served while signed out or offline). */
        fun knownDownloadBases(app: ClearPlayApp): Set<String> {
            val songs = app.downloads.songs.value
            val bases = songs.mapNotNullTo(HashSet()) { it.server }
            // Downloads from before 1.2 carry no server: their covers use the last address (withOfflineCover).
            if (songs.any { it.server == null }) app.lastServerUrl.value?.let(bases::add)
            return bases
        }

        fun sha256(s: String): String = MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }

        /** Keeps the folder under [MAX_BYTES], dropping the least recently used first. */
        fun trim(dir: File, keep: File? = null, max: Long = MAX_BYTES) {
            val files = dir.listFiles { f -> f.isFile && f.name.endsWith(".jpg") }?.sortedBy { it.lastModified() } ?: return
            var total = files.sumOf { it.length() }
            for (f in files) {
                if (total <= max) break
                if (f == keep) continue
                total -= f.length()
                f.delete()
            }
        }
    }
}
