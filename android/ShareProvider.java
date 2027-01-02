package app.paperboat.converter;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/** Each result has a new path. Only a read grant for that exact URI is shared. */
public final class ShareProvider extends ContentProvider {
    static final String AUTHORITY="app.paperboat.converter.exports";
    private static final long EXPIRE=60L*60*1000;
    private static File root(Context c){return new File(c.getCacheDir(),"boat-exports");}
    static String mimeFor(String name) {
        switch (name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT)) {
            case "pdf":return "application/pdf";
            case "docx":return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            case "pptx":return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
            case "xlsx":return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
            case "png":return "image/png";
            case "jpg":return "image/jpeg";
            case "webp":return "image/webp";
            case "zip":return "application/zip";
            case "txt":return "text/plain";
            default:return null;
        }
    }
    static boolean validName(String s) {
        return s!=null&&s.length()>1&&!s.startsWith(".")&&!s.contains("/")&&!s.contains("\\")
            &&s.indexOf('.')>0&&s.indexOf(0)<0&&s.length()<=185&&mimeFor(s)!=null;
    }
    static File create(Context c,String name) throws IOException {
        File folder=new File(root(c), UUID.randomUUID().toString());
        if(!validName(name)||!folder.mkdirs()) throw new IOException("Invalid export path");
        return new File(folder,name);
    }
    static Uri uri(File f) {
        return new Uri.Builder().scheme("content").authority(AUTHORITY)
            .appendPath(f.getParentFile().getName()).appendPath(f.getName()).build();
    }
    static void discard(File f) {
        if(f==null)return;
        f.delete();
        File parent=f.getParentFile();
        if(parent!=null)parent.delete();
    }
    static void clean(Context c) {
        File[] dirs=root(c).listFiles();
        if(dirs==null)return;
        long cutoff=System.currentTimeMillis()-EXPIRE;
        for(File d:dirs) {
            if(!d.getName().matches("[0-9a-f-]{36}")||d.lastModified()>=cutoff)continue;
            File[] entries=d.listFiles();
            if(entries!=null)for(File f:entries)if(f.isFile()&&f.lastModified()<cutoff)f.delete();
            d.delete();
        }
    }
    private File locate(Uri uri) {
        List<String> parts=uri.getPathSegments();
        if(!AUTHORITY.equals(uri.getAuthority())||parts.size()!=2||!parts.get(0).matches("[0-9a-f-]{36}")||!validName(parts.get(1)))return null;
        File f=new File(new File(root(getContext()),parts.get(0)),parts.get(1));
        if(!f.isFile()||f.lastModified()<System.currentTimeMillis()-EXPIRE)return null;
        return f;
    }
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri u) {File f=locate(u);return f==null?null:mimeFor(f.getName());}
    @Override public Cursor query(Uri u,String[] cols,String filter,String[] args,String sort){
        File f=locate(u);
        if(f==null)return null;
        if(cols==null)cols=new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE};
        MatrixCursor cursor=new MatrixCursor(cols);
        MatrixCursor.RowBuilder b=cursor.newRow();
        for(String s:cols){
            if(OpenableColumns.DISPLAY_NAME.equals(s))b.add(f.getName());
            else if(OpenableColumns.SIZE.equals(s))b.add(f.length());
            else if("mime_type".equals(s))b.add(mimeFor(f.getName()));
            else b.add(null);
        }
        return cursor;
    }
    @Override public ParcelFileDescriptor openFile(Uri u,String mode) throws FileNotFoundException {
        File f=locate(u);if(!"r".equals(mode)||f==null)throw new FileNotFoundException();
        return ParcelFileDescriptor.open(f,ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
    @Override public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}
    @Override public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
}
