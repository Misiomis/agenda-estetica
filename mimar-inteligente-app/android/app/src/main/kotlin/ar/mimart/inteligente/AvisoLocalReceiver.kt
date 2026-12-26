package ar.mimart.inteligente

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray

/**
 * Avisos programados en el teléfono (próximas llegadas y recordatorio de
 * cierre). Los arma el WebView sin nombres de pacientes; además, en la
 * pantalla bloqueada se muestra solo una versión genérica.
 */
class AvisoLocalReceiver : BroadcastReceiver() {

    companion object {
        const val CANAL_AVISOS = "avisos_agenda"
        private const val PREFS = "avisos_locales"
        private const val CLAVE_IDS = "ids"

        fun crearCanal(ctx: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
            if (nm.getNotificationChannel(CANAL_AVISOS) != null) return
            nm.createNotificationChannel(NotificationChannel(
                CANAL_AVISOS, "Llegadas y cierre de jornada", NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Avisos programados: próximas llegadas y recordatorio de cierre"
                lockscreenVisibility = NotificationCompat.VISIBILITY_PRIVATE
            })
        }

        private fun pending(ctx: Context, id: String, titulo: String?, texto: String?, flags: Int): PendingIntent? {
            val i = Intent(ctx, AvisoLocalReceiver::class.java).apply {
                action = "ar.mimart.inteligente.AVISO_LOCAL"
                putExtra("id", id)
                if (titulo != null) putExtra("titulo", titulo)
                if (texto != null) putExtra("texto", texto)
            }
            return PendingIntent.getBroadcast(ctx, id.hashCode(), i, flags or PendingIntent.FLAG_IMMUTABLE)
        }

        fun cancelarTodos(ctx: Context) {
            val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val am = ctx.getSystemService(AlarmManager::class.java) ?: return
            val ids = try { JSONArray(prefs.getString(CLAVE_IDS, "[]")) } catch (_: Exception) { JSONArray() }
            for (n in 0 until ids.length()) {
                pending(ctx, ids.getString(n), null, null, PendingIntent.FLAG_NO_CREATE)?.let { am.cancel(it); it.cancel() }
            }
            prefs.edit().putString(CLAVE_IDS, "[]").apply()
        }

        /** Reemplaza todos los avisos programados por la lista nueva. */
        fun programar(ctx: Context, avisos: JSONArray): Int {
            cancelarTodos(ctx)
            crearCanal(ctx)
            val am = ctx.getSystemService(AlarmManager::class.java) ?: return 0
            val ahora = System.currentTimeMillis()
            val guardados = JSONArray()
            for (n in 0 until minOf(avisos.length(), 60)) {
                val a = avisos.optJSONObject(n) ?: continue
                val id = a.optString("id").takeIf { it.isNotEmpty() } ?: continue
                val cuando = a.optLong("cuandoMs", 0L)
                if (cuando <= ahora || cuando - ahora > 3L * 24 * 3600 * 1000) continue
                val pi = pending(ctx, id, a.optString("titulo", "Espacio Mimar T"), a.optString("texto", ""), PendingIntent.FLAG_UPDATE_CURRENT) ?: continue
                val exacta = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
                if (exacta) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cuando, pi)
                else am.setWindow(AlarmManager.RTC_WAKEUP, cuando - 60_000, 120_000, pi)
                guardados.put(id)
            }
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(CLAVE_IDS, guardados.toString()).apply()
            return guardados.length()
        }
    }

    override fun onReceive(ctx: Context, intent: Intent) {
        crearCanal(ctx)
        val id = intent.getStringExtra("id") ?: return
        val titulo = intent.getStringExtra("titulo") ?: "Espacio Mimar T"
        val texto = intent.getStringExtra("texto") ?: ""
        val abrir = Intent(ctx, MainActivity::class.java).apply { flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP }
        val pi = PendingIntent.getActivity(ctx, id.hashCode(), abrir, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val publica = NotificationCompat.Builder(ctx, CANAL_AVISOS)
            .setSmallIcon(R.drawable.ic_stat_notify)
            .setContentTitle("Mimar T Inteligente")
            .setContentText("Tenés un aviso de la agenda")
            .build()
        val notif = NotificationCompat.Builder(ctx, CANAL_AVISOS)
            .setSmallIcon(R.drawable.ic_stat_notify)
            .setContentTitle(titulo)
            .setContentText(texto)
            .setStyle(NotificationCompat.BigTextStyle().bigText(texto))
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(publica)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .build()
        try { NotificationManagerCompat.from(ctx).notify(id.hashCode(), notif) } catch (_: SecurityException) { }
    }
}
