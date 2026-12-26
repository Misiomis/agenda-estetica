package ar.mimart.inteligente

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.PermissionState
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.google.firebase.messaging.FirebaseMessaging
import android.util.Base64
import androidx.core.content.FileProvider
import org.json.JSONArray
import java.io.File

/**
 * FcmPlugin — expone el token FCM y el permiso de notificaciones al
 * WebView. Mismo estilo que AlarmPlugin (Reloj Mimar T).
 *
 * Métodos disponibles en JS vía window.Capacitor.Plugins.FcmPlugin:
 *   getToken()                     → { token }
 *   getPermissionStatus()          → { notifications }
 *   requestNotificationPermission() → { notifications }
 *   openNotificationSettings()     → void (abre Ajustes > Notificaciones)
 *   consumePendingDeepLink()       → { coleccion, docId } | { coleccion: null }
 *     Se llama una vez confirmada la sesión (mismo punto donde ya se pide
 *     el token FCM) para "tirar" de un deep-link que haya llegado antes de
 *     que la página estuviera lista — resuelve la carrera de arranque en
 *     frío sin asumir que el WebView ya tenía el listener enganchado.
 */
@CapacitorPlugin(
    name = "FcmPlugin",
    permissions = [
        Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications"),
    ]
)
class FcmPlugin : Plugin() {

    @PluginMethod
    fun getToken(call: PluginCall) {
        FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
            if (task.isSuccessful) {
                call.resolve(JSObject().put("token", task.result))
            } else {
                call.reject(task.exception?.message ?: "No se pudo obtener el token FCM")
            }
        }
    }

    @PluginMethod
    fun getPermissionStatus(call: PluginCall) {
        val notifOk = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
        } else true
        call.resolve(JSObject().put("notifications", if (notifOk) "granted" else "denied"))
    }

    @PluginMethod
    fun requestNotificationPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            requestPermissionForAlias("notifications", call, "notificationsCallback")
        } else {
            call.resolve(JSObject().put("notifications", "granted"))
        }
    }

    @PermissionCallback
    private fun notificationsCallback(call: PluginCall) {
        val granted = getPermissionState("notifications") == PermissionState.GRANTED
        call.resolve(JSObject().put("notifications", if (granted) "granted" else "denied"))
    }

    @PluginMethod
    fun consumePendingDeepLink(call: PluginCall) {
        val mainActivity = activity as? MainActivity
        val coleccion = mainActivity?.pendingDeepLinkColeccion
        val docId = mainActivity?.pendingDeepLinkDocId
        // Consumo de un solo uso: una vez entregado, se limpia — si la
        // persona vuelve a preguntar (otro login, otra pestaña) no hay que
        // reabrir el mismo deep-link viejo de nuevo.
        mainActivity?.pendingDeepLinkColeccion = null
        mainActivity?.pendingDeepLinkDocId = null
        if (coleccion.isNullOrEmpty() || docId.isNullOrEmpty()) {
            call.resolve(JSObject().put("coleccion", null))
        } else {
            call.resolve(JSObject().put("coleccion", coleccion).put("docId", docId))
        }
    }

    // Acceso directo a los ajustes nativos de notificaciones — ahí es donde
    // la operadora configura sonido/vibración por canal (novedades /
    // cumpleaños), en vez de reinventar esa pantalla dentro de la app.
    @PluginMethod
    fun openNotificationSettings(call: PluginCall) {
        try {
            val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            }
            context.startActivity(intent)
        } catch (e: Exception) {
            try {
                val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.parse("package:${context.packageName}")
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK
                }
                context.startActivity(fallback)
            } catch (e2: Exception) { /* Ningún camino disponible en este dispositivo */ }
        }
        call.resolve()
    }

    // Al cerrar sesión: el teléfono deja de recibir avisos de esta cuenta.
    @PluginMethod
    fun deleteToken(call: PluginCall) {
        FirebaseMessaging.getInstance().deleteToken().addOnCompleteListener { task ->
            if (task.isSuccessful) call.resolve() else call.reject(task.exception?.message ?: "No se pudo desvincular")
        }
    }

    // avisos: [{ id, cuandoMs, titulo, texto }] — reemplaza los programados.
    @PluginMethod
    fun programarAvisos(call: PluginCall) {
        val lista = call.getArray("avisos") ?: com.getcapacitor.JSArray()
        val n = AvisoLocalReceiver.programar(context, JSONArray(lista.toString()))
        call.resolve(JSObject().put("programados", n))
    }

    @PluginMethod
    fun cancelarAvisos(call: PluginCall) {
        AvisoLocalReceiver.cancelarTodos(context)
        call.resolve()
    }

    // Comparte un archivo generado en la app (PDF del cierre) con el selector
    // de Android: guardar en Archivos, mandar por WhatsApp, Drive, etc.
    @PluginMethod
    fun compartirArchivo(call: PluginCall) {
        val nombre = (call.getString("nombre") ?: "archivo.pdf").replace(Regex("[^A-Za-z0-9._-]"), "_")
        val b64 = call.getString("base64") ?: return call.reject("Sin contenido")
        val mime = call.getString("mime") ?: "application/pdf"
        try {
            val dir = File(context.cacheDir, "compartir").apply { mkdirs() }
            dir.listFiles()?.forEach { it.delete() }
            val f = File(dir, nombre)
            f.writeBytes(Base64.decode(b64, Base64.DEFAULT))
            val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", f)
            val enviar = Intent(Intent.ACTION_SEND).apply {
                type = mime
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val selector = Intent.createChooser(enviar, "Guardar o compartir").apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION) }
            context.startActivity(selector)
            call.resolve()
        } catch (e: Exception) {
            call.reject(e.message ?: "No se pudo compartir el archivo")
        }
    }
}
