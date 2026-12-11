package com.opencartrack.telemetry.data.db

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import com.opencartrack.telemetry.data.db.dao.LocationPointDao
import com.opencartrack.telemetry.data.db.dao.TollCrossingDao
import com.opencartrack.telemetry.data.db.dao.TripDao
import com.opencartrack.telemetry.data.db.entity.LocationPointEntity
import com.opencartrack.telemetry.data.db.entity.TollCrossingEntity
import com.opencartrack.telemetry.data.db.entity.TripEntity

@Database(
    entities = [
        TripEntity::class,
        LocationPointEntity::class,
        TollCrossingEntity::class
    ],
    version = 1,
    exportSchema = true
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun tripDao(): TripDao
    abstract fun locationPointDao(): LocationPointDao
    abstract fun tollCrossingDao(): TollCrossingDao

    companion object {
        @Volatile
        private var instance: AppDatabase? = null

        fun getInstance(context: Context): AppDatabase {
            return instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    AppDatabase::class.java,
                    "opencartrack_vault.db"
                )
                    .fallbackToDestructiveMigration()
                    .build()
                    .also { instance = it }
            }
        }
    }
}
