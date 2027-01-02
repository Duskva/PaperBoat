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
import java.util.UUID;

/** Dedicated one-shot capture target. Cannot address user files or exported results. */
public final class CameraProvider extends ContentProvider {
    static final String AUTH="app.paperboat.converter.capture";
    private static File folder(Context c){return new File(c.getCacheDir(),"boat-camera");}
    static Uri create(Context c) throws IOException {
        File dir=folder(c);
        if(!dir.isDirectory()&&!dir.mkdirs())throw new IOException();
        File out=new File(dir,"scan-"+UUID.randomUUID()+".jpg");
        if(!out.createNewFile())throw new IOException();
        return new Uri.Builder().scheme("content").authority(AUTH).appendPath(out.getName()).build();
    }
    static File find(Context c,Uri u){
        if(u==null||!AUTH.equals(u.getAuthority())||u.getPathSegments().size()!=1)return null;
        String name=u.getLastPathSegment();
        if(name==null||!name.matches("scan-[a-f0-9-]{36}\\.jpg"))return null;
        File f=new File(folder(c),name);
        return f.isFile()?f:null;
    }
    static void clearOld(Context c){
        File[] items=folder(c).listFiles();
        if(items!=null)for(File f:items)if(f.lastModified()<System.currentTimeMillis()-86400000L)f.delete();
    }
    static void discard(Context c,Uri u){
        File f=find(c,u); if(f!=null)f.delete();
    }
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri u){return find(getContext(),u)==null?null:"image/jpeg";}
    @Override public Cursor query(Uri u,String[] cols,String filter,String[] args,String sort){
        File f=find(getContext(),u);
        if(f==null)return null;
        if(cols==null)cols=new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE};
        MatrixCursor cur=new MatrixCursor(cols);
        MatrixCursor.RowBuilder row=cur.newRow();
        for(String col:cols){
            if(OpenableColumns.DISPLAY_NAME.equals(col))row.add("扫描件-"+new java.text.SimpleDateFormat("yyyyMMdd-HHmmss",java.util.Locale.ROOT).format(new java.util.Date(f.lastModified()))+".jpg");
            else if(OpenableColumns.SIZE.equals(col))row.add(f.length());
            else if("mime_type".equals(col))row.add("image/jpeg");
            else row.add(null);
        }
        return cur;
    }
    @Override public ParcelFileDescriptor openFile(Uri u,String mode) throws FileNotFoundException {
        File f=find(getContext(),u);
        if(f==null||!("r".equals(mode)||"w".equals(mode)||"wt".equals(mode)||"rw".equals(mode)||"rwt".equals(mode)))throw new FileNotFoundException();
        return ParcelFileDescriptor.open(f,ParcelFileDescriptor.parseMode(mode)&~ParcelFileDescriptor.MODE_CREATE);
    }
    @Override public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
    @Override public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}
    @Override public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
}
