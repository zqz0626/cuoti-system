package com.cuoti.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ContentValues;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.Menu;
import android.view.MenuItem;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

public class MainActivity extends Activity {
    private static final String PREFS = "cuoti_android";
    private static final String KEY_URL = "server_url";
    private static final String DEFAULT_URL = "http://10.27.194.227:8788";
    private static final int REQUEST_FILE = 9;

    private WebView webView;
    private SharedPreferences prefs;
    private ValueCallback<Uri[]> fileCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        setTitle("错题系统");

        webView = new WebView(this);
        webView.setBackgroundColor(0xFFF5F1E9);
        setContentView(webView);
        configureWebView();

        if (Build.VERSION.SDK_INT < 29 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, 8);
        }

        String saved = prefs.getString(KEY_URL, "");
        if (saved.isEmpty()) showServerDialog();
        else loadServer(saved);
    }

    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadsImagesAutomatically(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= 21) cookies.setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new SaveBridge(), "CuotiAndroid");
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), REQUEST_FILE);
                    return true;
                } catch (Exception error) {
                    fileCallback = null;
                    Toast.makeText(MainActivity.this, "打不开文件选择器：" + error.getMessage(), Toast.LENGTH_LONG).show();
                    return false;
                }
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {}
                return true;
            }
        });
        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimeType, long contentLength) {
                if (url == null || url.startsWith("blob:") || url.startsWith("data:")) return;
                String cookie = CookieManager.getInstance().getCookie(url);
                String filename = URLUtil.guessFileName(url, contentDisposition, mimeType);
                DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                request.setTitle(filename);
                request.setDescription("正在下载错题系统文件");
                request.setMimeType(mimeType);
                if (cookie != null && !cookie.isEmpty()) request.addRequestHeader("Cookie", cookie);
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "错题系统/" + filename);
                DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                manager.enqueue(request);
                Toast.makeText(MainActivity.this, "开始下载", Toast.LENGTH_SHORT).show();
            }
        });
    }

    private void showServerDialog() {
        final EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setText(prefs.getString(KEY_URL, DEFAULT_URL));
        input.setSelection(input.getText().length());

        new AlertDialog.Builder(this)
            .setTitle("连接错题系统")
            .setMessage("填写电脑或云服务器的地址，例如 http://192.168.1.20:8788")
            .setView(input)
            .setCancelable(false)
            .setPositiveButton("连接", new DialogInterface.OnClickListener() {
                @Override public void onClick(DialogInterface dialog, int which) { loadServer(input.getText().toString()); }
            })
            .setNegativeButton("稍后", new DialogInterface.OnClickListener() {
                @Override public void onClick(DialogInterface dialog, int which) { Toast.makeText(MainActivity.this, "可以点右上角菜单设置服务器", Toast.LENGTH_LONG).show(); }
            })
            .show();
    }

    private void loadServer(String raw) {
        String value = raw == null ? "" : raw.trim();
        if (value.isEmpty()) value = DEFAULT_URL;
        if (!value.startsWith("http://") && !value.startsWith("https://")) value = "http://" + value;
        while (value.endsWith("/")) value = value.substring(0, value.length() - 1);
        prefs.edit().putString(KEY_URL, value).apply();
        webView.loadUrl(value);
    }

    @Override
    public boolean onCreateOptionsMenu(Menu menu) {
        menu.add(0, 1, 0, "设置服务器");
        menu.add(0, 2, 0, "刷新");
        return true;
    }

    @Override
    public boolean onOptionsItemSelected(MenuItem item) {
        if (item.getItemId() == 1) {
            showServerDialog();
            return true;
        }
        if (item.getItemId() == 2) {
            webView.reload();
            return true;
        }
        return super.onOptionsItemSelected(item);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQUEST_FILE) {
            if (fileCallback != null) {
                Uri[] results = null;
                if (resultCode == RESULT_OK) {
                    if (data != null && data.getClipData() != null && data.getClipData().getItemCount() > 0) {
                        results = new Uri[data.getClipData().getItemCount()];
                        for (int i = 0; i < results.length; i += 1) {
                            results[i] = data.getClipData().getItemAt(i).getUri();
                        }
                    } else if (data != null && data.getData() != null) {
                        results = new Uri[]{data.getData()};
                    }
                }
                fileCallback.onReceiveValue(results);
                fileCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.removeJavascriptInterface("CuotiAndroid");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private class SaveBridge {
        private String pendingName;
        private ByteArrayOutputStream pendingData;

        @JavascriptInterface
        public void saveFile(String base64, String rawName) {
            try {
                writePdf(Base64.decode(base64, Base64.DEFAULT), rawName);
            } catch (Exception error) {
                toastError(error);
            }
        }

        @JavascriptInterface
        public void startFile(String rawName) {
            pendingName = rawName;
            pendingData = new ByteArrayOutputStream();
        }

        @JavascriptInterface
        public void appendFile(String chunk) {
            if (pendingData == null) return;
            try {
                byte[] bytes = Base64.decode(chunk, Base64.DEFAULT);
                pendingData.write(bytes, 0, bytes.length);
            } catch (Exception error) {
                pendingData = null;
                toastError(error);
            }
        }

        @JavascriptInterface
        public void finishFile() {
            if (pendingData == null) return;
            try {
                writePdf(pendingData.toByteArray(), pendingName);
            } catch (Exception error) {
                toastError(error);
            } finally {
                pendingData = null;
                pendingName = null;
            }
        }

        private void writePdf(byte[] data, String rawName) throws Exception {
            String name = rawName == null || rawName.trim().isEmpty() ? "错题重组卷.pdf" : rawName.trim();
            name = name.replaceAll("[\\\\/:*?\"<>|]", "-");
            if (!name.toLowerCase().endsWith(".pdf")) name += ".pdf";
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                values.put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf");
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/错题系统");
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new IllegalStateException("无法创建下载文件");
                try (OutputStream stream = getContentResolver().openOutputStream(uri)) {
                    if (stream == null) throw new IllegalStateException("无法写入下载文件");
                    stream.write(data);
                }
            } else {
                File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "错题系统");
                if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("无法创建下载目录");
                File file = new File(dir, name);
                try (FileOutputStream stream = new FileOutputStream(file)) {
                    stream.write(data);
                }
            }
            runOnUiThread(new Runnable() {
                @Override public void run() { Toast.makeText(MainActivity.this, "PDF 已保存到下载/错题系统", Toast.LENGTH_LONG).show(); }
            });
        }

        private void toastError(Exception error) {
            runOnUiThread(new Runnable() {
                @Override public void run() { Toast.makeText(MainActivity.this, "保存失败：" + error.getMessage(), Toast.LENGTH_LONG).show(); }
            });
        }
    }
}


