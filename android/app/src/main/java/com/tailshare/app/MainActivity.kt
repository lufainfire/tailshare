package com.tailshare.app

import android.Manifest
import android.app.Activity
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.google.android.material.appbar.MaterialToolbar
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var errorView: View
    private lateinit var errorMessage: TextView

    // WebView doesn't show any file picker for <input type="file"> on its own —
    // without wiring this up, "Choose files"/"Choose folder" silently do nothing.
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = fileChooserCallback
            fileChooserCallback = null
            val results = if (result.resultCode == Activity.RESULT_OK) {
                WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
            } else {
                null
            }
            callback?.onReceiveValue(results)
        }

    private val requestCameraPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) {
                launchQrScanner()
            } else {
                Toast.makeText(this, R.string.camera_permission_denied, Toast.LENGTH_LONG).show()
            }
        }

    private val qrScanLauncher = registerForActivityResult(ScanContract()) { result ->
        val contents = result.contents
        if (contents == null) {
            Toast.makeText(this, R.string.scan_cancelled, Toast.LENGTH_SHORT).show()
            return@registerForActivityResult
        }
        val normalized = ServerConfig.normalize(contents)
        if (normalized == null) {
            Toast.makeText(this, R.string.scan_invalid, Toast.LENGTH_LONG).show()
            return@registerForActivityResult
        }
        ServerConfig.set(this, normalized)
        hideError()
        webView.loadUrl(normalized)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        val toolbar = findViewById<MaterialToolbar>(R.id.toolbar)
        setSupportActionBar(toolbar)

        webView = findViewById(R.id.webView)
        errorView = findViewById(R.id.errorView)
        errorMessage = findViewById(R.id.errorMessage)
        findViewById<Button>(R.id.errorRetryBtn).setOnClickListener {
            hideError()
            webView.reload()
        }
        findViewById<Button>(R.id.errorChangeServerBtn).setOnClickListener {
            promptForServerUrl(firstRun = false)
        }

        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
                hideError()
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                super.onReceivedError(view, request, error)
                if (request.isForMainFrame) {
                    showError(ServerConfig.get(this@MainActivity).orEmpty())
                }
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                // Replace any pending callback rather than leaking it, in case
                // the page somehow triggers a second file picker before the
                // first one resolved.
                fileChooserCallback?.onReceiveValue(null)
                fileChooserCallback = filePathCallback
                val intent = fileChooserParams?.createIntent()
                if (intent == null) {
                    fileChooserCallback = null
                    return false
                }
                return try {
                    fileChooserLauncher.launch(intent)
                    true
                } catch (e: Exception) {
                    fileChooserCallback = null
                    Toast.makeText(this@MainActivity, R.string.error_no_file_picker, Toast.LENGTH_LONG).show()
                    false
                }
            }
        }

        val existing = ServerConfig.get(this)
        if (existing.isNullOrBlank()) {
            promptForServerUrl(firstRun = true)
        } else {
            webView.loadUrl(existing)
        }

        onBackPressedDispatcher.addCallback(this, object : androidx.activity.OnBackPressedCallback(true) {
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

    private fun showError(serverUrl: String) {
        errorMessage.text = getString(R.string.error_cant_reach_message, serverUrl)
        errorView.visibility = View.VISIBLE
        webView.visibility = View.INVISIBLE
    }

    private fun hideError() {
        errorView.visibility = View.GONE
        webView.visibility = View.VISIBLE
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

    private fun scanQrOrRequestPermission() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
            == PackageManager.PERMISSION_GRANTED
        ) {
            launchQrScanner()
        } else {
            requestCameraPermission.launch(Manifest.permission.CAMERA)
        }
    }

    private fun launchQrScanner() {
        val options = ScanOptions()
            .setOrientationLocked(false)
            .setPrompt(getString(R.string.scan_prompt))
            .setBeepEnabled(false)
        qrScanLauncher.launch(options)
    }

    private fun promptForServerUrl(firstRun: Boolean) {
        val container = FrameLayout(this)
        val padding = (16 * resources.displayMetrics.density).toInt()
        container.setPadding(padding, padding, padding, 0)

        val input = EditText(this)
        input.hint = getString(R.string.dialog_server_hint)
        ServerConfig.get(this)?.let { input.setText(it) }
        container.addView(input)

        val builder = AlertDialog.Builder(this)
            .setTitle(R.string.dialog_server_title)
            .setMessage(R.string.dialog_server_message)
            .setView(container)
            .setPositiveButton(R.string.action_save, null)
            .setNeutralButton(R.string.action_scan_qr, null)
            .setCancelable(!firstRun)
        if (!firstRun) {
            // Must be set before show() — setting it on the builder afterwards
            // has no effect on an already-displayed dialog.
            builder.setNegativeButton(R.string.action_cancel, null)
        }

        val shown = builder.show()
        shown.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val normalized = ServerConfig.normalize(input.text.toString())
            if (normalized == null) {
                input.error = getString(R.string.error_invalid_server)
            } else {
                ServerConfig.set(this, normalized)
                hideError()
                webView.loadUrl(normalized)
                shown.dismiss()
            }
        }
        shown.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener {
            shown.dismiss()
            scanQrOrRequestPermission()
        }
    }
}
