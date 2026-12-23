package org.canoe.udp

import android.Manifest
import android.app.*
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.ViewGroup
import android.widget.*
import org.json.JSONArray
import org.json.JSONObject
import java.text.DateFormat
import java.util.Date
import java.util.UUID

/** Native Private SOS first increment. Remote alert delivery is deliberately not claimed. */
class PrivateSOSActivity : Activity() {
    private lateinit var status: TextView
    private lateinit var contacts: TextView
    private lateinit var personName: EditText
    private lateinit var personPhone: EditText
    private lateinit var allowSos: CheckBox
    private lateinit var allowLocation: CheckBox
    private lateinit var minutes: EditText

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val page = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(22, 26, 22, 20) }
        page.addView(TextView(this).apply { text = "L-WEB  /  PRIVATE SOS"; textSize = 25f })
        page.addView(TextView(this).apply {
            text = "A private safety line for people who deliberately agree to look out for one another."
            textSize = 15f; setPadding(0, 8, 0, 14)
        })
        page.addView(TextView(this).apply {
            text = "BUILD STATUS: LOCAL ONLY. SOS is saved encrypted on this phone; contacts are NOT notified. Do not rely on this build for emergency communications."
            textSize = 13f; setPadding(12, 12, 12, 12); setBackgroundColor(0xFFFFE8D6.toInt())
        })
        button(page, "SOS — CREATE INCIDENT") { confirmSos() }
        button(page, "I'M SAFE — RESOLVE INCIDENT") { resolveIncident() }
        status = TextView(this).apply { textSize = 14f; setPadding(0, 12, 0, 12); setTextIsSelectable(true) }
        page.addView(status, match())
        page.addView(TextView(this).apply { text = "WATCH OVER ME"; textSize = 18f; setPadding(0, 12, 0, 4) })
        minutes = EditText(this).apply { hint = "Reminder in minutes (1–1440)"; inputType = android.text.InputType.TYPE_CLASS_NUMBER; setText("30") }
        page.addView(minutes, match())
        button(page, "SET LOCAL SAFETY REMINDER") { scheduleReminder() }
        button(page, "CANCEL REMINDER") { cancelReminder() }
        page.addView(TextView(this).apply { text = "TRUSTED CONTACTS"; textSize = 18f; setPadding(0, 16, 0, 4) })
        personName = EditText(this).apply { hint = "Contact name"; setSingleLine(true) }
        personPhone = EditText(this).apply { hint = "Phone number"; inputType = android.text.InputType.TYPE_CLASS_PHONE; setSingleLine(true) }
        page.addView(personName, match()); page.addView(personPhone, match())
        allowSos = CheckBox(this).apply { text = "May receive my SOS alerts"; isChecked = true }
        allowLocation = CheckBox(this).apply { text = "May view my location during an incident" }
        page.addView(allowSos, match()); page.addView(allowLocation, match())
        button(page, "ADD TRUSTED CONTACT") { addContact() }
        contacts = TextView(this).apply { textSize = 14f; setPadding(0, 8, 0, 12); setTextIsSelectable(true) }
        page.addView(contacts, match())
        button(page, "OPEN L-WEB NETWORK DIAGNOSTICS") { startActivity(Intent(this, MainActivity::class.java)) }
        button(page, "APP PERMISSION SETTINGS") {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).setData(android.net.Uri.parse("package:" + packageName)))
        }
        setContentView(ScrollView(this).apply { addView(page) })
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 42)
        refresh()
    }

    private fun confirmSos() {
        AlertDialog.Builder(this).setTitle("Create SOS incident?")
            .setMessage("This records an incident and the best available last-known device location on this phone. It will NOT notify contacts.")
            .setNegativeButton("Cancel", null).setPositiveButton("Create SOS") { _, _ -> createIncident() }.show()
    }

    private fun createIncident() {
        val fix = lastKnownLocation()
        val item = JSONObject().put("id", UUID.randomUUID().toString())
            .put("createdAt", System.currentTimeMillis()).put("status", "CREATED_LOCAL_ONLY")
            .put("locationStatus", if (fix == null) "UNAVAILABLE" else "LAST_KNOWN")
        if (fix != null) {
            item.put("latitude", fix.latitude).put("longitude", fix.longitude)
                .put("accuracyMeters", if (fix.hasAccuracy()) fix.accuracy.toDouble() else JSONObject.NULL)
                .put("locationTimestamp", fix.time).put("provider", fix.provider ?: "unknown")
        }
        PrivateSOSVault.write(this, PrivateSOSVault.read(this).put("activeIncident", item))
        refresh()
        AlertDialog.Builder(this).setTitle("SOS saved on this phone")
            .setMessage("Incident " + item.optString("id") + "\n" +
                (if (fix == null) "No last-known location was available." else "Last-known device location saved.") +
                "\n\nNo contact has been notified.")
            .setPositiveButton("OK", null).show()
    }

    private fun lastKnownLocation(): Location? {
        val fine = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val coarse = checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (!fine && !coarse) {
            requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), 41)
            return null
        }
        return try {
            val lm = getSystemService(Context.LOCATION_SERVICE) as LocationManager
            val providers = if (fine) listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
                else listOf(LocationManager.NETWORK_PROVIDER)
            providers.mapNotNull { try { lm.getLastKnownLocation(it) } catch (_: Exception) { null } }.maxByOrNull { it.time }
        } catch (_: Exception) { null }
    }

    private fun resolveIncident() {
        val state = PrivateSOSVault.read(this)
        val incident = state.optJSONObject("activeIncident")
        if (incident == null || incident.optString("status") != "CREATED_LOCAL_ONLY") {
            AlertDialog.Builder(this).setMessage("No active local SOS incident.").setPositiveButton("OK", null).show()
            return
        }
        incident.put("status", "RESOLVED_LOCALLY").put("resolvedAt", System.currentTimeMillis())
        state.put("activeIncident", incident)
        PrivateSOSVault.write(this, state); refresh()
    }

    private fun scheduleReminder() {
        val mins = minutes.text.toString().toLongOrNull()
        if (mins == null || mins !in 1..1440) { minutes.error = "Enter 1–1440 minutes"; return }
        val deadline = System.currentTimeMillis() + mins * 60000L
        val state = PrivateSOSVault.read(this).put("watchDeadline", deadline).put("watchStatus", "WAITING")
        PrivateSOSVault.write(this, state)
        val intent = Intent(this, WatchDeadlineReceiver::class.java).setAction(WatchDeadlineReceiver.ACTION_DEADLINE)
        val pi = PendingIntent.getBroadcast(this, 4103, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        (getSystemService(Context.ALARM_SERVICE) as AlarmManager).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, deadline, pi)
        refresh()
        AlertDialog.Builder(this).setMessage("A local reminder is set. It will notify this phone only, not your contacts.")
            .setPositiveButton("OK", null).show()
    }

    private fun cancelReminder() {
        val intent = Intent(this, WatchDeadlineReceiver::class.java).setAction(WatchDeadlineReceiver.ACTION_DEADLINE)
        val pi = PendingIntent.getBroadcast(this, 4103, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        (getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(pi)
        val state = PrivateSOSVault.read(this).put("watchStatus", "CANCELLED").put("watchDeadline", JSONObject.NULL)
        PrivateSOSVault.write(this, state); refresh()
    }

    private fun addContact() {
        val name = personName.text.toString().trim()
        val phone = personPhone.text.toString().trim()
        if (name.isBlank()) { personName.error = "Enter a name"; return }
        if (phone.isBlank()) { personPhone.error = "Enter a phone number"; return }
        val state = PrivateSOSVault.read(this)
        val list = state.optJSONArray("trustedContacts") ?: JSONArray()
        if ((0 until list.length()).any { list.getJSONObject(it).optString("phone") == phone }) {
            personPhone.error = "Already added"; return
        }
        list.put(JSONObject().put("id", UUID.randomUUID().toString()).put("name", name).put("phone", phone)
            .put("mayReceiveSos", allowSos.isChecked).put("mayViewLocationDuringIncident", allowLocation.isChecked)
            .put("authorizationStatus", "LOCAL_ENTRY_NOT_INVITED"))
        state.put("trustedContacts", list)
        PrivateSOSVault.write(this, state)
        personName.text.clear(); personPhone.text.clear(); refresh()
    }

    private fun refresh() {
        val state = PrivateSOSVault.read(this)
        val item = state.optJSONObject("activeIncident")
        status.text = if (item == null) "No incident recorded." else {
            var s = "Incident: " + item.optString("id") + "\nStatus: " + item.optString("status") +
                "\nCreated: " + DateFormat.getDateTimeInstance().format(Date(item.optLong("createdAt")))
            if (item.has("latitude")) s += "\nLast-known location: " + item.optDouble("latitude") + ", " + item.optDouble("longitude") +
                "\nAccuracy: " + item.opt("accuracyMeters") + " m; provider: " + item.optString("provider") +
                "\nMeasured: " + DateFormat.getDateTimeInstance().format(Date(item.optLong("locationTimestamp")))
            else s += "\nLocation unavailable."
            s + "\nDelivery: NOT SENT"
        }
        val deadline = state.optLong("watchDeadline", 0L)
        status.append("\n" + if (state.optString("watchStatus") == "WAITING" && deadline > System.currentTimeMillis())
            "Local reminder: " + DateFormat.getDateTimeInstance().format(Date(deadline))
            else "No active local reminder.")
        val list = state.optJSONArray("trustedContacts") ?: JSONArray()
        contacts.text = if (list.length() == 0) "No trusted contacts saved." else (0 until list.length()).joinToString("\n\n") { i ->
            val c = list.getJSONObject(i)
            c.optString("name") + " • " + c.optString("phone") +
                "\nSOS permission: " + c.optBoolean("mayReceiveSos") +
                "\nLocation permission: " + c.optBoolean("mayViewLocationDuringIncident") +
                "\n" + c.optString("authorizationStatus")
        }
    }

    private fun button(parent: LinearLayout, label: String, action: () -> Unit) {
        parent.addView(Button(this).apply { text = label; setOnClickListener { action() } }, match())
    }
    private fun match() = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
}
