package com.lufa.tailshare

import android.content.Context

/** Reads/writes the user-configured tailshare server address (e.g. http://100.x.y.z:5390). */
object ServerConfig {
    private const val PREFS = "tailshare_prefs"
    private const val KEY_SERVER_URL = "server_url"

    fun get(context: Context): String? =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_SERVER_URL, null)

    fun set(context: Context, url: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SERVER_URL, url)
            .apply()
    }

    fun normalize(input: String): String? {
        val trimmed = input.trim().trimEnd('/')
        if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) return null
        return try {
            java.net.URL(trimmed)
            trimmed
        } catch (_: Exception) {
            null
        }
    }
}
