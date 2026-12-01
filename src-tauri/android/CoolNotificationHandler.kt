package com.coolapk.desktop

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.text.Html
import androidx.annotation.Keep
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.RemoteInput
import org.json.JSONObject
import java.net.URL
import java.util.concurrent.Executors

/** 参考官方 CoolNotificationHandler 和 AppPushManger 的通知展示行为。
 * 推送平台注册独立处理；这里负责展示当前客户端收到的消息。
 */
object CoolNotificationHandler {
    private val executor = Executors.newSingleThreadExecutor()
    private val channels = linkedMapOf(
        "o_community_interact" to "社区互动", "o_system_notification" to "系统通知",
        "o_private_message" to "私信通知", "o_reply" to "回复订阅",
        "o_special_follow" to "特别关注"
    )

    fun show(context: Context, payload: JSONObject): String {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return "error:系统通知权限未开启"
        val category = payload.optString("category", "comment")
        val channelId = when (category) {
            "message" -> "o_private_message"
            "system" -> "o_system_notification"
            "reply" -> "o_reply"
            "specialFollow" -> "o_special_follow"
            else -> "o_community_interact"
        }
        val sound = payload.optBoolean("sound", false)
        // Android channel settings are owned by the user; create a separate silent channel
        // so the in-app sound switch does not overwrite system preferences.
        val selectedChannel = if (sound) channelId else "${channelId}_silent"
        if (Build.VERSION.SDK_INT >= 26) {
            val manager = context.getSystemService(NotificationManager::class.java)
            channels.forEach { (id, name) ->
                manager.createNotificationChannel(NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH).apply {
                    enableLights(true); lightColor = 0xff4caf50.toInt(); setShowBadge(true)
                })
            }
            manager.createNotificationChannel(NotificationChannel(selectedChannel,
                channels.getValue(channelId) + if (sound) "" else "（静音）",
                if (sound) NotificationManager.IMPORTANCE_HIGH else NotificationManager.IMPORTANCE_LOW).apply {
                if (!sound) { setSound(null, null); enableVibration(false) }
                setShowBadge(true)
            })
        }
        val preferences = context.getSharedPreferences("native-notifications", Context.MODE_PRIVATE)
        val notificationId: Int
        synchronized(this) {
            notificationId = preferences.getInt("nextId", 132123).let { if (it == Int.MAX_VALUE) 132124 else it + 1 }
            preferences.edit().putInt("nextId", notificationId).apply()
        }
        val suppliedRoute = payload.optString("route", "/notifications")
        val route = if (suppliedRoute.matches(Regex("/(notifications|messages)(\\?[^#]*)?")) ||
            suppliedRoute.matches(Regex("/feed/\\d+(\\?[^#]*)?"))) suppliedRoute else "/notifications"
        val intent = Intent(context, MainActivity::class.java).apply {
            action = Intent.ACTION_VIEW
            data = Uri.parse("coolmarket://com.coolapk.desktop$route")
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val contentIntent = PendingIntent.getActivity(context, notificationId, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        fun plain(value: String) = Html.fromHtml(value, Html.FROM_HTML_MODE_LEGACY).toString().trim()
        val title = plain(payload.optString("title", "酷安新通知"))
        val body = plain(payload.optString("body"))
        val builder = NotificationCompat.Builder(context, selectedChannel)
            .setSmallIcon(R.drawable.ic_notification).setColor(0xff4caf50.toInt())
            .setContentTitle(title).setContentText(body).setTicker(title)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(if (category == "message") NotificationCompat.CATEGORY_MESSAGE else NotificationCompat.CATEGORY_SOCIAL)
            .setPriority(if (category == "message") NotificationCompat.PRIORITY_DEFAULT else NotificationCompat.PRIORITY_LOW)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setShowWhen(true).setAutoCancel(true).setContentIntent(contentIntent)
            .setAllowSystemGeneratedContextualActions(false)
        if (Build.VERSION.SDK_INT >= 24) {
            CoolNotificationReplyReceiver.action(context, notificationId, payload.optJSONObject("replyTarget"))
                ?.let { builder.addAction(it) }
        }
        if (sound) builder.setDefaults(NotificationCompat.DEFAULT_ALL) else builder.setSilent(true)
        // Publish immediately; load an optional avatar with bounded network and memory usage.
        NotificationManagerCompat.from(context).notify(notificationId, builder.build())
        val avatar = payload.optString("avatar")
        if (avatar.startsWith("https://")) executor.execute {
            try {
                val connection = URL(avatar).openConnection().apply { connectTimeout = 2000; readTimeout = 2000 }
                val bytes = connection.getInputStream().use { it.readBytesLimited(1024 * 1024) }
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                val options = BitmapFactory.Options().apply {
                    inSampleSize = (maxOf(bounds.outWidth, bounds.outHeight) / 256).coerceAtLeast(1)
                }
                val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return@execute
                val manager = context.getSystemService(NotificationManager::class.java)
                // Never resurrect a notification the user already dismissed.
                synchronized(this) {
                    if (manager.activeNotifications.any { it.id == notificationId && !it.notification.extras.getBoolean(REPLY_STATUS) }) {
                        manager.notify(notificationId, builder.setLargeIcon(bitmap).setOnlyAlertOnce(true).build())
                    }
                }
            } catch (_: Exception) { /* Avatar failure must not prevent message delivery. */ }
        }
        return "shown"
    }

    internal fun updateReplyStatus(context: Context, id: Int, status: String): Boolean = synchronized(this) {
        val manager = context.getSystemService(NotificationManager::class.java)
        val current = manager.activeNotifications.firstOrNull { it.id == id }?.notification ?: return@synchronized false
        // 新建通知以清除系统旧的回复操作，只带回原来的点击入口与显示信息。
        @Suppress("DEPRECATION")
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, current.channelId) else Notification.Builder(context)
        if (Build.VERSION.SDK_INT >= 29) builder.setAllowSystemGeneratedContextualActions(false)
        val updated = builder
            .setSmallIcon(current.smallIcon).setLargeIcon(current.getLargeIcon())
            .setColor(current.color).setVisibility(current.visibility).setCategory(current.category)
            .setWhen(current.`when`).setShowWhen(true).setAutoCancel(true)
            .setContentTitle(current.extras.getCharSequence(Notification.EXTRA_TITLE))
            .setContentText(status).setStyle(Notification.BigTextStyle().bigText(status))
            .setContentIntent(current.contentIntent)
            .setOnlyAlertOnce(true)
            .build()
        updated.extras.putBoolean(REPLY_STATUS, true)
        manager.notify(id, updated)
        true
    }

    private const val REPLY_STATUS = "coolapk.inlineReplyStatus"

    private fun java.io.InputStream.readBytesLimited(limit: Int): ByteArray {
        val output = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (true) {
            val count = read(buffer)
            if (count < 0) break
            require(output.size() + count <= limit) { "avatar too large" }
            output.write(buffer, 0, count)
        }
        return output.toByteArray()
    }
}

@Keep
class CoolNotificationReplyReceiver : BroadcastReceiver() {
    private external fun sendNative(kind: String, accountUid: String, targetId: String, message: String): Int

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION) return
        val parts = intent.data?.takeIf { it.scheme == "coolapk-inline-reply" }?.pathSegments ?: return
        if (parts.size != 4) return
        val id = parts[0].toIntOrNull() ?: return
        val (kind, account, target) = parts.drop(1)
        val message = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(INPUT)?.toString()?.trim().orEmpty()
        val appContext = context.applicationContext
        if (message.isEmpty() || message.length > 1000) {
            CoolNotificationHandler.updateReplyStatus(appContext, id, "请输入 1 至 1000 字，点按通知继续回复")
            return
        }
        if (!CoolNotificationHandler.updateReplyStatus(appContext, id, "正在发送…")) return
        val pending = goAsync()
        Thread {
            try {
                val status = when (sendNative(kind, account, target, message)) {
                    0 -> "已发送"
                    2 -> "发送结果未确认，点按通知查看"
                    else -> "发送失败，点按通知继续回复"
                }
                CoolNotificationHandler.updateReplyStatus(appContext, id, status)
            } catch (_: UnsatisfiedLinkError) {
                // 进程被系统回收后，通知仍可打开原会话或评论。
                CoolNotificationHandler.updateReplyStatus(appContext, id, "点按通知打开酷安继续回复")
            } finally {
                pending.finish()
            }
        }.start()
    }

    companion object {
        private const val ACTION = "com.coolapk.desktop.notification.REPLY"
        private const val INPUT = "reply_text"
        private val POSITIVE_ID = Regex("[1-9][0-9]*")

        internal fun action(context: Context, notificationId: Int, target: JSONObject?): NotificationCompat.Action? {
            if (target == null) return null
            val kind = target.optString("kind")
            val account = target.optString("accountUid")
            val id = target.optString("id")
            if (kind !in listOf("message", "comment") || !POSITIVE_ID.matches(account) || !POSITIVE_ID.matches(id)) return null
            // 固定目标放在 Intent 地址中。每条通知只接受一次系统输入。
            val intent = Intent(context, CoolNotificationReplyReceiver::class.java).apply {
                action = ACTION
                data = Uri.parse("coolapk-inline-reply://notification/$notificationId/$kind/$account/$id")
            }
            val mutable = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
            val pending = PendingIntent.getBroadcast(context, notificationId, intent, mutable or PendingIntent.FLAG_ONE_SHOT)
            return NotificationCompat.Action.Builder(R.drawable.ic_notification, "回复", pending)
                .addRemoteInput(RemoteInput.Builder(INPUT).setLabel("输入回复").build())
                .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY)
                .setAllowGeneratedReplies(false)
                .setAuthenticationRequired(true)
                .build()
        }
    }
}
