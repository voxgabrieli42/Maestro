package app.partituraviva;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.io.OutputStream;

/** Envoltorio nativo: sirve la interfaz desde los recursos de la app (origen https local, sin Internet). */
public class MainActivity extends Activity {
  private static final String HOST = "appassets.androidplatform.net";
  private static final int MIC = 1, FILE = 2, SAVE = 3;
  private WebView web;
  private PermissionRequest pending;
  private ValueCallback<Uri[]> chooser;
  private byte[] toSave;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    web = new WebView(this);
    web.setBackgroundColor(0xff2a211b);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setTextZoom(100);
    web.addJavascriptInterface(new Bridge(), "Native");
    web.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl();
        if (!HOST.equals(u.getHost())) return "blob".equals(u.getScheme()) || "data".equals(u.getScheme()) ? null : empty();
        String p = u.getPath() == null ? "" : u.getPath().substring(1);
        if (p.contains("..")) return empty();
        try {
          InputStream in = getAssets().open("web/" + p);
          String m = p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "text/javascript" : p.endsWith(".css") ? "text/css" : p.endsWith(".woff2") ? "font/woff2" : "text/plain";
          return new WebResourceResponse(m, m.startsWith("text") ? "utf-8" : null, in);
        } catch (Exception e) { return empty(); }
      }
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !HOST.equals(r.getUrl().getHost()); }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public void onPermissionRequest(PermissionRequest r) {
        boolean audio = false;
        for (String x : r.getResources()) if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(x)) audio = true;
        if (!audio || !HOST.equals(r.getOrigin().getHost())) { r.deny(); return; }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) grant(r);
        else { pending = r; requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, MIC); }
      }
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (chooser != null) chooser.onReceiveValue(null);
        chooser = cb;
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        String[] a = p.getAcceptTypes();
        i.setType(a.length > 0 && a[0].startsWith("audio") ? "audio/*" : "*/*");
        try { startActivityForResult(i, FILE); } catch (Exception e) { chooser = null; return false; }
        return true;
      }
    });
    setContentView(web);
    if (Build.VERSION.SDK_INT < 35) getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
    web.loadUrl("https://" + HOST + "/index.html");
  }
  private static WebResourceResponse empty() { return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, new ByteArrayInputStream(new byte[0])); }
  private static void grant(PermissionRequest r) { r.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE }); }

  @Override public void onRequestPermissionsResult(int code, String[] p, int[] g) {
    if (code != MIC || pending == null) return;
    if (g.length > 0 && g[0] == PackageManager.PERMISSION_GRANTED) grant(pending); else pending.deny();
    pending = null;
  }
  @Override protected void onActivityResult(int code, int result, Intent d) {
    super.onActivityResult(code, result, d);
    Uri u = result == RESULT_OK && d != null ? d.getData() : null;
    if (code == FILE && chooser != null) { chooser.onReceiveValue(u == null ? null : new Uri[] { u }); chooser = null; }
    if (code == SAVE && toSave != null) { if (u != null) write(u, toSave); toSave = null; }
  }
  private void write(Uri u, byte[] b) {
    try (OutputStream o = getContentResolver().openOutputStream(u)) { o.write(b); say("Guardado"); }
    catch (Exception e) { say("No se pudo guardar el archivo"); }
  }
  private void say(String t) { Toast.makeText(this, t, Toast.LENGTH_LONG).show(); }
  /** Atrás: cierra el panel abierto; si no hay ninguno, deja la app en segundo plano sin perder la toma. */
  @Override public void onBackPressed() {
    web.evaluateJavascript("(function(){var d=document.querySelector('dialog[open]');if(d){d.close();return 1}return 0})()", new ValueCallback<String>() {
      @Override public void onReceiveValue(String v) { if (!"1".equals(v)) moveTaskToBack(true); }
    });
  }
  @Override protected void onDestroy() { if (web != null) { web.destroy(); web = null; } super.onDestroy(); }

  private final class Bridge {
    @JavascriptInterface public void save(final String name, final String mime, String b64) {
      final byte[] b = Base64.decode(b64, Base64.DEFAULT);
      runOnUiThread(new Runnable() { @Override public void run() {
        toSave = b;
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(mime);
        i.putExtra(Intent.EXTRA_TITLE, name);
        try { startActivityForResult(i, SAVE); } catch (Exception e) { toSave = null; say("No hay ninguna app para guardar archivos"); }
      } });
    }
    @JavascriptInterface public void keepAwake(final boolean on) {
      runOnUiThread(new Runnable() { @Override public void run() {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
      } });
    }
  }
}
