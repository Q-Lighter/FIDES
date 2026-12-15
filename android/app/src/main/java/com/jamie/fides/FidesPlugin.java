package com.jamie.fides;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/**
 * Two small Android helpers that the official Capacitor plugins do not offer:
 * opening FIDES' notification settings, and picking a backup file through
 * Android's document picker (Files, Drive and other providers).
 */
@CapacitorPlugin(name = "Fides")
public class FidesPlugin extends Plugin {

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("The phone's settings could not be opened.");
        }
    }

    @PluginMethod
    public void pickBackupFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, intent, "pickBackupFileResult");
    }

    @ActivityCallback
    private void pickBackupFileResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null
            || result.getResultCode() != Activity.RESULT_OK
            || result.getData() == null
            || result.getData().getData() == null) {
            // The user closed the picker without choosing a file.
            call.resolve();
            return;
        }

        Uri uri = result.getData().getData();
        String name = "backup.json";
        Cursor cursor = null;
        try {
            cursor = getContext()
                .getContentResolver()
                .query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null);
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0) {
                    String found = cursor.getString(index);
                    if (found != null && !found.isEmpty()) name = found;
                }
            }
        } catch (Exception ignored) {
            // The display name is only a label; reading the file still works.
        } finally {
            if (cursor != null) cursor.close();
        }

        try (InputStream input = getContext().getContentResolver().openInputStream(uri)) {
            if (input == null) {
                call.reject("The file could not be read.");
                return;
            }
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int read;
            int total = 0;
            while ((read = input.read(chunk)) != -1) {
                total += read;
                if (total > 10 * 1024 * 1024) {
                    call.reject("This file is too large to be a FIDES backup.");
                    return;
                }
                buffer.write(chunk, 0, read);
            }
            JSObject out = new JSObject();
            out.put("name", name);
            out.put("text", new String(buffer.toByteArray(), StandardCharsets.UTF_8));
            call.resolve(out);
        } catch (Exception error) {
            call.reject("The file could not be read.");
        }
    }
}
