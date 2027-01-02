package app.paperboat.converter;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.*;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final int OPEN = 101, SAVE = 102, CAPTURE = 103;
    private static final int CAMERA_GRANTS=Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private final Set<Uri> photos=new HashSet<>();
    private volatile boolean takePhoto;
    private Uri target;
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String HOME = ORIGIN + "/index.html";
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final ArrayList<Uri> incoming = new ArrayList<>();
    private final Set<Uri> selected = new HashSet<>();
    private final Bridge bridge = new Bridge();
    private volatile boolean useShared = false;
    private FrameLayout root;
    private WebView web;
    private ValueCallback<Uri[]> choosing;
    private List<Uri> pendingSelection;
    private boolean selectionPosted;
    private volatile long lowMemoryUntil;
    private File saving;
    private boolean gone;
    private boolean kit;

    @Override @SuppressLint("SetJavaScriptEnabled")
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        io.execute(()->{
            ShareProvider.clean(MainActivity.this);
            CameraProvider.clearOld(MainActivity.this);
            getPreferences(MODE_PRIVATE).getString("records","");
        });
        try(InputStream check=getAssets().open("engine/engine.html")){kit=true;}
        catch(IOException ignored){kit=false;}
        readIncoming(getIntent());
        root = new FrameLayout(this);
        setContentView(root);
        if(Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v,insets) -> {
                android.graphics.Insets bar = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(bar.left,bar.top,bar.right,bar.bottom);
                return WindowInsets.CONSUMED;
            });
            root.requestApplyInsets();
        }
        bars((getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)== Configuration.UI_MODE_NIGHT_YES);
        if (Build.VERSION.SDK_INT>=33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::goBack);
        try {
            web = new WebView(this);
        } catch (Exception problem) {
            new AlertDialog.Builder(this).setTitle("缺少系统浏览器组件")
                .setMessage("请启用或更新 Android 系统 WebView 后，再打开纸舟。")
                .setPositiveButton("关闭", (d,w)->finish()).setCancelable(false).show();
            return;
        }
        root.addView(web,new FrameLayout.LayoutParams(-1,-1));
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setGeolocationEnabled(false);
        settings.setTextZoom(100);
        CookieManager.getInstance().setAcceptCookie(false);
        web.setBackgroundColor(Color.rgb(246,248,249));
        web.addJavascriptInterface(bridge,"PaperBoat");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req){
                return !(kit&&!req.isForMainFrame()&&(ORIGIN+"/engine/engine.html").equals(req.getUrl().toString()));
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest request) {
                Uri u=request.getUrl();
                String p=u.getPath();
                if(kit&&p!=null&&(ORIGIN+p).equals(u.toString())&&"GET".equals(request.getMethod())&&
                    p.matches("/engine/(engine\\.html|coop\\.js|bin/soffice\\.(wasm|js|data|data\\.js\\.metadata))")){
                    try{
                        String type=p.endsWith(".html")?"text/html":p.endsWith(".js")?"text/javascript":
                            p.endsWith(".metadata")?"application/json":p.endsWith(".wasm")?"application/wasm":"application/octet-stream";
                        boolean gz=p.startsWith("/engine/bin/");
                        InputStream asset=getAssets().open(p.substring(1)+(gz?".gz":""),android.content.res.AssetManager.ACCESS_STREAMING);
                        Map<String,String> headers=new HashMap<>();
                        headers.put("Cache-Control","no-store");
                        headers.put("X-Content-Type-Options","nosniff");
                        return new WebResourceResponse(type,type.startsWith("text/")?"UTF-8":null,200,"OK",headers,
                            gz?new java.util.zip.GZIPInputStream(asset,65536):asset);
                    }catch(IOException ignored){}
                }
                if ("GET".equals(request.getMethod()) && "https".equals(u.getScheme()) &&
                    "appassets.androidplatform.net".equals(u.getAuthority()) && p!=null &&
                    (p.equals("/index.html") || p.matches("/pkg/[a-z0-9_-]+\\.bin"))) {
                    try {
                        String type=p.endsWith(".html")?"text/html":"application/octet-stream";
                        Map<String,String> headers=new HashMap<>();
                        headers.put("Cache-Control","no-store");
                        headers.put("X-Content-Type-Options","nosniff");
                        return new WebResourceResponse(type,p.endsWith(".html")?"UTF-8":null,200,"OK",
                            headers,getAssets().open(p.substring(1)));
                    } catch (IOException ignored) { }
                }
                return new WebResourceResponse("text/plain","UTF-8",404,"Not found",null,new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail){
                gone=true;
                pendingSelection=null;choosing=null;
                root.removeView(view);view.destroy();web=null;
                if(!isFinishing())new AlertDialog.Builder(MainActivity.this).setTitle("需要重新打开")
                    .setMessage("系统已停止转换组件。请尝试减小文件、分批处理或更新系统 WebView。原文件未修改。")
                    .setPositiveButton("重新打开",(d,w)->recreate()).setNegativeButton("退出",(d,w)->finish())
                    .setCancelable(false).show();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> cb,FileChooserParams params){
                if(!HOME.equals(v.getUrl()))return false;
                pendingSelection=null;
                if(choosing!=null) choosing.onReceiveValue(null);
                choosing=cb;
                if(takePhoto){
                    takePhoto=false;
                    try{
                        target=CameraProvider.create(MainActivity.this);
                        Intent capture=new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE)
                            .putExtra(android.provider.MediaStore.EXTRA_OUTPUT,target).addFlags(CAMERA_GRANTS);
                        capture.setClipData(ClipData.newRawUri("scan",target));
                        startActivityForResult(capture,CAPTURE);
                    }catch(Exception e){
                        CameraProvider.discard(MainActivity.this,target);target=null;
                        deliver(Collections.emptyList());tip("无法打开系统相机，请从相册选择照片。");
                    }
                    return true;
                }
                if(useShared && !incoming.isEmpty()){
                    useShared=false;
                    deliver(new ArrayList<>(incoming));
                    incoming.clear();
                    return true;
                }
                useShared=false;
                Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try{startActivityForResult(intent,OPEN);}
                catch(Exception e){deliver(new ArrayList<Uri>());tip("没有找到系统文件选择器。");}
                return true;
            }
        });
        web.loadUrl(HOME);
    }

    @SuppressWarnings("deprecation")
    private void bars(boolean dark){
        if(root==null||isFinishing())return;
        int bg=dark?Color.rgb(25,39,37):Color.WHITE;
        root.setBackgroundColor(bg);
        int flag=View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        if(Build.VERSION.SDK_INT>=30){
            WindowInsetsController c=getWindow().getInsetsController();
            int appearance=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if(c!=null)c.setSystemBarsAppearance(dark?0:appearance,appearance);
        }else{
            getWindow().getDecorView().setSystemUiVisibility(dark?0:flag);
            getWindow().setStatusBarColor(bg);getWindow().setNavigationBarColor(bg);
        }
    }

    private boolean allowed(Uri u) {
        return u!=null && "content".equals(u.getScheme()) && u.getAuthority()!=null &&
            !u.getAuthority().equals(ShareProvider.AUTHORITY) && !u.getAuthority().equals(CameraProvider.AUTH);
    }
    @SuppressWarnings("deprecation")
    private void readIncoming(Intent intent){
        if(intent==null)return;
        try{
            if(Intent.ACTION_SEND.equals(intent.getAction())){
                Uri u=intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if(allowed(u))incoming.add(u);
            }else if(Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())){
                ArrayList<Uri> items=intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if(items!=null)for(Uri u:items){if(allowed(u)&&incoming.size()<50)incoming.add(u);}
            }
        }catch(RuntimeException invalid){incoming.clear();}
    }
    private void deliver(List<Uri> list){
        if(choosing==null||gone)return;
        pendingSelection=list;
        postSelection();
    }
    // Returning from the system picker and restoring focus take precedence
    // over WebView obtaining metadata from each selected content provider.
    private void postSelection(){
        if(selectionPosted||pendingSelection==null||gone||web==null||!hasWindowFocus())return;
        selectionPosted=true;
        web.postOnAnimation(()->{
            selectionPosted=false;
            if(gone||web==null||isFinishing()||choosing==null||pendingSelection==null||!hasWindowFocus())return;
            ValueCallback<Uri[]> cb=choosing;choosing=null;
            List<Uri> list=pendingSelection;pendingSelection=null;
            selected.addAll(list);
            cb.onReceiveValue(list.isEmpty()?null:list.toArray(new Uri[0]));
        });
    }
    @Override public void onWindowFocusChanged(boolean focused){
        super.onWindowFocusChanged(focused);
        if(focused)postSelection();
    }
    @SuppressWarnings("deprecation")
    @Override public void onTrimMemory(int level){
        super.onTrimMemory(level);
        if(level>=TRIM_MEMORY_RUNNING_LOW&&level!=TRIM_MEMORY_UI_HIDDEN){
            lowMemoryUntil=android.os.SystemClock.elapsedRealtime()+60000L;
        }
        if(level>=TRIM_MEMORY_RUNNING_LOW&&!gone&&web!=null&&!isFinishing()){
            web.evaluateJavascript("window.boatLowMemory && window.boatLowMemory()",null);
        }
    }

    @Override protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code==CAPTURE){
            Uri photo=target;target=null;
            if(photo!=null)revokeUriPermission(photo,CAMERA_GRANTS);
            File f=CameraProvider.find(this,photo);
            if(result==RESULT_OK&&f!=null&&f.length()>0){
                photos.add(photo);deliver(Collections.singletonList(photo));
            }else{
                CameraProvider.discard(this,photo);deliver(Collections.emptyList());
                if(result==RESULT_OK)tip("没有收到照片，请从相册选择。");
            }
        }else if(code==OPEN){
            ArrayList<Uri> list=new ArrayList<>();
            if(result==RESULT_OK&&data!=null){
                ClipData clip=data.getClipData();
                if(clip!=null){
                    if(clip.getItemCount()>50)tip("一次最多 50 份，已保留前 50 份。");
                    for(int i=0;i<Math.min(50,clip.getItemCount());i++){
                        Uri u=clip.getItemAt(i).getUri();
                        if(allowed(u)&&!list.contains(u))list.add(u);
                    }
                }else if(allowed(data.getData()))list.add(data.getData());
            }
            deliver(list);
        }else if(code==SAVE){
            File staged=saving;saving=null;
            if(staged==null){reply(false,"保存任务已中断，请重试。");return;}
            if(result!=RESULT_OK||data==null){ShareProvider.discard(staged);reply(true,"已取消保存");return;}
            Uri dest=data.getData();
            if(!allowed(dest)||selected.contains(dest)){
                ShareProvider.discard(staged);reply(false,"请选择一个新的保存位置，避免覆盖原件。");return;
            }
            io.execute(()->{
                try {
                    try(InputStream in=new BufferedInputStream(new FileInputStream(staged));
                        OutputStream out=getContentResolver().openOutputStream(dest,"wt")){
                        if(out==null)throw new IOException();
                        byte[] buf=new byte[65536];
                        int n;
                        while((n=in.read(buf))!=-1)out.write(buf,0,n);
                        out.flush();
                    }
                    reply(true,"文件已保存");
                } catch(Exception e){reply(false,"保存失败，请换到本机可写文件夹，或检查可用空间。");}
                finally{ShareProvider.discard(staged);}
            });
        }
    }
    private void tip(String message){Toast.makeText(this,message,Toast.LENGTH_SHORT).show();}
    private void reply(boolean ok,String value){
        runOnUiThread(()->{
            if(!gone&&web!=null&&!isFinishing())web.evaluateJavascript(
                "window.boatTransferFinished && window.boatTransferFinished("+ok+","+JSONObject.quote(value)+")",null);
        });
    }
    private void publish(File f,String mime,boolean share){
        if(gone || web==null || isFinishing() || !HOME.equals(web.getUrl())){ShareProvider.discard(f);return;}
        try{
            if(share){
                Uri u=ShareProvider.uri(f);
                Intent i=new Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM,u)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                i.setClipData(ClipData.newUri(getContentResolver(),f.getName(),u));
                Intent sheet=Intent.createChooser(i,"分享转换结果");
                sheet.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS,new ComponentName[]{getComponentName()});
                startActivity(sheet);
                reply(true,"已打开分享面板");
            }else{
                saving=f;
                Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(mime).putExtra(Intent.EXTRA_TITLE,f.getName());
                startActivityForResult(i,SAVE);
            }
        }catch(Exception e){
            saving=null;ShareProvider.discard(f);
            reply(false,share?"无法打开分享面板，请先保存文件。":"无法打开系统保存窗口，请检查文件管理器。");
        }
    }
    private final class Bridge {
        private File archive;
        private String token;
        private BufferedOutputStream out;
        private long expected,count;
        private File file;
        private String mime;
        private boolean share;
        @JavascriptInterface public void theme(boolean dark){runOnUiThread(()->bars(dark));}
        @JavascriptInterface public int sharedCount(){return incoming.size();}
        @JavascriptInterface public void useShared(){useShared=true;}
        @JavascriptInterface public void useCamera(){takePhoto=true;}
        @JavascriptInterface public boolean officeKit(){return kit;}
        @JavascriptInterface public void clearCaptures(){runOnUiThread(()->{clearPhotos();selected.clear();});}
        @JavascriptInterface public String historyGet(){return getPreferences(MODE_PRIVATE).getString("records","");}
        @JavascriptInterface public void historySet(String data){
            if(data==null||data.length()>8192)return;
            android.content.SharedPreferences.Editor edit=getPreferences(MODE_PRIVATE).edit();
            if(data.isEmpty())edit.remove("records");else edit.putString("records",data);
            edit.apply();
        }
        @JavascriptInterface public int memoryTier(){
            if(android.os.SystemClock.elapsedRealtime()<lowMemoryUntil)return 0;
            android.app.ActivityManager am=(android.app.ActivityManager)getSystemService(ACTIVITY_SERVICE);
            android.app.ActivityManager.MemoryInfo info=new android.app.ActivityManager.MemoryInfo();
            am.getMemoryInfo(info);
            long mb=1024L*1024;
            if(am.isLowRamDevice()||info.lowMemory||info.totalMem<=3072*mb||info.availMem<512*mb)return 0;
            return info.totalMem<=5120*mb||info.availMem<1300*mb?1:2;
        }
        @JavascriptInterface public synchronized boolean begin(String name,String type,long size,boolean shareResult){
            if(out!=null||name==null||type==null||size<0||size>250L*1024*1024||!ShareProvider.validName(name))return false;
            if(size==0&&(shareResult||!"application/zip".equals(type)))return false;
            try{
                ShareProvider.clean(MainActivity.this);
                mime=ShareProvider.mimeFor(name);
                if(!type.equals(mime))return false;
                expected=size;count=0;share=shareResult;
                file=ShareProvider.create(MainActivity.this,name);
                out=new BufferedOutputStream(new FileOutputStream(file));
                return true;
            }catch(Exception e){cancel();return false;}
        }
        @JavascriptInterface public synchronized boolean append(String chunk){
            if(out==null||chunk==null||chunk.length()>280000)return false;
            try{
                byte[] block=Base64.decode(chunk,Base64.NO_WRAP);
                if(count+block.length>(expected==0?245L*1024*1024:expected)){cancel();return false;}
                out.write(block);count+=block.length;return true;
            }catch(Exception e){cancel();return false;}
        }
        @JavascriptInterface public synchronized boolean finish(){
            if(out==null||expected==0||count!=expected){cancel();return false;}
            try{
                out.close();out=null;
                File ready=file;
                if(ready.length()!=expected){cancel();return false;}
                file=null;
                boolean action=share;String content=mime;
                runOnUiThread(()->publish(ready,content,action));
                return true;
            }catch(Exception e){cancel();return false;}
        }
        @JavascriptInterface public synchronized String archiveFinish(){
            if(out==null||expected!=0||count<=0){cancel();return "";}
            try{
                out.close();out=null;
                if(file.length()!=count){cancel();return "";}
                clearArchive();
                token=UUID.randomUUID().toString();archive=file;file=null;
                return token;
            }catch(Exception e){cancel();return "";}
        }
        synchronized void clearArchive(){
            if(archive!=null)ShareProvider.discard(archive);
            archive=null;token=null;
        }
        @JavascriptInterface public synchronized void archiveDrop(String id){
            if(token!=null&&token.equals(id))clearArchive();
        }
        @JavascriptInterface public synchronized boolean archiveExport(String id,boolean send){
            if(token==null||!token.equals(id)||archive==null||!archive.isFile()||io.isShutdown())return false;
            File source=archive;
            io.execute(()->{
                File copy=null;
                try{
                    copy=ShareProvider.create(MainActivity.this,source.getName());
                    try(InputStream in=new FileInputStream(source);OutputStream dest=new FileOutputStream(copy)){
                        byte[] buf=new byte[65536];
                        int n;
                        while((n=in.read(buf))!=-1)dest.write(buf,0,n);
                    }
                    if(copy.length()==0||source.length()!=copy.length())throw new IOException();
                    File ready=copy;
                    runOnUiThread(()->publish(ready,"application/zip",send));
                }catch(Exception e){
                    if(copy!=null)ShareProvider.discard(copy);
                    reply(false,"压缩包暂存失败，请检查存储空间后重试。");
                }
            });
            return true;
        }
        @JavascriptInterface public synchronized void cancel(){
            try{if(out!=null)out.close();}catch(IOException ignored){}
            out=null;
            if(file!=null)ShareProvider.discard(file);
            file=null;
        }
    }
    private void clearPhotos(){
        for(Uri u:photos){CameraProvider.discard(this,u);selected.remove(u);}
        photos.clear();
    }
    private void goBack(){
        if(web==null||gone){finish();return;}
        web.evaluateJavascript("Boolean(window.boatBack && window.boatBack())",answer->{if(!"true".equals(answer))finish();});
    }
    @Override public void onBackPressed(){goBack();}
    @Override protected void onDestroy(){
        gone=true;bridge.cancel();bridge.clearArchive();clearPhotos();CameraProvider.discard(this,target);
        pendingSelection=null;
        if(choosing!=null){choosing.onReceiveValue(null);choosing=null;}
        if(saving!=null)ShareProvider.discard(saving);
        io.shutdown();
        if(web!=null){root.removeView(web);web.removeJavascriptInterface("PaperBoat");web.destroy();web=null;}
        super.onDestroy();
    }
}
