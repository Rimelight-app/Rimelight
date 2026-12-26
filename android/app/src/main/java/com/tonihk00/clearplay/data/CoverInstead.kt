package com.tonihk00.clearplay.data

import coil3.Extras
import coil3.annotation.ExperimentalCoilApi
import coil3.SingletonImageLoader
import coil3.intercept.Interceptor
import coil3.memory.MemoryCache
import coil3.request.CachePolicy
import coil3.request.ErrorResult
import coil3.request.ImageRequest
import coil3.request.ImageResult
import coil3.request.SuccessResult
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.ui.components.COVER_SIZES
import com.tonihk00.clearplay.ui.components.coverRequest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/** Which cover a request is for: [art] of the server at [base], [px] wide. */
data class CoverId(val base: String, val art: String, val px: Int) {
    companion object { val KEY = Extras.Key<CoverId?>(default = null) }
}

/**
 * A cover that can't be had in the asked size shows in another one that is on the phone (1.8.0: the whole library is
 * there without the server, and an album's page asks for a larger cover than the grid). A song's own cover gives way
 * to its album's. With the server nothing changes, unless it doesn't send the cover.
 */
@OptIn(ExperimentalCoilApi::class)
internal class CoverInstead(private val app: ClearPlayApp) : Interceptor {
    private val loader get() = SingletonImageLoader.get(app)

    override suspend fun intercept(chain: Interceptor.Chain): ImageResult {
        val request = chain.request
        val cover = request.extras[CoverId.KEY] ?: return chain.proceed()
        // A server that is away isn't waited for while there is something to show.
        if (!app.connection.online.value && !here(request)) return instead(chain, cover) ?: chain.proceed()
        val result = chain.proceed()
        if (result !is ErrorResult) return result
        // An error sent as "200 OK" was stored as if it were the picture.
        withContext(Dispatchers.IO) {
            val cache = loader.diskCache ?: return@withContext
            val key = request.diskCacheKey ?: return@withContext
            if (cache.openSnapshot(key)?.use { isPicture(it.data.toFile()) } == false) cache.remove(key)
        }
        return instead(chain, cover) ?: result
    }

    private suspend fun instead(chain: Interceptor.Chain, cover: CoverId): ImageResult? {
        for (art in sequenceOf(cover.art) + albumsOf(cover)) for (px in COVER_SIZES.sortedBy { if (it >= cover.px) it else 10_000 - it }) {
            val other = coverRequest(app, app.client, "srv:${cover.base}|$art", px) ?: continue
            if (!here(other)) continue
            val asked = chain.request.newBuilder().data(other.data).memoryCacheKey(other.memoryCacheKey).diskCacheKey(other.diskCacheKey)
                .networkCachePolicy(CachePolicy.DISABLED).build()
            (chain.withRequest(asked).proceed() as? SuccessResult)?.let { return it }
        }
        return null
    }

    /** The cover of the album a song is on; the server names a song's cover after the song ("mf-<id>_<time>"). */
    private suspend fun albumsOf(cover: CoverId): Set<String> {
        if (!cover.art.startsWith("mf-")) return emptySet()
        val library = app.appLibrary?.takeIf { it.client.server.baseUrl == cover.base } ?: return emptySet()
        return library.coversOf(listOf(cover.art.removePrefix("mf-").substringBefore('_'))).orEmpty() - cover.art
    }

    /** It can be had without the server. */
    private suspend fun here(r: ImageRequest): Boolean {
        if (r.data is File) return true
        if (r.memoryCachePolicy.readEnabled && r.memoryCacheKey?.let { loader.memoryCache?.get(MemoryCache.Key(it)) } != null) return true
        val key = r.diskCacheKey ?: return false
        return withContext(Dispatchers.IO) { loader.diskCache?.openSnapshot(key)?.use { true } == true }
    }
}
