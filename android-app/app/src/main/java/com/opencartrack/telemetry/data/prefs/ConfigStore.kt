package com.opencartrack.telemetry.data.prefs

import android.content.Context
import android.content.SharedPreferences
import com.google.gson.Gson
import android.net.Uri
import com.google.gson.annotations.SerializedName
import com.opencartrack.telemetry.BuildConfig
import java.util.UUID

data class QrProvisioningPayload(
    @SerializedName("api_url") val apiUrl: String? = null,
    @SerializedName("api_secret") val apiSecret: String? = null,
    @SerializedName("car_bt_mac") val carBtMac: String? = null,
    @SerializedName("dialer_code") val dialerCode: String? = null
)

class ConfigStore(context: Context) {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val gson = Gson()

    /**
     * Resolution order: values stored by a QR scan (SharedPreferences), then values
     * baked in at build time from local.properties (BuildConfig), then empty.
     */
    var apiUrl: String
        get() = prefs.getString(KEY_API_URL, null)?.takeIf { it.isNotBlank() }
            ?: BuildConfig.OPEN_CAR_API_URL.trimEnd('/')
        set(value) = prefs.edit().putString(KEY_API_URL, value.trim().trimEnd('/')).apply()

    var apiSecret: String
        get() = prefs.getString(KEY_API_SECRET, null)?.takeIf { it.isNotBlank() }
            ?: BuildConfig.OPEN_CAR_API_SECRET
        set(value) = prefs.edit().putString(KEY_API_SECRET, value.trim()).apply()

    var carBtMac: String
        get() = prefs.getString(KEY_CAR_BT_MAC, "") ?: ""
        set(value) = prefs.edit().putString(KEY_CAR_BT_MAC, value.trim().uppercase()).apply()

    var carBtName: String
        get() = prefs.getString(KEY_CAR_BT_NAME, "") ?: ""
        set(value) = prefs.edit().putString(KEY_CAR_BT_NAME, value.trim()).apply()

    var dialerCode: String
        get() = prefs.getString(KEY_DIALER_CODE, DEFAULT_DIALER_CODE) ?: DEFAULT_DIALER_CODE
        set(value) = prefs.edit().putString(KEY_DIALER_CODE, value.trim().ifEmpty { DEFAULT_DIALER_CODE }).apply()

    var sosWebhookUrl: String
        get() = prefs.getString(KEY_SOS_WEBHOOK_URL, "") ?: ""
        set(value) = prefs.edit().putString(KEY_SOS_WEBHOOK_URL, value.trim()).apply()

    var isArmed: Boolean
        get() = prefs.getBoolean(KEY_IS_ARMED, false)
        set(value) = prefs.edit().putBoolean(KEY_IS_ARMED, value).apply()

    var lastParkLat: Double?
        get() = if (prefs.contains(KEY_LAST_PARK_LAT)) {
            java.lang.Double.longBitsToDouble(prefs.getLong(KEY_LAST_PARK_LAT, 0L))
        } else null
        set(value) {
            if (value == null) prefs.edit().remove(KEY_LAST_PARK_LAT).apply()
            else prefs.edit().putLong(KEY_LAST_PARK_LAT, java.lang.Double.doubleToRawLongBits(value)).apply()
        }

    var lastParkLng: Double?
        get() = if (prefs.contains(KEY_LAST_PARK_LNG)) {
            java.lang.Double.longBitsToDouble(prefs.getLong(KEY_LAST_PARK_LNG, 0L))
        } else null
        set(value) {
            if (value == null) prefs.edit().remove(KEY_LAST_PARK_LNG).apply()
            else prefs.edit().putLong(KEY_LAST_PARK_LNG, java.lang.Double.doubleToRawLongBits(value)).apply()
        }

    fun getOrCreateDeviceId(): String {
        val existing = prefs.getString(KEY_DEVICE_ID, null)
        if (!existing.isNullOrBlank()) return existing
        val generated = "dzire-${UUID.randomUUID().toString().take(8)}"
        prefs.edit().putString(KEY_DEVICE_ID, generated).apply()
        return generated
    }

    fun isConfigured(): Boolean = apiUrl.isNotBlank() && apiSecret.isNotBlank()

    /** True once settings were filled from a QR scan or an install link (shown on the setup screen). */
    var autoConfigured: Boolean
        get() = prefs.getBoolean(KEY_AUTO_CONFIGURED, false)
        set(value) = prefs.edit().putBoolean(KEY_AUTO_CONFIGURED, value).apply()

    fun applyQrJson(rawJson: String): Result<QrProvisioningPayload> {
        return runCatching {
            val payload = gson.fromJson(rawJson.trim(), QrProvisioningPayload::class.java)
                ?: throw IllegalArgumentException("Empty provisioning payload")
            if (!payload.apiUrl.isNullOrBlank()) apiUrl = payload.apiUrl
            if (!payload.apiSecret.isNullOrBlank()) apiSecret = payload.apiSecret
            if (!payload.carBtMac.isNullOrBlank()) carBtMac = payload.carBtMac
            if (!payload.dialerCode.isNullOrBlank()) dialerCode = payload.dialerCode
            payload
        }
    }

    /**
     * Accepts either the provisioning JSON or the install link produced by the dashboard
     * (https://<domain>/install?config=<base64url JSON>). Applies it and marks the config as auto-configured.
     */
    fun applyProvisionInput(raw: String): Result<QrProvisioningPayload> {
        return runCatching {
            val json = extractProvisionJson(raw.trim())
            applyQrJson(json).getOrThrow()
        }.onSuccess {
            autoConfigured = true
        }
    }


    companion object {
        /** Returns the provisioning JSON from either raw JSON or an install link's config parameter. */
        internal fun extractProvisionJson(raw: String): String {
            if (raw.startsWith("{")) return raw
            val encoded = Uri.parse(raw).getQueryParameter("config")
                ?: throw IllegalArgumentException("Link has no config parameter")
            return String(java.util.Base64.getUrlDecoder().decode(encoded), Charsets.UTF_8)
        }

        private const val PREFS_NAME = "opencartrack_config"
        private const val KEY_API_URL = "api_url"
        private const val KEY_API_SECRET = "api_secret"
        private const val KEY_CAR_BT_MAC = "car_bt_mac"
        private const val KEY_CAR_BT_NAME = "car_bt_name"
        private const val KEY_DIALER_CODE = "dialer_code"
        private const val KEY_SOS_WEBHOOK_URL = "sos_webhook_url"
        private const val KEY_IS_ARMED = "is_armed"
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_LAST_PARK_LAT = "last_park_lat"
        private const val KEY_LAST_PARK_LNG = "last_park_lng"
        private const val KEY_AUTO_CONFIGURED = "auto_configured"
        const val DEFAULT_DIALER_CODE = "*#*#39473#*#*"
    }
}
