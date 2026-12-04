package com.lufa.tailshare

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.os.Bundle
import android.view.Menu
import android.view.MenuItem
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import com.google.android.material.appbar.MaterialToolbar

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        val toolbar = findViewById<MaterialToolbar>(R.id.toolbar)
        setSupportActionBar(toolbar)

        webView = findViewById(R.id.webView)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.webViewClient = object : WebViewClient() {}

        val existing = ServerConfig.get(this)
        if (existing.isNullOrBlank()) {
            promptForServerUrl(firstRun = true)
        } else {
            webView.loadUrl(existing)
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menuInflater.inflate(R.menu.main_menu, menu)
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        return when (item.itemId) {
            R.id.action_reload -> {
                webView.reload()
                true
            }
            R.id.action_change_server -> {
                promptForServerUrl(firstRun = false)
                true
            }
            else -> super.onOptionsItemSelected(item)
        }
    }

    private fun promptForServerUrl(firstRun: Boolean) {
        val container = FrameLayout(this)
        val padding = (16 * resources.displayMetrics.density).toInt()
        container.setPadding(padding, padding, padding, 0)

        val input = EditText(this)
        input.hint = getString(R.string.dialog_server_hint)
        ServerConfig.get(this)?.let { input.setText(it) }
        container.addView(input)

        val dialog = AlertDialog.Builder(this)
            .setTitle(R.string.dialog_server_title)
            .setMessage(R.string.dialog_server_message)
            .setView(container)
            .setPositiveButton(R.string.action_save, null)
            .setCancelable(!firstRun)

        val shown = dialog.show()
        shown.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val normalized = ServerConfig.normalize(input.text.toString())
            if (normalized == null) {
                input.error = getString(R.string.error_invalid_server)
            } else {
                ServerConfig.set(this, normalized)
                webView.loadUrl(normalized)
                shown.dismiss()
            }
        }
        if (!firstRun) {
            dialog.setNegativeButton(R.string.action_cancel, null)
        }
    }
}
