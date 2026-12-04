package com.lufa.tailshare

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import java.io.File
import java.util.concurrent.TimeUnit

/** Invisible activity: receives Android's share sheet and forwards the content straight
 *  to the tailshare server's /share-target endpoint (the same one the web app's PWA
 *  share_target posts to), then finishes without showing any UI of its own. */
class ShareReceiverActivity : ComponentActivity() {

    private val client = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .writeTimeout(5, TimeUnit.MINUTES)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val serverUrl = ServerConfig.get(this)
        if (serverUrl.isNullOrBlank()) {
            Toast.makeText(this, R.string.error_no_server, Toast.LENGTH_LONG).show()
            finish()
            return
        }

        val streams: List<Uri> = when (intent.action) {
            Intent.ACTION_SEND -> {
                @Suppress("DEPRECATION")
                (intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri)?.let { listOf(it) } ?: emptyList()
            }
            Intent.ACTION_SEND_MULTIPLE -> {
                @Suppress("DEPRECATION")
                intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM) ?: emptyList()
            }
            else -> emptyList()
        }
        val text = intent.getStringExtra(Intent.EXTRA_TEXT)
        val title = intent.getStringExtra(Intent.EXTRA_SUBJECT)

        Toast.makeText(this, R.string.share_sending, Toast.LENGTH_SHORT).show()

        lifecycleScope.launch {
            val error = withContext(Dispatchers.IO) {
                try {
                    send(serverUrl, streams, text, title)
                    null
                } catch (e: Exception) {
                    e.message ?: e.toString()
                }
            }
            if (error == null) {
                Toast.makeText(this@ShareReceiverActivity, R.string.share_success, Toast.LENGTH_SHORT).show()
            } else {
                Toast.makeText(
                    this@ShareReceiverActivity,
                    getString(R.string.share_failure, error),
                    Toast.LENGTH_LONG
                ).show()
            }
            finish()
        }
    }

    private fun send(serverUrl: String, streams: List<Uri>, text: String?, title: String?) {
        val bodyBuilder = MultipartBody.Builder().setType(MultipartBody.FORM)

        val tempFiles = mutableListOf<File>()
        for (uri in streams) {
            val (name, mime) = queryNameAndType(uri)
            val tempFile = File.createTempFile("share", null, cacheDir)
            tempFiles += tempFile
            contentResolver.openInputStream(uri)?.use { input ->
                tempFile.outputStream().use { output -> input.copyTo(output) }
            }
            val mediaType = (mime ?: "application/octet-stream").toMediaTypeOrNull()
            bodyBuilder.addFormDataPart("files", name, tempFile.asRequestBody(mediaType))
        }

        if (streams.isEmpty() && !text.isNullOrBlank()) {
            bodyBuilder.addFormDataPart("text", text)
            if (!title.isNullOrBlank()) bodyBuilder.addFormDataPart("title", title)
        }

        val request = Request.Builder()
            .url("$serverUrl/share-target")
            .post(bodyBuilder.build())
            .build()

        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) {
                throw java.io.IOException("HTTP ${response.code}")
            }
        }

        tempFiles.forEach { it.delete() }
    }

    private fun queryNameAndType(uri: Uri): Pair<String, String?> {
        var name = "shared-file"
        contentResolver.query(uri, null, null, null, null)?.use { cursor ->
            val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (idx >= 0 && cursor.moveToFirst()) {
                cursor.getString(idx)?.let { name = it }
            }
        }
        return name to contentResolver.getType(uri)
    }
}
