package com.connect.messenger

/** Android 14 requires proper VoIP Telecom support. On earlier releases only
 * non-telephony devices without advertised calling support use app audio.
 * RMP2106 outgoing only may choose app audio up front even if the OEM advertises
 * Telecom; service must then check the actual Telecom policy and audio focus.
 * This is never a retry after a denied Telecom request. */
internal object ConnectLegacyCallPolicy {
    fun useAppAudio(sdk:Int, telephony:Boolean, telecom:Boolean, connectionService:Boolean,model:String="",outgoing:Boolean=false):Boolean =
        sdk in 29..33 && !telephony && (!telecom && !connectionService || outgoing && model.equals("RMP2106",ignoreCase=true))
    // A fixed vocabulary only: never copy exceptions, SDP, identifiers or message text.
    fun diagnosticStage(value:String?):String? = when(value){
        null,"" -> null
        "TELECOM_CALLBACK","TELECOM_PERMISSION","TELECOM_REQUEST","APP_AUDIO_POLICY","APP_AUDIO_FOCUS","APP_AUDIO_MODE_LOST","APP_AUDIO_FOCUS_LOST","APP_AUDIO_UNAVAILABLE","SERVER_TIMESTAMP","TIMER_SETUP","TIMER_RECONNECT","SDP_CREATE","SDP_SET" -> value
        else -> "OTHER"
    }
}
