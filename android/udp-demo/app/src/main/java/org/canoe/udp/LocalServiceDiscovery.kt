package org.canoe.udp

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Bounded Android mDNS/DNS-SD browser for explicitly supported local web services.
 * This is discovery only: it does not fetch content or authenticate a publisher.
 */
class LocalServiceDiscovery(
    context: Context,
    private val onChanged: (List<Service>) -> Unit,
    private val report: (String) -> Unit
) {
    data class Service(
        val key: String,
        val instanceName: String,
        val serviceType: String,
        val host: String,
        val port: Int,
        val txt: Map<String, String>,
        val lastSeenMs: Long,
        val availability: Availability
    )

    enum class Availability { RESOLVING, AVAILABLE, UNAVAILABLE, UNSUPPORTED }

    companion object {
        const val MAX_SERVICES = 32
        const val MAX_TXT_ENTRIES = 12
        const val MAX_TXT_VALUE_CHARS = 160
        private val SERVICE_TYPES = listOf("_http._tcp.", "_https._tcp.")
    }

    private val appContext = context.applicationContext
    private val nsd = appContext.getSystemService(Context.NSD_SERVICE) as NsdManager
    private val wifi = appContext.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    private val running = AtomicBoolean(false)
    private val services = LinkedHashMap<String, Service>()
    private val listeners = LinkedHashMap<String, NsdManager.DiscoveryListener>()
    private val resolveQueue = ArrayDeque<Pair<NsdServiceInfo, String>>()
    private var resolving = false
    private var multicastLock: WifiManager.MulticastLock? = null

    @Synchronized
    fun start() {
        if (!running.compareAndSet(false, true)) return
        try {
            multicastLock = wifi.createMulticastLock("canoe-local-service-discovery").apply {
                setReferenceCounted(false)
                acquire()
            }
            SERVICE_TYPES.forEach { type -> startBrowse(type) }
            report("Local service discovery started for HTTP and HTTPS DNS-SD services.")
        } catch (e: Exception) {
            report("Could not start local service discovery: ${e.message}")
            stop()
        }
    }

    @Synchronized
    private fun startBrowse(type: String) {
        if (!running.get() || listeners.containsKey(type)) return
        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(serviceType: String) {
                report("Browsing local services: $serviceType")
            }

            override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                if (!running.get()) return
                val key = serviceKey(serviceInfo)
                synchronized(this@LocalServiceDiscovery) {
                    if (!services.containsKey(key) && services.size >= MAX_SERVICES) {
                        report("Local service list is full ($MAX_SERVICES); ignoring additional advertisements.")
                        return
                    }
                    services[key] = Service(
                        key = key,
                        instanceName = serviceInfo.serviceName.take(100),
                        serviceType = serviceInfo.serviceType,
                        host = "",
                        port = 0,
                        txt = emptyMap(),
                        lastSeenMs = System.currentTimeMillis(),
                        availability = Availability.RESOLVING
                    )
                    publish()
                }
                enqueueResolve(serviceInfo, key)
            }

            override fun onServiceLost(serviceInfo: NsdServiceInfo) {
                val key = serviceKey(serviceInfo)
                synchronized(this@LocalServiceDiscovery) {
                    services.remove(key)
                    publish()
                }
            }

            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
                report("Local discovery failed for $serviceType (code $errorCode).")
                try { nsd.stopServiceDiscovery(this) } catch (_: Exception) { }
                synchronized(this@LocalServiceDiscovery) { listeners.remove(serviceType) }
            }

            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {
                report("Could not stop discovery for $serviceType (code $errorCode).")
                try { nsd.stopServiceDiscovery(this) } catch (_: Exception) { }
            }

            override fun onDiscoveryStopped(serviceType: String) {
                report("Stopped browsing $serviceType.")
            }
        }
        listeners[type] = listener
        try {
            nsd.discoverServices(type, NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (e: Exception) {
            listeners.remove(type)
            report("Could not browse $type: ${e.message}")
        }
    }

    @Synchronized
    private fun enqueueResolve(info: NsdServiceInfo, key: String) {
        if (!running.get()) return
        resolveQueue.addLast(info to key)
        resolveNext()
    }

    @Synchronized
    private fun resolveNext() {
        if (!running.get() || resolving || resolveQueue.isEmpty()) return
        val (info, key) = resolveQueue.removeFirst()
        resolving = true
        try {
            @Suppress("DEPRECATION")
            nsd.resolveService(info, object : NsdManager.ResolveListener {
                override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                    synchronized(this@LocalServiceDiscovery) {
                        val old = services[key]
                        if (old != null) services[key] = old.copy(
                            lastSeenMs = System.currentTimeMillis(),
                            availability = Availability.UNAVAILABLE
                        )
                        resolving = false
                        publish()
                        resolveNext()
                    }
                }

                override fun onServiceResolved(serviceInfo: NsdServiceInfo) {
                    val host = serviceInfo.host?.hostAddress.orEmpty()
                    val port = serviceInfo.port
                    val supported = host.isNotBlank() && port in 1..65535
                    val txt = boundedTxt(serviceInfo.attributes)
                    synchronized(this@LocalServiceDiscovery) {
                        val old = services[key]
                        if (running.get() && old != null) services[key] = old.copy(
                            instanceName = serviceInfo.serviceName.take(100),
                            serviceType = serviceInfo.serviceType,
                            host = host,
                            port = if (supported) port else 0,
                            txt = txt,
                            lastSeenMs = System.currentTimeMillis(),
                            availability = if (supported) Availability.AVAILABLE else Availability.UNSUPPORTED
                        )
                        resolving = false
                        publish()
                        resolveNext()
                    }
                }
            })
        } catch (e: Exception) {
            val old = services[key]
            if (old != null) services[key] = old.copy(availability = Availability.UNAVAILABLE)
            resolving = false
            report("Could not resolve local service: ${e.message}")
            publish()
            resolveNext()
        }
    }

    @Synchronized
    fun stop() {
        if (!running.getAndSet(false)) return
        listeners.values.toList().forEach { listener ->
            try { nsd.stopServiceDiscovery(listener) } catch (_: Exception) { }
        }
        listeners.clear()
        resolveQueue.clear()
        resolving = false
        services.clear()
        try { multicastLock?.takeIf { it.isHeld }?.release() } catch (_: Exception) { }
        multicastLock = null
        publish()
        report("Local service discovery stopped.")
    }

    @Synchronized
    fun snapshot(): List<Service> = services.values.sortedBy { it.instanceName.lowercase() }

    private fun publish() = onChanged(snapshot())

    private fun serviceKey(info: NsdServiceInfo): String =
        "${info.serviceName}|${info.serviceType}"

    private fun boundedTxt(attributes: Map<String, ByteArray>): Map<String, String> {
        val result = LinkedHashMap<String, String>()
        attributes.entries.take(MAX_TXT_ENTRIES).forEach { (key, bytes) ->
            if (key.length in 1..64 && bytes.size <= MAX_TXT_VALUE_CHARS) {
                result[key] = bytes.toString(Charsets.UTF_8).take(MAX_TXT_VALUE_CHARS)
            }
        }
        return result
    }
}
