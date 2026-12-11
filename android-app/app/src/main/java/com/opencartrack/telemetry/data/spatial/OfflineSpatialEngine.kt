package com.opencartrack.telemetry.data.spatial

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.util.Log
import com.opencartrack.telemetry.domain.GeoMath
import com.opencartrack.telemetry.domain.TollPlaza
import java.io.File
import java.io.FileNotFoundException
import java.io.FileOutputStream

data class VillageMatch(
    val id: Long,
    val name: String,
    val block: String?,
    val district: String?,
    val state: String?,
    val distanceMeters: Double
) {
    fun displayLabel(): String {
        val d = district?.takeIf { it.isNotBlank() }
        return if (d != null && !d.equals(name, ignoreCase = true)) "$name, $d" else name
    }
}

class OfflineSpatialEngine(private val context: Context) {
    private val lock = Any()

    @Volatile
    private var villagesDb: SQLiteDatabase? = null

    @Volatile
    private var tollsDb: SQLiteDatabase? = null

    fun findNearestVillage(lat: Double, lng: Double): VillageMatch? {
        val db = getOrOpenDatabase(VILLAGES_ASSET, isVillages = true) ?: return null
        val radiiMeters = doubleArrayOf(25_000.0, 75_000.0)
        for (radius in radiiMeters) {
            val match = queryNearestVillageInRadius(db, lat, lng, radius)
            if (match != null) return match
        }
        return null
    }

    private fun queryNearestVillageInRadius(
        db: SQLiteDatabase,
        lat: Double,
        lng: Double,
        radiusMeters: Double
    ): VillageMatch? {
        val box = GeoMath.boundingBox(lat, lng, radiusMeters)
        val sql = """
            SELECT id, name, block, district, state, lat, lng
            FROM villages
            WHERE lat BETWEEN ? AND ?
              AND lng BETWEEN ? AND ?
        """.trimIndent()

        var best: VillageMatch? = null
        var bestDist = Double.MAX_VALUE

        try {
            db.rawQuery(
                sql,
                arrayOf(
                    box[0].toString(),
                    box[1].toString(),
                    box[2].toString(),
                    box[3].toString()
                )
            ).use { cursor ->
                val idIdx = cursor.getColumnIndex("id")
                val nameIdx = cursor.getColumnIndex("name")
                val blockIdx = cursor.getColumnIndex("block")
                val districtIdx = cursor.getColumnIndex("district")
                val stateIdx = cursor.getColumnIndex("state")
                val latIdx = cursor.getColumnIndex("lat")
                val lngIdx = cursor.getColumnIndex("lng")

                while (cursor.moveToNext()) {
                    val vLat = cursor.getDouble(latIdx)
                    val vLng = cursor.getDouble(lngIdx)
                    val dist = GeoMath.haversineMeters(lat, lng, vLat, vLng)
                    if (dist < bestDist) {
                        bestDist = dist
                        best = VillageMatch(
                            id = if (idIdx >= 0) cursor.getLong(idIdx) else 0L,
                            name = cursor.getString(nameIdx) ?: "Unknown",
                            block = if (blockIdx >= 0 && !cursor.isNull(blockIdx)) cursor.getString(blockIdx) else null,
                            district = if (districtIdx >= 0 && !cursor.isNull(districtIdx)) cursor.getString(districtIdx) else null,
                            state = if (stateIdx >= 0 && !cursor.isNull(stateIdx)) cursor.getString(stateIdx) else null,
                            distanceMeters = dist
                        )
                    }
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Village lookup failed: ${e.message}")
        }
        return best
    }

    fun findMatchingToll(lat: Double, lng: Double): TollPlaza? {
        val db = getOrOpenDatabase(TOLLS_ASSET, isVillages = false) ?: return null
        val box = GeoMath.boundingBox(lat, lng, 2_000.0)
        val sql = """
            SELECT plaza_id, name, highway, state, lat, lng, radius_m, single_fee, return_fee
            FROM tolls
            WHERE lat BETWEEN ? AND ?
              AND lng BETWEEN ? AND ?
        """.trimIndent()

        var bestPlaza: TollPlaza? = null
        var bestDist = Double.MAX_VALUE

        try {
            db.rawQuery(
                sql,
                arrayOf(
                    box[0].toString(),
                    box[1].toString(),
                    box[2].toString(),
                    box[3].toString()
                )
            ).use { cursor ->
                val idIdx = cursor.getColumnIndex("plaza_id")
                val nameIdx = cursor.getColumnIndex("name")
                val highwayIdx = cursor.getColumnIndex("highway")
                val stateIdx = cursor.getColumnIndex("state")
                val latIdx = cursor.getColumnIndex("lat")
                val lngIdx = cursor.getColumnIndex("lng")
                val radiusIdx = cursor.getColumnIndex("radius_m")
                val singleIdx = cursor.getColumnIndex("single_fee")
                val returnIdx = cursor.getColumnIndex("return_fee")

                while (cursor.moveToNext()) {
                    val tLat = cursor.getDouble(latIdx)
                    val tLng = cursor.getDouble(lngIdx)
                    val radiusM = if (radiusIdx >= 0 && !cursor.isNull(radiusIdx)) cursor.getInt(radiusIdx) else 150
                    val dist = GeoMath.haversineMeters(lat, lng, tLat, tLng)
                    if (dist <= radiusM && dist < bestDist) {
                        bestDist = dist
                        bestPlaza = TollPlaza(
                            plazaId = cursor.getString(idIdx),
                            name = cursor.getString(nameIdx),
                            highway = if (highwayIdx >= 0 && !cursor.isNull(highwayIdx)) cursor.getString(highwayIdx) else null,
                            state = if (stateIdx >= 0 && !cursor.isNull(stateIdx)) cursor.getString(stateIdx) else null,
                            lat = tLat,
                            lng = tLng,
                            radiusMeters = radiusM,
                            singleFee = cursor.getDouble(singleIdx),
                            returnFee = cursor.getDouble(returnIdx)
                        )
                    }
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Toll lookup failed: ${e.message}")
        }
        return bestPlaza
    }

    private fun getOrOpenDatabase(assetName: String, isVillages: Boolean): SQLiteDatabase? {
        val cached = if (isVillages) villagesDb else tollsDb
        if (cached != null && cached.isOpen) return cached

        synchronized(lock) {
            val rechecked = if (isVillages) villagesDb else tollsDb
            if (rechecked != null && rechecked.isOpen) return rechecked

            val dbFile = ensureAssetCopied(assetName) ?: return null
            return try {
                val opened = SQLiteDatabase.openDatabase(
                    dbFile.absolutePath,
                    null,
                    SQLiteDatabase.OPEN_READONLY
                )
                if (isVillages) villagesDb = opened else tollsDb = opened
                opened
            } catch (e: Exception) {
                Log.w(TAG, "Unable to open $assetName: ${e.message}")
                null
            }
        }
    }

    private fun ensureAssetCopied(assetName: String): File? {
        val outDir = File(context.filesDir, "spatial_dbs").apply { mkdirs() }
        val target = File(outDir, assetName)
        if (target.exists() && target.length() > 0L) {
            return target
        }

        val temp = File(outDir, "$assetName.tmp")
        return try {
            context.assets.open(assetName).use { input ->
                FileOutputStream(temp).use { output ->
                    input.copyTo(output, bufferSize = 32 * 1024)
                }
            }
            if (target.exists()) target.delete()
            if (temp.renameTo(target)) target else null
        } catch (e: FileNotFoundException) {
            Log.w(TAG, "Offline asset $assetName not found in assets; spatial lookup disabled.")
            temp.delete()
            null
        } catch (e: Exception) {
            Log.w(TAG, "Failed to copy asset $assetName: ${e.message}")
            temp.delete()
            null
        }
    }

    fun close() {
        synchronized(lock) {
            runCatching { villagesDb?.close() }
            runCatching { tollsDb?.close() }
            villagesDb = null
            tollsDb = null
        }
    }

    companion object {
        private const val TAG = "OfflineSpatialEngine"
        const val VILLAGES_ASSET = "india_villages.db"
        const val TOLLS_ASSET = "tolls.db"
    }
}
