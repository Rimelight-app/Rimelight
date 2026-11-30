package androidx.media3.session

import android.os.Parcel
import androidx.media3.common.MediaItem

/**
 * Rimelight (PlaybackService's AutoBrowser): how many leading [MediaItem]s Media3 1.11 sends a
 * legacy browser such as Android Auto in one list. MediaLibraryServiceLegacyStub converts each item
 * (LegacyConversions.convertToBrowserItem) and keeps those that fit 256 KB of parcel
 * (MediaUtils.truncateListBySize), dropping the rest without a word. Both are package-private,
 * hence this file's package; the same code runs here, on the same Android version, so the count is
 * exact (an estimate calibrated on Android 17 was 9–19 % off on API 26 and for some rows).
 */
object RimelightLegacyLists {
    /** Media3's limit: a list's items, parcelled one after another, stay below it. */
    const val LIMIT: Int = MediaUtils.TRANSACTION_SIZE_LIMIT_IN_BYTES

    /** What [item] adds to that parcel (sizes add up: [fittingCount] keeps items while their sum < [LIMIT]). */
    fun parcelSize(item: MediaItem): Int {
        val parcel = Parcel.obtain()
        try {
            parcel.writeParcelable(LegacyConversions.convertToBrowserItem(item, null), 0)
            return parcel.dataSize()
        } finally {
            parcel.recycle()
        }
    }

    fun fittingCount(items: List<MediaItem>): Int {
        val parcel = Parcel.obtain()
        try {
            for ((i, item) in items.withIndex()) {
                parcel.writeParcelable(LegacyConversions.convertToBrowserItem(item, null), 0)
                if (parcel.dataSize() >= MediaUtils.TRANSACTION_SIZE_LIMIT_IN_BYTES) return i
            }
            return items.size
        } finally {
            parcel.recycle()
        }
    }
}
