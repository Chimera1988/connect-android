package com.connect.messenger

/** Android 14 requires proper VoIP Telecom support. On earlier releases only
 * devices without either advertised calling feature or telephony use app audio.
 * This is a choice before any Telecom request, never a retry after denial. */
internal object ConnectLegacyCallPolicy {
    fun useAppAudio(sdk:Int, telephony:Boolean, telecom:Boolean, connectionService:Boolean):Boolean =
        sdk in 29..33 && !telephony && !telecom && !connectionService
}
